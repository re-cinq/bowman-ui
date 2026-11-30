import { AppSidebar, ChatMessageList, ConversationList } from "@re-cinq/bowman-ui";
import type { ConversationListItem } from "@re-cinq/bowman-ui";
import { demoUserInitials, type DemoEntry } from "./fixtures";
import { appSidebarLabels, chatMessageListLabels, conversationListLabels } from "./labels";

export type OverflowPart = "sidebar" | "transcript";

export const overflowConversationCount = 40;
export const overflowExchangeCount = 24;

// More rows than a desktop viewport shows, each carrying its row's hidden screen-reader title.
const longConversationList: ReadonlyArray<ConversationListItem> = Array.from(
  { length: overflowConversationCount },
  (_, index) => ({
    id: `overflow-conversation-${index + 1}`,
    title: `Delivery question ${index + 1}`,
    timestamp: "today",
  })
);

// Every answer links to a page that opens in a new tab, so every answer carries a hidden label.
const longTranscript: ReadonlyArray<DemoEntry> = Array.from(
  { length: overflowExchangeCount },
  (_, index): DemoEntry[] => [
    {
      id: `overflow-question-${index + 1}`,
      role: "user",
      content: `When does delivery ${index + 1} arrive?`,
    },
    {
      id: `overflow-answer-${index + 1}`,
      role: "assistant",
      content: `Delivery ${index + 1} is on its way. The [delivery terms](https://marginalia-books.invalid/delivery-terms) say when.`,
      isStreaming: false,
    },
  ]
).flat();

export function overflowPartOf(view: string | null): OverflowPart | null {
  if (view === "overflow-sidebar") {
    return "sidebar";
  }

  if (view === "overflow-transcript") {
    return "transcript";
  }

  return null;
}

// No AppShell and nothing positioned around the part, as in an app that lays the
// components out itself: a hidden label that escapes its scroll region is laid out
// against the page, and lengthens it.
export function OverflowScreen({ part }: { part: OverflowPart }) {
  if (part === "sidebar") {
    return (
      <div className="flex h-screen">
        <AppSidebar labels={appSidebarLabels}>
          <ConversationList items={longConversationList} labels={conversationListLabels} />
        </AppSidebar>
      </div>
    );
  }

  return (
    <div className="flex h-screen">
      <div className="flex min-w-0 flex-1 flex-col">
        <ChatMessageList
          entries={longTranscript}
          userInitials={demoUserInitials}
          labels={chatMessageListLabels}
        />
      </div>
    </div>
  );
}
