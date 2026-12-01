# bowman-ui chat card

| Field  | Value                 |
| ------ | --------------------- |
| Issue  | re-cinq/bowman-ui#280 |
| Status | Shipped               |

`ChatCard` renders a `CardChatEntry`: a consumer's card, such as Otto's
delivery card, which its adapter builds from an entry a tool sent and the
engine forwards as-is. It ships as `src/components/ChatCard.tsx` (`ChatCard`,
`ChatCardProps`, `ChatCardLabels`, `defaultChatCardLabels`), exported from
`src/index.ts`, and `ChatMessageList` renders one per card entry. The library
owns the frame, the accessible name and the thumbs; the consumer draws only
the body, from its own reading of the card's data (docs/design-notes.md
§ Card entries).

## The public surface

`CardChatEntry` is `{id, role: "card", kind, data}`: `kind` names the card
type for the consumer and is never rendered, and `data` is
`Readonly<Record<string, unknown>>`, opaque to the library
([validated by exports exactly the nine chat type names @bebefc98](../../tests/types/chat.test.ts#L106)). A card without
`kind` does not compile, and a card accepts no `persona`
([validated by tsc accepts chat-type-assertions.ts, proving a sixth role, a card without kind and a streamless assistant entry fail to typecheck @055e76f7](../../tests/types/chat.test.ts#L76)).

`ChatCardProps` carries `entry`, `describeCard`, `describeCardName`, `showFeedback` (default
`true`, as on `ChatMessage`), `labels` and `onFeedback`. `ChatCardLabels` is
`card` (the article's accessible name, default `"Card"`), `cardUnavailable`
(default `"This card could not be shown"`) and the three feedback keys, which
default to `ChatMessage`'s. `ChatMessageList` gains `describeCard`, `describeCardName` and nothing
else, and its labels gain `card` and `cardUnavailable`
([validated by ChatCard's sentinel labels cover every defaultChatCardLabels key @5802b4b2](../../tests/labelled-exports.test.tsx#L735),
[validated by ChatMessageListProps gains attribution and describeCard and nothing else @c928b884](../../tests/chat-message-list-dist.test.ts#L57),
[validated by ChatCardProps carries entry, describeCard, describeCardName, showFeedback, labels and onFeedback and nothing else @91a09398](../../tests/chat-message-list-dist.test.ts#L26),
[validated by draws describeCard's body for SHP-2026-000123 inside an article named Card @6971ec56](../../tests/ChatCard.test.tsx#L17),
[validated by shows the cardUnavailable label and nothing from data when no describeCard is given @ea17ba82](../../tests/ChatCard.test.tsx#L25),
[validated by rates card c1 up through onFeedback, presses that thumb and shows the notice @f32f8e6a](../../tests/ChatCard.test.tsx#L36),
[validated by copy and both thumbs act without submitting the surrounding form @3baa031f](../../tests/ChatMessage.test.tsx#L244),
[validated by takes its three feedback labels' defaults from ChatMessage's @a8a66f46](../../tests/ChatCard.test.tsx#L97),
[validated by names each card and its fallback from the list's labels and shows no thumbs with showFeedback false @0dcaf54e](../../tests/ChatMessageList.test.tsx#L1183)).

## Behaviour

- **The body is the consumer's, the frame the library's.** `describeCard`'s
  return renders inside an article named by the `card` label
  ([validated by draws describeCard's body for SHP-2026-000123 inside an article named Card @6971ec56](../../tests/ChatCard.test.tsx#L17)).
- **Nothing from `data` reaches the DOM on its own.** Without `describeCard`,
  or when it returns `null` or `undefined` for a kind the consumer does not
  draw, the card shows the `cardUnavailable` label and none of `data`, not
  even `kind`, so a consumer that forgets the callback leaks nothing
  ([validated by shows the cardUnavailable label and nothing from data when no describeCard is given @ea17ba82](../../tests/ChatCard.test.tsx#L25),
  [validated by shows the cardUnavailable label when describeCard returns null for a kind it does not draw @1b3182d4](../../tests/ChatCard.test.tsx#L56)).
- **Each card is rated alone.** The thumbs are `ChatMessage`'s, from one
  shared internal module: a click reports the card's own id through
  `onFeedback`, presses that thumb and shows the notice; the rating is keyed
  by `entry.id`, so a card handed another entry starts unrated; and
  `showFeedback={false}` renders no thumbs
  ([validated by starts unrated when handed card c2 after card c1 was rated up @bd665a2b](../../tests/ChatCard.test.tsx#L66),
  [validated by rates card c1 up through onFeedback, presses that thumb and shows the notice @f32f8e6a](../../tests/ChatCard.test.tsx#L36),
  [validated by rates card c2 alone through onFeedback with its own id @e707a681](../../tests/ChatMessageList.test.tsx#L1163),
  [validated by renders no thumbs when showFeedback is false @ebef23ea](../../tests/ChatCard.test.tsx#L78)).
- **The thumbs row reveals like `ChatMessage`'s.** Where the pointer can
  hover, the row is `opacity-0` at rest and shows on hover or when focus
  enters the card; on a device with no hover, `(hover: none)`, it shows at
  rest (issue 285)
  ([validated by a ChatCard's thumbs row is invisible at rest and revealed by hover @19fbc022](../../examples/chat-demo/tests/chat-demo.spec.ts#L570),
  [validated by a ChatCard's thumbs row shows at full opacity with no pointer interaction @f9868c0d](../../examples/chat-demo/tests/chat-demo.spec.ts#L635)).
- **Strings come from the labels.** The article's name and the fallback
  follow the `labels` given to `ChatCard` or to `ChatMessageList`
  ([validated by names the article and the fallback from the labels it is given @8566fa53](../../tests/ChatCard.test.tsx#L84),
  [validated by names each card and its fallback from the list's labels and shows no thumbs with showFeedback false @0dcaf54e](../../tests/ChatMessageList.test.tsx#L1183)).
- **`describeCardName` overrides the accessible name per entry.** When
  `describeCardName` is supplied and returns a non-empty string, that string
  becomes the article's `aria-label`; when it is absent or returns `undefined`
  or an empty string, the article keeps `labels.card`, so no card is left
  without a name. Two cards of different kinds
  in one list carry different names when the callback distinguishes them
  ([validated by carries the name from describeCardName when provided @cefc1220](../../tests/chat-card-name.acceptance.test.tsx#L30),
  [validated by keeps labels.card when describeCardName is absent or returns undefined @aabcd625](../../tests/chat-card-name.acceptance.test.tsx#L38),
  [validated by keeps labels.card when describeCardName returns an empty string, so no card is left unnamed @decbb84d](../../tests/chat-card-name.acceptance.test.tsx#L49),
  [validated by assigns different names to different cards in a ChatMessageList @e368e763](../../tests/chat-card-name.acceptance.test.tsx#L55),
  [validated by falls back to labels.card for ChatMessageList when describeCardName returns undefined @1d39d092](../../tests/chat-card-name.acceptance.test.tsx#L65)).
- **Cards sit in transcript order.** `ChatMessageList` renders each card
  entry where it falls, after the tool row that produced it
  ([validated by renders a question, a tool row and two cards, each drawing its describeCard body, in transcript order @21fe3375](../../tests/ChatMessageList.test.tsx#L1138)).
