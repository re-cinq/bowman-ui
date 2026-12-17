import { readFromRepoRoot } from "./helpers/theme-token-source.js";

type Manifest = {
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
};

type Lockfile = { packages: Record<string, { version: string }> };

const EXAMPLES = ["chat-demo", "rsc-fixture"];
const EXACT_VERSION = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;

const pinsOf = (example: string): Record<string, string> => {
  const manifest = JSON.parse(readFromRepoRoot(`examples/${example}/package.json`)) as Manifest;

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
});
