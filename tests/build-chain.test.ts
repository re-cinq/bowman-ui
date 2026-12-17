import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { parse } from "yaml";

type Step = { name?: string; uses?: string; run?: string; with?: Record<string, unknown> };
type Job = {
  if?: string;
  needs?: string[];
  permissions?: Record<string, string>;
  steps: Step[];
};
type Workflow = { on: Record<string, unknown>; jobs: Record<string, Job> };

const yamlAt = <T>(path: string): T => parse(readFileSync(path, "utf8")) as T;

const ci = yamlAt<Workflow>(".github/workflows/ci.yml");
const publish = yamlAt<Workflow>(".github/workflows/publish.yml");
const buildChain = ci.jobs["build-chain"];

const filesUnder = (dir: string): string[] =>
  readdirSync(dir, { recursive: true, encoding: "utf8" })
    .map((entry) => join(dir, entry))
    .filter((path) => statSync(path).isFile());

const installSurface = [
  ...filesUnder(".github"),
  ...filesUnder("scripts"),
  ...(existsSync(".npmrc") ? [".npmrc"] : []),
];

const filesMatching = (pattern: RegExp): string[] =>
  installSurface.filter((path) => pattern.test(readFileSync(path, "utf8")));

it("runs the build-chain job on pull requests, pushes to main and every Monday at 07:00 UTC", () => {
  expect({
    pullRequest: "pull_request" in ci.on,
    push: ci.on.push,
    schedule: ci.on.schedule,
    condition: buildChain.if,
  }).toEqual({
    pullRequest: true,
    push: { branches: ["main"] },
    schedule: [{ cron: "0 7 * * 1" }],
    condition: undefined,
  });
});

it("gives the build-chain job a read-only token and a checkout that keeps no credentials", () => {
  expect({ permissions: buildChain.permissions, checkout: buildChain.steps[0] }).toEqual({
    permissions: { contents: "read" },
    checkout: {
      uses: expect.stringMatching(/^actions\/checkout@[0-9a-f]{40}$/),
      with: { "persist-credentials": false },
    },
  });
});

it("installs with npm ci --ignore-scripts, builds nothing, then runs the audit and the action pins", () => {
  const setup = yamlAt<{ runs: { steps: Step[] } }>(
    ".github/actions/setup-node-install/action.yml"
  );

  expect({
    steps: buildChain.steps.slice(1).filter((step) => !("if" in step)),
    install: setup.runs.steps.find((step) => step.name === "Install")?.run,
  }).toEqual({
    steps: [
      { uses: "./.github/actions/setup-node-install" },
      { name: "Audit (high and above)", run: "npm run check:audit" },
      { name: "Action pins", run: "npm run check:action-pins" },
    ],
    install: "npm ci --ignore-scripts",
  });
});

it("runs both checks last in publish.yml's verify job, which the publish job needs before it stages anything", () => {
  expect({
    last: publish.jobs.verify.steps.at(-1),
    needs: publish.jobs.publish.needs,
  }).toEqual({
    last: { name: "Build chain", run: "npm run check:build-chain" },
    needs: ["release-tag", "verify"],
  });
});

it("keeps the release guards: the stable-version tag check and a staged publish with --provenance", () => {
  const stage = publish.jobs.publish.steps.find((step) => step.name === "Stage the version on npm");

  expect({ tagGate: publish.jobs["release-tag"].if, stage: stage?.run }).toEqual({
    tagGate: "${{ !github.event.release.prerelease }}",
    stage: expect.stringContaining("npm stage publish --access public --provenance"),
  });
});

it("chains both checks behind one package.json script, check:build-chain", () => {
  const { scripts } = JSON.parse(readFileSync("package.json", "utf8")) as {
    scripts: Record<string, string>;
  };

  expect({
    audit: scripts["check:audit"],
    pins: scripts["check:action-pins"],
    chain: scripts["check:build-chain"],
  }).toEqual({
    audit: "node scripts/check-audit.mjs",
    pins: "node scripts/check-action-pins.mjs",
    chain: "npm run check:audit && npm run check:action-pins",
  });
});

it("commits the acknowledgements as an array whose every entry carries the five fields and an ISO expiry", () => {
  const entries = JSON.parse(readFileSync(".github/audit-acknowledgements.json", "utf8")) as Record<
    string,
    unknown
  >[];
  const incomplete = entries.filter(
    (entry) =>
      ["advisory", "package", "why", "expires", "acknowledged_by"].some((field) => !entry[field]) ||
      !/^\d{4}-\d{2}-\d{2}$/.test(String(entry.expires))
  );

  expect({ isArray: Array.isArray(entries), incomplete }).toEqual({
    isArray: true,
    incomplete: [],
  });
});

it("never narrows the audit to production dependencies: no workflow, action or script says omit=dev", () => {
  expect(filesMatching(/omit=dev/)).toEqual([]);
});

it("installs without --legacy-peer-deps or --force anywhere in .github/, scripts/ or .npmrc", () => {
  expect(filesMatching(/legacy-peer-deps|--force/)).toEqual([]);
});

it("updates npm and actions weekly, grouping only dev minors and patches, so majors and runtime dependencies arrive one per PR", () => {
  const dependabot = yamlAt<{
    updates: {
      "package-ecosystem": string;
      schedule: { interval: string };
      groups?: Record<string, unknown>;
    }[];
  }>(".github/dependabot.yml");

  expect(
    dependabot.updates.map((update) => ({
      ecosystem: update["package-ecosystem"],
      interval: update.schedule.interval,
      groups: update.groups,
    }))
  ).toEqual([
    { ecosystem: "github-actions", interval: "weekly", groups: undefined },
    { ecosystem: "github-actions", interval: "weekly", groups: undefined },
    {
      ecosystem: "npm",
      interval: "weekly",
      groups: {
        "dev-dependencies": {
          "dependency-type": "development",
          "update-types": ["minor", "patch"],
        },
      },
    },
  ]);
});

it("keeps both scripts byte-identical to the HAL Engine commit their one header line names", () => {
  const copies = ["check-audit", "check-action-pins"].map((name) => {
    const lines = readFileSync(`scripts/${name}.mjs`, "utf8").split("\n");
    const [header] = lines.splice(1, 1);

    return { header, sha256: createHash("sha256").update(lines.join("\n")).digest("hex") };
  });

  expect(copies).toEqual([
    {
      header: expect.stringContaining(
        "copied unmodified from re-cinq/HALEngine@cd0047b48846 scripts/check-audit.mjs"
      ),
      sha256: "8bb4c7c01aecb811562231da68735e26a79dbf1eecc3cabfb345d79c69616536",
    },
    {
      header: expect.stringContaining(
        "copied unmodified from re-cinq/HALEngine@89285c155749 scripts/check-action-pins.mjs"
      ),
      sha256: "919b9c0408f354f55898d8bd5dad7c2c4986c2ce604bc4b4eed3f8e6e2797b32",
    },
  ]);
});

it("states the one supported install in README.md: npm install from the registry, with neither flag", () => {
  expect(readFileSync("README.md", "utf8")).toContain(
    "```sh\nnpm install @re-cinq/bowman-ui\n```\n\nThat is the one supported install: from the npm registry, with neither `--legacy-peer-deps` nor `--force`."
  );
});

it("runs every ci.yml job on the weekly schedule too, none gated off it", () => {
  expect(
    Object.entries(ci.jobs)
      .filter(([, job]) => job.if !== undefined)
      .map(([id]) => id)
  ).toEqual([]);
});

it("installs both examples, then runs check:package-advisories over the three trees, after the audit and the action pins, on the Monday schedule and by hand only, giving the workflow's token to the check alone", () => {
  const { scripts } = JSON.parse(readFileSync("package.json", "utf8")) as {
    scripts: Record<string, string>;
  };
  const mondayOrByHand =
    "github.event_name == 'schedule' || github.event_name == 'workflow_dispatch'";
  const check = "Each package's own advisories (high and above)";

  expect({
    triggers: { schedule: ci.on.schedule, byHand: "workflow_dispatch" in ci.on },
    script: scripts["check:package-advisories"],
    before: buildChain.steps.slice(-4, -2).map((step) => step.run),
    last: buildChain.steps.slice(-2),
    environments: {
      workflow: "env" in ci,
      job: "env" in buildChain,
      steps: buildChain.steps.filter((step) => "env" in step).map((step) => step.name),
    },
  }).toEqual({
    triggers: { schedule: [{ cron: "0 7 * * 1" }], byHand: true },
    script: "node scripts/check-package-advisories.mjs . examples/chat-demo examples/rsc-fixture",
    before: ["npm run check:audit", "npm run check:action-pins"],
    last: [
      {
        name: "Install the examples",
        if: mondayOrByHand,
        run: "npm ci --no-fund --no-audit --ignore-scripts --prefix examples/chat-demo\nnpm ci --no-fund --no-audit --ignore-scripts --prefix examples/rsc-fixture\n",
      },
      {
        name: check,
        if: mondayOrByHand,
        env: { GITHUB_TOKEN: "${{ github.token }}" },
        run: "npm run check:package-advisories",
      },
    ],
    environments: { workflow: false, job: false, steps: [check] },
  });
});

it("keeps check-package-advisories.mjs byte-identical to the HAL Engine commit its one header line names", () => {
  const [shebang, header, ...rest] = readFileSync(
    "scripts/check-package-advisories.mjs",
    "utf8"
  ).split("\n");

  expect({
    header,
    sha256: createHash("sha256")
      .update([shebang, ...rest].join("\n"))
      .digest("hex"),
  }).toEqual({
    header:
      "// Issue 463: copied unmodified from re-cinq/HALEngine@26e6d60189c0 scripts/check-package-advisories.mjs - no shared CI package exists, so the duplication is deliberate.",
    sha256: "510add6224c98a2cfe02525e62f8e6bf22f354088d26117071f25b65b35588ec",
  });
});

it("keeps ESLint and Prettier off all three copies of HAL Engine's scripts", async () => {
  const copies = ["check-audit", "check-action-pins", "check-package-advisories"].map(
    (name) => `scripts/${name}.mjs`
  );
  // Loaded in this test alone: no other test here needs either tool, and ESLint loads every plugin.
  const [{ ESLint }, { getFileInfo }] = await Promise.all([import("eslint"), import("prettier")]);
  const eslint = new ESLint();

  expect({
    eslint: await Promise.all(copies.map(async (copy) => eslint.isPathIgnored(copy))),
    prettier: await Promise.all(
      copies.map(
        async (copy) => (await getFileInfo(copy, { ignorePath: ".prettierignore" })).ignored
      )
    ),
  }).toEqual({ eslint: [true, true, true], prettier: [true, true, true] });
});
