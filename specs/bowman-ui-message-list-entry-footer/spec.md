# bowman-ui message list entry footer

| Field  | Value                                                 |
| ------ | ----------------------------------------------------- |
| Issue  | issue 133 (`133-bowman-ui-message-list-entry-footer`) |
| Status | In Progress                                           |

`ChatMessage` (023) has a `footer?: ReactNode` slot; `ChatMessageList` (078)
renders `ChatMessage` internally and made it unreachable - a consumer holding
the list has no handle on an individual message. `renderEntryFooter` is the
one seam that reopens it: `ChatMessageListProps` gains a single optional
member, forwarded to each rendered `ChatMessage` as its existing `footer`.
No new wrapper element, no change to `src/components/ChatMessage.tsx`, and
no new export from `src/index.ts` - the type is reachable as
`ChatMessageListProps["renderEntryFooter"]`.

## The public surface

`renderEntryFooter?: (entry: UserChatEntry | AssistantChatEntry) => ReactNode`.
The callback receives the entry and nothing else: no index (entry ids are
already opaque and stable, and a second parameter is a non-breaking addition
later) and no `props` object (unlike `renderLink`/`renderNavLink`, a footer
is neither styled nor wired by the component). A returned node lands last in
that message's column, after the action row, carrying whatever identity the
consumer put on it
([validated by a node returned for the assistant entry only renders once, carries that entry's id, and is the column's last child after the action row @fff4fa01](../../tests/ChatMessageList.test.tsx#L395)). Because the
public surface gains no export, `tests/fixtures/public-api.json` is
unchanged.

## The decisions

1. **The parameter type is written out, never derived from `entries`.**
   `UserChatEntry | AssistantChatEntry` is spelled literally in the
   signature, so a later widening of `entries` (tool rows, thinking rows)
   widens the list without silently widening this callback's contract. A
   callback body reading `entry.toolName` is a compile error, pinned from
   outside the package by an `@ts-expect-error` fixture that resolves the
   type through `ChatMessageListProps["renderEntryFooter"]`
   ([validated by @82b499b4](../../tests/types/chat-message-list-type-assertions.tsx#L64)).
   The fixture is what enforces this: `npm run typecheck` skips the
   type-assertion fixtures, so only the dist test compiles it
   ([chat-message-list-dist@4628ba7b](../../tests/chat-message-list-dist.test.ts#L101)).
2. **The callback runs for every rendered entry, user rows included.**
   No role filter in the library - 023's rule that the caller decides what
   to pass. It is invoked once per rendered `ChatMessage` per render, in
   `entries` order, and the busy `ThinkingIndicator` is not an entry and
   gets no call.
   `ChatMessage` renders its `footer` under assistant messages only, so a
   node returned for a user entry is dropped rather than displaced - the
   consequence of forwarding into the existing slot instead of editing
   `ChatMessage` ([validated by a node returned for the user entry is dropped: ChatMessage's footer slot is assistant-only @f198ea9a](../../tests/ChatMessageList.test.tsx#L437),
   [validated by runs once per rendered ChatMessage per render, in entries order, with the user entry included @1ef239fd](../../tests/ChatMessageList.test.tsx#L419)).
3. **Omitting the prop and returning `undefined` are the same render.**
   The call site is `footer={renderEntryFooter?.(entry)}`, so a list whose
   callback returns `undefined` for every entry produces `container.innerHTML`
   byte-identical to the same list without the prop - no wrapper element, no
   empty node, nothing for a consumer's CSS to catch
   ([validated by returning undefined for every entry renders the same container.innerHTML as omitting the prop @282644b6](../../tests/ChatMessageList.test.tsx#L453)).
4. **Nothing in a footer is announced, and a growing footer does not
   re-scroll.** The node lands inside the transcript's `role="log"` /
   `aria-live="off"` region, so a screen reader reaches it only by walking
   there; auto-scroll keys on `entries`, not on layout, so a footer that
   expands after render can push its message above the fold. A consumer that
   wants either behaviour owns it - a live region of its own outside the
   list, and the already-exported
   `ChatMessageListHandle.scrollToBottom()`. Both are recorded in
   docs/design-notes.md § renderEntryFooter. No `ResizeObserver` and no auto
   re-scroll ship here.
5. **The labels contract is untouched.** `ChatMessageListLabels` gains no
   key and `defaultChatMessageListLabels` no entry: a footer is consumer
   markup, and every string in it is already the consumer's. The
   `labelledExports` sentinel render for `ChatMessageList` is unchanged.

## Compliance

- **EU AI Act.** No value of `renderEntryFooter` removes, covers or
  reorders the disclosure band: with a footer returned for every entry the
  band is still the root's first element and still outside the `role="log"`
  region, and
  078's render with every optional prop `false`/`undefined` now carries
  `renderEntryFooter={undefined}` and still resolves the disclosure text
  ([validated by stays rendered with every optional prop set to false or undefined @200ef275](../../tests/ChatMessageList.test.tsx#L215),
  [validated by a footer under every entry leaves the AI disclosure first in the root and outside the role=log region @0b041188](../../tests/ChatMessageList.test.tsx#L473)).
- **GDPR.** A footer may carry customer-derived content (a score computed
  from a booking, a debug block quoting a question). The list neither stores
  nor forwards it: the source names `renderEntryFooter` three times -
  declaration, destructure, `ChatMessage` call position - and writes it to
  no ref, no state and no serialised value, and a
  rerender without the prop leaves no footer behind. The
  suite-wide `console` and network traps in `tests/setup.ts` hold every one
  of these tests to zero calls
  ([validated by names renderEntryFooter three times - declaration, destructure, ChatMessage footer - and stores it nowhere @b4a02645](../../tests/ChatMessageList.test.tsx#L994),
  [validated by the returned node is not retained: a rerender without the prop leaves no footer @619e1a3c](../../tests/ChatMessageList.test.tsx#L489)).

## Not in scope

The consumption itself (075 renders its own component through this prop
in its own repo); footers under tool or thinking rows; a list-level
header or footer around the whole transcript (the consumer already owns that
position); an index or props argument, and any exported type alias for the
callback; a `ResizeObserver` or auto re-scroll on footer growth; any change
to `ChatMessage`, including making its `footer` slot a function.
