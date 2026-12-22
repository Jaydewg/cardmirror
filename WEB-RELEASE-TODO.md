# Web release TODO

Things to fix before this branch's work ships in the web edition. Each entry
was found while building desktop features. It's primarily to blame for limited access on web, including things like Chrome's File System Access API, or rather Firefox's and Safari's lack of one thereove.

## Autosave / save on close (`.docx` autosave work)

- **Close-save can be overwritten by a stalled autosave.**
  - **What happens:** `saveOnCloseIfAutosaving` in `src/editor/index.ts` waits at most `CLOSE_SAVE_SETTLE_MS` (3s) for an in-flight autosave, then saves anyway.
  - **Why it's fine on desktop:** writes to one path are queued in order (`chainDocWrite` in `apps/desktop/src/doc-writes.ts`).
  - **Why it's not on the web:** `BrowserHost.saveExisting` has no such queue to save it. A stalled autosave that finishes *after* the close-save leaves the file with the older autosave bytes, messing it up.
  - **Fix:** queue `saveExisting` calls per handle in `src/editor/host/browser-host.ts`, or make the close-save supersede the in-flight write.
- **Closing a tab doesn't save on close.**
  - **What happens:** save-on-close hooks into the Electron close request, close-to-home, and three-pane pane close/quit. A browser tab close doesn't trigger any one of these, and `beforeunload` can't wait for an async save.
  - **Why it matters more now:** `.docx` autosave waits for a 30s idle window. The flush on `visibilitychange` → hidden starts a save that a closing tab probably won't let finish. So more unsaved `.docx` work rests on the crash-recovery journal than with `.cmir`'s 5s debounce.
  - **Fix:** decide on a more robust web policy, for example a shorter `.docx` idle window on web, or a `beforeunload` prompt when a `.docx` has unsaved edits.

## Theming (Theme colors + palettes and textures, 1.21 merge)

- **No theme controls on the mobile layout.**
  - **What happens:** mobile settings no longer have the Palette and Accent rows. Since the 1.21 merge, palettes are three-color presets in `appTheme` (upstream's Theme colors plus `src/editor/app-theme-extras.ts`), and mobile settings match upstream, which has no theme row on mobile. A theme chosen on desktop still applies on the phone layout.
  - **Fix:** add a mobile row for `appTheme` to `src/editor/mobile-settings-ui.ts`, at least the curated palettes (`CURATED_PALETTES` with `pickPreset`), ideally upstream's picker too.
- **No background texture on the mobile layout.**
  - **What happens:** the phone layout's top and bottom bars aren't painted with a texture chosen on desktop.
  - **Why:** textures paint `#ribbon`, `#status-bar` and `.pmd-nav-panel` (`src/editor/themes.css`); the phone layout has its own chrome.
  - **Fix:** add the mobile shell's bars to the texture `::before` selector in `themes.css`.
- **Image light/dark match on the mobile layout.**
  - **What happens:** with a custom image and **Whole interface**, the phone layout also switches theme even though it doesn't draw the image.
  - **Why:** `resolveScheme` (`src/editor/theme-apply.ts`) doesn't know which layout is showing.
  - **Fix:** skip the match in `resolveScheme` when the mobile shell is active (or once the mobile bars are textured, keep it).


## Rebrand / no built-in relay (1.18.30)

- **Session invite links open upstream's site.**
  - **What happens:** **Copy Session Invite Link** / **Copy Session View Link** build `https://cardmirror.app/#join=…` (`JOIN_LINK_ORIGIN` in `src/editor/collab/join-link.ts`). That is upstream's web app, under the CardMirror name, on upstream's relay. A CardReflex session lives on the host's own relay, so a guest opening the link in a browser can't join it.
  - **Why it's still usable on desktop:** pasting the link into **Join or Rejoin Collaboration Session** in the desktop app parses the code out of it, and the bare share code works as before.
  - **Why it's not fixed:** the fork has no web edition of its own: GitHub Pages serves `web-redirect/`, which points at upstream's site.
  - **Fix:** once the fork hosts a web edition, point `JOIN_LINK_ORIGIN` at it (ideally from the brand profile), and have a browser joiner get the host's relay URL from the link; or hide the link commands in desktop builds until then.

## Plugin API beta 3 (files and printing)

- **`files.save` is unavailable on the web.**
  - **What happens:** `saveFileBytes` in `src/editor/plugin-file-bridge.ts` answers `unavailable` without the desktop host.
  - **Why:** the refused-type rule (no programs or installers) must hold for the name the user finally picks. A browser download, or `showSaveFilePicker`, writes before anything could check that name.
  - **Fix:** with the File System Access API, call `showSaveFilePicker`, check `handle.name` with `refusedSaveName`, and write only after it passes (removing the empty file otherwise). Where that API is missing, offer a download only under a name that already passed and has an allowed extension.
- **`print.pages` is unavailable on the web.**
  - **What happens:** `printPages` answers `unavailable` without the desktop host.
  - **Why:** rendering depends on a sealed main-process window (no scripts, no network, no files). A browser can't make one, and `window.print()` returns no bytes.
  - **Fix:** `show` could print a sandboxed `srcdoc` iframe (`sandbox=""` with only `allow-modals`, plus CSP `default-src data:`); `toPdf`/`toImage` would need a JS PDF/canvas renderer in the plugin.
- **`files.pick` on the web** uses the browser's own input (no title, advisory filter). It works, but plugins don't load on the web yet.

## Better Parity

- The issue: web currently has a couple of parity problems. These include:
  - **Filesystem access.** Google Chrome on desktop implements the File System Access API. Nothing else really 
  is implemented. Firefox has a limited management policy variable, LocalFileLinks, that allows read-only access to files.
  Safari and **all mobile browsers on iOS** restrict local filesystem access.
  - **Plugins.** Plugins currently don't work on Web. Is that permanent?
  - **Collaboration.**
  - **The mobile app.** What is it for, and will that influence future design decisions?