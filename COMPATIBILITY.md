# Compatibility and breaking changes

> **Status: draft.** Callouts marked **Decision needed** are open
> questions, not policy.

This document says what CardReflex keeps working across versions, and
when it's acceptable to break something. It builds on the usage tiers
in [`MISSION.md`](./MISSION.md#usage-tiers): the tier of a use decides
how much protection it gets.

Audience: users (the first section), then contributors, plugin authors
and authors of flowing apps.

## What we promise you

If you just use CardReflex, these are the promises:

- **Files you saved keep opening.** Every later version of CardReflex
  opens `.cmir` files written by an earlier one.
- **Your `.docx` files stay Verbatim files.** Teammates on Verbatim
  can open what you send them, and you can open what they send you.
- **A file from a newer CardReflex tells you to update.** An older
  version won't guess at a newer file or open it half-broken. It says
  the file needs a newer version.
- **Nothing installs without your click.** Update checks can be paused
  for tournaments, and an update never installs itself.
- **Sharing keeps working across versions.** A share code from an
  older version still works in a newer one. When a newer version can't
  talk to an older one, you get a message, not silence.
- **The app works offline.** No release adds a network dependency to
  editing, saving, reading or sending to speech.

The rest of this document says exactly what's behind each promise, and
the rare cases where one can bend.

## Interoperability contracts

These are the agreements CardReflex has with other software and other
copies of itself. Each one says what's guaranteed, in which direction,
and how a mismatch is detected. They're all **Core** tier.

### `.cmir` files

- **Older files, newer app:** guaranteed. A reader accepts every
  `formatVersion` up to its own. Legacy uncompressed files keep
  opening; the reader detects gzip or plain text from the first two
  bytes (ARCHITECTURE §3, `src/native/index.ts`).
- **Newer files, older app:** refused clearly. A file whose
  `formatVersion` is above the reader's gets an error naming both
  versions and saying to update. It isn't opened partly.
- **Unknown fields** inside a supported version must be ignored on
  read, never treated as an error. New optional fields therefore don't
  need a `formatVersion` bump.
- **Plugin data** in the `plugins` block belongs to each plugin.
  CardReflex keeps it but doesn't interpret it.
- Changing what a `formatVersion` means, or making older files need a
  manual step, is **L5**.

> **Decision needed:** ARCHITECTURE §19 lists schema migration as out
> of scope, because "breaking changes are recoverable by hand" while
> the user base is small. This document says older files always open,
> which means a `formatVersion` bump needs an automatic migration. I
> propose that this document overrides §19 for CardReflex, and that
> §19 gets a pointer here.

### `.docx` with Verbatim and Advanced Verbatim

- **Guaranteed both ways:** semantic equivalence. A file CardReflex
  exports opens in Verbatim with the same styles, outline levels and
  anything Verbatim's macros depend on. A Verbatim file opened in
  CardReflex keeps everything Verbatim treats as meaningful.
- **Not guaranteed:** byte equivalence, or keeping formatting Verbatim
  ignores. Cleanup on import is allowed (ARCHITECTURE §3).
- **Out of scope:** the page-layout features listed in MISSION.md.
  They're dropped on import and never exported.

### Upstream CardMirror

- A `.cmir` file or share from CardReflex opens in upstream CardMirror
  wherever upstream supports the features it uses. CardReflex-only data
  rides in places upstream ignores, such as plugin data or optional
  fields.
- Share and pairing codes CardReflex makes by default are ones
  upstream can read. Federated `f` codes are made only when asked for.
- A plugin that works on upstream keeps working on CardReflex.

### Renderer plugin API

- **Draft until a sandboxed v2.** `apiVersion` 1 is full-trust, and v2
  may change the surface (PLUGINS.md, top).
- **Within `apiVersion` 1, additive only.** Members aren't removed or
  renamed. New fields are optional, and older builds ignore what they
  don't know.
- **Experimental members are Side tier.** Members PLUGINS.md marks as
  experimental (plugin API betas 2 and 3, from 1.21.22) can still
  change their methods, options and error codes under the L3 rules,
  but their permission and feature ids are already permanent.
- **Permission ids, feature ids and `--plugin-*` theme tokens are
  permanent.** Once released, they're never renamed or removed. An id
  a build doesn't know reports as unknown or `false`, never an error.
- **Detection:** plugins check for features, not versions:
  `api.ns?.method`, `api.permissions?.status(p)`, `api.supports?.(id)`.
  `minAppVersion` is only for core-API breaks (PLUGINS.md → About
  `minAppVersion`).

### cardmirror-bridge handshake and HTTP routes

- **Frozen** (PLUGINS.md §4–5). Flowing apps ship against them.
- New routes and optional fields may be added. Existing routes,
  required fields and status meanings don't change.

### Relay protocol, share codes and federation

- **Code prefixes** are `<kind><generation><flags>`, for example
  `cmshare2f`. A new code format gets a new **generation**; an
  independent feature gets a **flag letter**. Parsers handle each part
  separately (relay/FEDERATION.md §2).
- **Old and new, both directions:** the federation compatibility
  matrix is binding:

  | App ↓ / relay → | old relay | new relay, federation off | new relay, federation on |
  | --- | --- | --- | --- |
  | old app | unchanged | unchanged | unchanged (local only) |
  | new app | unchanged | unchanged | federation available |

- **Capability-gated:** a new app behaves exactly like an old one
  against a relay that doesn't advertise a capability. Version flags
  such as `-f` are sent only to relays that advertise
  `client.versionFlags`.
- **End-to-end encryption** is never weakened to add a feature. Relays
  store and forward ciphertext.

### Local installation

- **Settings and data** stay in the existing userData folder
  (`@cardmirror/desktop`), so updating, or switching between the
  standalone and Store builds, keeps your settings.
- **The `cardmirror` command** stays as an alias for the CLI.
- **Keyboard shortcuts** for Core commands (the F-keys, Mod-1/2/3) are
  Core tier. Other shortcuts are Side tier.

## Breaking-change levels

Every change that could break something gets a level. The level comes
from the [usage tier](./MISSION.md#usage-tiers) of what breaks, and
decides when the break is allowed.

| Level | Tier | Example | Allowed when |
| --- | --- | --- | --- |
| **L0** | Malware | A plugin found keeping access after revoke | Any release, no notice period. It isn't a breaking change. |
| **L1** | Bodge | Renaming an internal CSS class a plugin scraped | Any release, with a DETAILED_CHANGELOG note |
| **L2** | Niche | Import cleanup that drops structure only non-debate files use | A minor release, with a CHANGELOG note |
| **L3** | Side | Removing a draft-API member, retiring a Side feature | After deprecation, with the old path still working |
| **L4** | Core: changeable contracts | A new share-code format, a new bridge route | Only additively: new generation or capability, old one still served |
| **L5** | Core: do not do | Saved files stop opening; Verbatim round-trip breaks | Never, except in a security emergency (below) |

### L0: Malware tier. Not a breaking change

Closing a malware-tier path (MISSION.md → Malware) is a security fix.
It ships in any release, needs no deprecation, and is not reverted
because something depended on it. The release notes say it was a
security fix; they don't have to say how the path was abused.

### L1: Bodge tier

Breaking a use that depends on undocumented internals. It's allowed in
any release, upstream merges included. It goes in DETAILED_CHANGELOG.
If we know a plugin or flowing app depends on it, its author gets a
heads-up as a courtesy, and the right response is a documented way to
do the same thing.

### L2: Niche tier

Changing documented behavior in a way that only affects off-design
uses. It's allowed in a minor release and goes in CHANGELOG. UI
changes follow INTERFACE.md's forward-only rule: new work follows the
guideline, and old UI is brought in line when someone substantially
touches it.

### L3: Side tier

Changing or removing a Side feature or a draft-API member:

1. Announce the deprecation in CHANGELOG, and in PLUGINS.md for API
   members.
2. Keep the old path working for the deprecation window.
3. Make sure feature detection (`api.supports`, a capability flag)
   can tell the old behavior from the new one.
4. Remove it after the window, with a CHANGELOG note.

> **Decision needed:** how long the deprecation window is. I propose
> at least **2 minor releases**, and at least 4 weeks.

### L4: Core tier, changeable contracts

The relay protocol, share and pairing codes, the bridge and HTTP
routes, upstream interop, and the plugin API's permanent ids. These
change **only additively**:

- New behavior goes behind a new generation (`cmshare3`), a new
  capability or a new route.
- The old one keeps being served and parsed.
- Retiring the old one is its own L4 decision, announced in CHANGELOG
  at least one deprecation window ahead. It applies only once no
  supported build (including upstream's last release) still makes or
  needs it.

### L5: Core tier, do not do

- Making saved `.cmir` files unreadable, or needing a manual step to
  open them.
- Breaking Verbatim round-trip: exported files that Verbatim can't
  use, or imports that lose Verbatim-meaningful content.
- Silently dropping or changing user content.
- Breaking the tournament promises: offline operation, crash recovery,
  no update without a click.

These aren't done. The only exception is a security emergency, and it
follows the rules below.

### Which level is it?

- **Pick the highest tier the change affects.** A change that breaks a
  bodge and a Side feature is L3.
- **Documented means written down** in MANUAL.md, PLUGINS.md,
  ARCHITECTURE.md's contract sections, relay/FEDERATION.md, or this
  file. Something observable but not written down is Bodge tier.
- **Additive comes first.** If a change can be made by adding instead
  of altering, it's done that way, and usually isn't a break at all.

## Security emergencies

A security emergency is a vulnerability being exploited, or likely to
be, where waiting for the normal process would put users at risk. It
can override L1–L5 for a release, within these limits.

### When a permanent bodge is acceptable

An emergency fix can stay as it is permanently, with no follow-up,
when:

- **The path it closed was Malware or Bodge tier.** Nothing legitimate
  depended on it.
- **It only narrows a Niche or Side path,** and a documented
  alternative exists or is planned in CHANGELOG.
- **Old clients degrade clearly, without corruption.** For example, a
  relay refuses an unsafe code generation with an "update CardReflex"
  error.
- **It's internal.** It changes no file format, wire format or API
  shape, only how CardReflex enforces what was already promised.

### When a non-breaking version must follow

If the emergency fix touches **L4 or L5**, it's a stopgap. A follow-up
release has to restore the contract without the vulnerability:

- **Files.** An emergency build may refuse or quarantine a malicious
  file, but it must offer a sanitized open, and it never rewrites or
  deletes the user's copy. The follow-up opens the file normally with
  the dangerous part neutralized.
- **Round-trip.** An emergency may strip a dangerous construct on
  export, announced in CHANGELOG. The follow-up restores full fidelity,
  or replaces the construct with a safe equivalent Verbatim still
  understands.
- **Relays, bridge and codes.** An emergency may switch off a
  capability or refuse a code generation. The follow-up brings the
  feature back under a new generation or capability, and old clients
  keep getting a clear refusal rather than silence.
- **The offline promise is never broken, even in an emergency.** An
  emergency fix never adds a network dependency to Core use.

> **Decision needed:** the window for the follow-up. I propose **the
> next minor release**, or 30 days, whichever comes first.

Every emergency release:

- takes the +100 patch bump (below);
- gets a CHANGELOG section saying which level it broke, and the
  follow-up plan if one is needed;
- is backported as a legacy security patch where that applies.

## Versioning

### Version numbers

- **major.minor follow upstream CardMirror.** Each upstream minor is
  merged, and CardReflex's version takes its major.minor.
- **patch = 100 × (emergency releases so far in this minor) + day.**
  The day counts from the 1st of the month the minor started, and keeps
  counting past the end of the month (October 28 → 28, November 3 →
  34). A second release on the same day waits until the next day.
- **An emergency release jumps to the next hundred** (1.17.134). Later
  normal releases in that minor stay in that hundred (1.17.136), so the
  order stays correct.
- **`-f` marks a federation build** (`1.17.32-f`). It's a flag, not a
  different release. Because semver reads anything after `-` as a
  prerelease, `1.17.32-f` sorts *below* `1.17.32`; plugin authors
  should feature-detect rather than pin versions (PLUGINS.md → Version
  gates).
- **Fork and upstream patch numbers don't line up.** CardReflex's day
  numbers outrank upstream's x.y.z patches, even ones that haven't been
  merged yet.

### When upstream stalls

Upstream ships a new minor every week or two. **If upstream ships
nothing for 3 months, it's treated as likely unmaintained:**

- CardReflex cuts its own minors instead of waiting.
- "Follow upstream" becomes "stay compatible with upstream's last
  release". The upstream interop contract applies to that release.
- Upstream security fixes are no longer expected. CardReflex carries
  them itself (see below).
- If upstream starts shipping again, CardReflex goes back to following
  its major.minor at the next upstream minor after CardReflex's own.

A minor that would run past day 99 is a sign of the same thing: the
day number can't reach 100 without upstream having stalled.

### Legacy security patches

- A security fix lands first as a +100 emergency patch on the current
  minor, and on its `-f` build.
- It's backported, as a +100 patch within the older minor (for example
  `1.17.1xx`), to:
  - the previous minor;
  - any build a distribution channel still serves, such as the
    Microsoft Store listing or a pinned winget or Homebrew version,
    for as long as that channel serves it.
- Legacy lines get security fixes only, never features.
- When upstream has stalled, CardReflex also carries fixes for
  upstream-compatible behavior (file and relay handling) that upstream
  would otherwise have shipped, and offers them upstream as pull
  requests.

> **Decision needed:** the legacy support window. I propose **the
> previous minor, plus any older build a channel still serves**.

## Checklist for a change

Before merging something that might break a contract:

1. Which tier does it affect, and so which level is it?
2. Can it be made additive instead?
3. Does feature detection or a capability flag let old and new tell
   each other apart?
4. Is it recorded where its level says (DETAILED_CHANGELOG, CHANGELOG,
   PLUGINS.md)?
5. For L4: is the old generation, route or field still served?
6. Have names, ids and file fields had a forever-correct review
   ([`INTERFACE.md`](./INTERFACE.md) → Programmatic interfaces)?
