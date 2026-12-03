import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createRef } from "react";
import { ACCENT_DOT_SELECTOR } from "./helpers/expect-theme-tokens.js";
import {
  AppSidebar,
  ChatMessageList,
  defaultChatCardLabels,
  defaultChatMessageLabels,
  defaultChatMessageListLabels,
  defaultThinkingIndicatorLabels,
  defaultThinkingTraceLabels,
  defaultToolActivityLabels,
} from "../src/index.js";
import type {
  AssistantChatEntry,
  CardChatEntry,
  ChatMessageListHandle,
  ThinkingChatEntry,
  ToolChatEntry,
  UserChatEntry,
} from "../src/index.js";

const aiDisclosure = "Estás chateando con un asistente de IA";

const userEntry = (id: string, content: string): UserChatEntry => ({
  id,
  role: "user",
  content,
});

const assistantEntry = (id: string, content: string): AssistantChatEntry => ({
  id,
  role: "assistant",
  content,
  isStreaming: false,
});

const toolEntry = (id: string): ToolChatEntry => ({
  id,
  role: "tool",
  toolName: "get_weather",
  toolInput: { location: "Berlin", units: "celsius" },
});

const cardEntry = (id: string, shipmentReference: string): CardChatEntry => ({
  id,
  role: "card",
  kind: "delivery_card",
  data: { shipmentReference, statusCode: "LEVERET" },
});

const describeDelivery = (entry: CardChatEntry) =>
  `${String(entry.data.shipmentReference)} er leveret`;

const thinkingEntry = (id: string, isStreaming = false): ThinkingChatEntry => ({
  id,
  role: "thinking",
  content: "Estoy consultando el pedido 4711 con get_weather",
  isStreaming,
});

const twoEntries = [
  userEntry("u1", "Ver pedido 4711"),
  assistantEntry("a1", "Booking 4711 er fundet"),
];

const threeEntries = [...twoEntries, assistantEntry("a2", "Segunda respuesta")];

// jsdom performs no layout: Element.prototype has no scrollTo (nor
// scrollIntoView), and scrollHeight/clientHeight read 0. The stubs below
// exist because of that - the prototype stub makes scrollTo observable at
// all, and the geometry stubs make the pinning arithmetic non-trivial.
let scrollToMock: ReturnType<typeof vi.fn>;

const installScrollTo = () => {
  scrollToMock = vi.fn();
  Object.defineProperty(HTMLElement.prototype, "scrollTo", {
    configurable: true,
    writable: true,
    value: scrollToMock,
  });
};

const installMountGeometry = () => {
  Object.defineProperty(HTMLElement.prototype, "scrollHeight", {
    configurable: true,
    get: () => 1200,
  });
  Object.defineProperty(HTMLElement.prototype, "clientHeight", {
    configurable: true,
    get: () => 400,
  });
};

afterEach(() => {
  Reflect.deleteProperty(HTMLElement.prototype, "scrollTo");
  Reflect.deleteProperty(HTMLElement.prototype, "scrollHeight");
  Reflect.deleteProperty(HTMLElement.prototype, "clientHeight");
});

const stubGeometry = (
  element: Element,
  { scrollHeight = 1200, clientHeight = 400 }: { scrollHeight?: number; clientHeight?: number } = {}
) => {
  Object.defineProperty(element, "scrollHeight", { configurable: true, value: scrollHeight });
  Object.defineProperty(element, "clientHeight", { configurable: true, value: clientHeight });
};

const regionOf = () => screen.getByRole("log");

const renderTwoEntriesWithGeometry = () => {
  installScrollTo();
  const { rerender } = render(
    <ChatMessageList entries={twoEntries} userInitials="LM" labels={{ aiDisclosure }} />
  );

  stubGeometry(regionOf());

  return rerender;
};

const scrollRegionTo = (scrollTop: number) => {
  regionOf().scrollTop = scrollTop;
  fireEvent.scroll(regionOf());
};

const appendThirdEntry = (rerender: ReturnType<typeof render>["rerender"]) => {
  scrollToMock.mockClear();
  rerender(<ChatMessageList entries={threeEntries} userInitials="LM" labels={{ aiDisclosure }} />);
};

const growLastEntry = (rerender: ReturnType<typeof render>["rerender"]) => {
  scrollToMock.mockClear();
  rerender(
    <ChatMessageList
      entries={[twoEntries[0], assistantEntry("a1", "Pedido 4711 encontrado y confirmado")]}
      userInitials="LM"
      labels={{ aiDisclosure }}
    />
  );
};

const expectSmoothScrollToBottom = () => {
  expect(scrollToMock).toHaveBeenCalledExactlyOnceWith({ top: 1200, behavior: "smooth" });
};

const renderWithSlots = (entries: typeof twoEntries) =>
  render(
    <ChatMessageList
      entries={entries}
      userInitials="LM"
      labels={{ aiDisclosure }}
      greeting={<div data-testid="greeting">God morgen</div>}
      prompts={<div data-testid="prompts">Se min booking</div>}
    />
  );

const transcriptChildren = (container: HTMLElement) =>
  Array.from(container.querySelector(".max-w-3xl")?.children ?? []);

describe("ChatMessageList", () => {
  describe("the empty state", () => {
    it("entries [] with busy false renders greeting and prompts and no ChatMessage", () => {
      renderWithSlots([]);

      expect(screen.getByTestId("greeting")).toBeInTheDocument();
      expect(screen.getByTestId("prompts")).toBeInTheDocument();
      expect(screen.queryByRole("article")).not.toBeInTheDocument();
    });

    it("one entry renders the transcript and neither slot", () => {
      renderWithSlots([userEntry("u1", "Ver pedido 4711")]);

      expect(screen.getByRole("article")).toBeInTheDocument();
      expect(screen.queryByTestId("greeting")).not.toBeInTheDocument();
      expect(screen.queryByTestId("prompts")).not.toBeInTheDocument();
    });

    it("entries [] with busy true renders the indicator instead of the slots", () => {
      render(
        <ChatMessageList
          entries={[]}
          userInitials="LM"
          busy
          labels={{ aiDisclosure }}
          greeting={<div data-testid="greeting">God morgen</div>}
        />
      );

      expect(screen.getByRole("status")).toBeInTheDocument();
      expect(screen.queryByTestId("greeting")).not.toBeInTheDocument();
    });
  });

  describe("the AI disclosure", () => {
    it("renders the resolved aiDisclosure outside the role=log region in both states", () => {
      const empty = render(
        <ChatMessageList entries={[]} userInitials="LM" labels={{ aiDisclosure }} />
      );

      expect(within(empty.container).getByText(aiDisclosure)).toBeInTheDocument();
      expect(empty.getByRole("log").contains(empty.getByText(aiDisclosure))).toBe(false);
      empty.unmount();

      const filled = render(
        <ChatMessageList entries={twoEntries} userInitials="LM" labels={{ aiDisclosure }} />
      );

      expect(within(filled.container).getByText(aiDisclosure)).toBeInTheDocument();
      expect(filled.getByRole("log").contains(filled.getByText(aiDisclosure))).toBe(false);
    });

    it("stays rendered with every optional prop set to false or undefined", () => {
      render(
        <ChatMessageList
          entries={[]}
          userInitials="LM"
          labels={{ aiDisclosure }}
          assistantAvatar={undefined}
          busy={false}
          greeting={undefined}
          prompts={undefined}
          showFeedback={false}
          arrowKeyFeedback={false}
          markdown={undefined}
          reducedMotion={false}
          renderEntryFooter={undefined}
          onCopy={undefined}
          onFeedback={undefined}
        />
      );

      expect(screen.getByText(aiDisclosure)).toBeInTheDocument();
    });

    it("labels with only aiDisclosure resolves every other label to its default", () => {
      render(<ChatMessageList entries={twoEntries} userInitials="LM" labels={{ aiDisclosure }} />);

      expect(screen.getByRole("log")).toHaveAccessibleName("Conversation");
      expect(screen.getByRole("button", { name: "Copy message" })).toBeInTheDocument();
    });

    it("defaultChatMessageListLabels is frozen, carries no aiDisclosure, and unions the inherited defaults with transcript", () => {
      expect(Object.isFrozen(defaultChatMessageListLabels)).toBe(true);
      expect(defaultChatMessageListLabels).toEqual({
        ...defaultChatMessageLabels,
        ...defaultThinkingIndicatorLabels,
        ...defaultThinkingTraceLabels,
        ...defaultToolActivityLabels,
        ...defaultChatCardLabels,
        transcript: "Conversation",
      });
      expect(Object.keys(defaultChatMessageListLabels)).not.toContain("aiDisclosure");
    });

    it("is at least as tall as AppSidebar's h-14 brand row, its text centred, so their bottom borders meet across the page", () => {
      render(
        <>
          <AppSidebar brand={<span>OLT kundeservice</span>} />
          <ChatMessageList entries={twoEntries} userInitials="LM" labels={{ aiDisclosure }} />
        </>
      );

      const bandClasses = screen.getByText(aiDisclosure).className.split(" ");
      const brandRowClasses = screen
        .getByText("OLT kundeservice")
        .parentElement?.className.split(" ");

      expect({
        band: ["min-h-14", "flex", "items-center", "border-b"].every((cls) =>
          bandClasses.includes(cls)
        ),
        brandRow: ["h-14", "items-center", "border-b"].every((cls) =>
          brandRowClasses?.includes(cls)
        ),
      }).toEqual({ band: true, brandRow: true });
    });
  });

  describe("forwarding to ChatMessage", () => {
    it("two entries render two ChatMessages in entries order and copy on the second reports that entry's id", () => {
      const onCopy = vi.fn();
      const entries = [
        assistantEntry("a1", "Primera respuesta"),
        assistantEntry("a2", "Segunda respuesta"),
      ];

      render(
        <ChatMessageList
          entries={entries}
          userInitials="LM"
          labels={{ aiDisclosure }}
          onCopy={onCopy}
        />
      );

      const articles = screen.getAllByRole("article");

      expect(articles).toHaveLength(2);
      expect(articles[0]).toHaveTextContent("Primera respuesta");
      expect(articles[1]).toHaveTextContent("Segunda respuesta");

      fireEvent.click(within(articles[1]).getByRole("button", { name: "Copy message" }));

      expect(onCopy).toHaveBeenCalledExactlyOnceWith("Segunda respuesta", "a2");
    });

    it("userInitials, showFeedback and arrowKeyFeedback pass through unchanged", () => {
      const onFeedback = vi.fn();
      const { rerender } = render(
        <ChatMessageList
          entries={twoEntries}
          userInitials="LM"
          labels={{ aiDisclosure }}
          showFeedback={false}
        />
      );

      expect(screen.getByText("LM")).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Good response" })).not.toBeInTheDocument();

      rerender(
        <ChatMessageList
          entries={twoEntries}
          userInitials="LM"
          labels={{ aiDisclosure }}
          arrowKeyFeedback
          onFeedback={onFeedback}
        />
      );
      fireEvent.keyDown(screen.getAllByRole("article")[1], { key: "ArrowUp" });

      expect(onFeedback).toHaveBeenCalledExactlyOnceWith("a1", "up");
    });

    it("the markdown policy forwards to the assistant markdown", () => {
      const entries = [assistantEntry("a1", "[42](https://4711.example/42)")];
      const { rerender } = render(
        <ChatMessageList entries={entries} userInitials="LM" labels={{ aiDisclosure }} />
      );

      expect(screen.getByRole("link", { name: /42/ })).toHaveAttribute("target", "_blank");

      rerender(
        <ChatMessageList
          entries={entries}
          userInitials="LM"
          labels={{ aiDisclosure }}
          markdown={{ linkTarget: "_self" }}
        />
      );
      expect(screen.getByRole("link", { name: /42/ })).not.toHaveAttribute("target");
    });

    it("assistantAvatar reaches both the message circle and the busy indicator", () => {
      render(
        <ChatMessageList
          entries={[assistantEntry("a1", "Respuesta")]}
          userInitials="LM"
          busy
          labels={{ aiDisclosure }}
          assistantAvatar={<span data-testid="mark">4711</span>}
        />
      );

      expect(screen.getAllByTestId("mark")).toHaveLength(2);
      expect(within(screen.getByRole("status")).getByTestId("mark")).toBeInTheDocument();
    });

    it("entries are keyed by entry.id: reordering moves the same DOM nodes", () => {
      const first = assistantEntry("a1", "Primera respuesta");
      const second = assistantEntry("a2", "Segunda respuesta");
      const { rerender } = render(
        <ChatMessageList entries={[first, second]} userInitials="LM" labels={{ aiDisclosure }} />
      );
      const secondNode = screen.getAllByRole("article")[1];

      rerender(
        <ChatMessageList entries={[second, first]} userInitials="LM" labels={{ aiDisclosure }} />
      );

      expect(screen.getAllByRole("article")[0]).toBe(secondNode);
    });
  });

  describe("renderEntryFooter", () => {
    const footerFor = (entry: UserChatEntry | AssistantChatEntry) => (
      <div data-testid="entry-footer" data-entry-id={entry.id}>
        Score 0.82
      </div>
    );

    it("a node returned for the assistant entry only renders once, carries that entry's id, and is the column's last child after the action row", () => {
      render(
        <ChatMessageList
          entries={twoEntries}
          userInitials="LM"
          labels={{ aiDisclosure }}
          renderEntryFooter={(entry) => (entry.role === "assistant" ? footerFor(entry) : undefined)}
        />
      );

      const footers = screen.getAllByTestId("entry-footer");

      expect(footers).toHaveLength(1);
      expect(footers[0]).toHaveAttribute("data-entry-id", "a1");
      const column = footers[0].parentElement;
      const copyButton = screen.getByRole("button", { name: "Copy message" });

      expect(column?.contains(copyButton)).toBe(true);
      expect(column?.lastElementChild).toBe(footers[0]);
      expect(
        copyButton.compareDocumentPosition(footers[0]) & Node.DOCUMENT_POSITION_FOLLOWING
      ).toBeTruthy();
    });

    it("runs once per rendered ChatMessage per render, in entries order, with the user entry included", () => {
      const renderEntryFooter = vi.fn((entry: UserChatEntry | AssistantChatEntry) => (
        <span data-testid="entry-footer">{entry.id}</span>
      ));

      render(
        <ChatMessageList
          entries={twoEntries}
          userInitials="LM"
          busy
          labels={{ aiDisclosure }}
          renderEntryFooter={renderEntryFooter}
        />
      );

      expect(renderEntryFooter.mock.calls).toEqual([[twoEntries[0]], [twoEntries[1]]]);
    });

    it("a node returned for the user entry is dropped: ChatMessage's footer slot is assistant-only", () => {
      render(
        <ChatMessageList
          entries={twoEntries}
          userInitials="LM"
          labels={{ aiDisclosure }}
          renderEntryFooter={footerFor}
        />
      );

      const footers = screen.getAllByTestId("entry-footer");

      expect(footers).toHaveLength(1);
      expect(footers[0]).toHaveAttribute("data-entry-id", "a1");
    });

    it("returning undefined for every entry renders the same container.innerHTML as omitting the prop", () => {
      const omitted = render(
        <ChatMessageList entries={twoEntries} userInitials="LM" labels={{ aiDisclosure }} />
      );
      const withoutProp = omitted.container.innerHTML;

      omitted.unmount();

      const { container } = render(
        <ChatMessageList
          entries={twoEntries}
          userInitials="LM"
          labels={{ aiDisclosure }}
          renderEntryFooter={() => undefined}
        />
      );

      expect(container.innerHTML).toBe(withoutProp);
    });

    it("a footer under every entry leaves the AI disclosure first in the root and outside the role=log region", () => {
      const { container } = render(
        <ChatMessageList
          entries={twoEntries}
          userInitials="LM"
          labels={{ aiDisclosure }}
          renderEntryFooter={footerFor}
        />
      );

      const band = screen.getByText(aiDisclosure);

      expect(container.firstElementChild?.firstElementChild).toBe(band);
      expect(screen.getByRole("log").contains(band)).toBe(false);
    });

    it("the returned node is not retained: a rerender without the prop leaves no footer", () => {
      const { rerender } = render(
        <ChatMessageList
          entries={twoEntries}
          userInitials="LM"
          labels={{ aiDisclosure }}
          renderEntryFooter={footerFor}
        />
      );

      expect(screen.getByTestId("entry-footer")).toBeInTheDocument();

      rerender(
        <ChatMessageList entries={twoEntries} userInitials="LM" labels={{ aiDisclosure }} />
      );

      expect(screen.queryByTestId("entry-footer")).not.toBeInTheDocument();
    });
  });

  describe("busy", () => {
    it("busy renders exactly one ThinkingIndicator after the last entry", () => {
      render(
        <ChatMessageList entries={twoEntries} userInitials="LM" busy labels={{ aiDisclosure }} />
      );

      const indicators = screen.getAllByRole("status");

      expect(indicators).toHaveLength(1);
      const articles = screen.getAllByRole("article");
      const lastArticle = articles[articles.length - 1];

      expect(
        lastArticle.compareDocumentPosition(indicators[0]) & Node.DOCUMENT_POSITION_FOLLOWING
      ).toBeTruthy();
    });

    it("busy false renders no ThinkingIndicator", () => {
      render(<ChatMessageList entries={twoEntries} userInitials="LM" labels={{ aiDisclosure }} />);

      expect(screen.queryByRole("status")).not.toBeInTheDocument();
    });

    it("forwards the thinking and thinkingRegion labels to the indicator", () => {
      render(
        <ChatMessageList
          entries={twoEntries}
          userInitials="LM"
          busy
          labels={{ aiDisclosure, thinking: "Pensando", thinkingRegion: "Cargando respuesta" }}
        />
      );

      expect(screen.getByRole("status")).toHaveAccessibleName("Cargando respuesta");
      expect(within(screen.getByRole("status")).getByText("Pensando")).toBeInTheDocument();
    });
  });

  describe("attribution (121)", () => {
    const personaEntry = (id: string, content: string, persona: string): AssistantChatEntry => ({
      ...assistantEntry(id, content),
      persona,
    });

    const twoPersonas = {
      "olt-support": { name: "Facturación", avatar: <span data-testid="icon-a" /> },
      "p-two": { name: "Salg", avatar: <span data-testid="icon-b" /> },
    };

    it("two assistant entries with two personas render two names and two faces in one conversation", () => {
      render(
        <ChatMessageList
          entries={[
            personaEntry("a1", "Primera respuesta", "olt-support"),
            personaEntry("a2", "Segunda respuesta", "p-two"),
          ]}
          userInitials="LM"
          labels={{ aiDisclosure }}
          attribution={twoPersonas}
        />
      );

      const [first, second] = screen.getAllByRole("article");

      expect(within(first).getByText("Facturación")).toBeInTheDocument();
      expect(within(first).getByTestId("icon-a")).toBeInTheDocument();
      expect(first).toHaveAttribute("aria-label", "Response from Facturación");
      expect(within(second).getByText("Salg")).toBeInTheDocument();
      expect(within(second).getByTestId("icon-b")).toBeInTheDocument();
      expect(second).toHaveAttribute("aria-label", "Response from Salg");
    });

    it('an entry whose persona "p-gone" is absent from attribution falls back to assistantAvatar, renders no name, and never prints the id', () => {
      const { container } = render(
        <ChatMessageList
          entries={[personaEntry("a1", "Respuesta", "p-gone")]}
          userInitials="LM"
          labels={{ aiDisclosure }}
          assistantAvatar={<span data-testid="default-mark" />}
          attribution={twoPersonas}
        />
      );

      expect(screen.getByTestId("default-mark")).toBeInTheDocument();
      expect(screen.queryByTestId("icon-a")).not.toBeInTheDocument();
      expect(screen.getByRole("article")).toHaveAttribute("aria-label", "Assistant response");
      expect(container.innerHTML).not.toContain("p-gone");
    });

    it("attribution supplied with no entry carrying a persona renders identically to attribution omitted", () => {
      const withAttribution = render(
        <ChatMessageList
          entries={twoEntries}
          userInitials="LM"
          labels={{ aiDisclosure }}
          attribution={twoPersonas}
        />
      ).container;
      const without = render(
        <ChatMessageList entries={twoEntries} userInitials="LM" labels={{ aiDisclosure }} />
      ).container;

      expect(withAttribution.innerHTML).toBe(without.innerHTML);
    });

    it("entries carrying a persona render identically to the same entries without one when attribution is omitted", () => {
      const withPersona = render(
        <ChatMessageList
          entries={[personaEntry("a1", "Respuesta", "olt-support")]}
          userInitials="LM"
          labels={{ aiDisclosure }}
        />
      ).container;
      const without = render(
        <ChatMessageList
          entries={[assistantEntry("a1", "Respuesta")]}
          userInitials="LM"
          labels={{ aiDisclosure }}
        />
      ).container;

      expect(withPersona.innerHTML).toBe(without.innerHTML);
    });

    it("with busy true, the thinking tail keeps the default assistantAvatar behind a trailing persona entry", () => {
      render(
        <ChatMessageList
          entries={[personaEntry("a1", "Respuesta", "olt-support")]}
          userInitials="LM"
          busy
          labels={{ aiDisclosure }}
          assistantAvatar={<span data-testid="default-mark" />}
          attribution={twoPersonas}
        />
      );

      const indicator = screen.getByRole("status");

      expect(within(indicator).getByTestId("default-mark")).toBeInTheDocument();
      expect(within(indicator).queryByTestId("icon-a")).not.toBeInTheDocument();
    });

    it("a human first name in attribution leaves the aiDisclosure line in place", () => {
      render(
        <ChatMessageList
          entries={[personaEntry("a1", "Respuesta", "olt-support")]}
          userInitials="LM"
          labels={{ aiDisclosure }}
          attribution={{ "olt-support": { name: "Mette", avatar: <span data-testid="icon-a" /> } }}
        />
      );

      expect(screen.getByText(aiDisclosure)).toBeInTheDocument();
      expect(screen.getByText("Mette")).toBeInTheDocument();
    });

    it("a persona resolving to a name but no avatar keeps the default assistantAvatar", () => {
      render(
        <ChatMessageList
          entries={[personaEntry("a1", "Respuesta", "olt-support")]}
          userInitials="LM"
          labels={{ aiDisclosure }}
          assistantAvatar={<span data-testid="default-mark" />}
          attribution={{ "olt-support": { name: "Facturación" } }}
        />
      );

      expect(screen.getByTestId("default-mark")).toBeInTheDocument();
      expect(screen.getByRole("article")).toHaveAttribute(
        "aria-label",
        "Response from Facturación"
      );
    });
  });

  describe("auto-scroll", () => {
    it("pinned at 1200/400/800, appending an entry calls scrollTo with top 1200 and behavior smooth", () => {
      const rerender = renderTwoEntriesWithGeometry();

      regionOf().scrollTop = 800;
      appendThirdEntry(rerender);

      expectSmoothScrollToBottom();
    });

    it("unpinned after scrolling up from the bottom to scrollTop 100, appending an entry calls scrollTo zero times", () => {
      const rerender = renderTwoEntriesWithGeometry();

      scrollRegionTo(800);
      scrollRegionTo(100);
      appendThirdEntry(rerender);

      expect(scrollToMock).toHaveBeenCalledTimes(0);
    });

    it("a scroll event back to the bottom re-pins and the next append scrolls smooth again", () => {
      const rerender = renderTwoEntriesWithGeometry();

      scrollRegionTo(800);
      scrollRegionTo(100);
      scrollRegionTo(800);
      appendThirdEntry(rerender);

      expectSmoothScrollToBottom();
    });

    it("growing the last entry's content without changing entries.length scrolls with behavior auto", () => {
      const rerender = renderTwoEntriesWithGeometry();

      growLastEntry(rerender);

      expect(scrollToMock).toHaveBeenCalledExactlyOnceWith({ top: 1200, behavior: "auto" });
    });

    it("reducedMotion true makes every call behavior auto, including the append case", () => {
      installScrollTo();
      const { rerender } = render(
        <ChatMessageList
          entries={twoEntries}
          userInitials="LM"
          labels={{ aiDisclosure }}
          reducedMotion
        />
      );

      stubGeometry(regionOf());
      scrollToMock.mockClear();

      rerender(
        <ChatMessageList
          entries={threeEntries}
          userInitials="LM"
          labels={{ aiDisclosure }}
          reducedMotion
        />
      );

      expect(scrollToMock).toHaveBeenCalledExactlyOnceWith({ top: 1200, behavior: "auto" });
    });

    it("mount with three entries scrolls the region to the bottom without a prior scroll event", () => {
      installScrollTo();
      installMountGeometry();

      render(
        <ChatMessageList entries={threeEntries} userInitials="LM" labels={{ aiDisclosure }} />
      );

      expect(scrollToMock).toHaveBeenCalledExactlyOnceWith({ top: 1200, behavior: "auto" });
    });

    it("busy turning on while pinned scrolls with behavior auto so the indicator stays visible", () => {
      const rerender = renderTwoEntriesWithGeometry();

      scrollToMock.mockClear();
      rerender(
        <ChatMessageList entries={twoEntries} userInitials="LM" busy labels={{ aiDisclosure }} />
      );

      expect(scrollToMock).toHaveBeenCalledExactlyOnceWith({ top: 1200, behavior: "auto" });
    });

    it("with no scrollTo function on the region, the same append sets scrollTop to scrollHeight", () => {
      const { rerender } = render(
        <ChatMessageList entries={twoEntries} userInitials="LM" labels={{ aiDisclosure }} />
      );
      const region = regionOf();

      expect(typeof region.scrollTo).toBe("undefined");
      stubGeometry(region);

      rerender(
        <ChatMessageList entries={threeEntries} userInitials="LM" labels={{ aiDisclosure }} />
      );

      expect(region.scrollTop).toBe(1200);
    });

    it("a scroll event at 32px from the bottom stays pinned; one at 33px unpins", () => {
      const rerender = renderTwoEntriesWithGeometry();
      const fourEntries = [...threeEntries, assistantEntry("a3", "Tercera respuesta")];

      scrollRegionTo(768);
      appendThirdEntry(rerender);
      expectSmoothScrollToBottom();

      scrollRegionTo(767);
      scrollToMock.mockClear();
      rerender(
        <ChatMessageList entries={fourEntries} userInitials="LM" labels={{ aiDisclosure }} />
      );
      expect(scrollToMock).toHaveBeenCalledTimes(0);
    });

    it("downward scroll events fired by an in-flight smooth scroll do not unpin; an upward one does", () => {
      const rerender = renderTwoEntriesWithGeometry();
      const fourEntries = [...threeEntries, assistantEntry("a3", "Tercera respuesta")];

      appendThirdEntry(rerender);
      expectSmoothScrollToBottom();

      scrollRegionTo(600);
      scrollToMock.mockClear();
      rerender(
        <ChatMessageList entries={fourEntries} userInitials="LM" labels={{ aiDisclosure }} />
      );
      expectSmoothScrollToBottom();

      scrollRegionTo(300);
      scrollToMock.mockClear();
      rerender(
        <ChatMessageList
          entries={[...threeEntries, assistantEntry("a3", "Tercera respuesta, completada")]}
          userInitials="LM"
          labels={{ aiDisclosure }}
        />
      );
      expect(scrollToMock).toHaveBeenCalledTimes(0);
    });

    it("a downward scroll event landing 55px short of the bottom, after a delta outgrew the list's own scroll, stays pinned and the next delta follows", () => {
      const rerender = renderTwoEntriesWithGeometry();

      scrollRegionTo(745);
      growLastEntry(rerender);

      expect(scrollToMock).toHaveBeenCalledExactlyOnceWith({ top: 1200, behavior: "auto" });
    });
  });

  describe("the ref handle", () => {
    it("isPinnedToBottom is true at the bottom and false after a scroll event leaving 800px below", () => {
      const ref = createRef<ChatMessageListHandle>();

      render(
        <ChatMessageList
          ref={ref}
          entries={twoEntries}
          userInitials="LM"
          labels={{ aiDisclosure }}
        />
      );
      stubGeometry(regionOf());
      regionOf().scrollTop = 800;

      expect(ref.current?.isPinnedToBottom()).toBe(true);

      regionOf().scrollTop = 0;
      fireEvent.scroll(regionOf());

      expect(ref.current?.isPinnedToBottom()).toBe(false);
    });

    it("scrollToBottom scrolls while unpinned and re-pins, so the next append follows again", () => {
      installScrollTo();
      const ref = createRef<ChatMessageListHandle>();
      const { rerender } = render(
        <ChatMessageList
          ref={ref}
          entries={twoEntries}
          userInitials="LM"
          labels={{ aiDisclosure }}
        />
      );

      stubGeometry(regionOf());
      regionOf().scrollTop = 800;
      fireEvent.scroll(regionOf());
      regionOf().scrollTop = 100;
      fireEvent.scroll(regionOf());
      scrollToMock.mockClear();

      act(() => ref.current?.scrollToBottom());
      expect(scrollToMock).toHaveBeenCalledExactlyOnceWith({ top: 1200, behavior: "smooth" });

      scrollToMock.mockClear();
      rerender(
        <ChatMessageList
          ref={ref}
          entries={threeEntries}
          userInitials="LM"
          labels={{ aiDisclosure }}
        />
      );
      expect(scrollToMock).toHaveBeenCalledExactlyOnceWith({ top: 1200, behavior: "smooth" });
    });

    it("scrollToBottom under reducedMotion scrolls with behavior auto", () => {
      installScrollTo();
      const ref = createRef<ChatMessageListHandle>();

      render(
        <ChatMessageList
          ref={ref}
          entries={twoEntries}
          userInitials="LM"
          labels={{ aiDisclosure }}
          reducedMotion
        />
      );
      stubGeometry(regionOf());
      scrollToMock.mockClear();

      act(() => ref.current?.scrollToBottom());

      expect(scrollToMock).toHaveBeenCalledExactlyOnceWith({ top: 1200, behavior: "auto" });
    });

    it("a handle retained past unmount is a no-op, not a crash", () => {
      const ref = createRef<ChatMessageListHandle>();
      const { unmount } = render(
        <ChatMessageList
          ref={ref}
          entries={twoEntries}
          userInitials="LM"
          labels={{ aiDisclosure }}
        />
      );
      const handle = ref.current;

      unmount();

      expect(() => handle?.scrollToBottom()).not.toThrow();
      expect(handle?.isPinnedToBottom()).toBe(false);
    });
  });

  describe("the scroll region semantics", () => {
    it('carries role="log", aria-live="off" and the resolved transcript label as its accessible name', () => {
      render(
        <ChatMessageList
          entries={twoEntries}
          userInitials="LM"
          labels={{ aiDisclosure, transcript: "Transcripción" }}
        />
      );

      const region = screen.getByRole("log");

      expect(region).toHaveAttribute("aria-live", "off");
      expect(region).toHaveAccessibleName("Transcripción");
    });

    it('a query for [aria-live="polite"] inside the region matches only when busy is true', () => {
      const { rerender } = render(
        <ChatMessageList entries={twoEntries} userInitials="LM" labels={{ aiDisclosure }} />
      );

      expect(regionOf().querySelectorAll('[aria-live="polite"]')).toHaveLength(0);

      rerender(
        <ChatMessageList entries={twoEntries} userInitials="LM" busy labels={{ aiDisclosure }} />
      );
      expect(regionOf().querySelectorAll('[aria-live="polite"]')).toHaveLength(1);
    });

    it("the scroll region is relatively positioned so its sr-only descendants stay clipped inside it", () => {
      render(<ChatMessageList entries={twoEntries} userInitials="LM" labels={{ aiDisclosure }} />);
      expect(screen.getByRole("log").className).toContain("relative");
    });
  });

  describe("the source files (grep acceptance criteria)", () => {
    const source = readFileSync(
      resolve(process.cwd(), "src/components/ChatMessageList.tsx"),
      "utf8"
    );

    it("imports no @clerk, swr, next-intl, next/, @/ or lucide-react and every relative import ends in .js", () => {
      expect(source).not.toMatch(/@clerk|swr|next-intl|next\/|@\/|lucide-react/);
      const relativeImports = [...source.matchAll(/from\s+"(\.[^"]+)"/g)].map(([, spec]) => spec);

      expect(relativeImports.length).toBeGreaterThan(0);

      for (const spec of relativeImports) {
        expect(spec).toMatch(/\.js$/);
      }
    });

    it("calls no console, localStorage, sessionStorage, fetch, sendBeacon or scrollIntoView", () => {
      expect(source).not.toMatch(
        /console\.|localStorage|sessionStorage|fetch|sendBeacon|scrollIntoView/
      );
    });

    it("names renderEntryFooter three times - declaration, destructure, ChatMessage footer - and stores it nowhere", () => {
      expect(source.match(/renderEntryFooter/g)).toHaveLength(3);
      expect(source).toContain("footer={renderEntryFooter?.(entry)}");
      expect(source).not.toMatch(/JSON\.stringify|useState|renderEntryFooterRef/);
    });
  });

  describe("tool entries", () => {
    it("renders [user, tool, assistant] as one message, one activity, one message in order", () => {
      const { container } = render(
        <ChatMessageList
          entries={[
            userEntry("u1", "Ver pedido 4711"),
            toolEntry("t1"),
            assistantEntry("a1", "Booking 4711 er fundet"),
          ]}
          userInitials="LM"
          labels={{ aiDisclosure }}
        />
      );

      const column = container.querySelector(".max-w-3xl");
      const children = Array.from(column?.children ?? []);

      expect(children.map((child) => child.tagName)).toEqual(["ARTICLE", "DIV", "ARTICLE"]);
      expect(children[0]).toHaveTextContent("Ver pedido 4711");
      expect(children[1]).toHaveTextContent("Looked something up");
      expect(children[2]).toHaveTextContent("Booking 4711 er fundet");
    });

    it("busy true makes a trailing tool entry pending and busy false makes it done", () => {
      const entries = [userEntry("u1", "Ver pedido 4711"), toolEntry("t1")];
      const { rerender } = render(
        <ChatMessageList entries={entries} userInitials="LM" busy labels={{ aiDisclosure }} />
      );

      expect(screen.getByText("Looking something up")).toBeInTheDocument();

      rerender(<ChatMessageList entries={entries} userInitials="LM" labels={{ aiDisclosure }} />);
      expect(screen.getByText("Looked something up")).toBeInTheDocument();
      expect(screen.queryByText("Looking something up")).not.toBeInTheDocument();
    });

    it("a non-trailing tool entry stays done even while busy", () => {
      render(
        <ChatMessageList
          entries={[toolEntry("t1"), assistantEntry("a1", "Booking 4711 er fundet")]}
          userInitials="LM"
          busy
          labels={{ aiDisclosure }}
        />
      );

      expect(screen.getByText("Looked something up")).toBeInTheDocument();
      expect(screen.queryByText("Looking something up")).not.toBeInTheDocument();
    });

    it("a list holding a single tool entry still renders the aiDisclosure band", () => {
      render(
        <ChatMessageList entries={[toolEntry("t1")]} userInitials="LM" labels={{ aiDisclosure }} />
      );

      expect(screen.getByText(aiDisclosure)).toBeInTheDocument();
    });

    it("forwards describeTool, showToolName, showToolInput and toolIcon to the activity", () => {
      const { container } = render(
        <ChatMessageList
          entries={[toolEntry("t1")]}
          userInitials="LM"
          labels={{ aiDisclosure }}
          describeTool={() => "Consultando tu pedido"}
          showToolName
          showToolInput
          toolIcon={<span data-testid="tool-icon">4711</span>}
        />
      );

      expect(screen.getByText("Consultando tu pedido")).toBeInTheDocument();
      expect(screen.getByText("get_weather")).toBeInTheDocument();
      expect(container.querySelector("pre")?.textContent).toContain('"location": "Berlin"');
      expect(screen.getByTestId("tool-icon")).toBeInTheDocument();
    });

    it("forwards toolInputUnavailable, so a BigInt tool input renders the override instead of throwing", () => {
      const { container } = render(
        <ChatMessageList
          entries={[{ ...toolEntry("t1"), toolInput: { n: 1n } }]}
          userInitials="LM"
          labels={{ aiDisclosure, toolInputUnavailable: "Argumenterne kan ikke vises" }}
          showToolInput
        />
      );

      expect(container.querySelector("pre")?.textContent).toBe("Argumenterne kan ikke vises");
    });

    it("hands describeTool the same pending flag it derives for its own labels", () => {
      const entries = [userEntry("u1", "Ver pedido 4711"), toolEntry("t1"), toolEntry("t2")];
      const describeTool = (entry: ToolChatEntry, pending: boolean) =>
        pending ? "Looking up the weather" : "Looked up the weather";
      const { container, rerender } = render(
        <ChatMessageList
          entries={entries}
          userInitials="LM"
          busy
          labels={{ aiDisclosure }}
          describeTool={describeTool}
        />
      );

      const column = container.querySelector(".max-w-3xl");
      const children = Array.from(column?.children ?? []);

      expect(children[1]).toHaveTextContent("Looked up the weather");
      expect(children[2]).toHaveTextContent("Looking up the weather");

      rerender(
        <ChatMessageList
          entries={entries}
          userInitials="LM"
          labels={{ aiDisclosure }}
          describeTool={describeTool}
        />
      );
      expect(screen.getAllByText("Looked up the weather")).toHaveLength(2);
      expect(screen.queryByText("Looking up the weather")).not.toBeInTheDocument();
    });

    it("forwards the resolved activity labels so a Danish catalogue reaches the activity", () => {
      render(
        <ChatMessageList
          entries={[toolEntry("t1")]}
          userInitials="LM"
          busy
          labels={{ aiDisclosure, activity: "Consultando" }}
        />
      );

      expect(screen.getByText("Consultando")).toBeInTheDocument();
    });
  });

  describe("card entries", () => {
    it("renders a question, a tool row and two cards, each drawing its describeCard body, in transcript order", () => {
      const { container } = render(
        <ChatMessageList
          entries={[
            userEntry("u1", "Hvornår leveres OLT-2026-0001?"),
            toolEntry("t1"),
            cardEntry("c1", "SHP-2026-000123"),
            cardEntry("c2", "SHP-2026-000124"),
          ]}
          userInitials="LM"
          describeCard={describeDelivery}
          labels={{ aiDisclosure }}
        />
      );

      const column = container.querySelector(".max-w-3xl");

      expect(Array.from(column?.children ?? []).map((child) => child.textContent)).toEqual([
        expect.stringContaining("Hvornår leveres OLT-2026-0001?"),
        "Looked something up",
        expect.stringContaining("SHP-2026-000123 er leveret"),
        expect.stringContaining("SHP-2026-000124 er leveret"),
      ]);
    });

    it("rates card c2 alone through onFeedback with its own id", () => {
      const ratings: [string, string][] = [];

      render(
        <ChatMessageList
          entries={[cardEntry("c1", "SHP-2026-000123"), cardEntry("c2", "SHP-2026-000124")]}
          userInitials="LM"
          describeCard={describeDelivery}
          labels={{ aiDisclosure }}
          onFeedback={(entryId, type) => ratings.push([entryId, type])}
        />
      );

      const second = screen.getAllByRole("article", { name: "Card" })[1];

      fireEvent.click(within(second).getByRole("button", { name: "Bad response" }));

      expect(ratings).toEqual([["c2", "down"]]);
    });

    it("names each card and its fallback from the list's labels and shows no thumbs with showFeedback false", () => {
      render(
        <ChatMessageList
          entries={[cardEntry("c1", "SHP-2026-000123")]}
          userInitials="LM"
          showFeedback={false}
          labels={{ aiDisclosure, card: "Leveringskort", cardUnavailable: "Kortet kan ikke vises" }}
        />
      );

      expect({
        card: screen.getByRole("article", { name: "Leveringskort" }).textContent,
        buttons: screen.queryAllByRole("button"),
      }).toEqual({ card: "Kortet kan ikke vises", buttons: [] });
    });
  });

  describe("thinking entries", () => {
    const conversation = [
      userEntry("u1", "Ver pedido 4711"),
      thinkingEntry("th1"),
      assistantEntry("a1", "Booking 4711 er fundet"),
    ];

    it("showThinking absent renders no details and none of the thinking content", () => {
      const { container } = render(
        <ChatMessageList entries={conversation} userInitials="LM" labels={{ aiDisclosure }} />
      );

      expect(container.querySelector("details")).toBeNull();
      expect(container.textContent).not.toContain(thinkingEntry("th1").content);
      expect(container.textContent).not.toContain("Reasoning");
    });

    it("showThinking absent leaves the user and assistant entries untouched", () => {
      const { container } = render(
        <ChatMessageList entries={conversation} userInitials="LM" labels={{ aiDisclosure }} />
      );

      const children = transcriptChildren(container);

      expect(children.map((child) => child.tagName)).toEqual(["ARTICLE", "ARTICLE"]);
      expect(children[0]).toHaveTextContent("Ver pedido 4711");
      expect(children[1]).toHaveTextContent("Booking 4711 er fundet");
    });

    it("showThinking true renders one collapsed trace between the two messages", () => {
      const { container } = render(
        <ChatMessageList
          entries={conversation}
          userInitials="LM"
          showThinking
          labels={{ aiDisclosure }}
        />
      );

      const children = transcriptChildren(container);

      expect(children.map((child) => child.tagName)).toEqual(["ARTICLE", "DETAILS", "ARTICLE"]);
      expect(container.querySelectorAll("details")).toHaveLength(1);
      expect(children[1].querySelector("summary")?.textContent).toBe("Reasoning");
      expect((children[1] as HTMLDetailsElement).open).toBe(false);
    });

    it("a list holding a single thinking entry with showThinking still renders the aiDisclosure band", () => {
      render(
        <ChatMessageList
          entries={[thinkingEntry("th1")]}
          userInitials="LM"
          showThinking
          labels={{ aiDisclosure }}
        />
      );

      expect(screen.getByText(aiDisclosure)).toBeInTheDocument();
    });

    it("forwards reducedMotion, stripping the streaming dots' animation class", () => {
      const { container } = render(
        <ChatMessageList
          entries={[thinkingEntry("th1", true)]}
          userInitials="LM"
          showThinking
          reducedMotion
          labels={{ aiDisclosure }}
        />
      );

      expect(container.querySelectorAll(`summary ${ACCENT_DOT_SELECTOR}`)).toHaveLength(3);
      expect(container.querySelectorAll(".bowman-fade-dot")).toHaveLength(0);
    });

    it("forwards the resolved thinkingTrace label so a Danish catalogue reaches the trace", () => {
      const { container } = render(
        <ChatMessageList
          entries={[thinkingEntry("th1")]}
          userInitials="LM"
          showThinking
          labels={{ aiDisclosure, thinkingTrace: "Razonamiento" }}
        />
      );

      expect(container.querySelector("summary")?.textContent).toBe("Razonamiento");
    });
  });

  // WebKit can fire the list's own scroll event late, folded into the reader's next one (issue 446).
  // Here scrollTo moves the region as a browser would, clamped to the bottom, and fires no event.
  describe("auto-scroll when the list's own scroll fires no event before the reader's", () => {
    const installMovingScrollTo = () => {
      installScrollTo();
      scrollToMock.mockImplementation(function (this: HTMLElement, { top = 0 }: ScrollToOptions) {
        this.scrollTop = Math.min(top, this.scrollHeight - this.clientHeight);
      });
      installMountGeometry();
    };

    it("after mount's own scroll to 800, a reader's first scroll event at 100 unpins and the next append scrolls zero times", () => {
      installMovingScrollTo();
      const { rerender } = render(
        <ChatMessageList entries={twoEntries} userInitials="LM" labels={{ aiDisclosure }} />
      );

      expect(regionOf().scrollTop).toBe(800);
      scrollRegionTo(100);
      appendThirdEntry(rerender);

      expect(scrollToMock).toHaveBeenCalledTimes(0);
    });

    it("after a delta's own scroll to 1000, a reader's scroll event at 900 unpins and the next delta scrolls zero times", () => {
      installMovingScrollTo();
      const { rerender } = render(
        <ChatMessageList entries={twoEntries} userInitials="LM" labels={{ aiDisclosure }} />
      );

      scrollRegionTo(800);
      stubGeometry(regionOf(), { scrollHeight: 1400 });
      growLastEntry(rerender);
      expect(regionOf().scrollTop).toBe(1000);

      scrollRegionTo(900);
      scrollToMock.mockClear();
      rerender(
        <ChatMessageList
          entries={[
            twoEntries[0],
            assistantEntry("a1", "Pedido 4711 encontrado, confirmado y enviado"),
          ]}
          userInitials="LM"
          labels={{ aiDisclosure }}
        />
      );

      expect(scrollToMock).toHaveBeenCalledTimes(0);
    });

    it("after scrollToBottom's own scroll to 800, a reader's scroll event at 300 unpins and the next append scrolls zero times", () => {
      installMovingScrollTo();
      const ref = createRef<ChatMessageListHandle>();
      const { rerender } = render(
        <ChatMessageList
          ref={ref}
          entries={twoEntries}
          userInitials="LM"
          labels={{ aiDisclosure }}
          reducedMotion
        />
      );

      scrollRegionTo(800);
      scrollRegionTo(100);
      act(() => ref.current?.scrollToBottom());
      expect(regionOf().scrollTop).toBe(800);

      scrollRegionTo(300);
      scrollToMock.mockClear();
      rerender(
        <ChatMessageList
          ref={ref}
          entries={threeEntries}
          userInitials="LM"
          labels={{ aiDisclosure }}
          reducedMotion
        />
      );

      expect(scrollToMock).toHaveBeenCalledTimes(0);
    });

    // An update can land before the reader's scroll event; WebKit's has run 365ms late (issue 449).
    describe("the reader's position read before each update, with no scroll event yet", () => {
      const renderMounted = () => {
        installMovingScrollTo();

        return render(
          <ChatMessageList entries={twoEntries} userInitials="LM" labels={{ aiDisclosure }} />
        ).rerender;
      };

      const renderDelta = (rerender: ReturnType<typeof render>["rerender"], content: string) => {
        scrollToMock.mockClear();
        rerender(
          <ChatMessageList
            entries={[twoEntries[0], assistantEntry("a1", content)]}
            userInitials="LM"
            labels={{ aiDisclosure }}
          />
        );
      };

      it("a reader moved to 100 is followed by neither the next delta nor the one after", () => {
        const rerender = renderMounted();

        regionOf().scrollTop = 100;
        renderDelta(rerender, "Pedido 4711 encontrado");
        expect(scrollToMock).toHaveBeenCalledTimes(0);

        renderDelta(rerender, "Pedido 4711 encontrado y confirmado");
        expect(scrollToMock).toHaveBeenCalledTimes(0);
        expect(regionOf().scrollTop).toBe(100);
      });

      it("a reader moved to 100 is not followed by the next append", () => {
        const rerender = renderMounted();

        regionOf().scrollTop = 100;
        appendThirdEntry(rerender);

        expect(scrollToMock).toHaveBeenCalledTimes(0);
      });

      it("a region a shrink left clamped at 700 of 1100 keeps following", () => {
        const rerender = renderMounted();

        stubGeometry(regionOf(), { scrollHeight: 1100 });
        regionOf().scrollTop = 700;
        renderDelta(rerender, "Pedido 4711 encontrado");

        expect(scrollToMock).toHaveBeenCalledExactlyOnceWith({ top: 1100, behavior: "auto" });
      });

      it("at 32px above the bottom the next delta still follows; at 33px it does not", () => {
        const rerender = renderMounted();

        regionOf().scrollTop = 768;
        renderDelta(rerender, "Pedido 4711 encontrado");
        expect(scrollToMock).toHaveBeenCalledExactlyOnceWith({ top: 1200, behavior: "auto" });

        regionOf().scrollTop = 767;
        renderDelta(rerender, "Pedido 4711 encontrado y confirmado");
        expect(scrollToMock).toHaveBeenCalledTimes(0);
      });

      it("a reader moved to 100 and back to 800 is followed by the next delta again", () => {
        const rerender = renderMounted();

        regionOf().scrollTop = 100;
        renderDelta(rerender, "Pedido 4711 encontrado");
        expect(scrollToMock).toHaveBeenCalledTimes(0);

        regionOf().scrollTop = 800;
        renderDelta(rerender, "Pedido 4711 encontrado y confirmado");
        expect(scrollToMock).toHaveBeenCalledExactlyOnceWith({ top: 1200, behavior: "auto" });
      });
    });
  });
});
