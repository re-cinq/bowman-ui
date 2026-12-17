import { execFileSync } from "node:child_process";
import { readFromRepoRoot } from "./helpers/theme-token-source.js";

type Manifest = {
  private?: boolean;
  type?: string;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
};

type Lockfile = { packages: Record<string, { version: string }> };

const EXAMPLES = ["chat-demo", "rsc-fixture"];
const EXACT_VERSION = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;

const manifestOf = (example: string): Manifest =>
  JSON.parse(readFromRepoRoot(`examples/${example}/package.json`)) as Manifest;

const pinsOf = (example: string): Record<string, string> => {
  const manifest = manifestOf(example);

  return { ...manifest.dependencies, ...manifest.devDependencies };
};

const rootResolves = (packageName: string): string =>
  (JSON.parse(readFromRepoRoot("package-lock.json")) as Lockfile).packages[
    `node_modules/${packageName}`
  ].version;

describe("the example apps' pins", () => {
  it("pins every dependency of both example apps to an exact version", () => {
    const loose = EXAMPLES.flatMap((example) =>
      Object.entries(pinsOf(example))
        .filter(([, version]) => !EXACT_VERSION.test(version))
        .map(([name, version]) => `${example}: ${name} ${version}`)
    );

    expect(loose).toEqual([]);
  });

  it("keeps the chat demo's tailwindcss and @tailwindcss/vite at one version, the one the root lockfile resolves", () => {
    const pins = pinsOf("chat-demo");
    const resolved = rootResolves("tailwindcss");

    expect({ tailwindcss: pins.tailwindcss, adapter: pins["@tailwindcss/vite"] }).toEqual({
      tailwindcss: resolved,
      adapter: resolved,
    });
  });

  it("pins typescript at one version in both example apps", () => {
    expect(pinsOf("rsc-fixture").typescript).toBe(pinsOf("chat-demo").typescript);
  });

  it("declares both example apps private, as ES modules, with no dependency on @re-cinq/bowman-ui", () => {
    const declared = EXAMPLES.map((example) => {
      const manifest = manifestOf(example);

      return {
        example,
        private: manifest.private,
        type: manifest.type,
        bowman: pinsOf(example)["@re-cinq/bowman-ui"],
      };
    });

    expect(declared).toEqual(
      EXAMPLES.map((example) => ({ example, private: true, type: "module", bowman: undefined }))
    );
  });

  it("installs each example from its committed lockfile with npm ci, then the packed tarball by file path with --no-save", () => {
    const lockfiles = EXAMPLES.map((example) => `examples/${example}/package-lock.json`);
    const scripts = ["scripts/consumer-app.sh", "scripts/rsc-fixture.sh"].map((path) => {
      const script = readFromRepoRoot(path);

      return {
        path,
        installsLockfile: script.includes("npm ci --no-fund --no-audit --ignore-scripts"),
        installsTarball: script.includes(
          'npm install --no-fund --no-audit --ignore-scripts --no-save "$TARBALL_PATH"'
        ),
      };
    });

    expect({
      committed: execFileSync("git", ["ls-files", ...lockfiles], { encoding: "utf8" })
        .trim()
        .split("\n"),
      scripts,
    }).toEqual({
      committed: lockfiles,
      scripts: scripts.map(({ path }) => ({ path, installsLockfile: true, installsTarball: true })),
    });
  });

  it("leaves the rsc fixture's Next config an empty object, with no bundler setting", () => {
    const config = readFromRepoRoot("examples/rsc-fixture/next.config.ts");

    expect({
      empty: /const nextConfig: NextConfig = \{\};/.test(config),
      bundlerWords: ["webpack", "turbopack", "bundler"].filter((word) =>
        config.toLowerCase().includes(word)
      ),
    }).toEqual({ empty: true, bundlerWords: [] });
  });
});
