<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./brand/cardreflex/generated/readme/lockup-dark.png" />
    <img src="./brand/cardreflex/generated/readme/lockup-light.png" alt="CardReflex, a CardMirror fork" width="360" />
  </picture>
</p>

## We changed names!
We are now CardReflex. Same lineage -- reflex and mirror are similar. The Reflex stands for multiple things -- .docx roundtripping, federation, and the dynamic speech timer (coming soon!), with other things as well.
This change will come incrementally. The README is already updated; other places will remove references to CardMirror.

I'm not going to give you the schpiel about how "this is a major enhancement" -- name changes can be annoying. The reason that the name is now changed is to comply with trademark -- I can't use upstream's name on Microsoft Store.

What will still work:
- Nearly everything. After you launch the app, it will behave nearly the same, except that all references to CardMirror are now replaced by CardReflex.
- CLI invocations. There will still be a `cardmirror` alias.
- Your saved files, your new files, and the files of others. CardReflex will behave exactly the same way that CardMirror did, just with a different name.
- This repo. It will still stay on `jaydewg/cardmirror`.


What won't work:
- Start Menu / whatever launcher will stop registering CardMirror. The entry has been renamed "CardReflex". You can define an alternative name (such as CReflex) in your operating system for launching convenience, if you needed an excuse to do that.

> *Why do this?* To publish on the Microsoft Store, CardReflex needs a name that is its own, and that can't be confused with upstream's name. CardReflex fits the bill.


**Did I mention we now have a Microsoft Store version?** Pending approval, CardReflex will have an invite-only Microsoft Store listing, with the same features as the v1.17.47 release. Even better, this version is **signed**, which means that it will now launch without SmartScreen getting in your way. (Unfortunately, this does nothing with the macOS installation, because Apple's developer program is gated behind a $99/year fee.)

## This is not the original Cardmirror!

The [original Cardmirror](https://github.com/ant981228/cardmirror) is located at the link. This is a modified version of Cardmirror forked to add in new organization-specific features. If there is some issue with an upstream CardMirror, this is not the right place to report it.

There exist some long-lived forks here. `server-federation` is a fork containing code for a *federated* version of CardReflex,
i.e. one that adds ability for different servers to connect together, eliminating cross-server disconnectivity.

There are also bugfixes hosted here.

To report bugs with a CardReflex installation, report issues [**here**](https://github.com/Jaydewg/cardmirror/issues) first.

To put feature requests,  report suggestions for enhancements [**here as well.**](https://github.com/Jaydewg/cardmirror/issues)

If your release references "CardMirror", not "CardReflex", and wasn't downloaded from this repo's Releases page, go [**to upstream,**](https://github.com/ant981228/cardmirror/issues) not here.

# CardReflex

CardReflex is a debate text editor focused on high school and college
policy debate. It's a standalone
replacement for the editor side of
**[Verbatim](https://github.com/ashtarcommunications/verbatim)**, the
Microsoft Word add-in most US debate teams use: same organizational structure, 
same F-key shortcuts, same send-to-speech
workflow, same Word-compatible `.docx` files — but with no Word, no
macros, and no add-in. That keeps it fast on the multi-megabyte
evidence files debaters work in, and enables cross-platform feature parity.

Run it as a **desktop app** for tournament-day work. Alternatively, use the *upstream* version as a [**web preview**](https://cardmirror.app) in any browser for trying it out or using it from a locked-down school machine.


> **Keep backups.** CardReflex is stable and used daily, but no
> editor is bug-free — keep a copy of anything critical in a second
> format.
>
> **Desktop builds are unsigned**, so Windows and macOS warn you the
> first time you launch. The one-time workaround for each is in the
> install steps below.
>
> **Be cautious of third-party servers.** Versions of CardReflex that 
> support federation can link to servers that in themselves link many
> other servers. Trust the server you are linking to.
See [`MANUAL.md`](./MANUAL.md) for the full user
manual; [`PRIVACY.md`](./PRIVACY.md) for how CardReflex handles your data;
[`TERMS.md`](./TERMS.md) for the terms of use;
[`CHANGELOG.md`](./CHANGELOG.md) for release notes;
[`ARCHITECTURE.md`](./ARCHITECTURE.md) for the full design;
[`PROJECT.md`](./PROJECT.md) for project orientation.

(Federated Versions) Go to [`relay/FEDERATION.md`](https://github.com/Jaydewg/cardmirror/blob/server-federation/relay/FEDERATION.md) for details on federation (Federated branches ONLY).

You can find a video walkthrough of CardMirror's basic functions [here](https://www.youtube.com/playlist?list=PLXM5iwKNQkSs). 

## Sharing relay status

[![Sharing relay status](https://uptime.betterstack.com/status-badges/v2/monitor/2xdk0.svg)](https://cardmirror.betteruptime.com/)

Card sharing and collaboration sessions go through a small relay server.
If sharing seems broken, check the live status page at
**[cardmirror.betteruptime.com](https://cardmirror.betteruptime.com/)**
before troubleshooting on your end. Everything else in CardMirror works
offline and does not depend on it.

## Support

The core CardMirror editor which this one is built off of is free, and built and maintained by one
person. Please go donate to them: there's two ways to help keep it going:

- **Subscribe at [Debate Decoded](https://debate-decoded.ghost.io/)** —
  recurring support that funds ongoing development, and the best way to
  keep the project moving.
- **[Tip once on Ko-fi](https://ko-fi.com/anthonytrufanov)** — a
  one-time contribution, no account needed. (Or use the **Sponsor**
  button at the top of the repo.)

## Install


**Releases are now built.** There are now releases for the versions here.
Go [here](#run-from-source) for instructions on how to manually build the software.
Desktop builds now live on the [Releases page](https://github.com/Jaydewg/cardmirror/releases).
Pick the file for your operating system, run the installer, and
launch CardReflex like any other app.

**Full guide: [INSTALL.md](INSTALL.md)**, which also covers updating
and uninstalling. With a package manager it's one command:

```sh
winget install JaydenWang.CardReflex          # Windows
brew install --cask jaydewg/tap/cardreflex    # macOS
```


### macOS

1. Download `CardReflex-x.x.x-universal.dmg` — one download that runs
   natively on both Apple Silicon (M1 and later) and Intel Macs.
2. Open the `.dmg`, drag **CardReflex** to your Applications folder.
3. **First launch only.** Gatekeeper refuses to open unsigned apps.
   You'll see one of two messages depending on your macOS version:

   - **"can't be opened because Apple cannot check it for malicious
     software"** → Open Finder → Applications, **right-click** (or
     Control-click) **CardReflex** → **Open**. Click **Open** in the
     confirmation dialog. From then on, normal double-click works.

   - **"is damaged and can't be opened"** → macOS has hard-quarantined
     the app and the right-click workaround doesn't suffice. Open a
     terminal (Spotlight → "Terminal") and run:
     ```sh
     sudo xattr -cr /Applications/CardReflex.app
     ```
     You'll be asked for your password. After that, normal
     double-click works.

   Version 1.18.30 and earlier name the app **cardmirror** in Finder
   (it keeps that name when it updates itself); use
   `/Applications/cardmirror.app` in the command above.

### Windows

1. Download `CardReflex-Setup-x.x.x.exe`.
2. Run the installer (Next → Install → Finish).
3. **First launch only.** SmartScreen shows "Windows protected your
   PC." Click **More info** → **Run anyway**.

### Linux

Two options for installation, depending upon distribution:

- **AppImage** (works on every modern distro): download
  `cardreflex-x.x.x.AppImage`. In a terminal, in the download
  folder, run:
  ```sh
  chmod +x cardreflex-x.x.x.AppImage
  ./cardreflex-x.x.x.AppImage
  ```
  For most graphical desktop environments with modern file managers, you should
  be able to run the AppImage by double-clicking after the `chmod +x` command.

- **Arch and Arch-based distributions**: grab `cardreflex-x.x.x.pacman`
  from the release and run:
  ```sh
  sudo pacman -U cardreflex-x.x.x.pacman
  ```
  **Had the CardMirror `.pacman` installed?** Run that command once
  yourself and answer **y** when pacman asks to remove CardMirror (the
  app's own update can't answer that question for you). Your settings
  and documents stay where they are, and later updates work from inside
  the app again.

### Modern Chromebooks

**On a Intel/AMD Chromebook made after 2018?** .AppImage files can be run through the Linux Development Environment, built into most Chromebooks. (Don't worry -- it doesn't change the normal appearance of your system at all!)

***ARM chromebooks cannot run it yet.***

1. Open Settings (the gear icon in the system tray).
2. Go to About (or Advanced) > Developers. Look for the Linux development environment (or  Linux beta) menu, and select "Turn on" or "Set up".
3. Follow that setup wizard: Click *Next*. Then enter a preferred username and a disk size (I recommend keeping it at the recommended 10GB).
4. It will take a while to download the Linux environment. While waiting for this, download the non-Lite AppImage from the Releases Tab (or your preferred version). Keep the file in Downloads.
5. When the environment finishes downloading, restart your computer to completely apply all changes.
6. After you log back in, first grant Linux permission to your Documents folder by right-clicking Documents and selecting *Share with Linux*.
7. Open Terminal (which is now avaliable) and run `cp /mnt/chromeos/MyFiles/Downloads/*.AppImage ~; cd ~ && chmod +x *.AppImage`.
8. Now install MenuLibre: Run `sudo apt update && sudo apt install menulibre -y`.
9. Launch it, and press the `+` button in the top left corner and select *Add Launcher*. Set the name to "CardReflex", and find the CardReflex AppImage in the Linux Files section for *Command*. Click Save, and you're done!


- *My Chromebook doesn't have the Linux Development Environment / has that option greyed out!* This isn't all too uncommon. Either:
1. You're on a Google Family Share account, which this has completely disabled,
2. On a enterprise managed device, and typically schools/enterprises tend to disable this, or
3. You're on a 32-bit Chromebook or a Chromebook with less than 2GB of memory. Alternatively, you don't have Intel VT-x or AMD-V turned on, it will also fail. Lastly, if Intel VT-x or AMD-V have critical security issues, it will refuse to activate. It's for a good reason.

### Updates

Updates now target the version you're on. It will update to this fork, not any others.

CardReflex also checks for updates automatically — silently at launch
and once a day, speaking up only when a new version is actually ready.
Turn this off (or pause it for a week — handy at a tournament) in
Settings → General → "About this install" → **Check for updates
automatically**.


Updates never interrupt you: when a new version has finished
downloading, a small chip appears in the status bar ("Update x.y.z
ready — restart to install"), and nothing installs until you click it.
On Windows and Linux, quitting the app normally also applies a
downloaded update on the way out. On macOS, clicking the chip restarts
straight into the new version; if your install can't be updated in
place (for example the app isn't in a writable folder), the chip opens
the releases page instead so you can grab the new `.dmg`.

Going to a tournament? **Pause update checks for 1 week** (Settings →
General → "About this install") stops all automatic checks and
downloads until the shown resume date.

*Microsoft Store versions are updated by the Store instead and may lag behind the Releases page because of the review process.*

## (Optional) Set up AI features

A few features call out to an AI model:

- AI-formatted citations from a pasted URL or freeform quote.
- AI repair of OCR / PDF extraction errors in a selection (Mod-Shift-R).
- AI image alt-text and table-from-image (right-click an image).
- AI commenting / explain features in the comments column.

Two providers are supported; pick either one:

- **Anthropic** (the default) talks directly to Anthropic's Claude
  API. Get an API key from
  [console.anthropic.com](https://console.anthropic.com/) (you'll
  need to top up a small amount of credit — Anthropic doesn't have
  a free tier for the API).
- **OpenRouter** talks to [openrouter.ai](https://openrouter.ai/),
  which fronts models from many labs behind one key — use it if you
  already have OpenRouter credit or want a specific non-Claude
  model. You choose the model by its id (e.g.
  `anthropic/claude-sonnet-4.6` or `openai/gpt-4o`) in the
  **OpenRouter model** field.

To enable them:

1. Get an API key from the provider you picked.
2. In CardReflex, click the ⚙ gear icon in the ribbon.
3. Toggle **AI features** on, choose your provider under
   **AI provider**, and paste your key into that provider's key
   field (**Anthropic API key** or **OpenRouter API key**).

The key is stored locally on your machine and is sent directly to
the provider you picked when you trigger an AI feature. It doesn't
travel through a third-party server.

**Translation** (Mod-Shift-T on a selection → copied to the clipboard)
also has an Anthropic backend, but it works **without** any AI setup: the
default MyMemory backend needs no key. You can also plug in a Google Cloud
Translation key. Configure it under Settings → Editing → Translation.

## Run from source

**This step is no longer required**. Releases are now published. For day-to-day use,
download a release above.

### 1. Install Node.js

CardReflex is built with JavaScript / TypeScript and needs **Node.js**
to run. Node is a regular desktop installer.

- **macOS** — open [nodejs.org](https://nodejs.org/) in your browser
  and click the blue **"LTS"** download button. Open the `.pkg`
  file from Downloads and click through the installer.
- **Windows** — open [nodejs.org](https://nodejs.org/) and click the
  blue **"LTS"** download button. Open the `.msi` file from
  Downloads and click through the installer.
- **Linux** — the easiest path is the official installer at
  [nodejs.org/en/download](https://nodejs.org/en/download/) — pick
  your distro and follow the few commands it shows.

You don't need to verify the install — if the next step works, Node
is installed.

### 2. Download the source

1. Open
   [the CardReflex page on GitHub](https://github.com/Jaydewg/cardmirror)
   in your browser.
2. Click the **green `<> Code` button** near the top of the file list.
3. Click **"Download ZIP"** at the bottom of the dropdown.
4. Unzip the download. You'll get a folder called
   **`cardmirror-main`**. Move it somewhere you can find later —
   your Desktop or Documents is fine.
5. **Open the `cardmirror-main` folder and look inside.** Some
   unzippers double-wrap. You want the folder that directly
   contains `package.json`, `README.md`, `index.html`, and `src/`
   — if you only see another `cardmirror-main` folder, that's the
   wrapper; open it.

### 3. Open a terminal inside that folder

A "terminal" is a window where you type commands. You're going to
open one already pointing at the CardReflex folder.

- **macOS** — enable Finder → right-click → *Services → New
  Terminal at Folder* once via System Settings → Keyboard →
  Keyboard Shortcuts → Services → Files and Folders, then
  right-click the folder.
- **Windows** — open File Explorer in the folder, click the address
  bar, type `cmd`, press Enter.
- **Linux** — right-click inside the folder and pick *Open Terminal
  Here* (Nautilus / Dolphin / Thunar all offer it), or open in terminal and
  `cd` to the filepath.

To make sure you're in the right directory, type `ls` (macOS / Linux)
or `dir` (Windows) and press Enter. You should see `package.json`,
`README.md`, `src`, `apps`. If you don't, your terminal is likely one
folder too high up — verify your current folder with the `pwd` command
(macOS / Linux / Windows PowerShell) or by typing `echo %cd%` (Windows, non-PowerShell).

### 4. Install dependencies

```sh
npm install
```

Downloads everything CardReflex needs. Takes 30 seconds to a couple
of minutes. Deprecation warnings are normal; only red `error` lines
indicate trouble.

### 5. Run the web edition

```sh
npm run dev
```

After a few seconds, open `http://localhost:5173/` in your browser.

### Run the desktop edition (from source)

```sh
npm run desktop:dev
```

This builds the Electron main process, starts the Vite dev server,
and launches the desktop window. Same code, same renderer — but in
a native window with file-system access.

### Coming back later

Open a terminal in the same folder; run `npm run dev` (or
`npm run desktop:dev`) again. To pick up newer code, download a
fresh ZIP and rerun `npm install` in it.

## Creating an installer

Assuming you've just finished building, in the folder that you are already in, run:

```
npm ci
npm --prefix apps/desktop ci
npm --prefix apps/desktop run dist -- --publish never
```

## Other commands

These all run inside the terminal pointed at the CardReflex folder
(same setup as the install steps above):

```
npm test            # run all tests
npm run test:bench  # performance benchmarks
npm run typecheck   # strict TypeScript check
```

### Testing round-trip against your own .docx files

The round-trip test suite and the round-trip benchmark both walk a
folder of `.docx` fixtures and run universal preservation checks on
each one (text length, heading IDs, mark counts, indent / spacing
multisets, etc.). Point them at any folder by setting
`CARDMIRROR_DOCS_DIR`:

```
CARDMIRROR_DOCS_DIR="/path/to/your/docx/files" npm test
CARDMIRROR_DOCS_DIR="/path/to/your/docx/files" npm run test:bench
```

When the variable isn't set, the suite looks under
`reference-docs/example docs/` (the project owner's local corpus).
When that folder doesn't exist either — the default state on a fresh
clone — the file-dependent tests skip cleanly and the rest of the
suite still runs.

## Round-trip a docx

The CLI imports a Verbatim/Advanced-Verbatim docx, normalizes it through
our schema, and re-exports a fresh docx:

```sh
npm run round-trip path/to/input.docx [path/to/output.docx]
```

The output is fully native to Verbatim — same canonical style ids, same
direct-formatting conventions. Stylepox and other non-Verbatim cruft is
dropped on import (per [`ARCHITECTURE.md §3`](./ARCHITECTURE.md)).

## Public API

```ts
import {
  schema,        // the ProseMirror schema
  fromDocx,      // .docx bytes → ProseMirror doc
  toDocx,        // ProseMirror doc → .docx bytes
  exportDoc,     // schema doc → { documentXml, relsXml }
  importDoc,     // document.xml → schema doc
  newHeadingId,  // generate a fresh stable heading UUID
} from 'cardmirror';
```

### Example: read a docx, modify, write it back

```ts
import { fromDocx, toDocx } from 'cardmirror';
import { readFile, writeFile } from 'node:fs/promises';

const buf = await readFile('input.docx');
const doc = await fromDocx(buf);

// `doc` is a ProseMirror Node — walk it, transform it, edit it...
console.log(`${doc.nodeSize} chars in tree`);

const out = await toDocx(doc);
await writeFile('output.docx', out);
```

### Schema highlights

```
doc:        sequence of block-level kinds
pocket:     Heading 1 paragraph (with stable id)
hat:        Heading 2 paragraph (with stable id)
block:      Heading 3 paragraph (with stable id)
card:       structured: tag (card_body | undertag | cite_paragraph | analytic | table)*
tag:        Heading 4 (only inside card)
cite_paragraph, card_body: body paragraphs inside cards
analytic:   outline-4 paragraph (Analytic style; can be standalone or in-card)
undertag:   Undertag-styled paragraph
paragraph:  unstyled body text (first-class — can sit between any nodes)
table:      table_row+ (at doc level OR inside a card / analytic_unit)
table_row:  (table_cell | table_header)+
table_cell: paragraph+
image:      inline atom (base64 bytes + EMU dimensions + alt; round-trips through .docx)
```

Every paragraph-like textblock carries round-trip-only attrs
`indent` (left indent in OOXML dxa) and `spacing` (verbatim
`<w:spacing>` map). Tables carry `rawTblPr` (table-level borders /
style / shading captured opaquely); cells carry `rawTcPr`
(per-cell borders, shading, vAlign).

Marks: `cite_mark`, `underline_mark`, `underline_direct`,
`emphasis_mark`, `undertag_mark`, `analytic_mark`, plus direct
formatting `bold`, `italic`, `strikethrough`, `superscript`,
`subscript`, `link`, `highlight`, `font_color`, `font_size`,
`shading`, `pilcrow_marker`, `font_family`, `comment_range`
(anchors a thread to a range of text).

See [`src/schema/`](./src/schema/) for full specs and
[`ARCHITECTURE.md §4`](./ARCHITECTURE.md) for design rationale.

## Plugin API (experimental)

The desktop app can load plugins — one GitHub repo per plugin,
publishing a manifest + built bundle as release assets. A plugin
registers commands that appear in the command palette, the keybindings
editor, and the printed shortcut reference like native ones, and can
extract structured card data from the current selection, jump back to
a card's source, and exchange messages with companion apps (such as a
flowing app) over the local **cardmirror-bridge** — a loopback HTTP
handshake, never the network.

Two things to know before writing one:

- **Plugins are full-trust code.** They run inside the editor with the
  same access the editor has, so installs are limited to a curated
  allowlist (served by the relay; self-hosted relay operators curate
  their own via `RELAY_PLUGIN_ALLOWLIST`). For development, use
  "Load plugin from file…" in Settings → Plugins, or unlock arbitrary
  repos with `__plugins('community-on')` in the developer console.
- **The plugin-facing API surface is a draft** (a sandboxed v2 may
  change it); the bridge handshake and HTTP routes are frozen.

The full contract — manifest fields, install flow, the capability API,
and the bridge protocol — lives in
[`reference-docs/cardmirror-plugin-api.md`](./reference-docs/cardmirror-plugin-api.md).

## Acknowledgements

The [original Cardmirror](https://github.com/ant981228/cardmirror) was built 
by **Anthony Trufanov and the contributors**, the people who made the base which this fork is 
built off of. They have made many of Cardmirror's core decisions, features, and things that have
made it truly useful, including read mode, the original contributing framework, as well as 
making an astonishing number of QoL improvements.

Thank you to these wonderful people for making this awesome application for debate for much of the debate community.

Original CardMirror is built on [ProseMirror](https://prosemirror.net/), the
modular rich-text editor framework created and maintained by
[Marijn Haverbeke](https://marijnhaverbeke.nl/). Nearly every editor
primitive CardMirror leans on — the schema-validated transactions,
the typed-tree document model, NodeViews, plugin state, the keymap
and history modules — is ProseMirror's.

The idea to use ProseMirror in Original Cardmirror, as well as credit for dozens of course-corrections along the way, belongs to [text editor wizard Slim Lim](https://slim.computer/). 

If you're curious how ProseMirror works under the hood,
[Marijn's launch post](https://marijnhaverbeke.nl/blog/prosemirror-1.html)
is the best high-level introduction, and
[the ProseMirror docs](https://prosemirror.net/docs/) cover the
APIs in depth.

Thank you to Marijn and the ProseMirror community for the years of
careful library design that made this project tractable. If
ProseMirror has been useful to you too, Marijn's work is supported
directly at <https://marijnhaverbeke.nl/fund/>.

Original CardMirror's voice control was shaped by ideas pioneered in the
hands-free-editing community — [Talon](https://talonvoice.com/),
[Cursorless](https://www.cursorless.org/), and
[Pokey Rule](https://github.com/pokey).

Features and code have been contributed by
[Shreeram Modi](https://github.com/shreerammodi),
[Q Cooper](https://github.com/mosuqc),
[cora](https://github.com/coralynnkc), and
[Neo Cai](https://github.com/caineoyuan). Each contribution is
credited where it shipped in the [changelog](./CHANGELOG.md).

Every change is listed in the detailed changelog [changelog](./DETAILED_CHANGELOG.md).

Special thanks to Q Cooper and Missouri State debate for beta
testing.

The app's interface icons are from the
[Untitled UI free icons](https://www.untitledui.com/free-icons),
used under their free license. See
[`THIRD-PARTY-NOTICES.md`](./THIRD-PARTY-NOTICES.md) for the full
third-party attributions and license terms.

## License

Original CardMirror is licensed under the
[PolyForm Noncommercial License 1.0.0](./LICENSE). You can read,
fork, modify, and share the source for any noncommercial purpose
(personal use, hobby projects, debate-team and academic use,
research, government use, charitable / public-interest
organizations); commercial use requires a separate license. See
[`LICENSE`](./LICENSE) for the full terms.

Underlying dependencies (ProseMirror and friends) ship under their
own permissive licenses, preserved in `node_modules/`.
