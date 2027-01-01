# Mission

> **Status: draft.** Callouts marked **Decision needed** are open
> questions, not policy.

This document says what CardReflex is for, and just as importantly,
what it isn't for. Two other documents depend on it:
[`COMPATIBILITY.md`](./COMPATIBILITY.md) uses it to decide which
behavior is protected from breaking changes, and
[`INTERFACE.md`](./INTERFACE.md) uses it to decide what the interface
should optimize for.

Audience: contributors and plugin authors. Users who want to know what
they can rely on should read [What it is](#what-it-is),
[What it is not](#what-it-is-not), and the user section of
`COMPATIBILITY.md`.

## What it is

CardReflex is an editor for competitive debate evidence. It's a fork
of [CardMirror](https://github.com/ant981228/cardmirror), and like
CardMirror it replaces the editor side of
[Verbatim](https://github.com/ashtarcommunications/verbatim), the Word
add-in most US policy, LD and PF teams use. It has the same
organizational structure, the same F-key shortcuts and the same
send-to-speech workflow, and it reads and writes the same `.docx`
files, without Word, macros or an add-in.

It's built **desktop-first, for tournament day.** The desktop app is
the tool you use in a round. The web edition is for trying CardReflex
out, or using it on a machine where you can't install software.

The name stands for what the fork adds to CardMirror:

- **.docx round-tripping.** Files go out and come back without
  anything meaningful being lost.
- **Federation.** Relays connect to each other, so sharing and
  co-editing work across servers.
- **The dynamic speech timer.**

## CardReflex is pageless

This is the most important design fact, and most out-of-scope
requests turn out to come from it.

**CardReflex edits a structured outline, not pages.** A document is a
continuous run of Pockets, Hats, Blocks, Tags and cards. The editor
works on that structure: navigating it, reordering it, sending parts
of it to a speech, reading it aloud. It has no concept of a page.

What follows from that:

- **No page layout.** There are no margins, page sizes, columns,
  headers, footers, footnotes, endnotes or section breaks. The
  importer drops them and the exporter never writes them (see
  ARCHITECTURE §19).
- **Page breaks are data, not layout.** A Pocket's page-break-before
  and hard page breaks are kept so they round-trip to Word. The editor
  shows them as faint dividers and otherwise ignores them
  (ARCHITECTURE §8).
- **Printing and PDF are renderings.** When CardReflex prints or
  produces pages, it lays the outline out at that moment. It doesn't
  model, store or promise a particular pagination. Page numbers in one
  printout aren't a property of the document.
- **Word's Web Layout is the reference, not Print Layout.** If a
  request only makes sense in Print Layout ("keep this card on one
  page", "match the page numbers in my teammate's copy"), it's out of
  scope by default.
- **Display settings are presentation.** Spacing, fonts and colors you
  choose change how the outline looks to you. They don't change the
  document, and they don't create a layout other people see.

A feature that needs pages to work has to justify itself against this
section before anything else.

## Goals

1. **Edit Verbatim documents in a fast native editor.** The desktop
   app stays fast on multi-megabyte evidence files.
2. **Round-trip with full semantic fidelity.** Files that leave
   CardReflex are visually and semantically indistinguishable from
   Verbatim's own output, and Verbatim users' files come back cleanly.
   Dropping non-Verbatim cruft on import is fine. Losing anything
   Verbatim treats as meaningful is not. Byte-for-byte equality is not
   a goal (ARCHITECTURE §3).
3. **Replace the Verbatim toolchain, then go past it.** Tools debaters
   use to work around Word's limits, such as block search, fast paste
   and cite formatting, become native features.
4. **Be reliable on tournament day.** The desktop app works fully
   offline, survives crashes, and never installs an update without a
   click (ARCHITECTURE §16).
5. **Be extensible without breaking compatibility.** Plugins and
   federation add capabilities on top of CardMirror. They don't make
   CardReflex files, shares or sessions unusable by upstream or by
   older builds.

## Relationship to upstream

- CardReflex follows CardMirror's major.minor versions and merges each
  upstream release.
- Fixes that aren't specific to CardReflex are offered upstream as
  pull requests.
- CardReflex stays compatible with upstream for files and relays (see
  `COMPATIBILITY.md`).
- If upstream goes quiet, CardReflex keeps going on its own. See the
  stall rule in `COMPATIBILITY.md` → Versioning.
- Problems with an upstream build (one that says "CardMirror" and
  wasn't downloaded from this repo) belong upstream, not here.

## What it is not

- **Not a general word processor.** There's no page layout, no
  footnotes, and no styles beyond the debate structure.
  Writing a case is in scope. Writing an essay is incidental.
- **Not a byte-exact Word clone.** CardReflex promises semantic
  equivalence, not identical bytes. Word itself isn't byte-stable
  across saves.
- **The web edition is not a tournament tool.** It's limited on
  purpose: no server features, and only best-effort input lockdown in
  read mode.
- **Not a hosted service.** Sharing and co-editing go through relays,
  which may be run by CardMirror, by CardReflex or by a third party.
  None of them has an uptime guarantee, and everything else in the app
  works without them.
- **Not a backup system.** Autosave and crash recovery protect the
  session you're working in. They don't replace keeping copies of
  files that matter.
- **Not localized**, for now. English only.
- **Not a sandbox for untrusted plugins.** v1 plugins are full-trust
  code from a curated allowlist. Permissions limit what the API offers
  a well-behaved plugin; they don't contain a malicious one.

## Usage tiers

Every way of using CardReflex falls into one of five tiers.
`COMPATIBILITY.md` assigns each tier a breaking-change level, so the
tier of a use decides how much protection it gets.

The tiers are the answer to Hyrum's law. With enough users, every
observable behavior gets depended on by someone, so whether someone
depends on a behavior can't be what decides if it's protected. **The
tier of the use decides.** A malware fix that breaks a plugin is still
a security fix, not a breaking change.

| Tier | What it covers | Protection |
| --- | --- | --- |
| **Core** | The mission | Strongest; some of it is never broken |
| **Side** | Documented features outside the mission core | Deprecated before removal |
| **Niche** | Documented surfaces used in ways nobody designed for | Changelog notice |
| **Bodge** | Undocumented internals | Best effort only |
| **Malware** | Abuse | None; closed on sight |

### Core

The mission workflows, and the contracts other software and other
people rely on:

- Editing structured evidence: the Pocket/Hat/Block/Tag/card schema,
  the F-key formatting commands, navigation and reordering.
- `.docx` round-trip with Verbatim and Advanced Verbatim.
- `.cmir` files: your saved files open.
- Send-to-speech, read mode, and tournament-offline operation.
- Card sharing and relay interop, including share and pairing codes,
  and federation between relays.
- The frozen cardmirror-bridge handshake and HTTP routes that flowing
  apps use (PLUGINS.md §4–5).

### Side

Documented, shipped features that aren't the reason CardReflex exists:

- AI features (cite formatting, OCR repair, alt text, ask-AI),
  translation, spellcheck and flashcards.
- The web edition.
- Experimental co-editing.
- The renderer plugin API, which is a draft until a sandboxed v2
  (PLUGINS.md §1–3).

> **Decision needed: keep Side, or fold it into Niche.** I recommend
> keeping it. Without it, features like AI, flashcards and the web
> edition must be either Core (protected forever) or Niche (breakable
> with only a changelog note), and neither is right for them. If Side
> goes, its features move to Niche and L3 in `COMPATIBILITY.md` merges
> into L2.

### Niche

Using documented surfaces in ways they weren't designed for:

- Non-debate documents, or file shapes far outside what debate files
  look like.
- Unusual combinations of plugins, or plugins used for things their
  permissions technically allow but no design anticipated.
- Unusual relay topologies.

These work as long as they happen to. If a change made for the
mission breaks one, the changelog says so, and that's the extent of
the promise.

### Bodge

Relying on things that aren't documented:

- Scraping the DOM, `localStorage` or the userData folder.
- Driving the UI with synthetic keystrokes or clicks.
- Depending on timing, internal module names, CSS classes, or
  CardReflex's internal `--pmd-*` variables (the documented
  `--plugin-*` theme tokens are fine).
- Hand-editing `.cmir` internals beyond what the format documents.
- Reading another plugin's state or files.

Bodges can break in any release, including through an upstream merge.
If something you need only exists as a bodge, open an issue asking for
a documented way to do it.

### Malware

Behavior that's never protected, whatever depends on it:

- Getting around consent, permission checks or the network host list.
- Collecting or sending data the user didn't agree to, or hiding
  network activity.
- Keeping access after the user revokes a permission or uninstalls a
  plugin.
- Impersonating CardReflex, another plugin or a relay in interface
  text, for example by styling plugin text to look like CardReflex's
  own dialogs.
- Exploiting an IPC, bridge or relay hole, or reading what a relay is
  only supposed to forward.
- Behavior that makes the app unreliable during a round, such as
  network calls when offline, focus stealing or surprise modals.

Closing any of these is level **L0** in `COMPATIBILITY.md`: it can
happen in any release, without a deprecation period, even if it breaks
something.

## How this feeds the other policies

- **COMPATIBILITY.md** maps each tier to a breaking-change level and
  says when each level can be broken.
- **INTERFACE.md** optimizes for Core use: dense, keyboard-driven,
  familiar to Verbatim users, and safe during a round.
- **Feature requests** are checked against this document first. A
  request that conflicts with [CardReflex is pageless](#cardreflex-is-pageless)
  or [What it is not](#what-it-is-not) needs an explicit reason to
  change this document, not just a patch.
