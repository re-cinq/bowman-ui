import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

type Installed = {
  name: string;
  version: string;
  // An owner/name pair, written as npm writes most: a git+https address. Empty names no repository.
  repository: string;
  // Written as the repository field exactly as given, in place of the pair.
  field?: unknown;
  // Where the lockfile installs it, when not at node_modules/<name>.
  at?: string;
  // The lockfile entry carries the name, as npm writes it for an alias.
  aliased?: boolean;
  dev?: boolean;
  optional?: boolean;
  absent?: boolean;
  // A workspace: a link under node_modules and a folder entry, neither installed from the registry.
  workspace?: boolean;
};
type Answer = { status?: number; body?: unknown; unreachable?: string; thrown?: unknown };
type Request = { url: string; headers: Record<string, string>; timed: boolean };
type Options = { files?: Record<string, string>; args?: string[]; token?: string };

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

const advisory = (id: string, severity: string, repository: string, ...affected: unknown[]) => ({
  [ID]: id,
  severity,
  [DAY]: "2026-12-15T10:00:00Z",
  [PAGE]: `https://github.com/${repository}/security/advisories/${id}`,
  vulnerabilities: affected,
});

const affects = (name: string, range: string, fixed: string, ecosystem = "npm") => ({
  package: { ecosystem, name },
  [RANGE]: range,
  [FIX]: fixed,
});

const entryOf = ({ name, version, aliased, dev, optional }: Installed) => ({
  version,
  ...(aliased === true ? { name } : {}),
  ...(dev === true ? { dev } : {}),
  ...(optional === true ? { optional } : {}),
});

const lockEntries = (packages: Installed[]): [string, unknown][] =>
  packages.flatMap((installed): [string, unknown][] =>
    installed.workspace === true
      ? [
          [
            `node_modules/${installed.name}`,
            { resolved: `packages/${installed.name}`, link: true },
          ],
          [`packages/${installed.name}`, { name: installed.name, version: installed.version }],
        ]
      : [[installed.at ?? `node_modules/${installed.name}`, entryOf(installed)]]
  );

const manifestOf = ({ name, version, repository, field }: Installed) => {
  if (field !== undefined) {
    return { name, version, repository: field };
  }

  return repository === ""
    ? { name, version }
    : { name, version, repository: `git+https://github.com/${repository}.git` };
};

// Each tree is one directory of the npm script: a lockfile, and the package.json npm ci would install for each entry.
// A null tree is a directory with no lockfile at all.
const lay = (root: string, trees: (Installed[] | null)[]): void => {
  directories.forEach((directory, index) => {
    const tree = join(root, directory);
    const packages = trees[index] ?? [];

    mkdirSync(tree, { recursive: true });

    if (trees[index] === null) {
      return;
    }
    writeFileSync(
      join(tree, "package-lock.json"),
      JSON.stringify({
        lockfileVersion: 3,
        packages: { "": {}, ...Object.fromEntries(lockEntries(packages)) },
      })
    );

    for (const installed of packages.filter(
      ({ absent, workspace }) => absent !== true && workspace !== true
    )) {
      const folder = join(tree, installed.at ?? `node_modules/${installed.name}`);

      mkdirSync(folder, { recursive: true });
      writeFileSync(join(folder, "package.json"), JSON.stringify(manifestOf(installed)));
    }
  });
};

// A preload that replaces fetch is the one seam. It answers by address or by repository, with no advisories by
// default, and logs each request: its address, its headers and whether it carries a timeout.
const standIn = (root: string, answers: Record<string, Answer>): string => {
  const preload = join(root, "github-stand-in.mjs");

  writeFileSync(join(root, "answers.json"), JSON.stringify(answers));
  writeFileSync(
    preload,
    [
      'import { appendFileSync, readFileSync } from "node:fs";',
      `const answers = JSON.parse(readFileSync(${JSON.stringify(join(root, "answers.json"))}, "utf8"));`,
      "globalThis.fetch = async (url, init = {}) => {",
      "  const headers = Object.fromEntries(new Headers(init.headers));",
      `  appendFileSync(${JSON.stringify(join(root, "asked.log"))}, JSON.stringify({ url, headers, timed: init.signal instanceof AbortSignal }) + "\\n");`,
      `  const answer = answers[url] ?? answers[${ASKED}.exec(url)?.[1] ?? ""] ?? { body: [] };`,
      "  if (answer.thrown !== undefined) throw answer.thrown;",
      '  if (answer.unreachable !== undefined) throw new TypeError("fetch failed", { cause: new Error(answer.unreachable) });',
      "  return new Response(JSON.stringify(answer.body), { status: answer.status ?? 200 });",
      "};",
    ].join("\n")
  );

  return preload;
};

const linesOf = (text: string): string[] => text.split("\n").filter((line) => line !== "");

const readIfThere = (path: string): string => {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return "";
  }
};

const execute = (
  trees: (Installed[] | null)[],
  answers: Record<string, Answer> = {},
  { files = {}, args = directories, token }: Options = {}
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

  if (token !== undefined) {
    env.GITHUB_TOKEN = token;
  }
  const result = spawnSync(
    process.execPath,
    ["--import", pathToFileURL(standIn(root, answers)).href, script, ...args],
    { cwd: root, encoding: "utf8", env }
  );
  const requests = linesOf(readIfThere(join(root, "asked.log"))).map(
    (entry) => JSON.parse(entry) as Request
  );

  return {
    status: result.status,
    stdout: linesOf(result.stdout),
    stderr: linesOf(result.stderr),
    asked: requests.map(({ url }) => ASKED.exec(url)?.[1]),
    requests,
  };
};

const run = (...parameters: Parameters<typeof execute>) => {
  const { status, stdout, stderr, asked } = execute(...parameters);

  return { status, stdout, stderr, asked };
};

const UNDICI = { name: "undici", version: "8.12.3", repository: "nodejs/undici", dev: true };
const VITE = { name: "vite", version: "8.3.7", repository: "vitejs/vite", dev: true };
const NEXT = { name: "next", version: "16.4.6", repository: "vercel/next.js" };
const REACT = { name: "react", version: "19.3.1", repository: "facebook/react" };
const THREE = [[UNDICI], [VITE], [NEXT]];
const ALL_ASKED = ["nodejs/undici", "vitejs/vite", "vercel/next.js"];
const CLOSING =
  "Move each package to its fixed release; run again by hand when GitHub could not answer.";
const line = (text: string): string => `check-package-advisories: ${text}`;
const passed = (packages: number, repositories: number, lockfiles: number, listed = 0): string =>
  line(
    `no advisory rated high or critical covers an installed version. Packages read: ${packages}, from GitHub repositories: ${repositories}, in lockfiles: ${lockfiles}.${listed > 0 ? ` Lower ratings listed above: ${listed}.` : ""}`
  );
const pageOf = (page: number): string =>
  `https://api.github.com/repos/vercel/next.js/security-advisories?state=published&per_page=100&page=${page}`;
const FULL_PAGE = Array.from({ length: 100 }, (_, index) =>
  advisory(`GHSA-page-${index}`, "low", NEXT.repository)
);
const HEADERS = {
  accept: "application/vnd.github+json",
  "user-agent": "package-advisories-check",
  "x-github-api-version": "2022-11-28",
};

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

  expect(run(THREE, answers)).toEqual({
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
    asked: ALL_ASKED,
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
      passed(5, 3, 3, 3),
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
    stdout: [passed(6, 4, 3)],
    stderr: [],
    asked: ["nodejs/undici", "facebook/react", "vitejs/vite", "vercel/next.js"],
  });
});

it("fails, naming the repository and the reason, when GitHub cannot answer for a repository's advisories", () => {
  expect(run(THREE, { "vercel/next.js": { status: 403, body: {} } })).toMatchObject({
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
      passed(3, 3, 3),
    ],
    stderr: [],
    asked: ALL_ASKED,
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
      passed(3, 3, 3),
    ],
    stderr: [],
    asked: ALL_ASKED,
  });
});

it("reports a repository GitHub answers with 404 as having no public repository, without failing", () => {
  expect(run(THREE, { [NEXT.repository]: { status: 404, body: {} } })).toEqual({
    status: 0,
    stdout: [
      line(
        "vercel/next.js: GitHub has no such public repository, so it publishes no advisory for next 16.4.6."
      ),
      passed(3, 3, 3),
    ],
    stderr: [],
    asked: ALL_ASKED,
  });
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

  expect(run(THREE, answers)).toEqual({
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
    asked: ALL_ASKED,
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
    run(THREE, answers, { files: { ".github/audit-acknowledgements.json": acknowledged } })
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

it("reads only the current directory when it is given none", () => {
  expect(run(THREE, {}, { args: [] })).toEqual({
    status: 0,
    stdout: [passed(1, 1, 1)],
    stderr: [],
    asked: ["nodejs/undici"],
  });
});

it("counts a vulnerability against the package when it is filed under npm in any case or under no ecosystem, and names the package, a URL, a file path or nothing", () => {
  const answers = {
    [NEXT.repository]: {
      body: [
        advisory(
          "GHSA-7001-7001-7001",
          "low",
          NEXT.repository,
          affects("next", "< 16.5.2", "16.5.2", "NPM")
        ),
        advisory(
          "GHSA-7002-7002-7002",
          "low",
          NEXT.repository,
          affects("https://github.com/vercel/next.js", "< 16.5.2", "16.5.2")
        ),
        advisory(
          "GHSA-7003-7003-7003",
          "low",
          NEXT.repository,
          affects("packages/next/dist/server/index.js", "< 16.5.2", "16.5.2", "")
        ),
        advisory(
          "GHSA-7004-7004-7004",
          "low",
          NEXT.repository,
          affects("", "< 16.5.2", "16.5.2", "")
        ),
      ],
    },
  };
  const listed = (id: string): string =>
    line(
      `low: next 16.4.6 in examples/rsc-fixture/package-lock.json, shipped - ${id}, published 2026-12-15 in vercel/next.js, fixed in 16.5.2: https://github.com/vercel/next.js/security/advisories/${id}`
    );

  expect(run(THREE, answers).stdout).toEqual([
    listed("GHSA-7001-7001-7001"),
    listed("GHSA-7002-7002-7002"),
    listed("GHSA-7003-7003-7003"),
    listed("GHSA-7004-7004-7004"),
    passed(3, 3, 3, 4),
  ]);
});

it("passes over a vulnerability naming another npm package of the same repository, and one filed under another ecosystem", () => {
  const answers = {
    [NEXT.repository]: {
      body: [
        advisory(
          "GHSA-7101-7101-7101",
          "critical",
          NEXT.repository,
          affects("@next/font", "< 99.0.0", "99.0.0"),
          affects("next", "< 99.0.0", "99.0.0", "pip")
        ),
      ],
    },
  };

  expect(run(THREE, answers)).toEqual({
    status: 0,
    stdout: [passed(3, 3, 3)],
    stderr: [],
    asked: ALL_ASKED,
  });
});

it("counts a version as covered when one vulnerability of an advisory holds it, though another of the same advisory cannot be read", () => {
  const answers = {
    [NEXT.repository]: {
      body: [
        advisory(
          "GHSA-7201-7201-7201",
          "high",
          NEXT.repository,
          affects("next", "some versions", "16.5.2"),
          affects("next", "< 16.5.2", "16.5.2")
        ),
      ],
    },
  };

  expect(run(THREE, answers)).toMatchObject({
    status: 1,
    stderr: [
      line(
        "high: next 16.4.6 in examples/rsc-fixture/package-lock.json, shipped - GHSA-7201-7201-7201, published 2026-12-15 in vercel/next.js, fixed in 16.5.2: https://github.com/vercel/next.js/security/advisories/GHSA-7201-7201-7201"
      ),
      line(`advisories rated high or critical that cover an installed version: 1. ${CLOSING}`),
    ],
  });
});

it("clears a version that has reached the fix of its own minor line, or every fix named when neither its minor nor its major line has one, however the range is written", () => {
  const answers = {
    [UNDICI.repository]: {
      body: [
        advisory(
          "GHSA-7301-7301-7301",
          "critical",
          UNDICI.repository,
          affects("undici", "every version", "7.5.0, 8.12.3")
        ),
      ],
    },
    [VITE.repository]: {
      body: [
        advisory(
          "GHSA-7303-7303-7303",
          "critical",
          VITE.repository,
          affects("vite", "every version", "8.4.0")
        ),
      ],
    },
    [NEXT.repository]: {
      body: [
        advisory(
          "GHSA-7302-7302-7302",
          "critical",
          NEXT.repository,
          affects("next", "every version", "14.2.9, 15.1.0")
        ),
      ],
    },
  };

  expect(run(THREE, answers)).toEqual({
    status: 1,
    stdout: [],
    stderr: [
      line(
        'critical: vite 8.3.7 in examples/chat-demo/package-lock.json, build only - GHSA-7303-7303-7303, published 2026-12-15 in vitejs/vite, names a range this check cannot read, "every version": https://github.com/vitejs/vite/security/advisories/GHSA-7303-7303-7303'
      ),
      line(`advisories rated high or critical whose range this check cannot read: 1. ${CLOSING}`),
    ],
    asked: ALL_ASKED,
  });
});

it("fails the same way when GitHub answers a later page with 404, answers with something other than a list, cannot be reached, or throws what is not an error", () => {
  const cases: [Record<string, Answer>, string][] = [
    [
      { [pageOf(1)]: { body: FULL_PAGE }, [pageOf(2)]: { status: 404, body: {} } },
      "api.github.com answered 404 for the advisories of vercel/next.js",
    ],
    [
      { [NEXT.repository]: { body: { message: "Moved" } } },
      "the advisories of vercel/next.js are not a list",
    ],
    [
      { [NEXT.repository]: { unreachable: "getaddrinfo ENOTFOUND api.github.com" } },
      "fetch failed: getaddrinfo ENOTFOUND api.github.com",
    ],
    [{ [NEXT.repository]: { thrown: "the connection was reset" } }, "the connection was reset"],
  ];

  expect(
    cases.map(([answers]) => {
      const { status, stderr } = run(THREE, answers);

      return { status, stderr };
    })
  ).toEqual(
    cases.map(([, reason]) => ({
      status: 1,
      stderr: [
        line(`vercel/next.js: GitHub could not answer for its advisories: ${reason}.`),
        line(`repositories GitHub could not answer for: 1. ${CLOSING}`),
      ],
    }))
  );
});

it("asks api.github.com for a repository's published advisories a hundred at a time, following each full page, with a timeout, a generic client name and the run's token", () => {
  const { requests } = execute(
    THREE,
    { [pageOf(1)]: { body: FULL_PAGE }, [pageOf(2)]: { body: [] } },
    { token: "token-of-the-run" }
  );
  const headers = { ...HEADERS, authorization: "Bearer token-of-the-run" };

  expect({
    hosts: [...new Set(requests.map(({ url }) => new URL(url).host))],
    next: requests.filter(({ url }) => url.includes(NEXT.repository)),
  }).toEqual({
    hosts: ["api.github.com"],
    next: [
      { url: pageOf(1), headers, timed: true },
      { url: pageOf(2), headers, timed: true },
    ],
  });
});

it("sends no credential when its run has no token", () => {
  expect(execute(THREE).requests.map(({ headers }) => headers)).toEqual([
    HEADERS,
    HEADERS,
    HEADERS,
  ]);
});

it("reads a package installed at several paths once, as shipped when any one copy is outside the dev tree, and an alias under the name its lockfile entry gives", () => {
  const copies = [
    { ...NEXT, at: "node_modules/tool/node_modules/next" },
    { ...NEXT, at: "node_modules/next", dev: true },
  ];
  const alias = {
    name: "string-width",
    version: "4.2.3",
    repository: "sindresorhus/string-width",
    at: "node_modules/string-width-cjs",
    aliased: true,
    dev: true,
  };
  const answers = {
    [NEXT.repository]: {
      body: [
        advisory(
          "GHSA-7401-7401-7401",
          "high",
          NEXT.repository,
          affects("next", "< 16.5.2", "16.5.2")
        ),
      ],
    },
    [alias.repository]: {
      body: [
        advisory(
          "GHSA-7402-7402-7402",
          "low",
          alias.repository,
          affects("string-width", "< 4.2.4", "4.2.4")
        ),
      ],
    },
  };

  expect(run([[UNDICI], [VITE], [...copies, alias]], answers)).toEqual({
    status: 1,
    stdout: [
      line(
        "low: string-width 4.2.3 in examples/rsc-fixture/package-lock.json, build only - GHSA-7402-7402-7402, published 2026-12-15 in sindresorhus/string-width, fixed in 4.2.4: https://github.com/sindresorhus/string-width/security/advisories/GHSA-7402-7402-7402"
      ),
    ],
    stderr: [
      line(
        "high: next 16.4.6 in examples/rsc-fixture/package-lock.json, shipped - GHSA-7401-7401-7401, published 2026-12-15 in vercel/next.js, fixed in 16.5.2: https://github.com/vercel/next.js/security/advisories/GHSA-7401-7401-7401"
      ),
      line(`advisories rated high or critical that cover an installed version: 1. ${CLOSING}`),
    ],
    asked: [...ALL_ASKED, "sindresorhus/string-width"],
  });
});

it("passes over a workspace's link and folder entries, asking nothing and reporting nothing for them", () => {
  const local = { name: "local", version: "1.0.0", repository: "acme/local", workspace: true };

  expect(run([[UNDICI, local], [VITE], [NEXT]])).toEqual({
    status: 0,
    stdout: [passed(3, 3, 3)],
    stderr: [],
    asked: ALL_ASKED,
  });
});

const READ_AS_GITHUB: [unknown, string][] = [
  ["git+https://github.com/websockets/ws.git", "websockets/ws"],
  ["git+ssh://git@github.com/WebReflection/flatted.git", "WebReflection/flatted"],
  ["git@github.com:remusao/tldts.git", "remusao/tldts"],
  ["git://github.com/substack/node-commondir.git", "substack/node-commondir"],
  ["https://github.com/babel/babel/tree/main/packages/babel-core", "babel/babel"],
  ["https://github.com/panva/jose#readme", "panva/jose"],
  ["github:isaacs/minimatch", "isaacs/minimatch"],
  ["ljharb/qs", "ljharb/qs"],
  [
    { type: "git", url: "https://github.com/nodejs/undici.git", directory: "packages/undici" },
    "nodejs/undici",
  ],
];
const NAMING_NONE: unknown[] = [
  "https://gitlab.com/acme/one",
  "gitlab:acme/two",
  "not a repository",
  { url: 42 },
  7,
];

it("reads each form of the repository field npm reads as a GitHub repository, and asks for none when the field names none on GitHub", () => {
  const forms = [...READ_AS_GITHUB.map(([field]) => field), ...NAMING_NONE];
  const packages = forms.map((field, index) => ({
    name: `form-${index}`,
    version: "1.0.0",
    repository: "",
    field,
  }));

  expect(run([packages, [], []]).asked).toEqual(READ_AS_GITHUB.map(([, repository]) => repository));
});

it("asks a repository once however the packages naming it case its name", () => {
  const dom = { name: "react-dom", version: "19.3.1", repository: "Facebook/React" };

  expect(run([[REACT], [dom], []]).asked).toEqual(["facebook/react"]);
});

it("reports an advisory GitHub sends with fields missing, naming each missing field as such, and passes over an entry that is not an advisory", () => {
  const answers = {
    [NEXT.repository]: {
      body: [
        null,
        "not an advisory",
        {
          vulnerabilities: [{ package: { ecosystem: "npm", name: "next" }, [RANGE]: ">= 16.0.0" }],
        },
        { vulnerabilities: "none" },
        { vulnerabilities: [null, { package: null }] },
      ],
    },
  };

  expect(run(THREE, answers)).toEqual({
    status: 0,
    stdout: [
      line(
        "unrated: next 16.4.6 in examples/rsc-fixture/package-lock.json, shipped - unnamed, published on no recorded day in vercel/next.js, with no fixed version named: unnamed"
      ),
      line(
        'unrated: next 16.4.6 in examples/rsc-fixture/package-lock.json, shipped - unnamed, published on no recorded day in vercel/next.js, names a range this check cannot read, "": unnamed'
      ),
      passed(3, 3, 3, 2),
    ],
    stderr: [],
    asked: ALL_ASKED,
  });
});

it("names every kind of failure it found in its last line, with how many of each", () => {
  const answers = {
    [UNDICI.repository]: {
      body: [
        advisory(
          "GHSA-7501-7501-7501",
          "high",
          UNDICI.repository,
          affects("undici", "< 8.14.1", "8.14.1")
        ),
      ],
    },
    [REACT.repository]: {
      body: [
        advisory(
          "GHSA-7502-7502-7502",
          "high",
          REACT.repository,
          affects("react", "some versions", "")
        ),
      ],
    },
    [VITE.repository]: { status: 500, body: {} },
  };
  const { status, stderr } = run([[UNDICI, REACT], [VITE], [{ ...NEXT, absent: true }]], answers);

  expect({ status, last: stderr.at(-1) }).toEqual({
    status: 1,
    last: line(
      `advisories rated high or critical that cover an installed version: 1; advisories rated high or critical whose range this check cannot read: 1; repositories GitHub could not answer for: 1; packages in a lockfile but not installed: 1. ${CLOSING}`
    ),
  });
});
