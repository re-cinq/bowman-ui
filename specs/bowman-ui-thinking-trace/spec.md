# bowman-ui thinking trace

| Field  | Value                                                        |
| ------ | ------------------------------------------------------------ |
| Issue  | issue 109 (`087-bowman-ui-thinking-trace`), part of issue 57 |
| Status | In Progress                                                  |

`ThinkingTrace` renders a `ThinkingChatEntry` - the model's own internal
reasoning - shipped as `src/components/ThinkingTrace.tsx` (`ThinkingTrace`,
`ThinkingTraceProps`, `ThinkingTraceLabels`, `defaultThinkingTraceLabels`) and
exported from `src/index.ts`
([validated by the barrel exports ThinkingTrace and its labels but never ThinkingDots @14a30108](../../tests/ThinkingTrace.test.tsx#L179)). It is the fourth and
last of HAL's entry roles to get a renderer: `086` widened the message list to
three roles and left a `@ts-expect-error` pinning the fourth as rejected, and
this issue deletes it. HAL produces these entries by parsing literal
`<thinking>` tags out of the model's own output, so whether any appear is
decided by the system prompt rather than the model vendor.

This is not `024`'s `ThinkingIndicator`, which renders no entry at all (an
avatar, "Thinking", three fading dots, mounted while `busy` is true).
`ThinkingTrace` renders a persisted entry's `content`. The two share the
internal `ThinkingDots` component, imported and never re-exported
([validated by the barrel exports ThinkingTrace and its labels but never ThinkingDots @14a30108](../../tests/ThinkingTrace.test.tsx#L179)).

## The public surface

`ThinkingTraceProps` carries `entry`, `reducedMotion` and `labels` - and
nothing else. `ThinkingTraceLabels` is one key, `thinkingTrace` (the
`<summary>` text, `"Reasoning"`), with `defaultThinkingTraceLabels` frozen over
the single English string, resolved per key by the convention's `resolveLabels`
([validated by resolves an override over the English default @68ecb2d5](../../tests/ThinkingTrace.test.tsx#L129),
[validated by defaultThinkingTraceLabels is frozen and holds exactly thinkingTrace: "Reasoning" @e8d791b2](../../tests/ThinkingTrace.test.tsx#L136)).

## The decisions

1. **Collapsed, and it never opens itself.** The content sits behind a native
   `<details>`/`<summary>` closed by default, whose summary is exactly the
   label and carries no word of the content as a preview. Expanding reveals
   the full content string. No prop and no entry state sets `open`: neither
   `isStreaming` value does, and the source assigns the attribute nowhere;
   the reader opens it - clicking the summary opens the section and a second
   click closes it again
   ([validated by never sets the details element's open attribute @e8be3f29](../../tests/ThinkingTrace.test.tsx#L162),
   [validated by renders a closed details whose summary is exactly the Reasoning label @01529ffb](../../tests/ThinkingTrace.test.tsx#L33),
   [validated by keeps every word of the content out of the summary @9c2ee6e9](../../tests/ThinkingTrace.test.tsx#L42),
   [validated by reveals the full content string as whitespace-pre-wrap text @be4ef5a2](../../tests/ThinkingTrace.test.tsx#L60),
   [validated by true puts the three fading dots inside the summary without opening the section @0583e96b](../../tests/ThinkingTrace.test.tsx#L95),
   [resting@69902e62](../../tests/ThinkingTrace.test.tsx#L105),
   [toggle@f0631c11](../../tests/ThinkingTrace.test.tsx#L52)).
2. **Plain text, never markdown.** The content renders as `whitespace-pre-wrap`
   text, so `"see [here](javascript:alert(1)) <img src=x onerror=alert(1)>"`
   produces no `<a>` and no `<img>` and leaves both literal strings in the
   document as text; the source references no `dangerouslySetInnerHTML`,
   `react-markdown` or `remark-`. HAL's parser escapes nothing and nobody
   reviews the shape of this text the way an assistant answer is reviewed, so
   interpreting it would be the library choosing to trust unreviewed model
   output ([validated by renders markdown and HTML payloads as inert literal text @47201c7c](../../tests/ThinkingTrace.test.tsx#L76),
   [validated by references no dangerouslySetInnerHTML, react-markdown or remark- @3960cba8](../../tests/ThinkingTrace.test.tsx#L145)).
3. **The dots mark streaming, inside the summary.** While `entry.isStreaming`
   is true, `ThinkingDots` renders in the `<summary>` next to the label; with
   it false no dot is in the document
   ([validated by false renders no dots and leaves the section closed @69902e62](../../tests/ThinkingTrace.test.tsx#L105),
   [validated by true puts the three fading dots inside the summary without opening the section @0583e96b](../../tests/ThinkingTrace.test.tsx#L95)).
4. **`reducedMotion` goes through `021`'s hook.** The prop is forwarded to
   `useReducedMotion`, never to a `matchMedia` read of the component's own;
   true strips the `bowman-fade-dot` animation class from the three dots and
   false keeps the class with `024`'s staggered delays. `ThinkingDots` gains
   an optional `reducedMotion` prop for this, defaulting false, so the two
   indicators' markup is unchanged
   ([validated by imports useReducedMotion instead of reading matchMedia itself @f9504571](../../tests/ThinkingTrace.test.tsx#L149),
   [validated by true keeps the three dots but strips the bowman-fade-dot animation class @d5bb9fd3](../../tests/ThinkingTrace.test.tsx#L114),
   [validated by false keeps the animation class and the staggered delays @97865821](../../tests/ThinkingTrace.test.tsx#L121)).
5. **It is not a message.** `ThinkingTraceProps` declares none of `onCopy`,
   `onFeedback`, `showFeedback` or `assistantAvatar` - internal deliberation
   is not an answer to copy or rate
   ([validated by declares none of onCopy, onFeedback, showFeedback or assistantAvatar @607759dc](../../tests/ThinkingTrace.test.tsx#L154)).

## In the message list

`ChatMessageList`'s `entries` widens to `ReadonlyArray<ChatEntry>` - all four
roles - and `086`'s `@ts-expect-error` is replaced by a positive assertion that
a `ThinkingChatEntry` array now compiles
([validated by @f69f2bbb](../../tests/types/chat-message-list-type-assertions.tsx#L49),
compiled by
[chat-message-list-dist@4628ba7b](../../tests/chat-message-list-dist.test.ts#L101)).

`showThinking` gates the mount, not the visibility, and defaults `false`: with
the flag absent, `[user, thinking, assistant]` renders no `<details>` and none
of the thinking content while the user and assistant entries render unchanged
([validated by showThinking absent leaves the user and assistant entries untouched @be6ec745](../../tests/ChatMessageList.test.tsx#L1217),
[validated by showThinking absent renders no details and none of the thinking content @ba0bba5e](../../tests/ChatMessageList.test.tsx#L1207)). With it true the same
array renders exactly one collapsed `ThinkingTrace` between them.
`reducedMotion` forwards to the trace, as does the resolved `thinkingTrace`
label ([validated by forwards the resolved thinkingTrace label so a Danish catalogue reaches the trace @01f4ac9e](../../tests/ChatMessageList.test.tsx#L1275),
[validated by showThinking true renders one collapsed trace between the two messages @489e7f4e](../../tests/ChatMessageList.test.tsx#L1229),
[validated by forwards reducedMotion, stripping the streaming dots' animation class @16eddd32](../../tests/ChatMessageList.test.tsx#L1260)).

`ChatMessageListLabels` gains `thinkingTrace` as a defaulted key, colliding
with no key of `ChatMessageLabels`, `ThinkingIndicatorLabels` (`thinking`,
`thinkingRegion`) or `ToolActivityLabels` (`activity`, `activityDone`,
`details`, `toolInputUnavailable`), so `aiDisclosure` stays its only required
key.

## EU AI Act

A reasoning trace is not a disclosure and does not substitute for one: a list
holding a single thinking entry with `showThinking` true still renders the
`aiDisclosure` band
([validated by a list holding a single thinking entry with showThinking still renders the aiDisclosure band @729cecae](../../tests/ChatMessageList.test.tsx#L1247)).

## GDPR

The content is unreviewed model output that routinely restates the customer's
question and any identifier it carried, which is why `showThinking` defaults
`false` and why `003-support-conversation-data-flow-record` is what a consumer
checks before turning it on. The reasoning is recorded in docs/design-notes.md
§ Thinking trace.

Zero retention holds as elsewhere: `ThinkingTrace.tsx` makes no `console` call
and touches no `localStorage`, `sessionStorage` or `IndexedDB`, and rendering
the fixture entry expanded leaves `localStorage.length` at `0`
([validated by writes nothing to localStorage when the fixture entry is rendered expanded @286abd6b](../../tests/ThinkingTrace.test.tsx#L168),
[validated by makes no console call and touches no client storage @56373ae4](../../tests/ThinkingTrace.test.tsx#L158)).

## The suppression-path gap (hal-engine, not fixed here)

`showThinking` defaulting `false` is also a mitigation. issue 109 records three
measurements of HAL's suppression path (`messageHandler.ts`,
`chunk.type === 'suppress_output'`), quoted here as the issue states them so
the follow-up `hal-engine` task is written from an observation rather than
prose:

1. `suppress_output` blanks assistant entries.
2. It never blanks a thinking entry that had already streamed before
   suppression fired.
3. It never sends that entry's `entry_commit` either, so `isStreaming` sticks
   `true` on the client for the rest of the session.

The commit these are recorded against is
`0fb475caae1dc3c07948911faf4c16510e263f88` - the `hal-engine` revision
`src/types/chat.ts` cites as the one its `docs/websocket-protocol.md` §6 view
model was read at, and therefore the revision this package's understanding of
the protocol is pinned to. The measurements are issue 109's, not this branch's;
no new measurement was taken here.

Consequence for consumers: a client that mounts thinking entries can show a
permanently streaming trace after a suppressed turn. Fixing the suppression
path is out of scope - it is queued as a `hal-engine` task alongside `086`'s
finding that `processToolUseChunk` ignores suppression outright.

## The labels partition

`ThinkingTrace` sits in the `labelsProp` bucket with its own sentinel harness,
and its sentinel labels cover every `defaultThinkingTraceLabels` key
([validated by ThinkingTrace's sentinel labels cover every defaultThinkingTraceLabels key @3ba57b2f](../../tests/labelled-exports.test.tsx#L723),
[L99@d2d9c775](../../tests/labelled-exports.test.tsx#L99),
[L481@d2d9c775](../../tests/labelled-exports.test.tsx#L481)).

## Out of scope

Fixing HAL's suppression path; whether the support agent's system prompt emits
`<thinking>` tags at all (`051` owns the prompt); replacing the support agent's
existing role filter with `showThinking={false}`; `024`'s `ThinkingIndicator`
and the `busy` tail it mounts; exporting `ThinkingDots` from the barrel.
