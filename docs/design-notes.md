# Design notes

The decisions that shape this package, recorded once so later changes cite
this file instead of re-deriving them. Five numbered decisions come first;
the named sections after them grew around individual components and slots.

## 1. `"use client"` is per-file

The directive is added only to files that trigger a client-only rule. The
trigger list is measured off the AST, not a hand-written hook enumeration;
the four rules, plus the JSX-handler rule, are:

1. **A hook-shaped import**: a named or default import whose imported or
   local name matches `/^use[A-Z]/`, from **any** module specifier - React's
   own hooks, a router hook, a re-exported third-party hook, a relative
   `./useWidgetState.js` alike - or a hook-shaped **member access**,
   `React.useState` being the motivating namespace-import form. The member
   rule looks only at the property name, whatever the receiver, so an
   unrelated `config.useLegacyPaths` fires too: the check's fail-safe
   direction, and cheaper than resolving receivers.
2. **A named import of `createContext`**, or a member access named
   `createContext` (`React.createContext`) on the same any-receiver terms.
3. **A class extending `Component` or `PureComponent`**, bare or through a
   namespace import (`React.Component`).
4. **A value-position reference to a measured browser global.** The list is
   the eighteen names probed `undefined` on server Node (`window`,
   `document`, `navigator`, `localStorage`, `sessionStorage`, `matchMedia`,
   `requestAnimationFrame`, `cancelAnimationFrame`, `IntersectionObserver`,
   `ResizeObserver`, `MutationObserver`, `getComputedStyle`, `alert`,
   `history`, `location`, `WebSocket`, `FileReader`, `XMLHttpRequest`);
   `navigator` and `WebSocket` are defined on the Node 22 CI runtime and are
   kept as silent-divergence cases - a server render reaching them throws
   nothing, which is exactly why the static check must carry them. DOM
   **type** names (`HTMLElement`, `Element`, `Node`, `SVGSVGElement`) are
   excluded outright: they are erased at compile time and appear all over
   server-safe code - `Icon.tsx`'s `forwardRef<SVGSVGElement>` is the
   evidence, and an `implements WebSocket` clause on a test double is a type
   position that never fires. A `typeof window` guard still triggers (this
   package's policy is directives, not isomorphic guards), and a
   value-position use of a listed name still triggers even where a local
   binding shadows it (the shadowing declaration itself does not) - both are
   the check's fail-safe direction, over-requiring rather than missing a real
   boundary.
5. **An `on[A-Z]` JSX handler**, matched as an AST attribute node - the same
   name inside a comment or a string literal does not fire.

**No escape-hatch pragma.** A false positive gets the file a directive, or
the rule gets narrowed with the motivating file named in the narrowing PR. A
comment that silences the check would decay into ambient noise the way every
lint-disable does.

**Known non-triggers.** Bare `use` is not a trigger, and `use(SomeContext)` -
client-only in practice - is unmatched by every rule here; the RSC fixture
build (§ RSC fixture) is the executable backstop that covers it. A
destructured namespace (`const { useState } = React`) is likewise unmatched:
the binding name is a declaration, not a reference. So are the shapes that
put a listed name in a property or string position rather than a value one -
`React["useState"]`, `globalThis.localStorage`, a handler passed through a
JSX spread (`{...{ onClick: fire }}`). A file whose only client-ness is
rendering an imported client component (a pure-JSX presentational wrapper)
is equally invisible to static per-file rules and belongs to the RSC fixture
and to the forbidden-import scan.

The directive must be the built file's first **statement**, not its literal
first line - a leading docblock or comment may sit above it.

Recorded shapes:

- `hooks/useDebounce.ts` carries the directive itself. A hook file that
  calls `useState` and `useEffect` without its own directive works only as
  long as every importer is already a `"use client"` file; imported from a
  consumer's own server component, it breaks. Directive inheritance is not a
  boundary.
- `icons/Icon.tsx` and `icons/index.tsx` are client-free by design:
  `forwardRef` is server-safe, and neither file uses a client-only API or
  handler. They get **no** directive - and neither do the 24 icons, which
  are pure SVG; stamping a directive on them would push needless JS into
  consumers' browser bundles. If an icon file ever does use a client-only
  API, that file carries the directive and this section records the
  exception.
- `src/index.ts` carries no directive; `dist/index.js` stays a plain
  re-export.
- Recorded exception: presentational components of the chat surface and the
  private subcomponents they compose carry the directive even when the file
  happens to reference no client-only API today - `InlineThinkingIndicator`,
  `ThinkingIndicator` and `ThinkingDots` ship that way - so a consumer
  importing them from a server component gets a working client boundary
  regardless of which internal a later edit adds state to. The "only" rule
  above reads subject to this exception.

Enforcement: `scripts/check-client-directives.mjs` parses every `src/` file
with `ts.createSourceFile` and fails the build when a file fires any rule
above without the directive as its first statement, and asserts every marked
source file's `dist/**/*.js` counterpart opens with `"use client";` as its
first statement (leading comments and blank lines ignored). Reading imports
off the AST is what lets `src/index.ts` re-export client-only names with no
directive of its own: `export ... from` is not a reference. It runs in
`ci.yml` as the named step "Client directive check". This check is static;
only a Next.js consumer importing from a server component proves the
boundary holds - that verification is the RSC fixture build.

## 2. One icon system: an in-repo 24-icon set, no icon dependency

Two facts hold at once and must not be collapsed into one.

First, the code dependency: `lucide-react` does not come along, in any
dependency field, and no `src/` file imports it.
`scripts/check-forbidden-imports.mjs` fails the build on a `lucide-react`
import and names this decision as the reason. The local set carries a tested
accessibility contract (`getAccessibleIconProps`, WCAG 2.1 AA) that an icon
dependency has no equivalent for.

Second, the artwork: the 24 glyphs are not original. Their SVG path data is
adapted from - and includes modified versions of - Lucide (ISC, with a
Feather-derived subset under MIT) and Heroicons v1/v2 (MIT, Tailwind Labs).
No runtime dependency contradicts this: only the path data was copied and
reshaped, then wrapped in the local accessibility layer. The upstream
copyright and license notices are reproduced in `THIRD-PARTY-NOTICES.md`,
which ships in the published package. Attribution is at the set level;
exact per-icon provenance is not tracked.

Consequences, recorded so no cleanup PR "fixes" them:

- The composer's send glyph is the set's own `SendIcon`, rendered inside the
  send button in `src/components/ChatComposer.tsx`. The export stays public
  all the same, so a consumer's own send button can reuse it dependency-free.
- There is no paperclip icon in the set and none gets authored: the attach
  affordance is decorative in the surfaces this package targets. The
  composer takes an attachment slot instead.

The exported prop type for the 24 icons is public: `IconProps`
(`{className?, ariaLabel?, strokeWidth?}`), exported from the package root.

## 3. The avatar slot is the glyph, not the circle

`assistantAvatar?: ReactNode` fills the circle around the assistant's mark.
The circle itself, its border, and its streaming-state pulse stay in the
library, because the circle's classes carry `message.isStreaming` state
(`bowman-pulse-subtle`, the `--bowman-accent-border`/`--bowman-accent-soft`
swap of § Theming) that every consumer would otherwise have to reimplement.

No bundled default mark: a component library that ships a fallback logo
silently brands every consumer that forgets the prop. `userInitials: string`,
the user-side avatar fallback, is unaffected and stays required.

## 4. Peers stay at `^19.0.0` - a testing claim, not a technical floor

With one exception below, nothing in the package requires React 19: it uses
`forwardRef`, the pre-19 idiom, throughout. React 19.3.1 is what CI installs
and the only version tested - that is what the range claims. Widening to
include React 18 requires a CI matrix that actually installs and runs green
against it, not a manifest edit - and must resolve the `inert` reliance below.

- No cleanup may rewrite `forwardRef` away: that would turn this testing
  claim into a hard React 19 floor. tests/forward-ref-components.test.ts pins
  the closed set of `forwardRef` exports against the committed list in
  tests/fixtures/forward-ref-components.json; shrinking it is this rewrite.
- The one genuine React 19 reliance is `AppShell`'s closed drawer, which
  renders the boolean `inert` prop (`AppShell.tsx`). React 19 applies it as a
  real boolean attribute; React 18 does not know `inert` and drops the
  boolean, so under React 18 the closed-drawer accessibility fix would
  silently not apply. This is the code fact the app-shell spec records as
  "relies on React 19's boolean `inert` prop"; it narrows the peer range but
  does not license rewriting `forwardRef` away.
- `next` is not a dependency, peer, or dev dependency of the published
  package, and the repo's own installed tree stays free of it -
  `"use client"` is the package's entire Next-facing surface. CI proves the
  installed tree contains no `node_modules/next` (named step "next must be
  absent"). The sole exception is the private, unpublished
  `examples/rsc-fixture` (§ RSC fixture below); both probes read the repo
  root only, which is what keeps the exception scoped.
- `@types/react` and `@types/react-dom` are `devDependencies` only. No
  `peerDependenciesMeta`.

## 5. No path aliases

Every internal import is a relative specifier with an explicit `.js`
extension. `tsconfig.json` declares no `compilerOptions.paths`, and no file
under `src/` contains the string `"@/`. Enforcement is the compiler:
`moduleResolution: NodeNext` makes `npm run typecheck` fail on any
extensionless or aliased relative import.

## Labels

How every user-visible or assistive string in the package works. A component
library cannot review copy in the locales its consumers ship: only the
consumer app can put a reviewed sentence in front of its users. So the
package ships strings only as overridable English defaults, and every
reviewed catalogue - whatever the language - lives with the consumer that
can review it.

Decisions:

1. **No locale catalogue ships.** No `locales/`, no `Intl` message format,
   no i18n runtime dependency (`next-intl` is lint-banned). English defaults
   exist purely so a consumer can render a screen before writing a
   catalogue; reviewed translations belong to the consumer app, the only
   place anyone can review them.
2. **One prop shape: `labels?: Partial<XLabels>`.** Never `strings`, `texts`,
   `t`, `messages`, `i18n`, `translations`, or a render prop (the alternates
   are lint-banned as prop names). Each component co-locates its type
   `XLabels` and `defaultXLabels: Readonly<Required<XLabels>>`, so a key added
   without a default is a compile error rather than `undefined` in the DOM.
   A component with required keys (decision 5) types its defaults over the
   defaulted keys alone, `Readonly<Required<Pick<XLabels, …>>>`, as
   `defaultDialogLabels` and `defaultConfirmDialogLabels` are, or over an
   `Omit`, as `defaultChatMessageListLabels` is (issue 415).
   The merge helper is
   `resolveLabels<T extends object>(defaults: Required<T>, overrides?: Partial<T>): Required<T>`
   - a shallow merge that treats an explicit `undefined` override the same as
     a missing one, since that is what a consumer's own optional-chained
     catalogue lookup produces. `ErrorBoundary`
     (`ErrorBoundaryLabels`/`defaultErrorBoundaryLabels`) is the worked
     example every other component copies.
3. **Composites take a flat union, forwarded as slices.** A component that
   renders another labelled component takes the flat union of its own keys and
   its children's - no nesting, no deep merge, no context provider. Key names
   are therefore unique across the package by _concept_, not by component: two
   different "close" actions become `closeMenu` and `dismissToast`, never two
   keys both named `close`. A component that wraps `IconButton` is the
   exception: `IconButton.accessibleName` names one instance, so `SearchField`,
   `Dialog` and `Notice` each feed it from a concept-named key of their own -
   `submitSearch`, `closeDialog`, `dismissNotice` - rather than taking the
   union, which would hand three different buttons one key (issue 415).
4. **A label that interpolates a value is a function** -
   `deletedCount: (count: number) => string` - never a template string with
   placeholders. Word order and plural rules differ across languages, and a
   placeholder syntax would force the package to own a message-format
   runtime. `useFocusGroups({ announce })` already uses this form; it
   generalises to every interpolated label.
5. **A label may be declared required** - present in `XLabels`, absent from
   `defaultXLabels` - when a plausible English default would itself be the
   defect. A label may also be declared optional with no default - absent
   from `defaultXLabels`, optional in `XLabels` - when the thing it names is
   not always there: `TextFieldLabels`' `fieldHint` and `fieldError` are the
   first, and an absent `fieldError` is the valid state (issue 415).
   Enforcement of all of the above is static and at test time (the
   export-partition test, the sentinel render test, and the
   `no-restricted-syntax`/`no-restricted-imports` entries in
   `eslint.config.mjs`), never a runtime console warning: the package writes
   nothing to the console, per the GDPR no-egress rule.

**Required label: `aiDisclosure`.** The message-list container's AI-disclosure
line is declared required with **no default**. The EU AI Act obliges telling
users they are talking to an AI, and the Act applies because a chat surface
built with this package can serve EU users regardless of where it is hosted -
so a consumer cannot render the chat surface without supplying the sentence,
and no plausible English default may paper over the omission. Because the
label is required, `ChatMessageList`'s `labels` prop is itself required,
typed
`Partial<ChatMessageListLabels> & Required<Pick<ChatMessageListLabels, "aiDisclosure">>`.
`IconButton` (§ Styled primitives) is the second component whose `labels`
prop is required, typed `labels: IconButtonLabels`: its single key
`accessibleName` is required, so no `defaultIconButtonLabels` ships; nothing
of that name exists, and an empty frozen object would be ceremony. Issue 415
adds three more: `TextField`, typed `labels: TextFieldLabels`, whose required
`fieldLabel` has no meaningful default, so no `defaultTextFieldLabels` ships;
`Dialog`, whose `dialogTitle` is required; and `ConfirmDialog`, whose
`dialogTitle` and `confirmAction` are required. Each dialog defaults the rest
of its keys. Decision 2's optional `labels?` shape reads subject to these five
exceptions; every other key still defaults per key.

**The three `stringPropOnly` exceptions** (every other string-carrying export
takes `labels`):

- **The icons' `ariaLabel` prop** (all 24 icons). An icon carries at most one
  assistive string and is decorative - `aria-hidden` - unless the call site
  supplies one, so a one-key labels object would add ceremony without adding
  safety. `LoadingIcon`'s `"Loading"` destructuring default is the icon set's
  only English string and is overridable per call site.
- **`useFocusGroups`' `announce` option.** A hook has no JSX props surface;
  its single announcement string already arrives as the function-form label of
  decision 4, with an overridable English default and `null` to suppress.
- **`Toast`'s `message` prop.** The message is caller-supplied content with
  nothing to default - the toast exists to display whatever transient
  sentence the consumer already owns, so a one-key labels wrapper would add
  ceremony without adding safety, the same shape as the icons' `ariaLabel`
  and `useFocusGroups`' `announce`. Adding a fourth member to this closed
  list requires amending it here, in the same PR, per the closed-list rule
  in `specs/bowman-ui-labels-convention/spec.md`.

**Factories carrying strings sit in `labelsProp` too.**
`createMarkdownComponents(options)` is not a component, but its result
renders the `linkOpensInNewTab` notice, so it takes the convention's shape -
`options.labels?: Partial<MarkdownComponentsLabels>` over frozen English
defaults - and lives in the `labelsProp` partition bucket with its own
sentinel harness, not in the closed `stringPropOnly` list. `ChatMessage`
forwards its resolved `linkOpensInNewTab` slice to the factory, decision 3's
flat-union forwarding.

## Toast

- The component targets conditions that persist - a reconnect notice, a
  connection-failed notice - not messages that fade. A consumer showing a
  persistent condition passes `duration={null}`; the 2000ms auto-dismiss
  default stays because the characterization suite pins it, not because any
  known consumer relies on it.
- `duration={null}` disables auto-dismiss entirely: `setTimeout` is never
  invoked, the library ships no close button, and dismissal is therefore
  entirely the consumer's - unmounting the element is the only way out in
  that mode, and a toast a consumer forgets to unmount occupies the
  `fixed bottom-8 left-1/2 z-50` overlay for the life of the page.
- No close button ships, on purpose: the component's uses are persistent
  states, so a close button would let a user dismiss a condition that is
  still true, and the `dismissToast` label it would need (§ Labels
  decision 3's key-naming example) would pull `Toast` out of the
  `stringPropOnly` partition.
- The toast positions itself with a fixed `z-50` overlay
  (`fixed bottom-8 left-1/2 z-50 -translate-x-1/2`), and takes no
  `className`: the positioning and the fade animation's restated `-50%`
  translate are one decision that stays together. A consumer needing
  different placement renders its own element instead of overriding this
  one.

## renderLink

`ConversationList`'s `renderLink(item, props)` slot is the package's routing
seam: routing belongs to the consumer, whichever router it uses, so the
row's interactive element is the consumer's. The consumer's element must
spread **every** prop it is handed - `className`, `children`, `onClick` and
`aria-current` alike. Dropping `onClick` silently breaks `onSelect` (and any
consumer behaviour hung on it, such as closing a mobile drawer on
navigation); dropping `aria-current` silences the active row for assistive
tech. The default, when no `renderLink` is passed, is
`<button type="button" {...props} />`.

## renderNavLink

`AppSidebar`'s `renderNavLink(item, props)` slot is the same routing seam for
the navigation map: the item plus a fully formed props object. The consumer's
element must spread **every** prop it is handed - `className`, `children`,
`onClick` and `aria-current` alike. Dropping `onClick` silently breaks
`onNavigate` (and any consumer behaviour hung on it, such as closing the
mobile drawer); dropping `aria-current` silences the active item for
assistive tech. The default, when no `renderNavLink` is passed, is
`<button type="button" {...props} />`. A nav item carries its resolved
`label` and no `href` - routing belongs entirely to the consumer's
`renderNavLink`.

## renderEntryFooter

`ChatMessageList`'s `renderEntryFooter(entry)` slot is the per-entry
extension point: whatever it returns is handed to that message's
`ChatMessage` as its existing `footer`, last in the message column under the
action row. Three consequences the consumer owns:

- **Nothing in a footer is announced.** It lands inside the transcript's
  `role="log"`/`aria-live="off"` region, so a screen reader reads it only
  when the reader walks there. A footer whose appearance matters - an error,
  a required disclosure - needs the consumer's own live region outside the
  list.
- **A growing footer does not re-scroll the transcript.** Auto-scroll keys on
  `entries`, not on layout, so a footer that expands after render (an async
  score, a disclosure the reader opens) can push the message above the fold.
  A consumer that wants the view to follow calls
  `ChatMessageListHandle.scrollToBottom()` itself.
- **The callback runs for every rendered entry, user rows included**, and the
  list stores nothing it returns - the node is read in the `ChatMessage` call
  position and nowhere else. `ChatMessage` renders `footer` under assistant
  messages only, so a node returned for a user entry is dropped; filtering by
  role in the callback is the consumer's choice, not the library's.

## Card entries

`ChatCard` renders a `CardChatEntry`, the fifth `ChatEntry` role and the only
one with no `hal-engine` counterpart: a consumer's adapter builds it from an
entry a tool sent, which the engine forwards as-is (re-cinq/bowman-ui#280;
Otto's delivery card is the first). This reverses
`specs/bowman-ui-chat-entry-types/spec.md`'s "a fifth role does not
typecheck", deliberately; a sixth role still does not. The decisions, so no
cleanup PR reverses them:

- **The library owns the frame, the consumer only the body.**
  `describeCard(entry)` returns what goes inside; the article, its
  accessible name, its tokens and its thumbs are `ChatCard`'s. It receives
  card entries only, so it widens nothing else, and it is the counterpart of
  `describeTool`, not a `renderEntry`.
- **`data` is opaque and never printed.** It is
  `Readonly<Record<string, unknown>>`, and without `describeCard`, or when it
  returns `null` or `undefined` for a kind the consumer does not draw, the
  card shows the `cardUnavailable` label rather than an empty row or a dump of
  `data`; `kind` is never rendered either. What `describeCard` puts in the
  DOM is the consumer's data-flow decision, as `showToolInput` is.
- **Each card is rated alone.** A turn can hold many cards (one per shipment
  of an order), so the thumbs sit on every card and report its own id
  through the list's existing `onFeedback`, the rating keyed by `entry.id`
  as `ChatMessage` keys its own. They are `ChatMessage`'s thumbs,
  moved to the internal `FeedbackButtons` module both import, so a rated
  card and a rated message cannot drift apart.
- **No attribution, no copy.** A card is a system answer, not model text, so
  it carries no avatar or persona name; its body is a consumer node, so what
  to copy from it is the consumer's call.
- **No collapsing.** Each card is its own row in transcript order. How a long
  run of cards presents is a later decision, recorded here when it is made.

## AppShell

- **A consumer controlling `mobileSidebarOpen` owns closing it on
  navigation.** Closing the drawer on a route change is router-specific
  behaviour that cannot ship in a router-agnostic library. In uncontrolled
  mode the drawer closes itself on the close button, `Escape`, the backdrop,
  and the `close()` handed to the `"mobile"` sidebar slot - route changes
  are invisible to it either way.
- **Landmark ruling.** AppShell's drawer and rail wrappers are non-landmark
  `div`s: the sidebar content that `renderSidebar` returns (`AppSidebar`)
  supplies the only `aside`/`nav` landmarks. The drawer wrapper deliberately
  carries no landmark label of its own - labelling it would nest a labelled
  landmark around the sidebar's own and double up in the rotor.
- The closed drawer gets `inert` instead of `aria-hidden` over
  still-tabbable content, and the body scroll lock restores the prior
  `document.body.style.overflow` value instead of clobbering it to `""`.

The mobile header stacks at `z-40` beneath the drawer/backdrop's `z-50`, so
the stacking order never depends on DOM order.

The open drawer is a modal dialog to assistive tech - `role="dialog"`,
`aria-modal="true"`, named by the `sidebarDialog` label ("Menu") - and the
hamburger names the drawer through `aria-controls` but deliberately carries no
`aria-expanded`: it only opens, and the open drawer covers it. This does not
revisit the landmark ruling: `dialog` is not a landmark role, so the sidebar's
own `aside`/`nav` still supply the only rotor entries. The body scroll lock is
scoped to the mobile breakpoint: at `min-width: 768px`, where `md:hidden` hides
the drawer, the lock lifts and re-applies if the viewport narrows again.

## Tool activity

`ToolActivity` renders a `ToolChatEntry` - a call the model requested on
the user's behalf - and it is deliberately the safe default rather than a
faithful dump. `entry.toolInput` is **model-authored data**: it may carry a
booking reference, a customer name, or any other identifier the model chose
to pass, and `entry.toolName` is an English machine identifier that may not
match the product's locale. So `showToolName` and `showToolInput` both
default **`false`**: the default render is one caller-supplied sentence
(`describeTool`, or the `activity`/`activityDone` label) and an optional
icon, with neither the tool name nor the arguments in the DOM. When
`showToolInput` is on, the arguments render as
`JSON.stringify(entry.toolInput, null, 2)` inside a `<pre>` behind a native
`<details>` - never markdown or HTML, so nothing model-authored is
interpreted. Whether a given consumer may turn either flag on is a data-flow
decision for that consumer's own compliance record, not one the library
makes. `ToolActivity` is not a message: it carries no avatar, copy or
feedback affordance, and no `renderEntry` escape hatch exists - the
data-boundary default stays in the library rather than one deadline from a
raw entry dump. A card entry is not that hatch: § Card entries keeps the
frame and the data boundary in the library and hands the consumer only the
body. When `JSON.stringify` cannot serialise the arguments - a
BigInt, a cycle, a `toJSON` that throws or yields `undefined` - the `<pre>`
shows the `toolInputUnavailable` label instead, so one malformed entry never
unmounts the list (issue 130).

`describeTool` is `(entry: ToolChatEntry, pending: boolean) => ReactNode`.
The second parameter is the component's own resolved `pending` prop - the
same value that picks between the `activity` and `activityDone` labels,
defaulting to **`false`** when the prop is omitted - so a caller-authored
sentence can be tensed the way the built-in ones are without re-deriving the
flag. Through `ChatMessageList` it is that list's own derivation,
`busy === true && index === entries.length - 1`: the callback sees exactly
what the list would have used for its own labels. The parameter is additive,
so a one-parameter callback stays assignable and no consumer breaks. It
changes what the callback knows, not what it controls: a supplied
`describeTool` still replaces the tensed labels entirely and suppresses
nothing else.

## Thinking trace

`ThinkingTrace` renders a `ThinkingChatEntry` - the model's own internal
reasoning, which an engine typically produces by parsing literal
`<thinking>` tags out of the model's output. That content is **unreviewed
model output**: nobody reviews its shape the way an assistant answer is
reviewed, and it routinely restates the user's question along with any
identifier the question carried - a booking reference, an order number, a
name. So `ChatMessageList`'s `showThinking` defaults **`false`**: with the
flag absent no `ThinkingTrace` is mounted at all, and none of the thinking
content reaches the DOM. Whether a given consumer may turn it on is a
data-flow decision for that consumer's own compliance record, not one the
library makes. When it is on, the content renders as `whitespace-pre-wrap`
plain text inside a native `<details>`/`<summary>` that is closed by default
and never auto-opens - never markdown or HTML, so nothing model-authored is
interpreted. The `<summary>` carries the `thinkingTrace` label alone, never
a preview of the content. `ThinkingTrace` is not a message: it declares no
`assistantAvatar`, `onCopy`, `onFeedback` or `showFeedback` - internal
deliberation is not an answer to copy or rate. It is also not a disclosure:
a list holding only thinking entries still renders the `aiDisclosure` band.

## Layout

`ChatMessageList` owns its scroll region: its root is
`flex min-h-0 flex-1 flex-col` and the transcript scrolls inside
`overflow-y-auto`. That only works when **the parent renders it inside a
bounded flex column** - a chain of `flex` containers with a fixed height at
the top (`h-screen`, `h-dvh`, or an explicit height) and `min-h-0` on every
flex child down to the list. Without `min-h-0` a flex child never shrinks
below its content, the region never overflows, and the page scrolls instead
of the transcript. The library does not set the outer height; that is the
consumer's layout decision.

## Theming

Fifty-three `--bowman-*` custom properties are the package's whole theming
surface: fifteen theme tokens (issue 210), twenty-one neutral chrome
roles added under decision 12, and seventeen semantic-colour roles (the danger
pair and its soft surface, issue 108, the success pair and its soft fill,
issue 107, and the danger-fill, info and warning roles, issue 415, under
decision 6). Every theme colour a
component paints - the
accent fill and its hover, the streaming circle's tint and border, the focus
ring, the composer's focus glow, the active row's surface, the pulse
keyframe's two stops - every neutral surface, border, ring offset and
text tier whose light and dark shades form one of the ten recorded role
pairs, the danger role's red text and soft surface, the success role's
green text and soft fill, and the danger fill, info and warning colours, is
read through a `var()` whose fallback is the
palette value the component painted before the tokens existed. A consumer
that sets nothing sees today's look; a consumer that sets one property
re-themes every site that reads it. `specs/bowman-ui-theming-tokens/spec.md`
pins the sites and the tests; this section records the table and the
decisions. `tests/theming-tokens-dist.test.ts` parses the table below, so
the name and fallback columns are the contract, not an illustration.

| Token                             | Fallback                 | Read by                                                                                                                                                                                                      |
| --------------------------------- | ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `--bowman-accent`                 | `var(--color-blue-600)`  | send button background (light); thinking dots (both modes); primary `Button`/`IconButton` (light)                                                                                                            |
| `--bowman-accent-dark`            | `var(--color-blue-600)`  | send button and primary `Button`/`IconButton` background (dark)                                                                                                                                              |
| `--bowman-accent-hover`           | `var(--color-blue-700)`  | send button and primary `Button`/`IconButton` hover (light)                                                                                                                                                  |
| `--bowman-accent-hover-dark`      | `var(--color-blue-700)`  | send button and primary `Button`/`IconButton` hover (dark)                                                                                                                                                   |
| `--bowman-accent-soft`            | `var(--color-blue-50)`   | streaming avatar circle background (light): `ChatMessage`, `ThinkingIndicator`                                                                                                                               |
| `--bowman-accent-soft-dark`       | `var(--color-blue-950)`  | streaming avatar circle background (dark)                                                                                                                                                                    |
| `--bowman-accent-border`          | `var(--color-blue-200)`  | streaming avatar circle border (light)                                                                                                                                                                       |
| `--bowman-accent-border-dark`     | `var(--color-blue-800)`  | streaming avatar circle border (dark)                                                                                                                                                                        |
| `--bowman-accent-glow`            | `rgba(59,130,246,0.1)`   | composer `focus-within` shadow (light); `bowman-pulse-subtle` box-shadow (both modes)                                                                                                                        |
| `--bowman-accent-glow-dark`       | `rgba(96,165,250,0.1)`   | composer `focus-within` shadow (dark)                                                                                                                                                                        |
| `--bowman-focus-ring`             | `var(--color-blue-500)`  | every `focus:ring`, `ErrorBoundary`'s `focus-visible:ring`, the composer's `focus-within:ring` at `/50` (light)                                                                                              |
| `--bowman-focus-ring-dark`        | `var(--color-blue-400)`  | the same rings (dark); `ErrorBoundary` has no dark ring today and gains none                                                                                                                                 |
| `--bowman-active`                 | `var(--color-slate-100)` | active conversation row background; active sidebar item background; the disabled send button's background (light)                                                                                            |
| `--bowman-active-dark`            | `var(--color-slate-800)` | active conversation row, sidebar item and disabled send button background (dark)                                                                                                                             |
| `--bowman-pulse-outline`          | `rgba(59,130,246,0.5)`   | `bowman-pulse-subtle` outline (both modes)                                                                                                                                                                   |
| `--bowman-surface`                | `var(--color-white)`     | panel, sidebar, drawer, composer, search and text field, prompt chip, secondary `Button`/`IconButton`, `Dialog`/`ConfirmDialog` panel, `Notice` and `Card` background (light)                                |
| `--bowman-surface-dark`           | `var(--color-slate-900)` | the same surfaces (dark)                                                                                                                                                                                     |
| `--bowman-surface-hover`          | `var(--color-slate-50)`  | sidebar item, conversation row, prompt chip, secondary and ghost button, selectable `Card` hover (light)                                                                                                     |
| `--bowman-surface-hover-dark`     | `var(--color-slate-800)` | the same hovers (dark)                                                                                                                                                                                       |
| `--bowman-control-hover`          | `var(--color-slate-100)` | `AppShell` drawer and menu buttons, `ChatMessage` copy and feedback controls hover (light)                                                                                                                   |
| `--bowman-control-hover-dark`     | `var(--color-slate-800)` | the same control hovers (dark)                                                                                                                                                                               |
| `--bowman-border`                 | `var(--color-slate-200)` | panel, sidebar (`md:` edge included), composer, search field, prompt chip, secondary button, disclosure band, dialog panel, `Notice` and `Card` borders (light)                                              |
| `--bowman-border-dark`            | `var(--color-slate-800)` | the same borders (dark)                                                                                                                                                                                      |
| `--bowman-ring-offset`            | `var(--color-white)`     | every `focus:ring-offset` colour beside `ring-offset-2` (light); `ChatMessage`'s slate-950 offsets stay palette-mapped                                                                                       |
| `--bowman-ring-offset-dark`       | `var(--color-slate-900)` | the same offsets (dark)                                                                                                                                                                                      |
| `--bowman-text-strong`            | `var(--color-slate-900)` | textarea, search and text input, `TextField` label, nav item + hover, ghost hover, `ErrorBoundary` heading, message body, dialog, `Notice` and `Card` heading, `KeyValueList` value, skip-link focus (light) |
| `--bowman-text-strong-dark`       | `var(--color-slate-100)` | the same strong text (dark)                                                                                                                                                                                  |
| `--bowman-text-body`              | `var(--color-slate-700)` | conversation title, prompt chip, secondary button, `ToolActivity` chip, `AppShell` and `AppSidebar` consumer regions, dialog, `Notice` and `Card` body (light)                                               |
| `--bowman-text-body-dark`         | `var(--color-slate-200)` | the same text (dark)                                                                                                                                                                                         |
| `--bowman-text-secondary`         | `var(--color-slate-600)` | `AppShell` drawer buttons, sidebar item, ghost button, `ErrorBoundary` body text, `ChatMessage` copy/thumb buttons on hover, assistant name, `ThinkingTrace` content, `ToolActivity` tool name (light)       |
| `--bowman-text-secondary-dark`    | `var(--color-slate-400)` | the same text (dark)                                                                                                                                                                                         |
| `--bowman-text-muted`             | `var(--color-slate-500)` | timestamps, the disclosure band, thinking and tool labels, `TextField` hint and border, `KeyValueList` term (light)                                                                                          |
| `--bowman-text-muted-dark`        | `var(--color-slate-400)` | the same labels (dark)                                                                                                                                                                                       |
| `--bowman-text-subtle`            | `var(--color-slate-400)` | faint timestamps, empty-state hints, the search icon, composer and search placeholders, `ChatMessage` copy/thumb and `ConversationList` delete buttons at rest, disabled send button (light)                 |
| `--bowman-text-subtle-dark`       | `var(--color-slate-500)` | the same hints, placeholders, controls and disabled button (dark)                                                                                                                                            |
| `--bowman-text-on-accent`         | `var(--color-white)`     | send button and primary `Button`/`IconButton` text (one value, both modes)                                                                                                                                   |
| `--bowman-danger`                 | `var(--color-red-600)`   | selected thumbs-down and `ErrorBoundary` icon glyph text, `ConversationList` delete-button hover, `TextField` error text and border, `error` `Notice` icon and border (light)                                |
| `--bowman-danger-dark`            | `var(--color-red-400)`   | the same danger text (dark)                                                                                                                                                                                  |
| `--bowman-danger-soft`            | `var(--color-red-100)`   | selected thumbs-down chip and `ErrorBoundary` icon circle background (light)                                                                                                                                 |
| `--bowman-danger-soft-dark`       | `rgba(127, 29, 29, 0.3)` | the same danger surfaces (dark); the `red-900/30` and `red-900/20` fills collapse to this one fallback                                                                                                       |
| `--bowman-success`                | `var(--color-green-600)` | copied check mark and selected thumbs-up text, `success` `Notice` icon and border (light)                                                                                                                    |
| `--bowman-success-dark`           | `var(--color-green-400)` | the same success text (dark)                                                                                                                                                                                 |
| `--bowman-success-soft`           | `var(--color-green-100)` | selected thumbs-up fill (light)                                                                                                                                                                              |
| `--bowman-success-soft-dark`      | `rgba(20,83,45,0.3)`     | the same fill (dark)                                                                                                                                                                                         |
| `--bowman-danger-fill`            | `var(--color-red-600)`   | `danger` `Button`/`IconButton` fill (light)                                                                                                                                                                  |
| `--bowman-danger-fill-dark`       | `var(--color-red-600)`   | the same fill (dark)                                                                                                                                                                                         |
| `--bowman-danger-fill-hover`      | `var(--color-red-700)`   | `danger` `Button`/`IconButton` hover (light)                                                                                                                                                                 |
| `--bowman-danger-fill-hover-dark` | `var(--color-red-700)`   | the same hover (dark)                                                                                                                                                                                        |
| `--bowman-text-on-danger`         | `var(--color-white)`     | `danger` `Button`/`IconButton` text (one value, both modes)                                                                                                                                                  |
| `--bowman-info`                   | `var(--color-blue-600)`  | `info` `Notice` icon and left border (light)                                                                                                                                                                 |
| `--bowman-info-dark`              | `var(--color-blue-400)`  | the same icon and border (dark)                                                                                                                                                                              |
| `--bowman-warning`                | `var(--color-amber-700)` | `warning` `Notice` icon and left border (light)                                                                                                                                                              |
| `--bowman-warning-dark`           | `var(--color-amber-300)` | the same icon and border (dark)                                                                                                                                                                              |

In `src/styles.css` the two `rgba()` fallbacks keep the keyframe's original
spacing (`rgba(59, 130, 246, 0.1)`); inside a Tailwind class name no space is
possible, so the class strings carry the unspaced form. The dist test
normalises whitespace before comparing.

**The fallback rule.** Every token ships a default, and the default lives
only in the `var()` fallback: `src/styles.css` declares no `:root` block and
no `@theme` entry, and nothing in `dist/` assigns a `--bowman-*` value. Each
site reads its token as `bg-(--bowman-accent,var(--color-blue-600))`, which
Tailwind v4 compiles to `background-color: var(--bowman-accent,
var(--color-blue-600))` while still emitting the referenced `--color-blue-*`
theme variable into `:root` - so a consumer that overrides nothing resolves
to the identical theme variable, byte for byte, and a consumer that
overrides one token at `:root` or on any wrapper (`.custom-theme { ... }`)
wins on plain cascade order with no specificity fight against the package.

**The boundary.** The dark-mode strategy stays the consumer's build decision,
exactly as the stylesheet spec (`specs/bowman-ui-stylesheet-entry/spec.md`)
left it. The `-dark` tokens are read by the components' existing `dark:`
variants, so whatever the consumer's Tailwind build resolves `dark:` to - the
`prefers-color-scheme` default or a class strategy - resolves the `-dark`
tokens the same way. The package adds no media query, no class selector and
no strategy of its own; a consumer setting `--bowman-accent` alone re-themes
light mode and leaves dark mode on its blue-600 fallback until it also sets
`--bowman-accent-dark`.

**Measured contrast.** The table above records no ratio, so the pairs the
form, dialog and notice components (issue 415) and the accent fills (issue 417) paint are measured here, from
Tailwind v4's palette for the fallbacks. Every text pair meets WCAG 2.2 AA
(4.5:1) and every icon, tone border, control border and focus ring the 3:1
non-text minimum, in both modes. A consumer who overrides a token owns the
ratio it produces.

| Pair                                                     | Light   | Dark    | Minimum |
| -------------------------------------------------------- | ------- | ------- | ------- |
| `TEXT_ON_DANGER` on `DANGER_FILL`                        | 4.76:1  | 4.76:1  | 4.5:1   |
| `TEXT_ON_DANGER` on `DANGER_FILL_HOVER`                  | 6.42:1  | 6.42:1  | 4.5:1   |
| `DANGER` (`TextField` error text) on surface             | 4.76:1  | 6.17:1  | 4.5:1   |
| `TEXT_MUTED` (`TextField` hint) on surface               | 4.77:1  | 6.79:1  | 4.5:1   |
| `TEXT_STRONG` (`TextField` label and input text)         | 17.84:1 | 16.28:1 | 4.5:1   |
| `CONTROL_BORDER` (`TextField` border)                    | 4.77:1  | 6.79:1  | 3:1     |
| `DANGER_BORDER` (invalid `TextField` border)             | 4.76:1  | 6.17:1  | 3:1     |
| `TEXT_BODY` (panel, card and notice body) on surface     | 10.34:1 | 14.49:1 | 4.5:1   |
| `TEXT_STRONG` (panel, card and notice heading)           | 17.84:1 | 16.28:1 | 4.5:1   |
| `TEXT_BODY` on `SURFACE_HOVER` (hovered card body)       | 9.88:1  | 11.90:1 | 4.5:1   |
| `TEXT_STRONG` on `SURFACE_HOVER` (hovered heading)       | 17.05:1 | 13.37:1 | 4.5:1   |
| `TEXT_MUTED` (`KeyValueList` term)                       | 4.77:1  | 6.79:1  | 4.5:1   |
| `TEXT_STRONG` (`KeyValueList` value)                     | 17.84:1 | 16.28:1 | 4.5:1   |
| `info` icon and border on surface                        | 5.26:1  | 6.77:1  | 3:1     |
| `success` icon and border on surface                     | 3.22:1  | 10.05:1 | 3:1     |
| `warning` icon and border on surface                     | 5.05:1  | 12.34:1 | 3:1     |
| `error` icon and border on surface                       | 4.76:1  | 6.17:1  | 3:1     |
| `TEXT_SECONDARY` (ghost close, dismiss and submit icons) | 7.56:1  | 6.79:1  | 3:1     |
| `FOCUS_RING_COLOR` on its `RING_OFFSET`                  | 3.76:1  | 6.77:1  | 3:1     |
| `TEXT_ON_ACCENT` on `ACCENT_BG` (send and primary fills) | 5.26:1  | 5.26:1  | 4.5:1   |
| `TEXT_ON_ACCENT` on `ACCENT_BG_HOVER` (hovered fills)    | 6.82:1  | 6.82:1  | 4.5:1   |
| `ACCENT_DOT` (thinking dots) on surface                  | 5.26:1  | 3.40:1  | 3:1     |

Decisions:

1. **Defaults live only in `var()` fallbacks; the stylesheet declares no
   token block.** A `:root { --bowman-accent: ... }` in `dist/styles.css`
   would set a cascade-order trap - a consumer's own `:root` override wins
   or loses depending on which stylesheet its bundler emits first - and
   would fix the override's scope at `:root`. With fallbacks only, a
   consumer can scope an override to any wrapper and the package never
   competes.
2. **Dark-side tokens are separate names with a `-dark` suffix**, read by the
   `dark:` variant each site already carried. The rejected alternative was
   eight tokens, one name per role with a mode-specific fallback on each side
   (`dark:bg-(--bowman-accent,var(--color-blue-600))`): fewer names, but a
   consumer could then set only one value per role and would have to write
   its own dark selector to get a second - re-deriving the very strategy
   this package refuses to choose. Separate names cost seven extra rows in
   the table and nothing at runtime.
3. **One token per distinct role-and-shade that existed - fifteen theme tokens, fifty-three
   with the neutral roles of decision 12 and the semantic roles of decision 6.**
   Byte-for-byte fallbacks forbid deriving tints: blue-50 is not
   `color-mix(blue-500 10%, white)`, so the circle's tint and border, the
   glow and the pulse outline each need their own name. The issue described
   `--bowman-accent` as "today blue-600"; measured against the components it
   is blue-500 in light mode and blue-600 in dark, with the hover pair the
   other way round (`hover:bg-blue-600 dark:hover:bg-blue-500`), and the
   byte-for-byte rule forced the table to say what the code said, not what
   the issue assumed. Issue 417 later moved the accent to blue-600 in both
   modes and both hovers to blue-700, because white text on blue-500
   measured 3.76:1; the measured-contrast table records the new pairs.
4. **The class strings live once, in the internal module
   `src/theme/tokens.ts`.** One `export const` per class string, so each
   token name and its fallback are declared in exactly one TypeScript file
   and every component imports the constant. Not exported from
   `src/index.ts`: the public-API snapshot does not move, and
   `dist/index.js` re-exports nothing from it. The reasons are mechanical:
   the focus-ring string is over 100 characters and appears at four sites in
   `ChatMessage.tsx` alone, so inlining it would trip
   `sonarjs/no-duplicate-string` (threshold 3) inside a file and the jscpd
   zero-clone gate (decision 12) across its importers. The module carries no
   `"use client"` (no trigger under decision 1) and one-line comments only.
5. **Active-row emphasis has its own pair, `--bowman-active` and
   `--bowman-active-dark`, with slate defaults.** The default stays neutral
   and a theme may tint it. As first recorded only the two backgrounds were
   tokenised and the row's label colours (`text-slate-900`, `dark:text-white`
   on the sidebar item) stayed palette-mapped. Amended 2026-09-22 under issue
   146, recording issue 102: the label reads `--bowman-text-strong` and its
   `-dark` twin (decision 6), so the constraint that follows is the consumer's
   to honour across two tokens:
   `--bowman-active` must contrast with `--bowman-text-strong` in light mode
   and `--bowman-active-dark` with `--bowman-text-strong-dark` in dark mode,
   or the active label loses its contrast.
6. **Neutral chrome: ten role pairs are tokenised, the long tail stays
   palette-mapped.** Amended 2026-09-10 (the first PR under issue 210 tokenised
   no neutral at all). A neutral site qualifies for a role when its light
   and dark utilities both equal the role pair's fallbacks; a site that
   matches on one side only keeps its palette classes on both, so no site is
   ever half-themed. Amended 2026-09-11, a recorded exception: the library
   paints `--bowman-text-body` on every region it lays out for consumer
   content, so a plain string reads on a dark surface instead of inheriting
   the page colour. That is the `AppShell` mobile header row, drawer
   close-button row and main region, and the `AppSidebar` brand row, children
   scroll region and footer row - each carried no text utility before. Only
   the body text is painted; these regions' backgrounds stay palette-mapped by
   the rule below (the main region's `bg-white` / `dark:bg-slate-950` is listed
   there). Amended 2026-09-22 under issue 109: the two `AppShell` wrappers
   around `renderSidebar` output - the desktop rail and the mobile drawer
   container - join the list, so content a consumer returns directly from
   `renderSidebar` reads too; `AppSidebar` paints its own regions either way.
   The drawer container is the painted element rather than a new wrapper
   around the slot, because `AppSidebar` fills the drawer as its direct
   `flex-1 min-h-0` child. The ten pairs: `--bowman-surface` (`bg-white` /
   `dark:bg-slate-900`), `--bowman-surface-hover` (`hover:bg-slate-50` /
   `dark:hover:bg-slate-800`), `--bowman-control-hover` (`hover:bg-slate-100`
   / `dark:hover:bg-slate-800`), `--bowman-border` (`border-slate-200` /
   `dark:border-slate-800`), `--bowman-ring-offset` (`focus:ring-offset-white`
   / `dark:ring-offset-slate-900`) and the five text tiers `--bowman-text-strong`
   (slate-900 / slate-100), `--bowman-text-body` (slate-700 / slate-200), `--bowman-text-secondary` (slate-600 / slate-400),
   `--bowman-text-muted` (slate-500 / slate-400) and `--bowman-text-subtle`
   (slate-400 / slate-500, the placeholders included). Everything non-text stays
   palette-mapped by this rule and is listed so no cleanup PR "finishes" it:
   the shell ground (`bg-slate-50` / `dark:bg-slate-950`) and main region
   (`bg-white` / `dark:bg-slate-950`), the avatar circles' rest state
   (`bg-white` / `dark:bg-black` with `border-slate-200` /
   `dark:border-slate-700`), the user avatar and code chips (`bg-slate-200` /
   `dark:bg-slate-700`, `bg-slate-100` / `dark:bg-slate-800`), the inverse
   surfaces of `Toast` and `ErrorBoundary`'s retry button (`bg-slate-900` /
   `dark:bg-slate-100`, deferred with their text per issue 105 below), the
   mobile overlay (`bg-black`), the `Dialog` and `ConfirmDialog` overlay's
   dim (`bg-black/50`, the drawer backdrop's utility, issue 415), the
   `border-slate-300` / `dark:border-slate-600`
   dividers, `ChatMessage`'s `dark:ring-offset-slate-950` and the skip link's
   focus surface (`focus:bg-white` / `dark:focus:bg-slate-900`). Ring width,
   offset and outline classes beside each colour token stay at every site
   untouched.

   Amended 2026-09-11 under issue 101, the epic that flips this stance for text
   (distinct from the brand-row exception recorded above on the same date):
   every text colour the library paints becomes a role a consumer can override,
   so the text half of the long tail leaves it. Most sites fold into an
   existing role; four take a new role (strong, on-accent, success, danger);
   three surface-bound sites stay palette-mapped as recorded exceptions at the
   end. The reversal is split across seven child PRs, each following the
   decision here so no child re-decides, and the token count moves only in the
   children and only for the new roles. Where a folded or unified shade differs
   on one side from the role it joins, the owning child records the one-step
   shift. The roles:

   - **Strong text** (issue 102): `--bowman-text-strong` and its `-dark` twin,
     light `slate-900`, dark `slate-100` - the median of the `white` / `-100` /
     `-200` dark sides the strong sites carry today, since no single pair
     exists. `ChatMessage`'s message body (`text-slate-800` /
     `dark:text-slate-100`) joins this role, not `--bowman-text-body`: its dark
     side already equals `slate-100`, and its light side moves `slate-800` to
     `slate-900`, one step darker and higher-contrast, where `--bowman-text-body`
     would have lightened it. The ghost-button, nav-item and skip-link
     hover/focus text join the role too.
   - **Label text** (issue 103): folds into the existing
     `--bowman-text-secondary`, no fifth text tier. The three `slate-600` /
     `slate-300` label sites that sit on the panel ground - the assistant name,
     the `ThinkingTrace` content and the `ToolActivity` tool name - read
     `--bowman-text-secondary` (`slate-600` / `slate-400`); the light side is
     exact and the dark side dims one step, `slate-300` to `slate-400`, still
     well clear of AA against that ground. The `ConversationList` badge does
     NOT fold: on its own `dark:bg-slate-700` chip `slate-400` is about 4.1:1
     for its `text-[10px]`, under the 4.5:1 AA floor for sub-large text where
     `slate-300` clears it at about 7:1, so it stays palette-mapped beside the
     user-avatar initials - both exceptions below.
   - **Icon-control text** (issue 104): folds both states into existing roles,
     no new role. The rest colour reads `--bowman-text-subtle` (`slate-400` /
     `slate-500`), so dark rest moves from an inherited `slate-400` to
     `slate-500`; the `slate-600` / `slate-300` hover reads
     `--bowman-text-secondary` (`slate-600` / `slate-400`), dimming the dark
     hover one step. Rest subtle, hover secondary is the semantic promotion.
   - **Text on accent** (issue 105): one new role, `--bowman-text-on-accent`, a
     single `white` value for both modes, for the send and primary buttons - a
     consumer with a pale accent needs dark text on it. The `Toast` and
     `ErrorBoundary` retry-button inverse text is deferred to the exception
     below, not tokenised here.
   - **Disabled text** (issue 106): folds into `--bowman-text-subtle`
     (`slate-400` / `slate-500`, an exact both-sides match) through a
     `disabled:`-prefixed read, the `PLACEHOLDER_SUBTLE` precedent; no new role.
     The disabled send button's background (`slate-100` / `slate-800`) equals
     `--bowman-active`'s fallbacks exactly, so it reads that token under a
     `disabled:` prefix rather than a new surface role.
   - **Success** (issue 107): `--bowman-success` (`green-600` / `green-400`)
     and `--bowman-success-soft` with `-dark` twins, for the copied check and
     the selected thumbs-up. The solid unifies two shades - the thumbs-up text
     is `green-600` / `green-400`, the copied check a lone `green-500` with no
     dark variant - so adopting the role moves the check to `green-600` and
     gives it `green-400` in dark, a small change the child records. The dark
     soft fill's `/30` alpha cannot ride a token through a Tailwind modifier, so
     its fallback is a literal `rgba()`, the technique `--bowman-accent-glow`
     already uses.
   - **Danger** (issue 108): `--bowman-danger` (`red-600` / `red-400`) and
     `--bowman-danger-soft` with `-dark` twins, for the selected thumbs-down,
     the delete-button hover and the error icon. The solid unifies two shades -
     the thumbs-down and error icon are `red-600` / `red-400`, the delete hover
     a lone `red-500` with no dark variant - so the hover moves to `red-600` and
     gains `red-400` in dark. The two dark soft fills also differ (`red-900/30`
     and `red-900/20`) and collapse to one `rgba()` fallback. Both are small
     visual changes the child records.

   Three text sites stay palette-mapped as recorded exceptions, each bound to a
   surface that itself stays long-tail so that folding would break it:

   - The **`ConversationList` badge** (`text-slate-600` / `dark:text-slate-300`
     on the `bg-slate-200` / `dark:bg-slate-700` chip, `text-[10px]`): folding
     to `--bowman-text-secondary`'s `slate-400` on `slate-700` is about 4.1:1,
     under the AA 4.5 floor for sub-large text, so it keeps its palette classes.
   - The **user-avatar initials** (`ChatMessage`, `text-slate-600` /
     `dark:text-slate-200` on the `bg-slate-200` / `dark:bg-slate-700` chip):
     folding to `--bowman-text-secondary`'s `slate-400` on `slate-700` cuts the
     dark contrast from about 8:1 to about 4:1, so it keeps its palette classes.
   - The **inverse text** of `Toast` and `ErrorBoundary`'s retry button
     (`text-white` / `dark:text-slate-900` on the untokenised `bg-slate-900` /
     `dark:bg-slate-100` inverse pair): the inverse surface is deliberately
     long-tail, and tokenising the text alone would half-theme the pair, which
     is fixed together today; it tokenises only if that surface later gains a
     token.

7. **No `ThemeProvider`, no runtime, no storage, no console, no network.**
   Theming is CSS custom properties and nothing else, so the GDPR no-egress
   rule and the closed public API are untouched by design rather than by
   restraint.
8. **The composer's `/50` ring keeps its opacity modifier on the token.**
   `focus-within:ring-(--bowman-focus-ring,var(--color-blue-500))/50` makes
   Tailwind emit two branches: under
   `@supports (color: color-mix(in lab, red, red))` the ring is
   `color-mix(in oklab, var(--bowman-focus-ring, var(--color-blue-500)) 50%, transparent)`,
   identical to what `ring-blue-500/50` produced; the legacy branch drops
   the 50 % because Tailwind cannot pre-mix a `var()` at build time. That
   legacy branch is unreachable on Tailwind v4's own browser floor - Safari
   16.4, Chrome 111 and Firefox 128 all support `color-mix()` - so the
   byte-for-byte claim holds on every engine the toolchain supports.
9. **The keyframe's zero stop stays the literal `rgba(59, 130, 246, 0)`.** A
   review finding asked for a token there too, on the grounds that a theme's
   transparent stop should carry the theme's hue. Rejected: CSS Color 4
   interpolates premultiplied, so the hue of a fully transparent stop is
   inert - the animation from a transparent blue to an opaque copper is the
   same animation as from a transparent copper. Only the 50 % stop reads
   tokens (`--bowman-accent-glow`, `--bowman-pulse-outline`).
10. **The fifty-three-line comment block at the top of `src/styles.css` is the
    in-stylesheet declaration the issue asked for.** One line per token,
    `/* --bowman-accent: var(--color-blue-600) - send button, thinking dots */`,
    at zero runtime cost, because decision 1 forbids a real declaration. It
    is the one multi-line comment in the package: `max-comment-lines` (§ Lint
    guardrails decision 9) reads TypeScript through ESLint and never sees
    CSS, and the dist test parses the block - the token set it declares must
    equal the set of `var(--bowman-...)` reads across `dist/theme/tokens.js`
    and `dist/styles.css`, and every read must carry a non-empty fallback -
    so the block cannot drift from the code. A new token is a table
    row here, a comment line there and a constant in the module, in one PR.
    Amended 2026-09-22 under issue 186: the count CLAUDE.md invariant 13
    quotes is read by the same dist test and must equal the block, so that
    sentence cannot lag a token PR either. Amended 2026-09-23 under issue
    212: the same test derives the count's word from the block and reads it
    where the prose spells it - this section's opening sentence, decision 3
    and this decision, the theming spec's four sentences and the Styling row
    of .specify/spec.md - so those cannot lag either; the breakdown by group
    is still hand-kept, and the three `it` titles no longer carry the number.
11. **The styled primitives read the same tokens.** `Button`, `IconButton`,
    `PromptChips` and `SearchField` (§ Styled primitives) landed on `main`
    first with their own `focus:ring-blue-500` string in `buttonStyles.ts`,
    and whichever of the two features merged second owed the other the
    tokens; this one did. `buttonStyles.ts` now imports `ACCENT_BG`,
    `ACCENT_BG_HOVER`, `BORDER`, `DANGER_FILL`, `DANGER_FILL_HOVER`,
    `SURFACE`, `SURFACE_HOVER`, `TEXT_BODY`, `TEXT_ON_ACCENT`,
    `TEXT_ON_DANGER`, `TEXT_SECONDARY` and `TEXT_STRONG_HOVER` from the tokens
    module and `FOCUS_RING` from `src/theme/focusRing.ts` (decision 12), so
    the primary variant is the send button's fill, the `danger` variant
    (issue 415) reads its own fill, hover and text tokens, and every
    primitive's ring is `--bowman-focus-ring`. The dist test's "no bare `blue-` utility survives"
    assertion therefore scans every built component, not a named list.

12. **The neutral roles are named for what a designer overrides, not for a
    shade.** `surface`, `surface-hover`, `control-hover`, `border`,
    `ring-offset` and the five text tiers `strong`, `body`, `secondary`, `muted`,
    `subtle` each carry one light fallback and one `-dark` fallback under
    decision 2, so a client sets ten or twenty values and never learns
    that slate-800 is both a hover and a dark border. Two roles share a dark
    fallback (`surface-hover-dark` and `control-hover-dark` are both
    slate-800) and two share a light one (`surface` and `ring-offset` are
    both white); they stay separate names because a theme may well want a
    tinted hover under a white surface. The role constants live in
    `src/theme/tokens.ts` beside the theme ones; `BORDER_MD` derives the
    sidebar's `md:` edge from `BORDER` at module load rather than restating
    the fallback. Three focus sites that carried only the dark offset
    (`AppShell`'s two drawer buttons, `AppSidebar`'s nav link) gained the
    light `focus:ring-offset` read too: its fallback is Tailwind's own
    default offset colour, so the rendered pixels are unchanged and the role
    is whole. `tests/theming-tokens-dist.test.ts` pins which built component
    imports which role, so a site drifting back to a palette utility is a
    test failure, not a silent regression.
    Amended 2026-09-22 under issue 155: the ring recipe the offset sites share -
    `focus:outline-none focus:ring-2` beside `FOCUS_RING_COLOR` and `RING_OFFSET` -
    is composed once as `FOCUS_RING` in `src/theme/focusRing.ts`, which does not
    breach decision 4's single module: it declares no `--bowman-` literal
    and no fallback, only a fragment of constants `tokens.ts` already exports,
    and the barrel does not export it. `ring-offset-2` stays at each site
    because it is not adjacent to the fragment everywhere, so every rendered
    class string is byte-identical. `RING_OFFSET` is read by that module alone
    (its component pin in the dist test is empty), and the same test pins the
    module's two imports and its six importers - `AppShell`, `AppSidebar`,
    `Card`, `ConversationList`, `PromptChips` and `buttonStyles` - so a site
    drifting back to a spelled-out ring is still a test failure. `ChatMessage`'s
    page-ground rings, `SearchField` and the skip link share no offset and stay
    as they are.
    Amended under issue 415: the same module composes a second fragment,
    `FOCUS_VISIBLE_RING` - `focus:outline-none focus-visible:ring-2` beside the
    same two imports - for the dialog panel and its scrolling body, which a
    mouse click can focus through their `tabIndex`. The colours still ride
    `focus:`, so dark mode and the `--bowman-focus-ring` overrides reach it,
    but the ring draws only under `:focus-visible`. `ModalPanel` is its only
    importer, and the dist test pins that too. Also under issue 415,
    `TextField`'s border reads `--bowman-text-muted`, the muted role's first
    use as a border colour, through the `CONTROL_BORDER` class string, which
    declares no token: `--bowman-border` is a divider colour at about 1.2:1,
    below the 3:1 a text input's boundary needs, and the muted role is the
    lightest that clears it in both modes. A consumer who recolours muted
    text recolours every `TextField` border with it; a dedicated
    control-border token is a follow-up should that coupling bite.
13. **The dark offset rides `dark:focus:`, not `dark:` alone.** A `focus:`
    utility selects at `(0,2,0)`; a `dark:` utility rides only a media query at
    `(0,1,0)`, so with `focus:ring-offset-(--bowman-ring-offset,...)` beside
    `dark:ring-offset-(--bowman-ring-offset-dark,...)` the light offset won at
    every focused site under the dark scheme and `--bowman-ring-offset-dark`
    never painted (found by the demo's token sweep, 2026-09-23). `RING_OFFSET`
    now spells the dark half as `dark:focus:ring-offset-(...)`: same specificity,
    later in the cascade, so the dark fallback and a wrapper's override both
    resolve. The jsdom pin in `tests/helpers/expect-theme-tokens.ts` names the
    stacked variant and the demo measures the focused row's offset shadow under
    `colorScheme: "dark"`.

## Styled primitives

`Button`, `IconButton`, `PromptChips`, `SearchField`, `TextField`, `Dialog`,
`ConfirmDialog`, `Notice`, `KeyValueList` and `Card` are a closed set of ten
styled components. The first four fill the slots every consumer otherwise
fills by hand - the `prompts` slot, the composer's `attachSlot`,
`AppSidebar`'s children and `footer` (issue 43); the other six serve the
screens beside the chat - an admin page, a settings page, a confirmation
before a destructive action (issue 415). `specs/bowman-ui-styled-primitives/spec.md`
and `specs/bowman-ui-form-dialog-notice/spec.md` pin the signatures and the
tests; this section records the decisions, so no cleanup PR reverses them.

- **"Styled" means Tailwind utility class names in the built file**, exactly
  as for every other component: the consumer's own Tailwind v4 build
  generates the CSS by scanning the installed `dist` through the `@source`
  line README § Styles prescribes, `dark:` variants included. `src/styles.css`
  gains nothing for them - no keyframe, no rule Tailwind cannot generate - so
  `dist/styles.css` still declares exactly the four keyframes
  `tests/styles.test.ts` pins. A primitive needing its own stylesheet rule is
  a stylesheet decision recorded here first, not a fifth keyframe.
- **The prop surface is closed: no `className`, no `style`, no render prop on
  any primitive.** A class-name escape hatch reintroduces the hand-written
  utility strings the primitives exist to retire, and Tailwind's generated
  order - not attribute order - decides between two conflicting utilities,
  so an appended class fails silently. Layout belongs to the consumer's
  wrapper: a `Button` in a `flex flex-col` sidebar column stretches to the
  column on its own, and a floating "jump to latest" `IconButton` is
  positioned by the element wrapped around it. This is § Toast's stance
  ("takes no `className`") applied to ten more components; a consumer
  needing a different shape renders its own element. The compile-time pins
  are `tests/types/primitives-type-assertions.tsx` and
  `tests/types/form-dialog-notice-type-assertions.tsx`.
- **One `ButtonVariant` union of four - `primary`, `secondary`, `ghost`,
  `danger` - shared by `Button` and `IconButton`.** The issue proposed two. `ghost`
  exists because two controls need a borderless look - the attach control
  inside the composer's dashed footer row (the issue's fifth case) and the
  chat-demo's sign-out footer button, a control the issue did not enumerate -
  and a bordered `secondary` there reads as chrome. Every variant renders its
  content centred (`justify-center` sits in the shared base classes), so a
  left-aligned sidebar control is the consumer's own element: the chat-demo
  follow-up must not expect `Button` to replace the sign-out button as-is.
  One union serves both components so a consumer never learns two
  vocabularies. `danger` (issue 415) is a solid fill for the one action on a
  screen that destroys something, on its own fill and text tokens (§ Theming);
  `ConfirmDialog`'s confirm button is always `danger`. The variant, size and
  icon class maps live once, in the
  private `src/components/buttonStyles.ts`: the barrel does not export it,
  and it carries no `"use client"` because it has no handler and no hook
  (decision 1), so the built `buttonStyles.js` stays server-safe while nine
  of the ten styled component files open with the directive. `KeyValueList`
  takes no handler and calls no hook, so it carries none.
- **`IconButton`'s accessible name is a required label, never a string
  prop.** `labels: IconButtonLabels`, whose one key `accessibleName` is
  required, keeps `IconButton` in the `labelsProp` partition and the closed
  `stringPropOnly` list at three. An icon-only button without a name is the
  defect, so no English default stands in for it and no
  `defaultIconButtonLabels` ships - the second of the five required-`labels`
  exceptions § Labels records. `TextField` follows it with a required
  `fieldLabel` and no defaults object (issue 415).
- **`PromptChips` is the intended content of `ChatMessageList`'s `prompts`
  slot, and the slot stays `ReactNode`.** Folding the chips into the list - a
  `prompts: string[]` plus an `onPromptPick` - would break the slot's type
  for every consumer and still could not reach the composer, which is the
  list's sibling. The list renders what it is handed; the consumer wires
  `onPick` to `ChatComposerHandle.setValue`. An empty `prompts` array renders
  nothing, so the slot can be filled unconditionally.
- **`SearchField` reports the raw value.** A controlled input that trimmed on
  the way out would fight the caret; `ChatComposer` trims because it clears,
  `SearchField` reflects. It ships no clear button and no debounce:
  filtering as the user types is the consumer's, and `useDebounce` already
  exists for it. An optional `onSubmit` (issue 415) adds a submit button,
  named by the `submitSearch` key, and runs the search on Enter; without it
  `SearchField` renders exactly what it did before, because some searches -
  a server query, a paid lookup - cannot run on every keystroke. It is the
  first shipped component to render `SearchIcon`; no icon is added for the
  primitives and the set stays at 23 (decision 2).
- **`Button`, `IconButton`, `SearchField`, `TextField` and `Card` are
  `forwardRef` components** under decision 4, so a consumer can focus a control - a "jump to latest"
  button, a search box behind a keyboard shortcut - without reaching into the
  DOM. `PromptChips` is a plain function component: a chip group has no one
  element to hand back. `Dialog`, `ConfirmDialog`, `Notice` and
  `KeyValueList` forward no ref either: the trap decides where a dialog's
  focus goes, and a notice's dismiss button exists only to remove it.
- **`Text`/`Typography` and layout primitives are refused.** The greeting and
  the sidebar footer are consumer prose, and a layout primitive would decide
  spacing the consumer's page already decides. `Card` (issue 415) narrows the
  refusal: it decides one inner padding and nothing about the page - no grid,
  no gap, no width - and ships for what a consumer gets wrong by hand, a whole
  surface that is one button with one accessible name and the package's
  focus ring.

## RSC fixture

`examples/rsc-fixture` is the executable proof that the `"use client"`
boundary holds for the one consumer shape the package is built for: a Next.js
App Router build compiling the packed tarball with Turbopack. It is the
**only path in the repo where `next` may appear** - in any dependency field or
import. The three checks that keep `next` out everywhere else are unchanged
by this exemption and say so where they run: `check-forbidden-imports.mjs`
reads `src/` only, the "next must be absent" CI step reads the repo root
only, and `scan-forbidden-node-modules.sh` (shared by `consumer-app.sh` and
the `rsc` job) reads the given install tree. All three run beside the fixture
in the `rsc` CI job. A
future edit that widens this exemption beyond `examples/rsc-fixture` must
amend this section first.

**No `"react-server"` export condition.** The package manifest's `exports`
gains no `"react-server"` entry, refused on purpose: the package has no
server-specific build to point it at, and mapping the condition anywhere
would replace Next's own build-time diagnostics - which name the offending
file and hook - with a less informative runtime throw, defeating the
fixture's purpose. The boundary ships as per-file directives (decision 1)
and nothing else.

**Function-valued props do not cross the server boundary.** Measured on
Next 16.3.3 (Turbopack): a server component passing `renderSidebar` to
`AppShell` fails `next build` while prerendering the page, verbatim:

```
Error: Functions cannot be passed directly to Client Components unless you
explicitly expose it by marking it with "use server". Or maybe you meant to
call this function rather than return it.
  {renderSidebar: function renderSidebar, children: ...}
                  ^^^^^^^^^^^^^^^^^^^^^^
```

The rule, recorded in README.md in the same words: a React server component
cannot pass a function across the client boundary - `AppShell`
(`renderSidebar`, `onMobileSidebarOpenChange`), `AppSidebar`
(`renderNavLink`, `onNavigate`, a `SidebarNavItem`'s `icon`), `Button` and
`IconButton` (`onClick`, and the `icon` component), `ChatComposer`
(`onSubmit`), `ChatCard` (`describeCard`, `onFeedback`), `ChatMessage` and `ChatMessageList` (`onCopy`, `onFeedback`, the
`assistantMessageFrom` label, and on `ChatMessageList` alone `renderEntryFooter`, `describeTool` and `describeCard`),
`ConversationList` (`renderLink`, `onSelect`, `onDelete`, the
`deleteConversation` label), `ErrorBoundary` (`onError`), `PromptChips`
(`onPick`), `SearchField` (`onChange`, `onSubmit`), `TextField` (`onChange`),
`Dialog` (`onClose`), `ConfirmDialog` (`onConfirm`, `onCancel`), `Notice`
(`onDismiss`), `Card` (`onSelect`), `Toast` (`onClose`) and `ToolActivity`
(`describeTool`) accept function-valued props, and `Dialog` and
`ConfirmDialog` also take `container`, a DOM element, and `returnFocusRef`, a
ref object, which cannot cross either, so an App Router consumer supplies
those props from a `"use client"` file. Functions are the
case the fixture exercises; the constraint is React's serialization boundary,
which rejects any non-serializable prop the same way. The fixture's
`app/compose/page.tsx` ships under `"use client"` for exactly this reason,
and `app/client/page.tsx` is the control proving the composition itself is
sound.

## Attribution

`AssistantChatEntry.persona` is an **opaque identifier**, never free text and
never a sentence the reader sees. The package never resolves it, never
renders it, and attaches no meaning to it: it is a key into the consumer's
`ChatMessageList` `attribution` table and nothing else. An id absent from the
table renders the default `assistantAvatar` with no name - a persisted or
replayed session can name a persona the consumer has since retired, and the
raw id must never reach the DOM.

**GDPR.** `persona` is persisted, replayed and logged wherever the session
itself is, so it must not carry a customer name, a booking number, or any
other personal data - `"billing-support"`, not `"anna-vn-7305-kp"`. The
producer owns that rule; the package cannot enforce it, exactly as § Labels
decision 5 declines a runtime guard. `ChatAttribution`'s `name` and `avatar`
are consumer chrome - the persona's own display name and mark - and carry no
customer data either: they describe who answered, never who asked.

**EU AI Act.** A named, avatared persona is still an AI system. Giving an
answer a human first name and a face does not discharge the Article 50(1)
transparency obligation and does not soften it - it makes the disclosure more
necessary, not less. `ChatMessageList`'s required `aiDisclosure` band renders
in every state and no prop removes it, `attribution` included; the
disclosure's wording belongs to the consumer's reviewed catalogue.

## README screenshots

The three README screenshots are referenced by absolute
`https://raw.githubusercontent.com/re-cinq/bowman-ui/main/docs/assets/*.png`
URL, never by repository-relative path. The README travels with the package:
npm renders it on the package page, where a relative path resolves to nothing
(`docs/assets` is not in the package `files`), while GitHub's own renderer
proxies absolute image URLs from a public repository without complaint. The
form was relative while the repository was private (anonymous raw fetches
returned 404 then; issue 36) and switched with the repository going public.
`tests/readme-images.test.ts` pins the three sources, the prefix, and that
each named file exists in the tree - a renamed screenshot fails the test
before it fails on npm.

## Lint guardrails

Codified house conventions, enforced by one repo-local plugin loaded by
relative import in `eslint.config.mjs` (no package.json, no build, no
publish), `tools/eslint-plugin-bowman/` for this repo's own rules, by the
published `@re-cinq/eslint-plugin-re-lint` package for re-cinq's generic
rules (decision 9), plus a handful of core-ESLint entries (decisions 1-7). Those are validated against committed
fixtures by `tests/eslint-house-rules.test.ts`, judged by the exact committed
config via `--no-ignore` (the same mechanism the Labels and duplication
fixtures use). `tools/**` sits outside the coverage include
(`vitest.config.ts`), so those fixtures are the rules' only proof: the
egress and prop-mutation fixtures pin the exact reported line and api or
name per shape, absence included, which is what let the member-expression readers
(`identifierName`, `memberPropertyName`) move into the one shared
`tools/eslint-plugin-bowman/ast.mjs` with the fixtures untouched (issue
184). Decision 8's third-party `react-hooks` rules carry no such
fixture: they are validated by the three exempt components' own behavioural
tests.

Decisions:

1. **Named exports only in `src/`.** The public surface is `export const`,
   so a rename is a compile error in every consumer instead of a silent
   aliasing. Enforced as an `ExportDefaultDeclaration` selector that rides
   in every `no-restricted-syntax` overlay - a later overlay replaces the
   whole array, so the selector is spread into each one rather than added as
   a fourth object.
2. **A condition chains at most two boolean operators at the sites where
   conditions live inline** (`bowman/max-boolean-operators`): `if`/loop
   tests, ternaries, JSX conditional renders, variable initialisers and
   assignments. Anything denser is lifted into a named predicate -
   `isCopyChord` and `hasModifier` in `ChatMessage.tsx` are the founding
   examples. Return statements and arrow-function bodies are deliberately
   NOT counted: they are where the named predicate lives, and the name is
   the fix - counting them would put the extraction itself over budget
   (`isCopyChord` legally chains four operators for exactly this reason).
   The accepted cost: a dense return inside a vaguely-named function passes,
   and the function name is the reviewable surface there. `??` is
   value-selection, not branching, and never counts.
3. **No catch-as-control-flow** (`bowman/no-catch-as-control-flow`). A catch
   that swallows the error and fabricates a return value from a call is an
   `if` in disguise. Sentinel fallbacks (`catch { return null; }`) stay
   legal.
4. **No network egress in component code** (`bowman/no-network-egress`). The
   privacy contract is enforced at runtime by the `tests/setup.ts` traps and
   at the dependency level by `scripts/check-forbidden-imports.mjs`; the
   lint rule is the review-time backstop that names the violation before a
   test ever runs. Denylisted channels: `fetch` (bare or via
   window/globalThis/self), `new WebSocket/EventSource/XMLHttpRequest`,
   `navigator.sendBeacon`. A member is read by its identifier, by its
   computed string spelling or by a computed template literal without
   substitutions, each reporting under the identifier form
   (`new window["WebSocket"]` reports `new window.WebSocket`, issue 211;
   ``window[`fetch`]`` reports `fetch`, issue 237). A computed property of
   any other shape (a template with substitutions, ``window[`fe${"tch"}`]``,
   an identifier, a number) and a private name pass the rule; the
   substitution template and a private name are pinned as unreported by the
   fixture - a recorded limit, with the runtime traps behind it.
5. **Props are read-only** (`bowman/no-prop-mutation`). Data flows down as
   arguments; changes flow up via callback props. Scope-based, so a local
   sharing a prop's name never trips it; only the first parameter is props,
   leaving a `forwardRef` second argument and its `.current` writes alone.
   Reads members the same way as decision 4: a computed string mutator or
   wrapper callee (`props.items["push"](0)`, `React["memo"](...)`) is
   reported like its identifier spelling, and the mutated expression is
   printed as written (`props["counts"]["push"](0)` reports
   `props["counts"]`; issue 211), and so is a substitution-free template
   callee (``props.counts[`push`](0)``; issue 237); a template callee with
   substitutions and a private name pass and are pinned as unreported by
   the fixture.
6. **Styling lives in the stylesheet** (`re-lint/no-inline-styles`), with one
   passing shape - an object of nothing but CSS custom properties, because
   the styling rules then still live in the stylesheet reading the variable.
   The rule is the package's since 2026-09-08: bowman's own port existed only
   because lore's fired under a hardcoded `/apps/web-ui/` path marker, and
   re-lint 1.0 replaced that with a `files` scope; the committed fixtures
   then proved the package's copy catches the computed-width violation,
   passes the custom-properties-only object, and over `src/` fires on nothing
   but the two exempt components, so the port was deleted.
   Two components are exempted by path in `eslint.config.mjs`, each a
   recorded decision asserted by its tests, not tolerated drift:
   `ConversationList` (the per-character typewriter animation is data, one
   opacity per character) and `ThinkingDots` (the per-dot stagger is data,
   one delay per dot). Visually hidden text is one stylesheet rule,
   `.bowman-sr-only` in `src/styles.css`, shared by the markdown notice, the
   `Toast` live region, `ConversationList`'s plain title,
   `useFocusGroups`' announcement region, the `ChatComposer` busy hint and
   `ConfirmDialog`'s busy status region (issue 415); issue 5 retired the three inline
   copies and with them the "works with no consumer stylesheet" argument,
   since README already requires `./styles.css` of every consumer. The one
   other hiding idiom is `AppShell`'s skip link, which uses Tailwind's
   `sr-only` with `focus:not-sr-only` because it must become visible on
   focus. `tests/styles.test.ts` fails on a hand-written clip literal in `src/`
   and on the stylesheet losing the rule.
7. **House style is autofixable and repo-wide**: `curly` ("all") plus
   `@stylistic/padding-line-between-statements` (blank line before returns
   and control flow, after the import block and declaration groups).
   Prettier neither inserts nor removes single blank lines between
   statements, so `eslint --fix` followed by `prettier --write` reaches a
   fixed point. Pinned like every other guardrail: the house-style fixture
   in `tests/eslint-house-rules.test.ts` fails with both rule ids.
8. **`react-hooks`'s `refs` and `set-state-in-effect`.** The
   recommended-latest set fires exactly six times, all at three documented,
   test-asserted render patterns and nowhere else, so the two rules are
   adopted and those three sites are exempted by path in `eslint.config.mjs`,
   each a recorded decision rather than tolerated drift: `ChatMessage`'s
   monotonic entry-id thinking-indicator latch (a ref read and written during
   render, keyed by `entry.id` and idempotent) and `useSidebarState`'s
   `storedOpenRef` latest-value read are exempted from `refs`; `Toast`'s
   empty-then-filled live region, seeded in a mount effect so its text is
   reliably announced, is exempted from `set-state-in-effect`. As with
   decision 6 the exemption is file-wide, the accepted cost being that a
   genuinely unsafe ref or effect later added to one of these three files
   would pass.

9. **The generic subset of re-cinq's lint rules comes from the published
   `@re-cinq/eslint-plugin-re-lint` package.** It is the home lore's plugin
   was extracted into on 2026-09-08 (re-cinq/re-lint, Apache-2.0, built and
   versioned), so the rules run from `node_modules` under the `re-lint`
   plugin key, wired by hand in `eslint.config.mjs` rather than through the
   package's `recommended` preset: an upstream addition is a decision here,
   never a rule that switches itself on, and an upstream change arrives as a
   lockfile bump reviewed like any dependency. Seven run at error over
   `src/**`: `no-nested-if`, `no-nested-loop`, `no-vague-names`,
   `prefer-early-return`, `no-reexport-only-module` (adopted 2026-09-07 at
   zero sites - `index.ts` and `icons/index.tsx` are the exempt barrels),
   `max-comment-lines` at the package's `max: 1` after an 84-site sweep - a
   comment in `src/` is one line stating the constraint the code cannot show;
   rationale essays live in this file or the feature specs, and hook usage
   examples live in README § Hooks - and `no-forwarding-class`, which is
   inert by construction: it needs type information and the config gives it
   none (see "Type-aware rules" below), so it is a placeholder for the day
   that decision flips, not a guardrail. `prefer-enforce-true` was dropped
   with the switch: the package's rule reports nothing without an
   `enforceModule` option naming the helper its fix would import, this
   library ships no such helper, and `src/` carries no `throw` at all after
   the 18-site sweep that adopted it, so it is vacuous here on the same terms
   as `require-fetch-timeout`. The eighth, `no-dead-md-links`, runs at error
   over every `*.md` the linter reaches through `@eslint/markdown`'s
   `markdown/gfm` language (adopted 2026-09-07 at zero live sites): a
   repo-relative markdown link must land on a file, because a rename sweep
   rewrites a dead link as faithfully as a live one. Its one recorded
   exception is a scoped disable in
   `specs/bowman-ui-assistive-technology-pass/spec.md` around the seven
   links to `docs/accessibility/at-pass-<date>.md`, the record a human
   writes after the pass - owed, not missing, as that spec says. Adopting a
   markdown-language block forced the JavaScript presets, parser options and
   react-hooks rules at the head of `eslint.config.mjs` under a script-file
   glob: a global config object also reaches the markdown block, where core
   JavaScript rules crash on a markdown source. The rules carry no local
   fixtures (they are tested upstream), the same trade recorded for
   `react-hooks` in decision 8.

   Until the package existed the same rules were byte-for-byte mirrors under
   `tools/eslint-plugin-lore/`, policed in CI by a sync script that fetched
   each file from lore's main and failed on drift or on an undecided upstream
   rule - chosen over an npm or git install because lore's plugin was a
   private, unbuilt package inside a monorepo. Publication voided every
   reason for the mirror. Bowman's four overlapping ports stay bowman's for
   the reason the rejected list below gives.

10. **Lore's spec-segmentation domain comes from the same package, and
    `check:spec-links` runs it.** A statement's `([validated by](...))` link
    counts as coverage only when it sits in that statement's TRAILING
    parenthetical; lore's spec-coverage job reports every other test link as
    `non-trailing-link`, and with no local check the defect kept regenerating
    (issues 2 and 7). Rather than reimplement the segmentation and guess at
    agreement, `scripts/check-spec-links.mjs` imports `segmentStatements` and
    `findMisplacedCoverageLinks` from
    `@re-cinq/eslint-plugin-re-lint/spec/*.js`, the package's vendored copy
    of the upstream spec domain, so the local verdict is the platform's own by
    construction. It is the local counterpart of lore's spec-coverage-validate
    job: one line per misplaced citation, a `misplaced: N across M specs`
    summary, exit 1 on any finding. Until 2026-09-08 the domain was a
    byte-exact mirror of the upstream TypeScript under `tools/lore-shared/`, run
    under `--experimental-strip-types` behind a module-resolve hook that
    mapped the upstream `.js` specifiers onto the `.ts` files; the package ships
    built JavaScript, so the hook, the flag and the Node 22.6 floor it
    implied are gone.

11. **Spec status and lead paragraphs are ESLint rules; `check:spec-status`
    keeps what a rule cannot express.** Issue 17 asks for three lint-time
    checks over `specs/**/spec.md` and `adrs/**`: every testable statement
    carries a trailing `([validated by](...))` link, every doc opens with a
    lead paragraph, and every doc declares a lifecycle status its own link
    coverage entitles it to claim. The package ships all three as rules.
    `re-lint/require-intro-paragraph` runs at error over `specs/**/spec.md`
    and `adrs/*.md`, and `re-lint/require-status-matches-coverage` over
    `specs/**/spec.md` alone, both pinned against the invented docs under
    `tests/fixtures/spec-status/` by `tests/eslint-spec-docs.test.ts` through
    the same `--no-ignore` mechanism as the house rules.
    `scripts/check-spec-status.mjs` keeps two jobs, reading `parseDocStatus`
    and `unlinkedTestableStatements` from the package's `spec/*.js` exports:
    its default run requires every ADR's frontmatter `status:` to parse, and
    `--coverage` reports the unlinked statements.

    Two decisions shape the split:

    - **Statement links are a report, not a gate.** 421 testable statements
      across the corpus carried no link when this landed, and the repo lints
      at zero warnings, so `require-statement-links` stays off (a `warn`
      would be red under `--max-warnings 0`). The count lives behind
      `--coverage`, which lists every unlinked statement and always exits 0;
      the backfill is the sweep tasks' work, and turning it red on day one
      would only mean disabling it.
    - **ADRs are exempt from the coverage tier, not from the other two.** Lore
      folds `accepted` into `shipped`, so an ADR carrying `status: accepted`
      and no test links would be demanded to link every statement it makes -
      the wrong ask of a decision record. The tier rule is therefore scoped
      to specs by its `files` glob, and the script carries the ADR half the
      rule would otherwise have given for free: a parseable status.

    Until the package, the three rules were recorded as excluded because
    they imported an unpublished shared package, their pure parts
    were mirrored under `tools/lore-shared/` and
    `tools/eslint-plugin-lore/rules/lib/` behind a local shim, and the script
    held all three verdicts. The package vendors that domain, so the rules
    run as rules.

12. **The jscpd gate covers the whole tree at zero clones.** It began as a
    4% ceiling over `src` and `tests`, which a bare `npx jscpd .` showed to be
    a gate over the wrong scope: `src/` had no clones at all, while the same
    six routines were hand-copied across the test suites (source-hygiene
    assertions, built-file directive and pack checks, script runners, ESLint
    fixture linting, focus-environment stubs), two scripts each carried their
    own `listSourceFiles`, and the workflow jobs repeated one setup block. The
    copies now live once, in `tests/helpers/`, `scripts/lib/` and the
    `setup-node-install` composite action (issue 157 later folded three more
    directory walks and the Lore scripts' Vitest report runner into the same
    homes, and issue 153 the `tsc --ignoreConfig` spawn behind all twelve
    `tests/types/*-type-assertions.*` compiles, a clone jscpd never
    saw because each copy sat under its floor), and the gate holds the tree
    there: `path` is the repo, `threshold` is 0, and a red check is fixed only
    by extracting a helper. Three inputs are ignored because they are not code
    and cannot be deduplicated: `**/package-lock.json` (generated, the same
    packages resolved in three trees), `**/*.md` (jscpd's markdown tokenizer
    reports AGENTS.md as a clone of itself at identical lines, the spec header
    tables are mandated by decision 11, and THIRD-PARTY-NOTICES.md must quote
    licenses verbatim), and `tests/fixtures/**` (golden fixtures duplicate by
    design).
    A jscpd baseline file was rejected: with zero clones an empty baseline
    equals threshold 0, and a baseline exists to grandfather clones, which is
    the opposite of the gate's purpose.
13. **Test files compile under `tsc` too, through a second config.** The
    root `tsconfig.json` includes `src/` only, vitest transpiles without
    checking, and decision 9 keeps the lint stack type-blind, so until
    issue 140 no `tests/**/*.test.ts(x)` was ever compiled. `npm run
typecheck` now runs `typescript7` twice: `tsconfig.json`, then
    `tsconfig.tests.json`, which extends it with `include: ["tests"]`,
    `noEmit`, `rootDir: "."`, an explicit `types` list (`node`,
    `vitest/globals`, `@testing-library/jest-dom/vitest`) and `allowJs`
    (tests import `scripts/lib/*.mjs`; `checkJs` stays off, so an untyped
    helper's return needs a JSDoc `@returns`). Two exclusions:
    `tests/fixtures` (golden inputs, broken by design; an imported one such
    as `golden-icons.tsx` still compiles) and `tests/types/*-type-assertions.*`
    (compiled against dist by the `tsc --ignoreConfig` spawn the `*-dist`
    tests share as `expectTypeAssertionsCompile` in `tests/helpers/`,
    `@ts-expect-error` fixtures included). No test may import
    `dist/` by a literal specifier: CI typechecks before it builds, so
    tests/public-api.test.ts and tests/forward-ref-components.test.ts load the
    built barrel through a runtime path.
    src's compile environment is unchanged - `tsconfig.json` declares no
    `types`, and neither compiler auto-includes `@types/*`.
    tests/typecheck-contract.test.ts pins the script and checks the compiled
    program against the test files on disk.
14. **Spec links are re-anchored by test title and merge-base hunks, and CI
    only checks.** A `#Lnn` link drifts the moment its cited file gains or
    loses a line above it (issues 36 and 37). `re-lint-reanchor`
    (`npm run reanchor`) heals it deterministically. A link labelled
    `[validated by <test title>]` into a test file moves to the line of the
    one `it()`/`test()` carrying that title, because a title survives every
    edit to the test body that a line number does not. An anchor on a line
    inside the test's body is first mapped through the hunks below and kept
    there while it still lies inside the test. Every other link -
    the untitled `[validated by]`, `[Lnnn]` and descriptive labels, and every
    link into a script, README, doc, workflow or config - is paired with its
    copy in the merge base's markdown (lines compared with their line numbers
    blanked, so the command's own rewrites never unpair them) and mapped
    through the cited file's `git diff -U0` hunks from that merge base.
    Reading the merge-base copy is what makes a second run a no-op. During an
    uncommitted merge the working tree already holds `MERGE_HEAD`'s side, so
    the baseline is `git merge-base <base> HEAD MERGE_HEAD`; against the
    pre-merge merge base, every link the merged side had already moved read
    as hand-edited and went unchecked. A link
    whose cited line the branch deleted or rewrote is reported for a manual
    fix, and so is a titled link whose title no test in the cited file
    carries (issue 247; until then it fell through to the hunk mapping, so a
    stale label on an untouched body line passed the check); a link the
    branch added, or whose href the branch edited by hand, is kept as
    authored. Only links into files the branch changed are touched,
    so a pull request never carries unrelated spec churn; `--all` sweeps
    every titled link for a deliberate cleanup. The rot check (issue 46) and
    the `[Lnnn]` label sync (issue 18) carry over unchanged and ignore scope.

    The first implementation, `scripts/reanchor-spec-links.mjs`, replaced
    `scripts/repoint-spec-anchors.mjs`, which found each anchor's cited
    content from the base ref in the working copy and broke ties by
    surrounding context. Three of its behaviours are gone with it. The
    content search, and the ambiguity failure a file of repeated blocks
    produced, gave way to hunk mapping, which has no ties to break. The
    `retargeted (not checked)` report, and its warning for a retarget into an
    unchanged file, became "kept as authored": a hand-edited href is detected
    per link by comparing it with its paired merge-base href. The whole-spec
    skip when a spec's ordered anchor set differed from the base became
    per-link pairing, so one added or removed link no longer exempts every
    other link in that spec from the check.

    CI runs `npm run reanchor:check` and never commits the healed links
    itself. A bot commit would be unsigned under the repository's signed-commit
    rule, would need a `contents: write` token this read-only workflow does
    not hold, and, pushed with `GITHUB_TOKEN`, would not retrigger CI, leaving
    the healed commit unchecked. A red check is fixed by running
    `npm run reanchor` locally and committing the result. The existing
    untitled links keep passing through the hunk mapping; relabelling them
    with test titles is a separate, later sweep.

    Amended after that sweep (PR #206): both `npm run reanchor` and
    `npm run reanchor:check` pass `--all`. Scoped to changed files, a titled
    link into a test file the branch left alone was never verified, so a
    hand-edited href there passed as authored; with `--all` every titled link
    must sit inside its test. Untitled links into unchanged files map through
    empty hunks, so the sweep adds no churn to a pull request.

    Amended by issue 262: the logic moved upstream. `npm run reanchor` and
    `npm run reanchor:check` call the `re-lint-reanchor` bin of
    `@re-cinq/eslint-plugin-re-lint`, the logic its `no-stale-spec-links` rule
    also runs, and `scripts/reanchor-spec-links.mjs` is gone, so this repo no
    longer keeps a second implementation of this decision. The package had to
    carry this decision's two guards first: a title no test carries (re-lint
    1.6.0, issue 247 above) and a title only a suite or step carries (re-lint
    1.11.0, until then a filter in the local script). The bin goes further
    than the script in four ways, none of which moved a link here. A titled
    link inside a different test's span moves to the test it names even in a
    scoped run, which `--all` already did. A bare `[<title>]` label into a test
    file follows the one test carrying that title, where the script read only
    `validated by` and `implemented by` labels as titles; a bare label naming
    no test is still mapped through the hunks. The corpus is every markdown
    file under `specs/` and `adrs/`, where the script read
    `specs/<slug>/spec.md` and `adrs/*.md`. And it reads `./`, `/` and bare
    hrefs as well as `../` ones. `tests/reanchor-spec-links.test.ts` stays,
    driving the bin, as the consumer-side pin of the behaviour this repo's
    specs and CI depend on.

15. **`require-status-matches-coverage` autofixes the status row, and
    `--fix` stays the documented command.** re-lint 1.8.0 made the rule
    `fixable: "code"`; it carried no fixer in 1.4.1 through 1.7.0, and
    upstream had withheld one deliberately. The fixer rewrites the `| Status |`
    row to whatever the coverage supports and never touches a link, so one
    `eslint --fix` turns `| Status | Shipped |` into `| Status | In Progress |`
    with the column padding preserved and nothing else in the diff. It
    resolves a mismatch by lowering the claim rather than by reporting that
    the statements are under-linked, which is the signal the rule exists to
    raise - a spec can therefore stop claiming `Shipped` without anyone
    deciding that it should. No CI job runs `--fix`, so nothing is
    auto-committed; the exposure is the local command AGENTS.md documents.

    The recommendation stands rather than being withdrawn. The autofix is
    what makes `curly`, the padding rule and the markdown rules cheap to
    satisfy, ESLint offers no per-rule way to withhold a fixer from `--fix`,
    and dropping it would cost every contributor that convenience to guard
    one row. AGENTS.md carries the caution instead: read what a `--fix` pass
    changed before committing it, and restore a status row it rewrote instead
    of accepting the downgrade. Revisit if the fixer ever reaches a second
    kind of line, where reading the diff stops being enough.

Considered and rejected:

- **Type-aware rules** (`no-floating-promises`, `no-misused-promises`,
  `await-thenable`). They run à la carte under `parserOptions.projectService`
  without `recommendedTypeChecked` and report zero violations against the
  current tree - the async surface is timers only, no data-fetching. But the
  lint parser resolves types with `typescript` `~6.0.2` (typescript-eslint
  caps its peer below `6.1.0`) while the build and shipped types come from the
  aliased `typescript7` `~7.0.2`: a type-aware verdict from the wrong compiler
  would be worse than none, for a guard that catches nothing today and adds
  `projectService` cost to every lint run. Revisit when typescript-eslint's
  peer range admits TypeScript 7.
- **A "test must import its subject" rule.** The `*-dist.test.ts` suites
  import nothing from `src/` by design - they read `dist/` - so the rule
  contradicts the test architecture.
- **Replacing bowman's remaining three ports with re-lint's originals**
  (`max-boolean-operators`, `no-catch-as-control-flow`, `no-prop-mutation`).
  Linting the committed fixtures with re-lint 1.0's copies showed each one
  missing a shape the fixtures pin: `max-boolean-operators` the JSX
  conditional chain, `no-catch-as-control-flow` the property-name
  reference, and `no-prop-mutation` the memo-wrapped anonymous component
  (it does catch the plain prop push). The three stay bowman's own;
  upstreaming those three detections and then retiring the ports is the
  eventual fix. `no-inline-styles` passed the same probe and moved
  (decision 6).

16. **A test raises no timeout of its own.** `re-lint/no-test-timeout-override`
    (plugin 1.16.0) is an error for every test file under `src/` and `tests/`:
    a timeout above 5 s as the last argument or `timeout` option of an `it`, a
    `describe` or a hook fails lint. The 13 that existed (30, 60 and 120
    seconds in `tests/lore-run-test.test.ts` and `tests/tailwind-build.test.ts`)
    were measured on 2026-12-27: the slowest of those tests takes 1.1 s and the
    hook that runs two real Tailwind builds takes under a second. A raised
    limit only hides a wait nobody meant, so a test that needs more than
    Vitest's default removes the wait instead.

## Lore test ingest

`.github/workflows/lore-tests.yml` runs this repository's own suite through the
`lore-code-trace` binary Lore serves, and that binary posts the report Lore
ingests. It is third-party code executed in CI, in a job that may ask GitHub
for the run's identity token, so how it is verified is a decision rather than a
detail.

1. **The binary is checked against the `checksums.txt` served beside it, not
   against a digest committed here.** Issue 137's third deviation from the
   onboarding template did commit one - a `LORE_CODE_TRACE_SHA256` literal, so
   that a silently replaced binary would fail the build instead of running.
   That is the stronger check, and this section is the record of giving it up
   on 2026-10-09, because it does not survive how Lore publishes.

   Lore rebuilds `lore-code-trace` from its own `main`, which merged twelve
   times in the twelve hours around this change, and serves it from
   `/dist/lore-code-trace/linux-amd64`: a path carrying no version, under
   `cache-control: no-cache`, with no `ETag`. A committed digest goes stale
   within hours, and did - `main` reddened on a rebuild, and the replacement
   digest, verified by two independent downloads agreeing with the served
   `checksums.txt`, was itself superseded eleven minutes later, before the pull
   request bumping it had finished its own checks. A pin that cannot be landed
   faster than it rots is not protection; it is a recurring red build that
   teaches whoever is on call to bump it unread, which is worse than no pin at
   all.

   What the fallback buys, stated plainly: `checksums.txt` comes from the same
   origin as the binary, so it catches a corrupted or truncated download and
   nothing else. An origin serving a substituted binary serves a matching
   checksum beside it. `lore-ingest.yml` has always verified this way, so the
   two workflows now agree rather than only one carrying the weaker check.

   Restore the pin if Lore ever serves immutable, versioned artifacts: a digest
   means something again as soon as the path it names cannot change under it.

2. **The digest is compared explicitly, never with `sha256sum -c`.** macOS
   ships a `sha256sum` that exits 0 on a malformed check line, which
   `tests/lore-ingest-workflow.test.ts` pins against the workflow that does use
   `-c`, and which is the suite's one platform-dependent failure. Here the
   expected digest is read out of `checksums.txt` with `awk` and compared with
   `[ ... != ... ]`, which behaves the same on every platform. A `checksums.txt`
   naming no `linux-amd64` leaves that digest empty and is reported as a
   mismatch, rather than comparing against an empty string and passing.

## Coverage floor

`vitest.config.ts` commits the floor inline: 100 lines, 100 functions, 100
statements and 100 branches over `src/**`, with two exclusions - `src/index.ts`,
which only re-exports, and `src/types/**`, which emits no statements for v8 to
count. The floor starts high rather than low-and-ratcheting because
characterization tests land before each component does, so every file arrives
covered; branches joined the other three at 100 under issue 152, once every
`src/**` branch was exercised. If a real component cannot hold 100, the floor
is lowered once, in that PR, with the number and reason recorded in this
section - and never again. `tests/system-contract.test.ts` (`the committed
coverage floor is at least 80 on every threshold`) reads the four numbers off
that config line and fails if the line vanishes or any number sinks below 80,
so the floor cannot disappear or collapse silently. The one-shot allowance
itself is prose: a second lowering that stays at or above 80 is a review-time
catch, not a test failure, which is why it is recorded here and not only in
the config comment.

## Seams left open on purpose

- `package.json` declares `"sideEffects": ["*.css"]`, so a stylesheet change
  (entry point, `@theme` tokens, keyframes) can land its CSS without a
  manifest change and without bundlers tree-shaking it away. This flag
  governs only module-level elimination - whether a whole module survives -
  and never reached the icon table: `createUniformIcon` does observable work
  (`Object.defineProperty`, `Object.assign`), so without a `/*#__PURE__*/`
  annotation on each call a bundler retains all 22 icons even when a
  consumer imports one. Icon tree-shaking rests on those annotations, not on
  `sideEffects`; both seams are pinned by tests - the source annotation by
  `tests/icons.test.tsx` and the bundle outcome by
  `tests/icons-dist.test.ts`.
- The public icon props type is required to exist by this record
  (decision 2 above).
