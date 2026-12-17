import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

type Installed = {
  name: string;
  version: string;
  repository: string;
  dev?: boolean;
  optional?: boolean;
  absent?: boolean;
};
type Answer = { status?: number; body: unknown };

const script = resolve(process.cwd(), "scripts/check-package-advisories.mjs");
const { scripts } = JSON.parse(readFileSync("package.json", "utf8")) as {
  scripts: Record<string, string>;
};
// The directories check:package-advisories hands the copy, in its order: the root, then the two examples.
const directories = scripts["check:package-advisories"].split(" ").slice(2);
const ID = "ghsa_id";
const DAY = "published_at";
const PAGE = "html_url";
const RANGE = "vulnerable_version_range";
const FIX = "patched_versions";
const ASKED = /repos\/(.+)\/security-advisories/;
const workspaces: string[] = [];

afterAll(() => {
  for (const dir of workspaces) {
    rmSync(dir, { recursive: true, force: true });
  }
});

const advisory = (id: string, severity: string, repository: string, affected: unknown) => ({
  [ID]: id,
  severity,
  [DAY]: "2026-12-15T10:00:00Z",
  [PAGE]: `https://github.com/${repository}/security/advisories/${id}`,
  vulnerabilities: [affected],
});

const affects = (name: string, range: string, fixed: string) => ({
  package: { ecosystem: "npm", name },
  [RANGE]: range,
  [FIX]: fixed,
});

// Each tree is one directory of the npm script: a lockfile, and the package.json npm ci would install for each entry.
// A null tree is a directory with no lockfile at all.
const lay = (root: string, trees: (Installed[] | null)[]): void => {
  directories.forEach((directory, index) => {
    const tree = join(root, directory);
    const packages = trees[index] ?? [];
    const entries = packages.map(({ name, version, dev, optional }) => [
      `node_modules/${name}`,
      { version, ...(dev === true ? { dev } : {}), ...(optional === true ? { optional } : {}) },
    ]);

    mkdirSync(tree, { recursive: true });

    if (trees[index] === null) {
      return;
    }
    writeFileSync(
      join(tree, "package-lock.json"),
      JSON.stringify({ lockfileVersion: 3, packages: { "": {}, ...Object.fromEntries(entries) } })
    );

    for (const { name, version, repository } of packages.filter(({ absent }) => absent !== true)) {
      mkdirSync(join(tree, "node_modules", name), { recursive: true });
      writeFileSync(
        join(tree, "node_modules", name, "package.json"),
        JSON.stringify({
          name,
          version,
          ...(repository === "" ? {} : { repository: `git+https://github.com/${repository}.git` }),
        })
      );
    }
  });
};

// A preload that replaces fetch is the one seam: it answers by repository, no advisories by default, and logs each address.
const standIn = (root: string, answers: Record<string, Answer>): string => {
  const preload = join(root, "github-stand-in.mjs");

  writeFileSync(join(root, "answers.json"), JSON.stringify(answers));
  writeFileSync(
    preload,
    [
      'import { appendFileSync, readFileSync } from "node:fs";',
      `const answers = JSON.parse(readFileSync(${JSON.stringify(join(root, "answers.json"))}, "utf8"));`,
      "globalThis.fetch = async (url) => {",
      `  appendFileSync(${JSON.stringify(join(root, "asked.log"))}, url + "\\n");`,
      `  const answer = answers[${ASKED}.exec(url)?.[1] ?? ""] ?? { body: [] };`,
      "  return new Response(JSON.stringify(answer.body), { status: answer.status ?? 200 });",
      "};",
    ].join("\n")
  );

  return preload;
};

const linesOf = (text: string): string[] => text.split("\n").filter((line) => line !== "");

const run = (
  trees: (Installed[] | null)[],
  answers: Record<string, Answer> = {},
  files: Record<string, string> = {}
) => {
  const root = mkdtempSync(join(tmpdir(), "package-advisories-"));
  const env = { ...process.env };

  workspaces.push(root);
  lay(root, trees);

  for (const [path, content] of Object.entries(files)) {
    mkdirSync(join(root, path, ".."), { recursive: true });
    writeFileSync(join(root, path), content);
  }
  delete env.GITHUB_TOKEN;
  const result = spawnSync(
    process.execPath,
    ["--import", pathToFileURL(standIn(root, answers)).href, script, ...directories],
    { cwd: root, encoding: "utf8", env }
  );
  const asked = linesOf(
    (() => {
      try {
        return readFileSync(join(root, "asked.log"), "utf8");
      } catch {
        return "";
      }
    })()
  ).map((url) => ASKED.exec(url)?.[1]);

  return {
    status: result.status,
    stdout: linesOf(result.stdout),
    stderr: linesOf(result.stderr),
    asked,
  };
};

const UNDICI = { name: "undici", version: "8.12.3", repository: "nodejs/undici", dev: true };
const VITE = { name: "vite", version: "8.3.7", repository: "vitejs/vite", dev: true };
const NEXT = { name: "next", version: "16.4.6", repository: "vercel/next.js" };
const REACT = { name: "react", version: "19.3.1", repository: "facebook/react" };
const CLOSING =
  "Move each package to its fixed release; run again by hand when GitHub could not answer.";
const line = (text: string): string => `check-package-advisories: ${text}`;

it("fails on an advisory rated high or critical in any of the three lockfiles, naming the lockfile, and lists lower ratings without failing", () => {
  const answers = {
    "nodejs/undici": {
      body: [
        advisory(
          "GHSA-1111-1111-1111",
          "high",
          "nodejs/undici",
          affects("undici", "< 8.14.1", "8.14.1")
        ),
      ],
    },
    "vitejs/vite": {
      body: [
        advisory(
          "GHSA-2222-2222-2222",
          "medium",
          "vitejs/vite",
          affects("vite", ">= 8.0.0, < 8.3.9", "8.3.9")
        ),
      ],
    },
    "vercel/next.js": {
      body: [
        advisory(
          "GHSA-3333-3333-3333",
          "critical",
          "vercel/next.js",
          affects("next", ">= 16.0.0, < 16.5.2", "16.5.2")
        ),
      ],
    },
  };

  expect(run([[UNDICI], [VITE], [NEXT]], answers)).toEqual({
    status: 1,
    stdout: [
      line(
        "medium: vite 8.3.7 in examples/chat-demo/package-lock.json, build only - GHSA-2222-2222-2222, published 2026-12-15 in vitejs/vite, fixed in 8.3.9: https://github.com/vitejs/vite/security/advisories/GHSA-2222-2222-2222"
      ),
    ],
    stderr: [
      line(
        "high: undici 8.12.3 in package-lock.json, build only - GHSA-1111-1111-1111, published 2026-12-15 in nodejs/undici, fixed in 8.14.1: https://github.com/nodejs/undici/security/advisories/GHSA-1111-1111-1111"
      ),
      line(
        "critical: next 16.4.6 in examples/rsc-fixture/package-lock.json, shipped - GHSA-3333-3333-3333, published 2026-12-15 in vercel/next.js, fixed in 16.5.2: https://github.com/vercel/next.js/security/advisories/GHSA-3333-3333-3333"
      ),
      line(`advisories rated high or critical that cover an installed version: 2. ${CLOSING}`),
    ],
    asked: ["nodejs/undici", "vitejs/vite", "vercel/next.js"],
  });
});

it("asks each repository once, however many of the three lockfiles name it, and judges its advisories against each", () => {
  const answers = {
    "facebook/react": {
      body: [
        advisory(
          "GHSA-4444-4444-4444",
          "low",
          "facebook/react",
          affects("react", "< 19.3.2", "19.3.2")
        ),
      ],
    },
  };
  const reported = (lockfile: string): string =>
    line(
      `low: react 19.3.1 in ${lockfile}, shipped - GHSA-4444-4444-4444, published 2026-12-15 in facebook/react, fixed in 19.3.2: https://github.com/facebook/react/security/advisories/GHSA-4444-4444-4444`
    );

  expect(run([[REACT, UNDICI], [REACT], [REACT, NEXT]], answers)).toMatchObject({
    status: 0,
    stdout: [
      reported("package-lock.json"),
      reported("examples/chat-demo/package-lock.json"),
      reported("examples/rsc-fixture/package-lock.json"),
      line(
        "no advisory rated high or critical covers an installed version. Packages read: 5, from GitHub repositories: 3, in lockfiles: 3. Lower ratings listed above: 3."
      ),
    ],
    asked: ["facebook/react", "nodejs/undici", "vercel/next.js"],
  });
});

it("passes when no advisory rated high or critical covers an installed version, saying how many packages, repositories and lockfiles it read", () => {
  const answers = {
    "vercel/next.js": {
      body: [
        advisory(
          "GHSA-3333-3333-3333",
          "critical",
          "vercel/next.js",
          affects("next", ">= 16.0.0, < 16.5.2", "16.5.2")
        ),
      ],
    },
  };

  expect(
    run(
      [
        [UNDICI, REACT],
        [VITE, REACT],
        [{ ...NEXT, version: "16.5.2" }, REACT],
      ],
      answers
    )
  ).toEqual({
    status: 0,
    stdout: [
      line(
        "no advisory rated high or critical covers an installed version. Packages read: 6, from GitHub repositories: 4, in lockfiles: 3."
      ),
    ],
    stderr: [],
    asked: ["nodejs/undici", "facebook/react", "vitejs/vite", "vercel/next.js"],
  });
});

it("fails, naming the repository and the reason, when GitHub cannot answer for a repository's advisories", () => {
  expect(
    run([[UNDICI], [VITE], [NEXT]], { "vercel/next.js": { status: 403, body: {} } })
  ).toMatchObject({
    status: 1,
    stderr: [
      line(
        "vercel/next.js: GitHub could not answer for its advisories: api.github.com answered 403 for the advisories of vercel/next.js."
      ),
      line(`repositories GitHub could not answer for: 1. ${CLOSING}`),
    ],
  });
});

it("fails on a package an example's lockfile names that npm ci did not install, so an example left uninstalled never reads as clean", () => {
  expect(run([[UNDICI], [{ ...VITE, absent: true }], [NEXT]])).toMatchObject({
    status: 1,
    stderr: [
      line(
        "examples/chat-demo/package-lock.json: node_modules/vite is in the lockfile but not installed; run npm ci first."
      ),
      line(`packages in a lockfile but not installed: 1. ${CLOSING}`),
    ],
  });
});

it("lists the packages whose package.json names no GitHub repository, whose advisories it cannot read, without failing", () => {
  const unnamed = { name: "client-only", version: "0.0.1", repository: "" };

  expect(run([[UNDICI], [VITE], [NEXT, unnamed]])).toEqual({
    status: 0,
    stdout: [
      line(
        "packages that name no GitHub repository, whose advisories are not read: client-only 0.0.1."
      ),
      line(
        "no advisory rated high or critical covers an installed version. Packages read: 3, from GitHub repositories: 3, in lockfiles: 3."
      ),
    ],
    stderr: [],
    asked: ["nodejs/undici", "vitejs/vite", "vercel/next.js"],
  });
});

it("stops with exit status 1, naming the lockfile, when one of the three directories holds no package-lock.json", () => {
  expect(run([[UNDICI], [VITE], null])).toEqual({
    status: 1,
    stdout: [],
    stderr: [
      line(
        "examples/rsc-fixture/package-lock.json does not exist; run this where npm ci installed"
      ),
    ],
    asked: [],
  });
});

it("counts an optional package that is not installed, such as one built for another platform, as unread without failing", () => {
  const fsevents = {
    name: "fsevents",
    version: "2.3.3",
    repository: "fsevents/fsevents",
    optional: true,
    absent: true,
  };

  expect(run([[UNDICI, fsevents], [VITE], [NEXT]])).toEqual({
    status: 0,
    stdout: [
      line("optional packages not installed on this machine, whose advisories are not read: 1."),
      line(
        "no advisory rated high or critical covers an installed version. Packages read: 3, from GitHub repositories: 3, in lockfiles: 3."
      ),
    ],
    stderr: [],
    asked: ["nodejs/undici", "vitejs/vite", "vercel/next.js"],
  });
});

it("reports a repository GitHub answers with 404 as having no public repository, without failing", () => {
  expect(run([[UNDICI], [VITE], [NEXT]], { [NEXT.repository]: { status: 404, body: {} } })).toEqual(
    {
      status: 0,
      stdout: [
        line(
          "vercel/next.js: GitHub has no such public repository, so it publishes no advisory for next 16.4.6."
        ),
        line(
          "no advisory rated high or critical covers an installed version. Packages read: 3, from GitHub repositories: 3, in lockfiles: 3."
        ),
      ],
      stderr: [],
      asked: ["nodejs/undici", "vitejs/vite", "vercel/next.js"],
    }
  );
});

it("quotes a range it cannot read, failing on one rated high or critical and listing a lower one", () => {
  const answers = {
    [VITE.repository]: {
      body: [
        advisory(
          "GHSA-2222-2222-2222",
          "medium",
          VITE.repository,
          affects("vite", "every release", "8.3.9")
        ),
      ],
    },
    [NEXT.repository]: {
      body: [
        advisory(
          "GHSA-5555-5555-5555",
          "high",
          NEXT.repository,
          affects("next", "unparseable range", "16.5.2")
        ),
      ],
    },
  };

  expect(run([[UNDICI], [VITE], [NEXT]], answers)).toEqual({
    status: 1,
    stdout: [
      line(
        'medium: vite 8.3.7 in examples/chat-demo/package-lock.json, build only - GHSA-2222-2222-2222, published 2026-12-15 in vitejs/vite, names a range this check cannot read, "every release": https://github.com/vitejs/vite/security/advisories/GHSA-2222-2222-2222'
      ),
    ],
    stderr: [
      line(
        'high: next 16.4.6 in examples/rsc-fixture/package-lock.json, shipped - GHSA-5555-5555-5555, published 2026-12-15 in vercel/next.js, names a range this check cannot read, "unparseable range": https://github.com/vercel/next.js/security/advisories/GHSA-5555-5555-5555'
      ),
      line(`advisories rated high or critical whose range this check cannot read: 1. ${CLOSING}`),
    ],
    asked: ["nodejs/undici", "vitejs/vite", "vercel/next.js"],
  });
});

it("fails on an advisory rated high with no fixed release named, even when .github/audit-acknowledgements.json acknowledges it", () => {
  const answers = {
    [NEXT.repository]: {
      body: [
        advisory("GHSA-6666-6666-6666", "high", NEXT.repository, affects("next", ">= 16.0.0", "")),
      ],
    },
  };
  const acknowledged = JSON.stringify([
    {
      advisory: "GHSA-6666-6666-6666",
      package: "next",
      why: "triaged, not reachable from this package",
      expires: "2099-01-01",
      acknowledged_by: "a maintainer",
    },
  ]);

  expect(
    run([[UNDICI], [VITE], [NEXT]], answers, {
      ".github/audit-acknowledgements.json": acknowledged,
    })
  ).toMatchObject({
    status: 1,
    stderr: [
      line(
        "high: next 16.4.6 in examples/rsc-fixture/package-lock.json, shipped - GHSA-6666-6666-6666, published 2026-12-15 in vercel/next.js, with no fixed version named: https://github.com/vercel/next.js/security/advisories/GHSA-6666-6666-6666"
      ),
      line(`advisories rated high or critical that cover an installed version: 1. ${CLOSING}`),
    ],
  });
});
