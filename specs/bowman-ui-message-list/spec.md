# bowman-ui message list

| Field  | Value                                        |
| ------ | -------------------------------------------- |
| Issue  | issue 78 (`078-bowman-ui-chat-message-list`) |
| Status | In Progress                                  |

`ChatMessageList` is the container that holds a conversation: the transcript
column, the pinned auto-scroll, the empty state, and the EU AI Act
disclosure band, shipped as `src/components/ChatMessageList.tsx`
(`ChatMessageList`, `ChatMessageListProps`, `ChatMessageListHandle`,
`ChatMessageListLabels`, `defaultChatMessageListLabels`) and exported from
`src/index.ts`. It ships the transcript once, as a component, instead of
every consumer screen re-writing it inline and diverging.

## The public surface

`ChatMessageListProps` is the thirteen fields the issue names: `entries`,
`userInitials`, `labels`, `assistantAvatar`, `busy` (default `false`),
`greeting`, `prompts`, `showFeedback`, `arrowKeyFeedback`, `markdown`,
`reducedMotion`, `onCopy`, `onFeedback` - with `showFeedback`,
`arrowKeyFeedback`, `markdown`, `onCopy`, `onFeedback` and `assistantAvatar`
forwarded to every `ChatMessage` unchanged, so their defaults stay
`ChatMessage`'s own
([validated by userInitials, showFeedback and arrowKeyFeedback pass through unchanged @3c43f771](../../tests/ChatMessageList.test.tsx#L310),
[markdown@70f86253](../../tests/ChatMessageList.test.tsx#L338),
[avatar@7ecc1b3d](../../tests/ChatMessageList.test.tsx#L357)). Entries render in
order, keyed by `entry.id` - a reorder moves the same DOM nodes - and a
copy on the second message reports that entry's id through `onCopy`
([validated by two entries render two ChatMessages in entries order and copy on the second reports that entry's id @83ed1f4c](../../tests/ChatMessageList.test.tsx#L283),
[keys@c62d4122](../../tests/ChatMessageList.test.tsx#L372)). Twenty-one fields in
total: `specs/bowman-ui-tool-activity/spec.md` adds the four tool-entry
props `describeTool`, `showToolName`, `showToolInput` and `toolIcon`,
forwarded to every `ToolActivity` the same way,
`specs/bowman-ui-message-list-entry-footer/spec.md` adds
`renderEntryFooter`, forwarded to every `ChatMessage` as its `footer`,
`specs/bowman-ui-entry-attribution/spec.md` adds `attribution`, the
persona-id lookup table that overrides `assistantAvatar` and supplies
`assistantName` per entry, and `specs/bowman-ui-thinking-trace/spec.md`
adds `showThinking`, the flag that gates whether a thinking entry mounts a
`ThinkingTrace` at all, and `specs/bowman-ui-chat-card/spec.md` adds
`describeCard`, which draws each card entry's body inside the `ChatCard` the
list frames it with.

`ChatMessageListLabels` extends `ChatMessageLabels`, `ThinkingIndicatorLabels`
and, since `specs/bowman-ui-tool-activity/spec.md`, `ToolActivityLabels`,
and since `specs/bowman-ui-chat-card/spec.md`, `ChatCardLabels` -
the flat composite of docs/design-notes.md § Labels decision 3 - plus `aiDisclosure`
(required, no default) and `transcript` (the scroll region's accessible
name, default `"Conversation"`). `ChatMessageLabels` and
`ThinkingIndicatorLabels` both declare `thinking: string`; the keys collide
legally because they name the same concept with the same type, which is
exactly decision 3's "unique by concept" rule - a future function-form
`thinking` on either side breaks the `extends` and must rename by concept.
`ToolActivityLabels`'s four keys (`activity`, `activityDone`, `details`,
`toolInputUnavailable`) and `ThinkingTraceLabels`'s `thinkingTrace`
(`specs/bowman-ui-thinking-trace/spec.md`) add no further collision, and
`assistantMessageFrom` (`specs/bowman-ui-entry-attribution/spec.md`) rides
in through `ChatMessageLabels`. `ChatCardLabels`
(`specs/bowman-ui-chat-card/spec.md`) adds `card` and `cardUnavailable`, its
three feedback keys colliding by design with `ChatMessageLabels`'. The union
is therefore twenty-one keys, twenty in `defaultChatMessageListLabels`
([validated by defaultChatMessageListLabels is frozen, carries no aiDisclosure, and unions the inherited defaults with transcript @c9a22484](../../tests/ChatMessageList.test.tsx#L245)).

Because `aiDisclosure` has no default, `ChatMessageList` is the package's
first component whose `labels` prop is itself **required**:
`labels: Partial<ChatMessageListLabels> & Required<Pick<ChatMessageListLabels, "aiDisclosure">>`.
docs/design-notes.md § Labels records the exception. Omitting `aiDisclosure` is a
compile error, pinned from outside by an `@ts-expect-error` fixture, and the
defaults object cannot satisfy `Readonly<Required<ChatMessageListLabels>>`
([validated by @83a1bc29](../../tests/types/chat-message-list-type-assertions.tsx#L90),
[no-default@c3241974](../../tests/types/chat-message-list-type-assertions.tsx#L53),
compiled by
[chat-message-list-dist@4628ba7b](../../tests/chat-message-list-dist.test.ts#L101)).
Passing only `aiDisclosure` resolves every other label to its English
default ([validated by labels with only aiDisclosure resolves every other label to its default @de1b8ea0](../../tests/ChatMessageList.test.tsx#L238)).

## The decisions

1. **The AI disclosure is a band above the scroll region, unremovable.**
   The EU AI Act obliges telling users they are talking to an AI, and the
   obligation applies regardless of server location because the agent
   serves EU users. The component ships no default sentence, so no
   unreviewed English placeholder can stand in - the required label is the
   enforcement. The band renders outside the scroll region (it cannot
   scroll away) and above it (visible before the customer types), in both
   states, and no prop in `ChatMessageListProps` removes it - pinned by a
   render with every optional prop `false` or `undefined`. The type
   enforces presence, not substance: an empty string renders an empty
   band, and per docs/design-notes.md § Labels decision 5 the package adds
   no runtime guard - a consumer that supplies `""` owns that compliance
   failure. The band is at least `min-h-14` tall with its text centred, the
   height of `AppSidebar`'s brand row beside it, so the two bottom borders
   run as one line across the page whenever the sentence fits in two lines
   of `text-xs` ([validated by renders the resolved aiDisclosure outside the role=log region in both states @fe17d405](../../tests/ChatMessageList.test.tsx#L198),
   [validated by stays rendered with every optional prop set to false or undefined @200ef275](../../tests/ChatMessageList.test.tsx#L215),
   [validated by is at least as tall as AppSidebar's h-14 brand row, its text centred, so their bottom borders meet across the page @32985d50](../../tests/ChatMessageList.test.tsx#L258)).
2. **Auto-scroll follows the bottom only while the reader is pinned.**
   Pinning is tracked on the region's `scroll` event as
   `scrollHeight - scrollTop - clientHeight <= 32`; scrolling away opts out
   until a scroll event returns the reader to the bottom, and the 32px
   threshold is pinned at both sides of the boundary. Only an upward move
   opts out: this component's own scrolls, smooth or instant, only move the
   region down, and a streamed delta can outgrow an instant scroll before
   its scroll event lands, so a scroll event that moved down or not at all
   never unpins, however far from the bottom it finds the region (issue
   390). The component records where each of its own scrolls leaves the
   region instead of learning it from that scroll's event, which WebKit can
   fire late, folded into the reader's next scroll, so a reader's first
   scroll up after the component's own scroll on mount, on a delta or from
   `scrollToBottom()` still counts as an upward move and opts out (issue
   446). The same rule also runs on the region's position right before React
   applies each update, so a reader's scroll counts even when an append or a
   delta lands before its scroll event: an upward move to more than 32px
   above the bottom unpins, a region within 32px of it stays pinned, a
   region a shrink left clamped at the bottom included, and a move back to
   the bottom re-pins (issue 449). Mount always scrolls to the latest message
   unconditionally, instant, before any scroll event. The browser suite
   proves both halves against real layout rather than stubbed geometry
   (issue 151): a reader who scrolls the demo transcript to the top
   mid-stream is still at the top when the reply commits, and a reader left
   at the bottom is within a pixel of it
   ([validated by mount with three entries scrolls the region to the bottom without a prior scroll event @0785120e](../../tests/ChatMessageList.test.tsx#L749),
   [validated by unpinned after scrolling up from the bottom to scrollTop 100, appending an entry calls scrollTo zero times @e51df7af](../../tests/ChatMessageList.test.tsx#L694),
   [validated by a scroll event back to the bottom re-pins and the next append scrolls smooth again @7d1086b1](../../tests/ChatMessageList.test.tsx#L704),
   [append while pinned @a7d84626](../../tests/ChatMessageList.test.tsx#L679),
   [validated by a scroll event at 32px from the bottom stays pinned; one at 33px unpins @1196b2cb](../../tests/ChatMessageList.test.tsx#L787),
   [validated by downward scroll events fired by an in-flight smooth scroll do not unpin; an upward one does @0dc9c3ec](../../tests/ChatMessageList.test.tsx#L803),
   [validated by a downward scroll event landing 55px short of the bottom, after a delta outgrew the list's own scroll, stays pinned and the next delta follows @8e5e6f82](../../tests/ChatMessageList.test.tsx#L829),
   [validated by after mount's own scroll to 800, a reader's first scroll event at 100 unpins and the next append scrolls zero times @6f6aee3e](../../tests/ChatMessageList.test.tsx#L1300),
   [validated by after a delta's own scroll to 1000, a reader's scroll event at 900 unpins and the next delta scrolls zero times @4abb82f0](../../tests/ChatMessageList.test.tsx#L1313),
   [validated by after scrollToBottom's own scroll to 800, a reader's scroll event at 300 unpins and the next append scrolls zero times @3f8d14a1](../../tests/ChatMessageList.test.tsx#L1340),
   [validated by a reader moved to 100 is followed by neither the next delta nor the one after @6210501b](../../tests/ChatMessageList.test.tsx#L1394),
   [validated by a reader moved to 100 is not followed by the next append @df8bb74d](../../tests/ChatMessageList.test.tsx#L1406),
   [validated by a region a shrink left clamped at 700 of 1100 keeps following @b1c0939a](../../tests/ChatMessageList.test.tsx#L1415),
   [validated by at 32px above the bottom the next delta still follows; at 33px it does not @026fd699](../../tests/ChatMessageList.test.tsx#L1425),
   [validated by a reader moved to 100 and back to 800 is followed by the next delta again @ef46ca08](../../tests/ChatMessageList.test.tsx#L1437),
   [browser@2b223ccc](../../examples/chat-demo/tests/chat-demo.spec.ts#L490),
   [validated by a reader left at the bottom is still at the bottom when the reply commits @f7491e0c](../../examples/chat-demo/tests/chat-demo.spec.ts#L527)).
3. **Smooth on append, instant on delta, always instant under reduced
   motion.** `behavior: "smooth"` when `entries.length` grew, `"auto"` when
   only content changed, and `useReducedMotion(reducedMotion)` (021's hook)
   forces `"auto"` always. A delta must arrive as a **new `entries`
   array**: the scroll effect keys on the prop's identity, so a reducer
   that mutates in place never scrolls - the shape every React state update
   produces anyway - and the inverse holds too: a parent that rebuilds the
   array on every render issues a visually-silent instant scroll per render
   while pinned. `busy` turning on while pinned also scrolls (instant), so
   the ThinkingIndicator cannot appear below the fold
   ([validated by busy turning on while pinned scrolls with behavior auto so the indicator stays visible @d43dcddf](../../tests/ChatMessageList.test.tsx#L760),
   [validated by growing the last entry's content without changing entries.length scrolls with behavior auto @6d02cdc8](../../tests/ChatMessageList.test.tsx#L715),
   [validated by reducedMotion true makes every call behavior auto, including the append case @e10a9016](../../tests/ChatMessageList.test.tsx#L723)).
4. **`scrollTo` with a `scrollTop` fallback, never `scrollIntoView`.**
   `scrollIntoView` walks to the nearest scrollable ancestor outside this
   package's control. The fallback (`node.scrollTop = node.scrollHeight`
   when `scrollTo` is not a function) exists because jsdom performs no
   layout and implements neither method - which is also why the test
   geometry (`scrollHeight`, `clientHeight`) and the `scrollTo` spy are
   stubs installed by the tests
   ([validated by with no scrollTo function on the region, the same append sets scrollTop to scrollHeight @e5d12331](../../tests/ChatMessageList.test.tsx#L771)).
5. **The handle is the consumer's escape hatch.**
   `scrollToBottom()` scrolls even while unpinned and re-pins, so the next
   change follows again - the primitive for a consumer's own "jump to
   latest" control - and respects reduced motion. `isPinnedToBottom()`
   measures the live geometry rather than replaying the last scroll
   event - which means it reports the truth at call time and can disagree
   with the event-tracked gate until the next scroll event (a resize or
   zoom moves geometry without firing one); the predicate describes the
   region, not the component's next scheduling decision. A handle retained
   past unmount is a no-op, not a crash
   ([validated by a handle retained past unmount is a no-op, not a crash @8cc2ac07](../../tests/ChatMessageList.test.tsx#L917),
   [validated by scrollToBottom scrolls while unpinned and re-pins, so the next append follows again @eac10b94](../../tests/ChatMessageList.test.tsx#L862),
   [validated by scrollToBottom under reducedMotion scrolls with behavior auto @70e5b6ac](../../tests/ChatMessageList.test.tsx#L896),
   [validated by isPinnedToBottom is true at the bottom and false after a scroll event leaving 800px below @6b32d68d](../../tests/ChatMessageList.test.tsx#L840)).
6. **The transcript is `role="log"` with `aria-live="off"`.** The role's
   implicit `aria-live="polite"` would have a screen reader announce every
   streamed token; the resolved `transcript` label is the region's
   accessible name. `ThinkingIndicator`'s own `role="status"` subtree is
   the one announcement worth making, and it now carries an **explicit**
   `aria-live="polite"` (a one-attribute amendment to
   `src/components/ThinkingIndicator.tsx`, the ARIA-canonical spelling of
   the role's implicit value) so the override is queryable as an attribute:
   `[aria-live="polite"]` inside the region matches exactly when `busy` is
   true. Nothing announces that a streamed answer has finished; that needs
   a real assistive-technology check and is tracked as a Phase 3 task, not
   here ([validated by carries role="log", aria-live="off" and the resolved transcript label as its accessible name @2e831248](../../tests/ChatMessageList.test.tsx#L937),
   [L946@f35e4765](../../tests/ChatMessageList.test.tsx#L946),
   [pinned in its own suite @72c8e7c6](../../tests/ThinkingIndicator.test.tsx#L145)).
7. **The scroll region always renders; the empty state replaces the
   transcript column inside it.** With `entries.length === 0 && !busy` the
   centred `greeting` and `prompts` slots render in place of the message
   column and no `ChatMessage` mounts; with entries, the slots never
   render. An empty transcript with `busy` shows the indicator, not the
   slots. The library computes neither slot: a greeting typically reads the
   clock and the signed-in identity during render, and a prompt catalogue
   is product-specific - both belong to the consumer
   ([validated by @9eb448da](../../tests/ChatMessageList.test.tsx#L165),
   [validated by one entry renders the transcript and neither slot @d6904c4c](../../tests/ChatMessageList.test.tsx#L173),
   [L181@f91b0ab3](../../tests/ChatMessageList.test.tsx#L181)).
8. **`busy` renders exactly one `ThinkingIndicator`, after the last
   entry**, forwarding `assistantAvatar` and the `thinking`/`thinkingRegion`
   slices; `busy` false renders none. When to set `busy` is data-layer
   state the consumer computes
   ([validated by busy renders exactly one ThinkingIndicator after the last entry @23c0538f](../../tests/ChatMessageList.test.tsx#L510),
   [validated by busy false renders no ThinkingIndicator @9b22954f](../../tests/ChatMessageList.test.tsx#L526),
   [validated by forwards the thinking and thinkingRegion labels to the indicator @08ce1148](../../tests/ChatMessageList.test.tsx#L532)).
9. **The container does not own the composer.** A `composer` slot was
   considered and rejected: it would make this a two-deliverable
   `ChatPanel` and hand the library a layout decision the consumer can make
   with two elements. `ChatComposer` (027) stays a sibling.

## Layout

The root is `flex min-h-0 flex-1 flex-col` and the region
`overflow-y-auto` with a `max-w-3xl` column at `gap-6` rhythm. Without
`min-h-0` a flex child never shrinks and the region never scrolls, so the
parent must be a bounded flex column - recorded as docs/design-notes.md's
`## Layout` section, the note every consumer reads before mounting the
list.

The region also carries `relative`, so it is the containing block of its
absolutely positioned `bowman-sr-only` descendants and clips them: a
transcript longer than the region, whose links open in a new tab, scrolls
inside it and the page does not scroll
([validated by the scroll region is relatively positioned so its sr-only descendants stay clipped inside it @fd5d1c38](../../tests/ChatMessageList.test.tsx#L965),
[validated by a transcript whose links open in a new tab scrolls inside its region, and the page does not scroll @d3edb039](../../examples/chat-demo/tests/page-scroll.spec.ts#L68)).

## Mechanical invariants

- No `@clerk`, `swr`, `next-intl`, `next/`, `@/` or
  `lucide-react` import, and every relative import ends in `.js`
  ([validated by imports no @clerk, swr, next-intl, next/, @/ or lucide-react and every relative import ends in .js @60807840](../../tests/ChatMessageList.test.tsx#L977)).
- **GDPR.** The rendered entries are customer questions carrying booking
  identifiers and names. The component references no `console.`,
  `localStorage`, `sessionStorage`, `fetch`, `sendBeacon` - nor
  `scrollIntoView`; the suite-wide console and network traps in
  `tests/setup.ts` hold every test of this component to zero calls
  ([validated by calls no console, localStorage, sessionStorage, fetch, sendBeacon or scrollIntoView @9c451bd2](../../tests/ChatMessageList.test.tsx#L988)).
- `dist/components/ChatMessageList.js` opens with `"use client";` as its
  first statement per 018 decision 1, and ships with its `.d.ts` in the
  pack ([validated by dist/components/ChatMessageList.js opens with "use client"; as its first statement @8651c267](../../tests/chat-message-list-dist.test.ts#L93),
  [pack@e83ec8a6](../../tests/chat-message-list-dist.test.ts#L97)).
- `ChatMessageList` sits in the `labelsProp` partition bucket with a
  sentinel harness that renders a user entry, a thinking entry with
  `showThinking` on, a linked assistant entry and the busy indicator, then
  clicks copy and thumbs-up so the interaction-only labels reach the
  checked DOM. Its key-coverage check is the package's one asymmetric
  sentinel test - defaults keys **plus** `aiDisclosure` - because the
  required label is deliberately absent from `defaultChatMessageListLabels`
  ([validated by ChatMessageList's sentinel labels cover every defaultChatMessageListLabels key plus the required aiDisclosure @1292edde](../../tests/labelled-exports.test.tsx#L705),
  [L430@c22eb3b6](../../tests/labelled-exports.test.tsx#L430)).

## Recorded decisions

- **Name.** `ChatMessageList`, not `MessageList`: the longer name states
  what the list holds and stays clear of the generic `MessageList` name a
  consumer app is likely to declare itself.
- **Labels forwarding.** The resolved twenty-one-key object is handed to
  `ChatMessage` and `ChatCard` whole - structurally a valid
  `Partial<ChatMessageLabels>` and `Partial<ChatCardLabels>`, whose extra keys
  (ten for `ChatMessage`) ride along harmlessly through each one's own
  `resolveLabels` merge, decision 3's flat-union forwarding without an
  eleven-key copy - while `ThinkingIndicator`, `ThinkingTrace` and
  `ToolActivity` each receive their own keys explicitly.
- **Not in scope**, per the issue: a jump-to-latest button, an
  unread-count badge, scroll-position restore, a per-entry `footer` slot
  (reopened by 133's `renderEntryFooter`,
  `specs/bowman-ui-message-list-entry-footer`), the load-error/retry block,
  virtualisation, and every Danish string - the
  greeting, the prompts and the `aiDisclosure` sentence belong to
  `support-agent`'s catalogue. Rendering `ToolChatEntry` is now in scope,
  shipped via `ToolActivity` (`specs/bowman-ui-tool-activity/spec.md`), as
  is per-entry persona chrome, shipped via `attribution`
  (`specs/bowman-ui-entry-attribution/spec.md`), as is rendering
  `ThinkingChatEntry` behind `showThinking`, shipped via `ThinkingTrace`
  (`specs/bowman-ui-thinking-trace/spec.md`).
