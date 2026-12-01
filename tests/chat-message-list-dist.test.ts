import { readFileSync } from "node:fs";
import {
  expectClientDirectiveFirst,
  expectPackedWithTypes,
  expectTypeAssertionsCompile,
} from "./helpers/built-package.js";

const BUILT_FILE = "dist/components/ChatMessageList.js";

// tsc's declaration emit re-exports names from the barrel and never inlines a
// body, so an interface's members live in the emitting component's .d.ts. The
// member list is read from there; dist/index.d.ts is asserted separately to
// export the name.
const declaredMembers = (source: string, interfaceName: string): string[] => {
  const opening = source.indexOf(`interface ${interfaceName} {`);

  if (opening === -1) {
    throw new Error(`${interfaceName} is not declared in the built declarations`);
  }
  const body = source.slice(opening, source.indexOf("\n}", opening));

  return [...body.matchAll(/^ {4}(\w+)\??:/gm)].map(([, name]) => name);
};

describe("ChatCard's built shape", () => {
  it("ChatCardProps carries entry, describeCard, describeCardName, showFeedback, labels and onFeedback and nothing else", () => {
    const cardDeclarations = readFileSync("dist/components/ChatCard.d.ts", "utf8");

    expect(declaredMembers(cardDeclarations, "ChatCardProps")).toEqual([
      "entry",
      "describeCard",
      "describeCardName",
      "showFeedback",
      "labels",
      "onFeedback",
    ]);
  });
});

describe("ChatAttribution's built shape", () => {
  const listDeclarations = readFileSync("dist/components/ChatMessageList.d.ts", "utf8");
  const indexDeclarations = readFileSync("dist/index.d.ts", "utf8");

  it("dist/index.d.ts exports ChatAttribution as a type", () => {
    const typeExports = [...indexDeclarations.matchAll(/export type \{([^}]*)\}/g)]
      .flatMap((match) => match[1].split(","))
      .map((name) => name.trim())
      .filter(Boolean);

    expect(typeExports).toContain("ChatAttribution");
  });

  it("ChatAttribution declares exactly name and avatar", () => {
    expect(declaredMembers(listDeclarations, "ChatAttribution")).toEqual(["name", "avatar"]);
  });

  it("ChatMessageListProps gains attribution and describeCard and nothing else", () => {
    expect(declaredMembers(listDeclarations, "ChatMessageListProps")).toEqual([
      "entries",
      "userInitials",
      "labels",
      "attribution",
      "assistantAvatar",
      "busy",
      "greeting",
      "prompts",
      "renderEntryFooter",
      "showFeedback",
      "arrowKeyFeedback",
      "markdown",
      "reducedMotion",
      "describeTool",
      "showToolName",
      "showToolInput",
      "toolIcon",
      "describeCard",
      "describeCardName",
      "showThinking",
      "onCopy",
      "onFeedback",
    ]);
  });

  // renderEntry is bounded: 133's renderEntryFooter is a footer slot, not the
  // per-entry render prop this rejects in favour of the lookup table.
  it("dist/index.d.ts declares no describeAssistant, renderAttribution or renderEntry", () => {
    expect(indexDeclarations).not.toMatch(/describeAssistant|renderAttribution|renderEntry\b/);
    expect(listDeclarations).not.toMatch(/describeAssistant|renderAttribution|renderEntry\b/);
  });
});

describe("the built chat message list", () => {
  it('dist/components/ChatMessageList.js opens with "use client"; as its first statement', () => {
    expectClientDirectiveFirst(BUILT_FILE);
  });

  it("npm pack --dry-run ships the component with its d.ts file", () => {
    expectPackedWithTypes([BUILT_FILE]);
  });

  it("tsc accepts chat-message-list-type-assertions.tsx against dist via the '.' exports entry, pinning both @ts-expect-error fixtures", () => {
    expectTypeAssertionsCompile("tests/types/chat-message-list-type-assertions.tsx");
  });
});
