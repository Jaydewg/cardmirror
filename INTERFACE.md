# Interface guidelines

> **Status: draft.** Once frozen, this line becomes "Applies to
> features from 1.21.N". Callouts marked **Decision needed** are open
> questions, not policy.

These are CardReflex's human interface guidelines (HIG). They cover
how the app should look, behave and read, and how its programmatic
interfaces are named and evolved. Audience: contributors and plugin
authors.

## How this document applies

- **It's a soft, forward-only freeze.** New features follow it.
  Existing UI is not retrofitted all at once. When someone
  substantially reworks an existing surface, they bring it in line.
- **Shared building blocks are the exception.** Changing a shared
  helper such as `showConfirm` or `showToast` changes every caller,
  old and new. Treat those changes as affecting the whole app.
- **Only commit to what's proven.** A pattern becomes a rule once at
  least two features use it successfully. Until then it's marked
  *provisional* here.
- **Rules are about behavior and building blocks, not pixels.** "Use
  `showConfirm`, Esc cancels" survives a redesign. "Dialogs have 6px
  corners" doesn't, so this document doesn't say that.

## References and precedence

When guidance conflicts, this order decides:

1. **This document.**
2. **[WCAG 2.2](https://www.w3.org/TR/WCAG22/) level AA. Required**,
   not advisory: contrast, keyboard access, visible focus, and text
   alternatives. It applies to plugin UI too.
3. **The [KDE HIG](https://develop.kde.org/hig/)**, the default for
   anything this document doesn't cover. KDE designs for dense,
   power-user apps with many commands and settings: "simple by
   default, powerful when needed". Its conventions are close to Windows
   and Office, which is where CardReflex's users come from.
4. **The [Apple HIG](https://developer.apple.com/design/human-interface-guidelines/)**,
   used for principles and wording: alerts, destructive confirmations,
   and how to explain a permission request. Its visual and
   platform-specific rules don't apply.

Two more rules:

- **Editing follows Word and Verbatim.** Inside the document
  (shortcuts, selection, styles, the ribbon's commands), matching what
  a Verbatim user expects beats any HIG.
- **We copy, we don't just link.** External HIGs change over time.
  When we adopt one of their specific rules, it's written into this
  document so it stays put.

GNOME's HIG and Material Design are deliberately not references. Their
"remove options until it's simple" approach and their visual language
don't fit a dense, Office-adjacent tool.

## Settled conflicts

These are places where the references disagree, or where CardReflex
deliberately differs from them.

- **Sentence case everywhere**: buttons, menu items, dialog titles,
  settings, tabs and plugin command names. "Create linked copy of
  heading", not "Create Linked Copy of Heading". This overrides both
  KDE and Apple, which use title case, and matches almost everything
  already in the app.
- **Esc cancels** every dialog, prompt and popover, and closes the top
  one only.
- **Destructive actions are labeled with a verb**, such as "Delete",
  "Replace" or "Discard edits", never "OK" or "Yes", and are styled as
  danger.
- **Granting is never the default.** In consent prompts, Enter does
  nothing; granting takes a deliberate click. Esc means "Not now".
- **Button order.**

> **Decision needed: button order.** KDE and Windows put the
> affirmative button first (OK, Cancel). Apple puts Cancel first
> (Cancel, OK). The November discussion leaned toward KDE's order to
> match Office, but the shared `showConfirm` helper today renders
> **Cancel, then confirm**, Apple's order, and plugin dialogs go
> through the same code. Options:
> - **Keep Cancel, then confirm** (recommended). It matches every
>   existing dialog, so nothing changes, and the primary action stays
>   at the end of the row, where the eye ends.
> - **Switch to confirm, then Cancel.** It matches KDE, Windows and
>   Office, but it's a change to a shared building block, so every
>   dialog in the app moves at once.

## Part A: The app's interface

### Design for the round

CardReflex's Core user (MISSION.md) is a debater mid-tournament: under
time pressure, keyboard-driven, often on a weak laptop with no
network. Design for that first.

- **Keyboard first.** Every Core action can be done without the mouse.
  New commands get a palette entry, and a shortcut if they're
  frequent.
- **Don't interrupt.** Nothing opens a modal, steals focus or plays a
  sound unless the user just asked for something. Background results
  go to a notice, not a dialog.
- **Nothing needs the network** for Core use. Features that do use the
  network say so, gray out cleanly offline, and never block editing.
- **Read mode is sacred.** Nothing a feature does may take input or
  focus away from read mode at the podium.
- **Fast on big files.** Work that scales with document size must be
  incremental or limited to what's visible, like the spellchecker.

### Familiar to Verbatim users

- Keep Verbatim's structure names (Pocket, Hat, Block, Tag, card, cite)
  and F-key mapping.
- Prefer showing familiar Office concepts (styles, the navigation pane,
  the ribbon) over inventing new ones.
- When a native feature replaces a Verbatim macro or companion tool,
  name it so a Verbatim user can find it.

### Pageless

The editing surface has no page chrome: no rulers, no page edges, no
page numbers. Page breaks show as faint dividers. Features shouldn't
introduce page concepts into the editor (see
[MISSION.md → Pageless](./MISSION.md#cardreflex-is-pageless)). Print
and PDF previews are their own surfaces and may show pages.

### Color, theme and accessibility

- **A hardcoded color is a bug.** Every UI and document color is a CSS
  custom property. Themes switch by attributes on the document root:
  `data-theme`, `data-cvd`, `data-icons`, `data-motion`.
- **Never rely on color alone.** Pair it with text, an icon or a
  shape, so that color-vision presets and screen readers work.
- **Respect `data-motion`.** Animation is optional and short, and is
  off when the user asks for reduced motion.
- **Contrast meets WCAG AA** in light, dark and the color-vision
  palette, including user color overrides where we can check them.
- **Icons** are the generated line icons (`scripts/gen-icons.mjs`),
  painted in `currentColor`.
- Headings stay real headings for screen readers, and alt text is
  always one step away (ARCHITECTURE §15).

### Choosing a surface

| Need | Use | Not |
| --- | --- | --- |
| Quick confirmation of something the user just did ("Copied") | `showToast` (near the pointer, gone in seconds) | A dialog |
| A result or problem the user should see but needn't act on now | A notice under the status-bar ⓘ chip | A toast that vanishes before it's read |
| A decision needed before continuing | `showConfirm`, or a choice dialog | A notice |
| A destructive action | `showConfirm` with `danger` and a verb label | Undo alone, if the action can't be undone |
| Ongoing information or a tool beside the document | A side panel | A modal |
| A permission | The consent prompt (Part B) | A custom dialog |

- Use the shared building blocks (`src/editor/confirm-dialog.ts`,
  `src/editor/toast.ts`, the notices and panel hosts) instead of
  building new dialogs. If one is missing something, extend it.
- **Prefer undo to confirmation.** If an action can be undone in one
  step, don't ask first; let the user undo it.
- *Provisional:* toast duration comes from reading time, not a fixed
  number (the helper already does this).

### Writing

Drawn from Apple's guidance on alerts and KDE's on wording:

- **Sentence case** (see Settled conflicts). No trailing period on
  buttons, menu items or titles.
- **Buttons say what they do.** Use verbs: "Replace", "Keep both",
  "Open file". Not "OK", "Yes", "Submit".
- **Titles ask or state; bodies explain.** "Discard your edits?" as the
  title, and what will be lost in the body.
- **Plain words.** Say "file", not "artifact"; "share", not "payload".
  Avoid internal names (relay, PM, docUid) in user-facing text, unless
  there's no plainer word.
- **Errors say what happened and what to do next.** "This file needs a
  newer CardReflex. Update to open it." Never only a code.
- **Don't blame the user**, and don't use exclamation marks except in
  a toast celebrating a finished action.
- **Product name:** "CardReflex" in the app. Refer to upstream as
  "CardMirror" only when the difference matters.

### Desktop and web

- Features built on the shared core look and behave the same on both.
- A feature missing on web (anything server-backed) is hidden or
  explained there, never shown broken.
- Gaps found during work go in `WEB-RELEASE-TODO.md` rather than being
  fixed in passing.

### Settings

- **Defaults are the tournament-safe choice.** A setting that adds
  network activity, interruptions or risk starts off.
- Settings take effect immediately and say what they do in one line.
- An advanced setting can be tucked away. A Core one can't.

## Part B: Plugin-facing interface

This part is what plugin authors build against, so it's the part that
actually needs freezing. Changes here are **L4** in
[`COMPATIBILITY.md`](./COMPATIBILITY.md#breaking-change-levels).

### What CardReflex guarantees plugins

- **Dialogs (`ui.dialogs`)** behave like CardReflex's own dialogs: same
  button order, same Esc behavior (`choose` resolves `null`, `confirm`
  resolves as Cancel), and the plugin's name on every dialog.
  `choose` offers up to 9 choices, picked with keys 1–9.
- **Notices (`ui.notices`)** land under the status-bar ⓘ chip,
  attributed to the plugin. Reposting a key updates the same notice
  and never toasts twice.
- **Panels (`ui.panel`)** sit in the panel column on a tab that always
  shows the plugin's name.
- **Theme tokens**: the `--plugin-*` properties in PLUGINS.md → Theme
  tokens are the stable styling contract. They follow theme,
  color-vision presets and user colors. They're only ever added to.
- **Permission reasons** appear quoted and attributed to the plugin,
  under CardReflex's own description of the permission.

### What plugins must do

- **Style with `--plugin-*` tokens**, with fallbacks for older builds.
  Never use `--pmd-*` or hardcoded colors.
- **Follow Part A**: sentence case, verb labels, plain words, no
  interruptions outside a user action.
- **Ask for permissions at the moment of need**, with a one-line
  reason that says what the user gets from it.
- **Meet WCAG AA in your own UI**: keyboard reachable, visible focus,
  labeled controls.

### What plugins must never do

These are **Malware** tier (MISSION.md). They're closed when found,
with no deprecation:

- Style text or DOM to look like CardReflex's own UI, a consent
  prompt, or another plugin.
- Cover, reorder or restyle CardReflex's dialogs, notices or the
  consent prompt.
- Show a prompt on a timer or on load, to wear the user down into
  allowing.
- Take focus or input from read mode.

### The template

`plugins/_template` is what authors copy, so it has to follow this
document exactly: tokens, wording and permission requests.

## Part C: Programmatic interfaces

The rules for anything other code depends on: plugin API members,
permission and feature ids, bridge routes, relay fields, and `.cmir`
fields.

### Names

- **Permission ids** are `<namespace>.<verb or noun>`, lower camel
  case: `doc.read`, `files.pick`, `collab.shareCode`.
- **Feature ids** are `<permission or namespace>.<method>.<feature>`:
  `doc.read.formatting`.
- **Code prefixes** are `<kind><generation><flags>`: `cmshare2f`.
- A name says what it does in CardReflex's terms. It doesn't name an
  implementation (`pmNode`), a vendor or a temporary state (`new`,
  `v2`, `beta`).

### The forever-correct review

Public names, ids and file fields can't be taken back. Before one is
released, check:

1. **Naming**: does it match its neighbors' pattern and tense?
2. **Future values**: if it's a union or enum, will it hold the values
   we can already foresee?
3. **Federation and upstream**: what does an old app, an upstream app,
   or a relay without the capability do with it?
4. **Versioning**: can a newer build tell whether an older one
   supports it (`api.supports`, a capability flag)?
5. **Docs**: is it written down where COMPATIBILITY.md counts as
   documented?

Internal names (settings keys, CSS attributes, module names) get the
same review but don't need sign-off.

### Shapes

- **Additive only.** Add optional fields and new methods. Don't remove,
  rename or change the meaning of existing ones.
- **Unknown input is ignored, not fatal**, whether it's a manifest
  field, a permission id or a `.cmir` field.
- **Errors have a stable `name`** (`PluginPermissionError`) and a
  plain-language message. Code branches on the name, not the message.
- **Feature detection over version checks.** Every new optional field
  gets a feature id.

### Trust and privacy

- **Least privilege.** A permission covers one clear kind of access.
  Something destructive (`doc.delete`) is marked **Critical** and
  starts unticked.
- **Consent covers what the user sees.** If a permission's reach grows
  (new hosts, new data), it's a new permission or a new consent.
- **Network access is declared and gated** (`net.fetch` with
  `networkHosts`), and code using it handles offline gracefully.
- **Relays never see plaintext.** No interface may require a relay to
  read content.

### Shipping an interface

An interface change ships with its documentation, in the same release:

- PLUGINS.md for the plugin API, bridge and HTTP routes;
- relay/FEDERATION.md for relay and code changes;
- MANUAL.md for anything a user sees;
- CHANGELOG.md and DETAILED_CHANGELOG.md, with the breaking-change
  level if it has one.
