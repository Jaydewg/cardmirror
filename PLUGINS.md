# Cardmirror Plugins

The new reference page for Cardmirror Plugins. (It's moved here because reference-docs is gitignored.) The published contract for CardMirror plugins and for flowing apps.
The sources of truth are `src/editor/plugin-api.ts`,
`src/editor/plugin-registry.ts`, `apps/desktop/src/plugin-manager.ts`,
`apps/desktop/src/bridge-handshake.ts`, and
`apps/desktop/src/fast-paste-bridge.ts`.

Stability: **sections 4 and 5 (the cardmirror-bridge handshake and the
HTTP routes) are FROZEN** — flowing apps ship against them, and changes
must stay backward compatible. **Sections 1 to 3 and 6 (the renderer
plugin API) are a DRAFT**: v1 plugins are full-trust code (see the
install model below), and a future sandboxed v2 may change this surface
— write plugins against it with that expectation.

**Experimental: plugin API betas 2 and 3** (from CardReflex 1.21.22).
The permissions `doc.modify`, `doc.delete`, `doc.open`, `files.pick`,
`files.save` and `print.pages`, the feature `plugin.secrets`, and
`api.doc.selection` (under `doc.read`) ship as experimental. Their
**permission and feature ids are stable**: a plugin that declares them
keeps working with the same names. Their **methods, options and error
codes may still change** before they're marked final. Any such change
is listed in CHANGELOG.md, and a plugin can always tell what a build
offers at run time (`api.supports?.(id)`, `api.permissions?.status(p)`,
or checking that a method exists), so don't rely on more than this page
documents.

Audience: plugin authors and authors of flowing apps. Sections 1 to 3
and 6 cover renderer plugins. Sections 4 and 5 cover cross-app
integration over HTTP.

## 1. Plugin packaging

A plugin is one GitHub repository. Each release attaches two assets:

- `cardmirror-plugin.json` - the manifest.
- `plugin.js` - the built bundle. Only the released bundle loads. The
  repo source format does not matter.

### Manifest fields

| Field | Type | Required | Rule |
| --- | --- | --- | --- |
| `id` | string | yes | Lowercase. Must match `^[a-z0-9][a-z0-9-]*$`. Cannot be a Windows reserved device name (`con`, `prn`, `aux`, `nul`, `comN`, `lptN`). |
| `name` | string | yes | Display name. |
| `version` | string | yes | Semver, for example `0.1.0` or `0.2.0-beta.1`. Bump it for every release: update checks compare it with the installed copy's. Released versions should be plain (`1.2.3`); see [Releasing a plugin](#releasing-a-plugin). |
| `permissions` | list | no | The permissions the plugin wants (section 3). The user consents at install, and again when an update adds some; the registered definition must list the same ones. Unknown ids are ignored, never fatal. At most 32. |
| `permissionReasons` | object | no | Why the plugin wants each permission, in its own words: `{ "collab.join": "…" }`. One line each, at most 200 characters, only for permissions in `permissions`. The install and update dialogs show it under CardMirror's own description, quoted and attributed to the plugin. Older builds ignore it. |
| `description` | string | no | One line for the Plugins tab. Also shown on your plugin's card in the Browse-plugins picker when it is listed in the public directory. |
| `author` | string | no | Shown in the consent prompt. |
| `apiVersion` | number | yes | Must be `1`. |
| `minAppVersion` | string | no | Oldest CardMirror version that the plugin supports. Compared as plain semver — read the note below before setting it. |
| `repo` | string | never in your release | The installer stamps `owner/repo` into the saved manifest. Update checks read it. Do not set it yourself. |
| `grantedPermissions` | list | never | The permissions the user consented to. Written by CardMirror; a release that sets it is ignored. |
| `networkHosts` | list | no | Where `net.fetch` may connect: exact hostnames (`"api.crossref.org"`), or `"*"` for any https site. At most 16. No IP addresses, `localhost`, ports or paths; off-shape entries are dropped. List the same hosts in the registered definition: only hosts in both count. The consent dialogs show them beside `net.fetch`. Older builds ignore it. |
| `grantedNetworkHosts` | list | never | The hosts the user consented to with `net.fetch`. Written by CardMirror; a release that sets it is ignored. |

Example 1 (permissions-less):

```json
{
  "id": "cardmirror-ebb",
  "name": "ebb Flow Integration",
  "version": "0.1.0",
  "description": "Send to flow, send extension, and inverse search for ebb.",
  "author": "smodi",
  "apiVersion": 1,
  "minAppVersion": "0.1.0-beta.18"
}
```

Example 2 (with permissions):
```json
{
  "id": "live-session-link",
  "name": "Live Session Link",
  "version": "0.1.0",
  "description": "…",
  "author": "CardMirror",
  "apiVersion": 1,
  "permissions": ["collab.join", "collab.probe", "collab.read", "collab.server", "collab.shareCode", "files.data", "ui.dialogs", "ui.notices"]
}
```

Example 3 (with reasons and network hosts, abridged from Cite Check):
```json
{
  "id": "cite-check",
  "name": "Cite Check",
  "version": "0.1.1",
  "author": "CardMirror",
  "apiVersion": 1,
  "permissions": ["doc.annotate", "doc.read", "net.fetch", "ui.panel"],
  "permissionReasons": {
    "doc.read": "To read the cites in your open documents.",
    "net.fetch": "Only when you run “Verify sources”: to look cites up on Crossref and OpenAlex."
  },
  "networkHosts": ["api.crossref.org", "api.openalex.org"]
}
```

> **About `minAppVersion`:** Use this only for breaking changes to the *core* API (the members every plugin gets without a permission), and only when that change exists in every CardMirror build you target. If the feature you need sits behind a permission, do **not** set or raise `minAppVersion`. Declare the permission and feature-detect at run time (`api.ui?.choose(...)`, `api.permissions?.status(p)`). A build that doesn't know a permission (upstream included) reports it as unknown and leaves the namespace off; it doesn't fail.
>
> Version numbers aren't comparable across builds, which is why permissions are the safer gate:
>
> - **Fork vs upstream.** Fork patch numbers count days since the minor's anchor month, so fork `1.17.32` outranks every upstream `1.17.x`. A fork-only minimum also lets in upstream `1.18.0`, which may not have the feature at all.
> - **Federation builds.** `1.17.32-f` is read as a semver prerelease, so it sorts *below* `1.17.32`. A plugin pinned to `1.17.32` is refused on the federated build of the same release.

### The curated allowlist

Plugins run with full access to CardMirror and the user's documents, so
the GitHub installer only accepts repositories on a curated allowlist.
The check runs in the main process — the renderer cannot route around
it. The list itself is served by the CardMirror relay at
`GET /plugin-allowlist` (ungated; response
`{ "schema": 1, "repos": ["owner/repo", ...] }`) and consulted fresh on
each install attempt, so listing a new plugin is a server-side change —
no app release. The last fetched list is cached on disk for offline
installs, and a baked-in floor (`PLUGIN_INSTALL_ALLOWLIST` in
`apps/desktop/src/plugin-manager.ts`) covers a machine that has never
reached the relay. An empty or malformed server response is treated as
a failed fetch (cache/baked fallback), never as "block everything". To
get a plugin listed, contact the CardMirror maintainer.

Self-hosted relays serve the same endpoint (see `relay/README.md`):
the fetch goes to whichever relay the client is configured to use, so
a self-hosting operator curates their own users' allowlist via
`RELAY_PLUGIN_ALLOWLIST` on their relay. Its default matches the app's
baked list, so an unconfigured self-hosted relay changes nothing.

Separately from the allowlist, the relay serves a **public plugin
directory** at `GET /plugin-directory` (since 1.4.0) — the browsable,
maintainer-curated subset of the allowlist that appears in the app's
Browse-plugins picker, each entry carrying the name, `description`,
`author`, and `version` from the repo's latest-release manifest.
Allowlisted-but-unlisted plugins stay installable by `owner/repo`;
the directory only controls what is advertised.

Users who understand the trust model can unlock arbitrary-repo installs
from the developer console with `__plugins('community-on')` (persisted;
`__plugins('community-off')` reverts, `__plugins('status')` reports).
The "Load plugin from file..." developer path below is independent of
the allowlist.

### Install flow

1. The user pastes a GitHub URL or an `owner/repo` shorthand into the
   Plugins settings tab — or (since 1.4.0) picks the plugin from the
   Browse list, which fills the same role. Both continue identically.
2. The main process checks the allowlist, fetches the latest GitHub
   release, and downloads the two assets. Each asset must be 5 MiB or
   less.
3. The app validates the manifest and applies the version gates below.
4. The app checks for an id collision. If a different repository
   already owns the id, install fails and asks the user to uninstall
   the existing plugin first.
5. The app stages the release in memory and asks for consent. The
   dialog shows the manifest's name/version/author AND the actual
   `owner/repo` the release came from (which a manifest cannot spoof).
   Nothing touches disk before consent; declining a reinstall leaves
   the existing installed version untouched. A plugin that requests
   permissions lists each one with a checkbox, ticked by default; only
   the ones left ticked are granted, so the user can refuse any of them
   before the plugin first runs. An update asks about the permissions
   its new version adds (ticked). Ones the user turned off are listed
   unticked only while that plugin may "ask again", and never once
   blocked, so they stay off unless ticked.
6. On consent, the app writes both files into `userData/plugins/<id>/`
   with an atomic write (tmp file, then rename).
7. The app enables and loads the plugin right away. Enabled plugins
   load from disk at each launch and work offline; the Plugins tab
   turns them off or on.

A developer path exists: "Load plugin from file..." in the Plugins tab
loads a local `plugin.js` without an install.

### Updates

An update is a reinstall of the same repo's newer latest release,
through the same staging and allowlist check as an install. "Newer"
means the release manifest's `version` sorts above the installed one.
Two paths lead there; both apply the same permission rules
(`src/editor/plugin-update.ts`):

- **Check for updates** (the button on the plugin's row). The user
  confirms the update. Permissions the new version adds are then asked
  about, ticked; ones the user turned off are listed unticked, only
  while the plugin may "ask again". Declining discards the staged
  release.
- **Auto-update** (the checkbox on the plugin's row, on by default;
  only shown for plugins installed from a repo). Shortly after launch,
  and every few hours while the app stays open, CardMirror checks each
  such plugin, at most once a day per plugin (a failed check counts).
  - If the new version asks for no permission it didn't already
    request, it installs without asking. What was granted stays
    granted, what the user turned off stays off, and permissions this
    build doesn't know are never granted. A status-bar notice says
    which plugins were updated.
  - If it asks for a new permission, nothing is installed. A
    status-bar notice offers **Review update**, which opens the
    permission dialog.

Either way the new bundle takes effect on the next launch: code that
already ran can't be unloaded. Removing a repo from the allowlist also
stops its updates, since every update re-checks the list.

### Uninstall

Uninstalling removes the install directory, the plugin's enabled flag
and storage bag, the user's key overrides for its commands, AND its
live registration — palette rows, keybinding rows, and hotkeys vanish
immediately. One caveat: bundle code that already executed this
session cannot be unloaded; with its commands deregistered it is inert
and fully gone on the next launch. As a backstop, launch reconciles
stored state against the install directories on disk, so a plugin
folder deleted outside the app also gets its leftovers pruned (a
plugin that merely fails to LOAD is still installed and loses
nothing).

### Version gates

- `apiVersion` must equal `1`. Install rejects any other value.
  Registration rejects it again at load time (section 2).
- If `minAppVersion` is newer than the app version, install fails with
  "This plugin needs CardMirror `<minAppVersion>` or newer."
- Both gates also run at every app launch, not only at install. An
  installed plugin that fails the `minAppVersion` gate does not load
  (the app refuses to serve its bundle) but stays LISTED in the
  Plugins tab, marked "needs CardMirror `<version>` or newer" with its
  toggle disabled — it can still be uninstalled.
- The comparison is plain semver. Anything after a `-` counts as a
  prerelease, so a federation build (`1.17.32-f`) sorts below
  `1.17.32`, and fork and upstream numbers don't line up (see the
  note under the manifest fields).
- At run time, check for features, not the version string: test for
  the namespace or method you need (`api.ui?.…`,
  `api.permissions?.status(p)`) and explain to the user what's
  missing.

### Starting a plugin

Copy `plugins/_template/`. It is a standalone package (its own
`package.json`, `tsconfig.json` and tests) that imports only
`@cardmirror/plugin-api`, mapped through `tsconfig` `paths` to
`src/plugin-sdk/index.ts`. That module is type-only, so the bundle never
carries app code. Everything it exports is public API.

For unit tests, `@cardmirror/plugin-api/testing` provides
`createFakePluginApi({ granted, ...overrides })`. It is a fake `api`
that gates methods with the same table the host uses, so which methods
exist and how a revoked call fails match the real app. Script the
calls you need (`vi.fn()` works); every other granted method is a
harmless stub. Import it from tests only, never from the bundle.

`npm run check:plugins` runs each `plugins/*` package's `test`,
`typecheck` and `build` scripts. CI runs it, and `release:plugin` runs
the same three steps for the plugin it publishes.

### Releasing a plugin

What users' copies pick up is the **latest release** of the plugin's
repo, as GitHub reports it at `/repos/{owner}/{repo}/releases/latest`.
So:

1. **One public repo per plugin.** A repo whose releases are the app
   itself (or another plugin) can't also host a plugin. The repo needs
   at least one commit (a README is enough) before it can carry a
   release. The repo name is permanent for existing installs: each
   install records it and checks it for updates.
2. **Bump `version` in `cardmirror-plugin.json` for every release.** An
   equal or lower version is ignored by update checks.
3. **Release a plain version (`1.2.3`), not a prerelease.** GitHub's
   "latest release" skips releases marked prerelease and drafts, so
   users would never see one.
4. **Attach exactly `cardmirror-plugin.json` and `plugin.js`**, built
   from the same commit, each 5 MiB or less.
5. **Get the repo onto the allowlist** (see above) before the first
   install. It stays there for updates.

First-party plugins keep their source in this repository under
`plugins/<id>/` and publish with:

```sh
npm run release:plugin -- <id> [--repo owner/name]          # dry run
GITHUB_TOKEN=… npm run release:plugin -- <id> --publish
```

`scripts/release-plugin.mjs` refuses to run when any of these fail:

- the manifest is invalid, or uses a prerelease version;
- the plugin's own test, typecheck or build fails;
- the target repo is private or missing;
- the tag already exists;
- the version isn't newer than the latest release.

The target repo comes from `--repo` or `"releaseRepo"` in the plugin's
`package.json` (never the manifest — the installer writes `repo`
there). Release notes come from the plugin's `CHANGELOG.md` section
for that version, when there is one. With `--publish`, the script
creates the release as a draft, uploads both files, and then publishes
it, so no client ever sees a release without its files. The token
needs `contents: write` on the target repo.

## 2. Registration

The bundle self-registers. Call the window global once at load:

```js
window.__registerCardMirrorPlugin?.({ /* PluginDefinition */ });
```

The definition types, verbatim from `src/editor/plugin-registry.ts`:

```ts
export const PLUGIN_API_VERSION = 1;

export interface PluginCommandDef {
  /** Must start with `<pluginId>.` */
  id: string;
  label: string;
  keywords?: readonly string[];
  defaultKey?: string | string[] | null;
  run: (api: CardMirrorPluginApi) => void | Promise<void>;
}

export type PluginSettingValue = boolean | string | number;

export interface PluginSettingDef {
  key: string;
  label: string;
  /** `text` renders a single-line input; `multiline` a full-width
   *  textarea (for list-shaped values — one entry per line by
   *  convention). Both hold a plain string value. */
  type: 'boolean' | 'text' | 'multiline' | 'number' | 'select';
  /** Must match `type`; for `select`, must be one of `options`. */
  default: PluginSettingValue;
  /** Required for `select` (the choices), forbidden otherwise. */
  options?: readonly string[];
  /** Muted helper line rendered under the control. */
  description?: string;
}

export interface PluginDefinition {
  id: string;
  name: string;
  apiVersion: number;
  commands: PluginCommandDef[];
  settings?: PluginSettingDef[];
  /** Same list as the manifest's `permissions` (section 3). */
  permissions?: string[];
  /** Your reason per permission, for `api.permissions.request` prompts. */
  permissionReasons?: Record<string, string>;
  /** Same list as the manifest's `networkHosts` (for `net.fetch`). */
  networkHosts?: string[];
  /** Runs at load and again with a fresh api after every permission
   *  change; return a cleanup. */
  activate?: (api: CardMirrorPluginApi) => void | (() => void);
}
```

Rules:

- `id` must match the manifest `id`.
- Every command `id` must start with `<pluginId>.`, for example
  `cardmirror-ebb.sendToFlow`.
- Command ids must be unique, both inside the definition and across
  all registered plugins.
- Every command needs a non-empty `label` and a `run` function.
- Each registered plugin receives one `CardMirrorPluginApi` object,
  minted for its plugin id. Registered commands appear in the command
  palette and the keymap, and (since 0.1.0-beta.22) users can bind
  them to custom ribbon buttons — uninstalling the plugin unconfigures
  any buttons bound to its commands.

### Declared settings (since 0.1.0-beta.22)

The optional `settings` array declares user-configurable settings.
CardMirror renders the controls: an enabled plugin that declared
settings gets a gear on its row in Settings → Plugins, which opens a
modal with one control per entry (checkbox, text field, multiline
textarea, number field, or dropdown). Changes apply immediately —
there is no save step. The `multiline` type (since 1.4.0) renders a
full-width textarea for list-shaped values — one entry per line by
convention; its value is a plain string, and a plugin adopting it
should set `minAppVersion` to `1.4.0`.

- `key` must match `[a-zA-Z0-9][a-zA-Z0-9_-]*` and be unique within
  the plugin.
- Values persist in the plugin's storage bag under the reserved
  `__settings` key, so they survive restarts and are removed with the
  plugin on uninstall.
- Read values with `api.settings.get(key)` (section 3). A stored value
  that no longer matches the declared type — or, for `select`, is no
  longer among `options` — reads as the declared `default`.
- The gear only appears while the plugin is enabled: a disabled
  plugin's bundle never ran, so its declared settings are unknown to
  the host.

### Secrets (`secrets`)

For API keys and tokens, declare a `secrets` list instead of a `text`
setting. Check `api.supports?.('plugin.secrets')` before relying on it.

```ts
secrets: [
  { key: 'apiKey', label: 'Crossref API key', description: 'From your Crossref account page.' },
],
// later, in a command or activate:
const key = await api.secrets?.get('apiKey'); // string | null
```

- The gear modal shows a masked field per secret, with Save and Clear.
  A saved value is never shown again; the row only says whether one is
  saved.
- Values are encrypted with the computer's keychain (Electron
  `safeStorage`) and kept outside the plugin's storage bag, so they never
  appear in `api.storage`, localStorage or a settings export. They are
  deleted when the plugin is uninstalled.
- Without a keychain (some Linux desktops have no keyring), secrets
  can't be saved: the modal says so and `get` returns `null`. Nothing is
  ever stored as plain text. Handle `null` by asking the user to set the
  key.
- `get` returns `null` for keys you didn't declare, keys the user
  hasn't entered, and on builds without a desktop bridge.
- At most 8 secrets; `key` follows the setting-key rule. Off-shape
  entries are dropped, never fatal, and builds before it ignore the
  field. That's why it isn't a setting `type`: an unknown setting type
  makes older builds reject the whole plugin.
- Like every permission, this keeps secrets safe at rest, not from other
  plugins: bundles share the renderer's main world.

### Failure behavior

Registration never throws and never crashes the app. The registry
rejects a bad definition, writes a console warning, and shows the
toast "Plugin failed to load: `<reason>`". Rejection reasons:

- `apiVersion` is not `1`.
- The plugin id is missing, or a plugin with that id is already
  registered.
- `commands` is not an array.
- A command id lacks the `<pluginId>.` prefix, or is a duplicate.
- A command lacks a `label` or a `run` function.
- A declared setting is off-shape: bad or duplicate `key`, missing
  `label`, unknown `type`, a `default` that doesn't match `type`, a
  `select` without a non-empty `options` list (or whose `default`
  isn't among them), or `options` on a non-`select` type. One bad
  setting rejects the whole registration.

A `run` function that throws, or that returns a rejected promise, does
not crash the app. The registry logs the error and shows a toast with
the plugin name.

## 3. The capability API

Each command's `run` (and the definition's `activate`) receives one `api`
argument. The core surface and the optional namespaces' slots, copied from
`src/editor/plugin-api.ts`; each namespace's own types are in
`src/plugin-sdk/index.ts` and described in the sections below:

<!-- api-surface:start -->
<!-- Copied from src/editor/plugin-api.ts. Do not edit by hand: run `npm run docs:permissions`. -->

```ts
export type ExtractedKind =
  | 'pocket'
  | 'hat'
  | 'block'
  | 'tag'
  | 'analytic'
  | 'undertag'
  | 'cite';

export interface ExtractedItem {
  kind: ExtractedKind;
  text: string;
  /** Opaque provenance token (see plugin-source-token.ts). */
  source: string;
}

export interface ExtractResult {
  ok: true;
  docId: string;
  docTitle: string;
  items: ExtractedItem[];
}

export type ExtractErrorCode = 'no-heading-at-cursor' | 'no-active-doc' | 'empty-selection';
export interface ExtractError {
  ok: false;
  error: ExtractErrorCode;
}

export type JumpResult =
  | { ok: true }
  | { ok: false; error: 'doc-not-open' | 'not-found' | 'bad-request'; docTitle?: string };

export interface FlowAppInfo {
  id: string;
  app: string;
  appVersion: string;
  schema: number;
  kind: 'flow';
  /** Whether the app answered a liveness ping just now. Closed apps are
   *  LISTED (their identity registration persists) — selection never
   *  requires the app to be running; sends to a closed app fail at
   *  runtime with `app-not-running`. Keep in sync with the main-process
   *  declaration in apps/desktop/src/bridge-handshake.ts. */
  running: boolean;
}

export type FlowPostResult =
  | { ok: true; status: number; body: unknown }
  | { ok: false; error: 'no-such-app' | 'app-not-running' | 'timeout' | 'bad-response' | 'unsupported' };

export interface PluginStorage {
  get(key: string): unknown;
  /** `__settings` is reserved — it holds the values of the settings the
   *  plugin declared at registration (rendered by the host's settings
   *  modal). Writing it directly only corrupts your own settings; reads
   *  through `api.settings.get` fall back to declared defaults. */
  set(key: string, value: unknown): void;
  /** Remove a key. `__settings` is ignored (the user's setting values
   *  aren't the plugin's to wipe). Absent on builds before it existed:
   *  check `typeof api.storage.delete === 'function'`. */
  delete?(key: string): void;
  /** Every key this plugin has stored, sorted, without `__settings`.
   *  Absent on builds before it existed. */
  keys?(): string[];
}

export interface PluginSettingsApi {
  /** Current value of a setting DECLARED in the plugin definition's
   *  `settings` array (the declared default when the user hasn't set
   *  it); undefined for undeclared keys. */
  get(key: string): boolean | string | number | undefined;
  /** Fires when the user changes one of this plugin's settings in the
   *  settings modal. Returns an unsubscribe function. Most plugins
   *  don't need this — reading lazily via `get` when a command runs
   *  always sees the current value. */
  onChanged(cb: (key: string, value: boolean | string | number) => void): () => void;
}

/** What this plugin was granted (see plugin-permissions.ts). Absent on
 *  CardMirror builds that predate permissions — feature-detect with
 *  `api.permissions?.has('ui.dialogs')`. */
export interface PluginPermissionsApi {
  has(permission: string): boolean;
  /** Granted permissions, sorted. */
  list(): string[];
  /** Why a permission is or isn't available, so the plugin can point
   *  the user at the right fix: `denied` → Settings → Plugins (the
   *  user declined or revoked it), `unsupported` → update CardMirror,
   *  `undeclared` → the plugin's own definition never asked for it. */
  status(permission: string): PermissionStatus;
  /** Ask the user for a permission this plugin declared but doesn't
   *  hold, at the moment a feature needs it. CardMirror shows a prompt
   *  (Allow / Not now / Don't ask again) only shortly after the user
   *  acted on the plugin (ran its command, clicked its menu item or
   *  notice button, used its panel) or a permission-gated event reached
   *  it (a file it can read opened, the focused document changed), one
   *  prompt at a time, and never for a permission the user blocked;
   *  otherwise it resolves at once without asking. `reason` (one line,
   *  ≤ 200 chars) is shown as the plugin's own words, in place of its
   *  `permissionReasons` entry.
   *
   *  Resolves the permission's status after the answer and the plugin's
   *  CURRENT api: an api object never gains namespaces, so on `granted`
   *  carry on with `result.api` (`activate` also re-runs with it). A
   *  permission that is already granted, unsupported or undeclared
   *  resolves right away with that status. */
  request(permission: string, opts?: { reason?: string }): Promise<PluginPermissionRequestResult>;
}

/** What `api.permissions.request` resolves. */
export interface PluginPermissionRequestResult {
  status: PermissionStatus;
  /** The plugin's current api — use it after a grant. */
  api: CardMirrorPluginApi;
}

/**
 * The api object handed to every command's `run`, and to the
 * definition's `activate` (the place to register long-lived hooks —
 * `files.onOpen`, `events.on*` — since it runs at load and again with a
 * fresh api whenever the grant changes).
 *
 * Growing the API: optional namespaces appear only when the plugin
 * declared the matching permission (`permissions: ['ui.dialogs']` in
 * both `cardmirror-plugin.json` and the registered definition) AND the
 * user granted it. Always feature-detect — `api.ui?.choose(...)` — since
 * a user can revoke a permission at any time, and older CardMirror
 * builds have neither `permissions` nor the optional namespaces. Use
 * `api.permissions?.status(p)` to tell the user why something is
 * missing. Don't gate on `minAppVersion` or `appVersion` for these:
 * fork, upstream and federation (`-f`) version numbers aren't
 * comparable (see PLUGINS.md, "About `minAppVersion`").
 */
export interface CardMirrorPluginApi {
  readonly appVersion: string;
  extractSelection(): ExtractResult | ExtractError;
  jumpToSource(token: string): Promise<JumpResult>;
  flowApps(): Promise<FlowAppInfo[]>;
  flowPost(appId: string, route: string, body: unknown): Promise<FlowPostResult>;
  docInfo(): { docId: string; docTitle: string } | null;
  showToast(message: string): void;
  storage: PluginStorage;
  settings: PluginSettingsApi;
  /** Secrets the definition declared in `secrets` (feature id
   *  `plugin.secrets`), kept in the OS keychain. No permission: declaring
   *  a secret and the user entering it is the consent. Builds before it
   *  lack it: `api.secrets?.get(key)`. */
  readonly secrets?: PluginSecretsApi;
  /** Present on permission-aware builds (optional in the type because
   *  older hosts lack it). */
  readonly permissions?: PluginPermissionsApi;
  /** Whether this build implements a permission id (`'doc.create'`) or a
   *  feature id (`'doc.read.formatting'`), granted or not. Builds before
   *  it lack it: `api.supports?.(id) === true` is the check. */
  supports?(id: string): boolean;
  /** `ui.dialogs`. */
  readonly ui?: PluginUiApi;
  /** `files.data` / `files.pick` / `files.save` (methods per permission). */
  readonly files?: PluginFilesApi;
  /** Any `collab.*` (methods per permission). Sessions are named by
   *  ADDRESS (`code@server`), the same on federated and non-federated
   *  builds. */
  readonly collab?: PluginCollabApi;
  /** `doc.read` / `doc.edit` / `doc.modify` / `doc.delete` / `doc.create` / `doc.open` (methods per permission). */
  readonly doc?: PluginDocApi;
  /** `doc.events`. */
  readonly events?: PluginEventsApi;
  /** `ui.panel`. */
  readonly panel?: PluginPanelApi;
  /** `ui.contextMenu`. */
  readonly menu?: PluginMenuApi;
  /** `ui.notices`. */
  readonly notices?: PluginNoticesApi;
  /** `doc.annotate`. */
  readonly annotations?: PluginAnnotationsApi;
  /** `net.fetch` (to the hosts in the plugin's `networkHosts`). */
  readonly net?: PluginNetApi;
  /** `print.pages`. */
  readonly print?: PluginPrintApi;
}
```

<!-- api-surface:end -->

### Methods

- `appVersion` - the CardMirror version string, for display and
  logging. Don't parse it to decide what's supported, because fork,
  upstream and federation builds number differently. Feature-detect
  instead.
- `extractSelection()` - synchronous typed extraction from the focused
  document (rules below). If the document has no `docId` yet, the call
  mints and stamps one.
- `jumpToSource(token)` - scroll to and select the source of an
  extracted item. The resolver tries the focused document first, then
  every open window. `doc-not-open` carries `docTitle` so you can tell
  the user which document to open.
- `flowApps()` - every REGISTERED flowing app from the handshake
  directory (section 4), each with a `running` flag from a liveness
  ping. Closed apps are listed with `running: false` — selection UIs
  must not require an app to be running; a send to one fails at
  runtime with `app-not-running`.
- `flowPost(appId, route, body)` - a brokered loopback POST to a
  flowing app. The main process reads the target's handshake files,
  attaches the token header, and applies a timeout. Plugins never see
  tokens or sockets. `unsupported` means the desktop host surface is
  absent. The `ok` field shows transport success only. Read the
  `status` field for the HTTP result.
- `docInfo()` - `docId` and `docTitle` of the focused document, or
  `null` when there is none or the doc has no id yet.
- `supports(id)` - whether this build implements a permission id or a
  feature id, whether or not your plugin has it. See "Feature
  detection" below. Builds before it lack the method, so call it as
  `api.supports?.(id) === true`.
- `showToast(message)` - a transient notification in the app.
- `storage` - per-plugin persistent key-value storage. Values must be
  JSON-serializable. The `__settings` key is reserved (section 2).
  `storage.keys()` lists your keys (sorted, without `__settings`), and
  `storage.delete(key)` removes one (`__settings` can't be deleted).
  Older builds lack both, so check
  `typeof api.storage.delete === 'function'`.
- `secrets` - values of the secrets declared in the definition's
  `secrets` list, read with `await api.secrets.get(key)` (section 2,
  "Secrets"). Builds before it lack it: `api.secrets?.get(key)`.
- `settings` (since 0.1.0-beta.22) - values of the settings declared in
  the definition. `get(key)` returns the current value (the declared
  default when the user hasn't set it) or `undefined` for undeclared
  keys. `onChanged(cb)` fires when the user changes a value in the
  settings modal and returns an unsubscribe function — most plugins
  can skip it and read lazily in each command's `run`.

### Permissions

Everything beyond the members above is behind a permission. A plugin
lists the permissions it wants in both `cardmirror-plugin.json` and its
registered definition. The user consents at install, and the plugin gets
only the permissions in both lists that the user allowed and this build
supports. Each namespace method exists only with its permission, and the
permission is checked again on every call: a call through an `api` object
kept from before a revoke throws, or for a method returning a promise
rejects, with an error whose `name` is `'PluginPermissionError'`.
Feature-detect with `api.ns?.method` and explain gaps with
`api.permissions?.status(p)`.

The install dialog lists every supported permission with a ticked
checkbox. The user can untick any of them before the plugin first runs.
Related permissions share one row (for example "Use your co-editing
sessions"), with a box for all of them and a Details dropdown for each;
the row's name fits what you asked for ("Create and open documents" for
`doc.create` + `doc.open`, whose Details note says the user can
exclude folders from it). **Critical** permissions (`doc.delete`)
always get their own row with a red Critical badge, and start
**unticked**: the user opts in on purpose, so expect to ask for them
with `api.permissions.request` when the feature is used.
An update lists permissions its new version adds, ticked. It also lists
permissions the user turned off, unticked, while that plugin's "ask
again" switch is on. The shield button in Settings → Plugins changes
all of this later.

#### Asking when a feature needs it

A plugin can run with only some of its permissions and ask for one at
the moment a feature needs it:

```ts
const r = await api.permissions.request('collab.join', {
  reason: 'To join the session this file links to',
});
if (r.status === 'granted') await r.api.collab?.join(address);
```

- `request` resolves `{ status, api }`. An api object never gains
  namespaces, so after a grant carry on with `r.api`. `activate` also
  re-runs with it.
- The user answers **Allow**, **Not now**, or **Don't ask again**. A
  permission that is already granted, undeclared or unsupported
  resolves at once with that status, without a prompt.
- CardMirror shows a prompt only within 10 seconds of a trigger for
  your plugin:
  - the user ran one of its commands, clicked its menu item or a
    notice button, or used its panel;
  - a file with its data opened (`files.onOpen`), a document opened
    (`events.onDocOpen`), or the focused document changed
    (`events.onFocusChange`).

  Typing, selection changes and saves never count. Outside that window,
  `request` resolves `denied` without asking, so don't call it from
  timers or on load.
- One prompt is shown at a time. "Not now" to a prompt that an event
  triggered keeps event-triggered prompts for that permission quiet
  until CardMirror restarts. A prompt from the user's own action can
  still appear.
- "Don't ask again", or the user turning off "Let it ask again" in the
  shield dialog, makes `request` resolve `denied` without a prompt.
  Point the user at Settings → Plugins instead.
- `reason` (one line, at most 200 characters) replaces the
  definition's `permissionReasons` entry for that prompt. Like
  `permissions`, the registered definition can carry
  `permissionReasons`. The definition's text is used for prompts and
  for bundles loaded from file. The manifest's text is used for install
  and update.
- `request` exists on every build that has `api.permissions`. Older
  builds have neither, so feature-detect with
  `api.permissions?.request`.

#### Feature detection (`api.supports`)

A method's presence tells you its permission is granted. It doesn't tell you whether this build understands a newer **field** on that method. An older build may ignore a field it doesn't know, or refuse the whole call with a vague `bad-request`. So every field like that gets a **feature id**, and `api.supports(id)` says whether this build implements it:

```ts
if (api.supports?.('doc.read.formatting')) {
  const snap = api.doc?.read?.(undefined, { formatting: true });
} else {
  // Older CardMirror: plain text only, or tell the user to update.
}
```

- Feature ids look like permission ids: `<permission or namespace>.<method>.<feature>`.
- `supports` also takes permission ids (`api.supports?.('net.fetch')`). Unlike `permissions.status`, it answers for permissions you didn't declare, which helps decide whether to ask for one at all.
- It reports what the build implements, not what you were granted. A supported feature still needs its permission.
- Ids are never renamed or removed once released. An id this build doesn't know returns `false`, never an error.
- Builds before `supports` existed don't have it, and `api.supports?.(id) === true` is then false. Fall back to the checks each section gives (such as `card.formatting !== undefined`).

| Feature id | What it covers |
| --- | --- |
| `doc.read.formatting` | `doc.read(docUid, { formatting: true })` and the `formatting` span lists |
| `doc.read.bodyRead` | `PluginCard.bodyRead` read-aloud ranges |
| `doc.insert.paragraphs` | `doc.insert({ paragraphs })` formatted insert |
| `plugin.activate.asyncCleanup` | The cleanup an `async` `activate` resolves to is honored |

#### Documents: `docUid` and `docId`

Two ids name a document, and they are not interchangeable:

- `docUid` is the handle of a document **open in this window**. Every namespace method that takes a document takes a `docUid` (the focused document when you leave it out). It is stable while the document stays open, but means nothing after it closes or in another run. Don't store it.
- `docId` is the document's **persistent** id, saved in the file. It is `null` for a document that has never been stamped (`extractSelection` stamps one). Store this one, and compare it across runs.

`files.focusedDoc()`, `doc.read()` and the `files` hooks give you both.

#### Lifecycle (`activate`)

`activate(api)` runs when the plugin registers, and **again** with a fresh `api` every time that api is re-minted: when the user grants or revokes a permission, or the bundle re-registers. Register long-lived hooks here, and feature-detect each namespace:

```ts
activate(api) {
  const offs = [
    api.events?.onDocChange((e) => recheck(api, e.docUid)),
    api.files?.onOpen((data, ctx) => restore(data, ctx)),
  ];
  return () => offs.forEach((off) => off?.());
},
```

- Return a cleanup function. It runs before the next activation and when the plugin is unregistered. A throw or a rejection is logged, and the plugin stays registered.
- An `async` `activate` may resolve to its cleanup instead. If the api was re-minted or the plugin unregistered before the promise settled, CardMirror runs that cleanup as soon as it arrives, so a slow activation never leaves hooks behind. Builds before this ignore a resolved cleanup (`api.supports?.('plugin.activate.asyncCleanup')` says which you have). To support them, register hooks synchronously and return the cleanup synchronously.
- Unsubscribe in the cleanup, or a re-activation registers your listeners twice. (`files.onSave` / `files.onOpen` keep one hook per plugin, so registering again replaces them.)
- Keep using the newest `api`. An old reference keeps its methods, but a call to one whose permission was revoked throws `PluginPermissionError` (or rejects with it, for a method that returns a promise).

#### Dialogs (`ui.dialogs` → `api.ui`)

How plugin dialogs, notices and panels should look and read, and what
CardReflex guarantees about them, is in
[`INTERFACE.md` → Part B](./INTERFACE.md#part-b-plugin-facing-interface).

```ts
const picked = await api.ui?.choose({
  message: 'Which session?',
  detail: 'Optional second line',
  choices: [{ value: 'a', label: 'Session A', description: 'Started 5 min ago' }],
}); // the picked `value`, or null on Cancel / Esc
const ok = await api.ui?.confirm('Replace your local copy?', { okLabel: 'Replace' });
```

`choose` shows up to 9 two-line buttons, and the number keys 1 to 9 pick them. Each `value` is unique and at most 64 characters. Every dialog is labeled with your plugin's name.

Answering one of your dialogs (any choice, or OK) counts as using your plugin, so a call that needs the 10-second window, such as `files.pick` or `doc.create`, still works right after it, however long the user took to answer.

#### Notices (`ui.notices` → `api.notices`)

```ts
const n = api.notices?.post({
  key: 'verify-done',            // ≤ 64 chars, unique within your plugin
  title: 'Sources checked',
  body: '3 problems found',
  severity: 'info',              // 'info' (default) | 'warning'
  toast: true,                   // default true; first post of a key only
  actions: [{ label: 'Show', run: () => panel.show() }], // ≤ 2
});
n?.clear();
```

A notice lands under the status-bar ⓘ chip. Posting the same `key` again updates that notice (shown ×N) instead of adding another, and never toasts a second time. A button's `run` fires after the notice is dismissed, and only if the plugin still holds `ui.notices` then.

#### Data in the file (`files.data` → `api.files`)

```ts
api.files?.onSave((ctx) => ({ data: { v: 1, ignored }, summary: 'Cite Check: 2 ignored' }));
api.files?.onOpen((data, ctx) => restore(data, ctx.docUid));
api.files?.get(docUid);   // your stored data for an open doc, or null
api.files?.focusedDoc();  // { docUid, docId, title } | null
```

- The save hook runs synchronously on every **working-copy** save: Save, Save As, autosave and the crash journal. It never runs for exports. Return `{ data, summary? }` to write, `null` to remove your entry, or `undefined` to keep the stored entry unchanged. It must be fast and must not throw.
- `onOpen` fires once for each opened document that carries your entry, including documents already open when the hook registers.
- `data` is any JSON, at most 64 KB serialized. An oversized or non-JSON answer is ignored, with a console warning. Version your shape (`{ v: 1, … }`): files outlive builds of your plugin.
- `summary` is optional, at most 200 characters of printable ASCII. CardMirror also writes it into the file's gzip header, where tools such as `exiftool` show it without opening the file. Never put secrets in it.
- Entries are kept across every save, including saves on machines where your plugin isn't installed. Other plugins' entries are never visible to you.

#### Co-editing (`collab.*` → `api.collab`)

Each method exists only with its own permission (see the table above). Sessions are named two ways:

- A **code** (`shareCode()`, `viewCode()`) is what a person pastes into this build's join box. Show codes to people.
- An **address**, `<code>@<server URL>` (`shareAddress()`, `viewAddress()`), is the portable machine form. Store addresses, and hand them back to the API.

Every method that takes a code also takes an address, and a plain code means "on your server". The surface is the same on federated and non-federated builds. What differs is only which servers `reach()` reports as reachable and each session's `crossServer` value.

```ts
const s = api.collab?.current?.();          // { roomId, role, title, server, crossServer } | null
const addr = api.collab?.shareAddress?.();  // sync: usable inside a files.onSave hook
const live = await api.collab?.probe?.(addr!);               // 'live' | 'ended' | 'unknown' | 'unreachable'
const out = await api.collab?.join?.(addr!, { intoDoc: docUid }); // PluginJoinOutcome
```

- `current().server` is filled only with `collab.server`. The session key is never exposed.
- `localRecord(roomId)` says whether this machine was in the room before. When its `docId` matches an opened file's, CardMirror itself offers Rejoin / Leave, so don't prompt as well.
- `probe` never joins or shows the user as present. Results are cached per session for a minute.
- `join(…, { intoDoc })` replaces a clean open document with the session while keeping its file, so saving writes the live copy back. One join per plugin at a time.
- Result types are growing unions. Read a `PluginJoinOutcome` you don't know as a failure, a `PluginCrossServer` you don't know as `'off'`, and `'unknown'` as "can't tell".

#### Reading documents (`doc.read` → `api.doc.read`)

```ts
const snap = api.doc?.read?.(docUid); // null when no such doc is open
snap?.outline;   // [{ id, type: 'pocket'|'hat'|'block'|'tag'|'analytic', level: 1-4, text }]
snap?.cards;     // [{ headingId, kind: 'card'|'analytic', heading, cite, citeParagraphs, body, bodyRead, undertags }]
snap?.stats;     // word counts, incl. readAloudWords { body, other }
```

To find a document other than the focused one, list them:

```ts
const docs = (await api.doc?.list?.()) ?? [];
// [{ docUid, docId, title, focused, speech, here }]
const speech = docs.find((d) => d.speech);
if (speech) await api.doc?.insert?.({ text: tag, role: 'tag', at: 'end', docUid: speech.docUid });
```

`list` covers every document open in CardMirror, in every window: this window's documents first (`here: true`), then the others. `speech` marks the one the user designated as the speech document, where "Send to speech" lands. `focused` is only ever true for a document in this window.

Which methods reach which documents:

- `insert` and `jumpTo` work on any listed document. For one in another window, that window does the work (and re-checks your permission), and `jumpTo` brings that window to the front. This is how a "Send to speech" plugin works in the classic layout, where every document has its own window.
- `read`, `selection`, `replace` and `remove` only work on documents `here`. For the others, `read` and `selection` answer `null`, and `replace` and `remove` answer `no-doc`.
- `docId` is `null` for documents in other windows.
- Something that can't be copied between windows (a function in the request, say) makes a cross-window `insert` answer `bad-request`.

All text is plain. `cite` is the short cite (cite-formatted text), and `citeParagraphs` are the full cite paragraphs. Live views and linked copies are skipped, because their content lives elsewhere. The call is cheap enough to make on every `events.onDocChange`. Heading ids are what `doc.insert({ at: { after } })`, `doc.jumpTo` and `annotations.set` take. An id is `null` on a heading that doesn't have one yet.

#### Adding content (`doc.edit` → `api.doc.insert`)

```ts
const r = await api.doc?.insert?.({
  text: 'Line one\nLine two',   // lines become paragraphs / headings; ≤ 100,000 chars
  role: 'card',                 // 'pocket'|'hat'|'block'|'tag'|'analytic'|'body'|'card'|'cite'|'inline'
  at: { after: headingId },     // 'cursor' (default) | 'paragraphEnd' | 'end' | { after: headingId }
  newParagraph: true,           // default true
  docUid,
});
// { ok: true } | { ok: false, error: 'no-doc'|'read-only'|'spectator'|'not-found'|'mirrored'|'locked'|'body-text'|'bad-request' }
```

Each call is one undo step, and Repeat (Mod-Y) never replays it. An insert is refused, never silently dropped, in read mode, for spectators, inside live views and linked copies, and in AI-locked regions. `{ after: id }` inserts at the end of that heading's section or card.

`insert` only adds. With `at: 'cursor'` and text selected, it inserts right after the selection; it never replaces it (that takes `doc.modify` or `doc.delete`).

**Cursor or paragraph end.** With `at: 'cursor'`, new paragraphs go exactly at the cursor, the way F2 paste and companion apps insert. If the cursor is in the middle of a paragraph, that paragraph is split, and the text after the cursor ends up at the end of your last new paragraph:

```
The economy will| collapse by 2030.   + insert({ text: 'Analysis' })
→ The economy will
  Analysis collapse by 2030.
```

That is rarely what a plugin adding its own paragraph wants, and in a card's evidence it makes the quote read as if it continued in your words. Use `at: 'paragraphEnd'` instead: the end of the paragraph the cursor (or the end of the selection) is in. New paragraphs go right after it and never split it, and inline text (`newParagraph: false`) is appended to it. Headings and cards still go to the nearest outline slot, as with `'cursor'`. Builds before beta 3 refuse `'paragraphEnd'` with `bad-request`; fall back to `'cursor'` there if you must.

**No line break at all.** The default `newParagraph: true` starts a new paragraph before your text, but never adds one after it: your last line joins whatever followed the cursor (so at the very start of a paragraph, `'cursor'` gives `Analysisthe economy…`). To add words inside a paragraph instead, a correction next to a garbled word for example, pass `newParagraph: false`: the text goes in exactly at the cursor, with no paragraph created. In a card's evidence it is bracketed (below), and the original words stay: removing or rewording them takes `doc.modify` and is refused there by the evidence rule.

**Adding to a card's evidence.** Words you add to an existing card's body are put in square brackets by CardMirror, the way debaters mark words that aren't the source's:

- inline text (`newParagraph: false`) landing in a card body paragraph: `quoted text[ your words]`;
- new body paragraphs inside an existing card (text mode, or `paragraphs` entries before the first heading): `[your paragraph]`, one pair per paragraph.

So don't add brackets yourself: text bound for evidence that already contains square brackets, or characters that look like them (full-width `［］`, `⟦⟧`, `【】` and similar), fails with `body-text`. New cards you insert (a `tag` and what follows it), tags, cites, undertags and analytic units are never bracketed.

##### Formatted paragraphs (`paragraphs`)

Instead of `text`, pass `paragraphs`: one entry per paragraph, using the same span format `doc.read(…, { formatting: true })` returns. A card you read can go back in unchanged. Check `api.supports?.('doc.insert.paragraphs')` first, because older builds refuse the call with `bad-request`.

```ts
const r = await api.doc?.insert?.({
  paragraphs: [
    { role: 'block', text: 'Advantage two' },
    { role: 'tag',   text: 'Warming is real' },
    { role: 'cite',  text: 'Smith 24, professor', formatting: [{ from: 0, to: 8, style: 'cite' }] },
    { role: 'body',  text: 'Read this, not this.',
      formatting: [{ from: 0, to: 9, style: 'highlight', color: 'yellow' }, { from: 0, to: 9, style: 'underline' }] },
  ],
  at: 'end',
});
// { ok: true, ignoredStyles?: string[] } | { ok: false, error }
```

- `role` is `'pocket' | 'hat' | 'block' | 'tag' | 'analytic' | 'cite' | 'body' | 'undertag'`. A `tag` starts a card and an `analytic` starts an analytic unit. The `cite`, `body` and `undertag` entries after it go inside that card or unit, until the next heading.
- A paragraph is a cite because of its cite-formatted text, as in the editor. So give a `cite` entry at least one `cite` span (the short cite, like `Smith 24` above). One without any, or whose cite characters are all under `emphasis`, becomes a `body` paragraph, and is bracketed like one when it lands in an existing card's evidence.
- `cite`, `body` and `undertag` entries **before** the first heading go where `role: 'card'` text goes: into the card at the target, or as plain paragraphs outside a card. The headings and cards that follow are placed at the nearest outline slot, the same place a dragged heading would land, so they never split a card.
- `text` is one paragraph, with no line breaks. Spans use `[from, to)` offsets into `text`. Different styles may overlap.
- `cite` and `emphasis` can't overlap on the same characters. Where they do, `emphasis` wins. Either one replaces `underline` in body text, matching what the editor does.
- An unknown highlight color becomes yellow. `shading` needs `#rrggbb`.
- A style this build doesn't know is skipped, and its name is listed in `ignoredStyles`. It is never applied silently.
- Each paragraph carries only the formatting you send. Text without spans is plain.
- The whole call is one undo step. Heading ids are new: `headingId`s from a card you read are never reused.
- Any of these makes the call `bad-request`: both `text` and `paragraphs`, an empty or non-array `paragraphs`, more than 2,000 entries, more than 100,000 characters in total, an unknown role, a line break in `text`, or a span out of range.

#### Text addresses (`PluginTextRange`)

`doc.modify`, `doc.delete`, `doc.annotate` and `doc.selection` name
existing text the way `doc.read` describes it, never by position:

```ts
{ headingId: card.headingId, part: 'body', index: 1, match: 'exact text', occurrence: 0 }
```

- `part` is `'heading'` (the heading itself) or `'cite'` / `'body'` /
  `'undertag'`, paragraphs of the card or analytic unit the heading
  starts. `index` is the paragraph's index in `citeParagraphs` / `body`
  / `undertags` (default 0).
- `match` is the exact text there now (≤ 10,000 characters);
  `occurrence` picks among repeats in that paragraph (default 0).
  `replace` and `remove` require `match`, so a document that changed
  since you read it fails with `changed` instead of being edited blind.
- Text outside cards and headings, and inside live views or linked
  copies, has no address.

#### Changing text (`doc.modify` → `api.doc.replace`)

```ts
const r = await api.doc?.replace?.({
  edits: [
    { range: { headingId, part: 'cite', match: 'Smith 24' }, text: 'Smith 2024' },
    { range: { headingId, part: 'heading', match: 'Warming' }, text: 'Climate change',
      formatting: [{ from: 0, to: 7, style: 'emphasis' }] }, // optional
  ],
  docUid,
});
// { ok: true, ignoredStyles? } | { ok: false, error, editIndex? }
// error: 'no-doc'|'read-only'|'spectator'|'not-found'|'changed'|'mirrored'|'locked'
//        |'bad-request'|'needs-delete'|'needs-user-action'|'body-text'
```

- All edits apply as one undo step, or none do. `editIndex` says which
  edit failed. Overlapping edits are `bad-request`.
- `text` is one paragraph (no line breaks) and can't be empty. Without
  `formatting` it takes the formatting of the first character it
  replaces; with it, exactly the spans you send.
- **Card evidence keeps its words.** A card's body paragraphs are
  quoted evidence, so an edit there may change how the text looks, not
  what it says. A paragraph's letters and digits must stay the same and
  in the same order, with word breaks where they were and any
  punctuation that touches a digit (`90.5%`, `-5`, `1,000`). Formatting,
  spacing, quote style, other punctuation, ligatures (`ﬁ` → `fi`) and
  line-break hyphens (`eco- nomic` → `economic`) can change. Anything
  else fails with `body-text`, the error upstream CardMirror's
  `/replace` route uses for the same rule. Several edits to one
  paragraph are judged together. Text inside balanced square brackets
  doesn't count, since brackets mark words that aren't the source's:
  you can reword or remove `[sic]`, or words `insert` bracketed, but
  not move a bracket so it takes in quoted words. Analytic units, tags, cites and
  undertags aren't evidence and can be reworded freely.
- **No invisible characters.** Zero-width characters, direction marks
  and overrides, and the BOM are removed from any text a plugin adds
  with `replace`, `insert` or `create`, and `formatting` offsets are
  moved to match. Text that is nothing but those characters is
  `bad-request`.
- **Replace isn't delete.** An edit that removes more than 20
  characters *and* more than half of its `match` fails with
  `needs-delete` unless the plugin also holds `doc.delete`.
- **Volume budget.** More than 50 edits or 5,000 characters changed in
  one document within 10 seconds (this call included) only runs within
  10 seconds of a trigger for your plugin; otherwise `needs-user-action`.
  Large changes (20+ places or 2,000+ characters) post a status-bar
  notice, labeled with your plugin's name, with an Undo button.
- Refused, never silently dropped, in read mode, for spectators, in
  AI-locked regions, and at most 500 edits per call.

#### Deleting content (`doc.delete` → `api.doc.remove`)

```ts
const r = await api.doc?.remove?.({
  targets: [
    { headingId: staleCard.headingId },                          // a whole card / analytic unit
    { headingId, part: 'undertag', match: ' (internal note)' },  // a stretch of text
  ],
});
// same result shape as replace (no 'needs-delete'; 'body-text' as below)
```

- `doc.delete` is **critical**: it starts unticked at install, so most
  users will grant it through `api.permissions.request('doc.delete', …)`
  when your feature needs it.
- A target without `part` removes the card or analytic unit that
  heading starts; pockets, hats and blocks can't be removed whole
  (`bad-request`). Text targets require `match`.
- Inside a card's body, a text target may remove only what doesn't
  change what the card says (stray spaces, punctuation away from
  digits, invisible characters). Removing words fails with
  `body-text`; remove the whole card by its heading id instead.
- One undo step, all or nothing, the same volume budget and Undo notice
  as `replace`.

#### Where the user is (`doc.selection`, with `doc.read`)

```ts
const sel = api.doc?.selection?.(docUid); // null when no such doc is open
// { docUid, empty, text, truncated?, from: PluginTextPoint, to: PluginTextPoint }
// PluginTextPoint: { headingId: string|null, part: 'heading'|'cite'|'body'|'undertag'|null, index, offset }
```

`text` is the selected text, paragraphs joined by line breaks, at most
10,000 characters (`truncated: true` when cut). `from` / `to` use the
text-address vocabulary, with `offset` in characters into that
paragraph; `headingId` is `null` where text has no address. Pair it
with `events.onSelectionChange`, which only says that the selection
moved.

#### Opening documents from disk (`doc.open` → `api.doc.open`)

```ts
const r = await api.doc?.open?.();                          // the system file picker
const r2 = await api.doc?.open?.({ path: '/Users/me/Backfiles/Aff.cmir' }); // desktop only
// { ok: true, docUid: string | null }
// | { ok: false, error: 'cancelled'|'needs-user-action'|'unavailable'|'not-found'|'unsupported-format'|'bad-request' }
```

- It opens the way File → Open does: in a new window in
  single-document mode, or a pane the user picks in the workspace, and
  a file already open in another window isn't opened twice. `docUid`
  is set when the document is open in **this** window afterwards,
  including when it already was (so `api.doc` can reach it), and `null`
  otherwise.
- `path` must be absolute and end in `.cmir` or `.docx`; anything else,
  including a `.cmir-journal` recovery file, is `unsupported-format`.
  The web version has no paths (`unavailable`).
- Like `doc.create`, only within 10 seconds of a trigger for your
  plugin; otherwise `needs-user-action`.
- Pass a `path` only right after the user acts on your plugin (a
  command, a menu item, a panel click), never from an event handler.
  The 10-second window is the only part of that CardMirror enforces.
- Only files CardMirror already knows the user put in play open by
  path: ones under a File search folder, or opened, picked or saved
  before. Anything else, and anything in a folder the user excluded
  under **Settings → Plugins → Folders plugins can't open**, answers
  `not-found`, as if the file didn't exist. The picker form isn't
  affected by the exclusions.
- It gives you a document, not a file's bytes: read it with `doc.read`
  like any other open document. For the bytes of a file the user
  picks, use `files.pick`.
- `doc.open` sits in the consent dialog's "Change your documents"
  row, though it changes nothing by itself: what it opens, your other
  permissions then reach.
- `files.pick`, `files.save` and `files.data` share `api.files`.
  Without `files.data`, its methods are still there but throw a
  `PluginPermissionError`: check `api.permissions?.has('files.data')`.

#### Reading a file the user picks (`files.pick` → `api.files.pick`)

```ts
const r = await api.files?.pick?.({
  extensions: ['pdf'],          // optional: offered in the picker, without the dot
  description: 'PDF documents', // optional: the filter's label
  maxBytes: 20 * 1024 * 1024,   // optional: at most (and by default) 64 MB
});
// { ok: true, name, bytes: Uint8Array }
// | { ok: false, error: 'cancelled'|'needs-user-action'|'too-large'|'unavailable'|'bad-request' }
```

- It always shows the system file picker, titled with your plugin's name. There is no `path`: you get only the file the user picks. For documents (`.cmir`, `.docx`) that should open as documents, use `doc.open`.
- `name` is the file's name, never its path. The extension filter is a convenience, not a guarantee (the user can pick another file), so check what you got.
- Only within 10 seconds of the user using your plugin: running a command, clicking its menu item, notice button or panel, or answering its dialog. An event reaching your plugin (a document opening, the focus moving) doesn't count. Otherwise `needs-user-action`, without a dialog.
- Picking a file counts as using your plugin, so `doc.create` or `files.save` can follow even after a long browse.
- The web version uses the browser's own picker (no title).

#### Saving a file (`files.save` → `api.files.save`)

```ts
const r = await api.files?.save?.({
  name: '1AC.pdf',           // the suggested name, not a path
  bytes,                     // Uint8Array, at most 64 MB
  extensions: ['pdf'],       // optional: the only extensions the saved file may have
});
// { ok: true, name } | { ok: false, error: 'cancelled'|'needs-user-action'|'too-large'|'refused-type'|'unavailable'|'bad-request' }
```

- It always shows the system save dialog, starting at `name`; the user decides where the file goes and what it is called (`name` in the result, never the path). The system dialog asks before replacing a file.
- `refused-type`: programs, scripts, launchers, libraries and package or installer formats are never written (`.exe`, `.bat`, `.ps1`, `.msi`, `.sh`, `.desktop`, `.app`, `.dmg`, `.pkg`, `.deb`, `.rpm`, `.pkg.tar.zst`, `.flatpak`, `.snap`, `.AppImage`, `.jar`, `.lnk`, `.dll`, … the full list is `REFUSED_SAVE_SUFFIXES` in `src/editor/plugin-file-rules.ts`), nor hidden names (`.bashrc`). With `extensions`, any other extension is refused too. This is checked on your suggestion **and** on the name the user types in the dialog, so a file can't be renamed into one of these.
- Same 10-second window as `files.pick`; a successful save renews it.
- Desktop only: the web version answers `unavailable`, because a browser download is written before its final name could be checked.

#### Printing and rendering pages (`print.pages` → `api.print`)

```ts
// A PDF of the whole document, as the user sees it, with bookmarks and page numbers:
const pdf = await api.print?.toPdf({
  source: { doc: 'all' },                 // or 'selection', or { headingId }; + docUid?
  page: 'Letter',                         // 'A4' | 'Legal' | { widthIn, heightIn }
  outline: true,                          // pockets/hats/blocks/tags become PDF bookmarks
  footer: '{title} · {page} of {pages}',
});
// Your own page as an image:
const png = await api.print?.toImage({ source: { html: '<div style="…">…</div>' }, width: 800, scale: 2 });
// The system print dialog:
const shown = await api.print?.show({ source: { doc: { headingId } } });
// toPdf / toImage: { ok: true, bytes: Uint8Array }; show: { ok: true, printed: boolean }
// | { ok: false, error: 'busy'|'too-large'|'failed'|'no-doc'|'needs-permission'|'needs-user-action'|'unavailable'|'bad-request' }
```

- **Sources.** `{ html }` is your own page. `{ doc }` is part of an open document (the focused one unless `docUid` names another), rendered by CardMirror the way Copy renders it: the user's sizes, colors and font, on white. `'selection'` (an empty selection is `bad-request`), `'all'`, or `{ headingId }` for the section a heading starts: a card, an analytic unit, or a pocket, hat or block with everything under it (`no-doc` when there is no such heading). A document source also needs `doc.read` (`needs-permission` otherwise), since the result carries the document's text, and its `title` defaults to the document's name.
- **Your HTML is sealed.** It renders with JavaScript off, and nothing outside the page loads: no web requests, no local files. Inline your styles, and use `data:` URLs for images and fonts. At most 32 MB of HTML.
- **Options.** `page` (default Letter), `landscape`, `margins` (`{ top, bottom, left, right }` in inches, 0 to 4, default 0.75), `header` / `footer` (one line of plain text; `{page}`, `{pages}` and `{title}` are filled in, and the margin grows to fit), `title` (the PDF's title). `toPdf` also takes `outline` (bookmarks from h1 to h4) and `tagged` (an accessible PDF). `toImage` takes `width` (16 to 4096 CSS pixels), `height` (default: the page's full height, at most 16384), `format` (`'png'` or `'jpeg'`) and `scale` (1 to 4). Invalid options are `bad-request`; unknown ones are ignored.
- `show` opens the system print dialog and needs the 10-second user window (`needs-user-action`). `printed` is false when the user cancelled. The dialog does page numbers itself, so `{page}` and `{pages}` are dropped from its header and footer.
- One render per plugin at a time (`busy`), at most 60 seconds (`failed`), and results of at most 64 MB (`too-large`).
- Desktop only: the web version answers `unavailable`.
- To save a PDF, pass its bytes to `files.save`.

#### Opening new documents (`doc.create` → `api.doc.create`)

```ts
const r = await api.doc?.create?.({
  title: 'Condensed 1AC',      // the unsaved doc's name; default 'Untitled'
  paragraphs,                  // optional, the same shape as doc.insert({ paragraphs })
});
// { ok: true, docUid, ignoredStyles? } | { ok: false, error: 'unavailable' | 'needs-user-action' | 'bad-request' }
```

- The document opens unsaved and focused. The user decides whether and where to save it. Nothing is written to disk.
- In the three-pane workspace it opens as a new tab in the focused slot, and `docUid` works with every other method. In single-document mode on desktop it opens in a **new window**: `docUid` names it, but methods in this window can't reach it. The web version's single-document mode can't open another document, so it returns `unavailable`.
- Like `doc.jumpTo`, it only works within 10 seconds of a trigger for your plugin, and otherwise returns `needs-user-action`.
- `title` is at most 120 characters. Path separators and control characters become spaces.
- `paragraphs` follows the `doc.insert` rules, with larger limits: up to 50,000 paragraphs and 2,000,000 characters. All entries are doc-level here, so leading body paragraphs become plain paragraphs. A malformed list, or a `title` that isn't a string, returns `bad-request`.
- `doc.create` needs neither `doc.read` nor `doc.edit`. It never touches a document that is already open.

#### Events (`doc.events` → `api.events`)

```ts
const off = api.events?.onDocChange((e) => {/* e.docUid, e.fromCollaborator */}); // debounced ~250 ms per doc
api.events?.onSelectionChange((e) => {/* e.docUid */});                          // debounced ~150 ms per doc
api.events?.onFocusChange((e) => {/* e.docUid, or null (e.g. the home screen) */});
api.events?.onDocOpen((e) => {/* e.docUid */});  // also once per doc already open when you register
api.events?.onDocClose((e) => {/* e.docUid: forget anything you keep for it */});
```

Events say **that** something happened, never what changed. Read the document again (with `doc.read`) if you need the content. `fromCollaborator` is true only when every change in the batch came from a co-editing partner. Each `on*` returns an unsubscribe. Call it in your `activate` cleanup.

- `onDocOpen` fires for every document that opens in this window: new, opened from a file, recovered, or a co-editing session. It also fires once for each document already open when you register, after your `activate` returns. `files.onOpen`, by contrast, fires only for files that carry your own data.
- `onDocClose` fires when a document in this window closes, or when single-document mode replaces it with another (close first, then open). After it, that `docUid` means nothing. A pending `onDocChange` / `onSelectionChange` for the doc is dropped. Neither event fires when the window or the app quits, so don't rely on `onDocClose` to save anything.
- Neither event is debounced. They're older-build-safe through the usual `api.events?.onDocOpen?.(…)` check.

#### Side panel (`ui.panel` → `api.panel`)

```ts
const panel = api.panel?.get({ title: 'Cite problems' }); // same handle on every call
panel?.el.replaceChildren(render());
panel?.show();                    // open the panel column on your tab
panel?.onVisibilityChange((v) => { if (v) refresh(); });
```

`get` creates the panel hidden on the first call and returns the same handle after that. Render into `el`, which CardMirror empties when the plugin loses `ui.panel`. `hide()` closes the column only if your tab is the one showing. `isVisible()` means the column is open **and** your tab is active. The tab always shows your plugin's name next to `setTitle`'s text.

##### Theme tokens

Style your UI with these CSS custom properties. They follow light and dark mode, the color-vision presets and the user's own colors. They are a stable contract: never renamed or removed, only added to. They're defined on `:root`, so they work in the panel and in any other DOM your plugin adds. CardMirror's internal `--pmd-*` variables are **not** part of the API and may change in any release, including upstream merges.

| Token | Use |
| --- | --- |
| `--plugin-bg` | Panel background |
| `--plugin-surface` | Raised surfaces: cards, inputs, popovers |
| `--plugin-text` | Body text |
| `--plugin-text-muted` | Secondary text, hints |
| `--plugin-border` | Borders and dividers |
| `--plugin-accent` | Links, primary buttons, focus |
| `--plugin-on-accent` | Text on `--plugin-accent` |
| `--plugin-hover` | Hover background for rows and buttons |
| `--plugin-danger` | Errors, destructive actions |
| `--plugin-warning` | Warnings |
| `--plugin-font` | The UI font family |

Builds before them don't define the tokens, so give a fallback when you need one: `color: var(--plugin-text, #222)`.

#### Right-click items (`ui.contextMenu` → `api.menu`)

```ts
const remove = api.menu?.add({
  label: 'Verify this cite',
  when: 'heading',   // 'always' (default) | 'selection' | 'heading'
  run: (t) => verify(t.docUid, t.headingId), // t: { surface: 'text'|'outline', docUid, headingId, headingType, selectionText }
});
```

At most 5 items per plugin, each labeled with your plugin's name. On the text surface, `headingId` is the heading governing the selection, which inside a card is the card's tag. On the outline surface, it is the row the user clicked.

#### What gets read aloud (`PluginCard.bodyRead`, with `doc.read`)

```ts
const card = api.doc?.read?.()?.cards[0];
card?.bodyRead; // e.g. [[[17, 31]], []] — one list per entry of card.body
const read = card?.bodyRead?.[0]?.map(([from, to]) => card.body[0]!.slice(from, to));
```

Each card carries `bodyRead` next to `body`: for every body paragraph, the `[start, end)` character ranges of its text that are read aloud. That is highlighted text that isn't shaded, the same rule the read-aloud word count uses. Ranges are sorted, never overlap, and adjacent runs are merged, so a highlight color change mid-word stays one range. An empty list means nothing in that paragraph is read. Builds before it existed leave it out, so check `card.bodyRead !== undefined` and explain that the user needs a newer CardMirror. To mark a range with `annotations.set`, pass the paragraph's index and the exact text as `match`, with `occurrence` counted the way `String.indexOf` finds it (each search starts one character after the last hit).

#### Formatting (`read(docUid, { formatting: true })`, with `doc.read`)

```ts
const snap = api.doc?.read?.(undefined, { formatting: true });
const card = snap?.cards[0];
card?.formatting?.body[0];
// e.g. [{ from: 0, to: 12, style: 'underline' },
//       { from: 4, to: 12, style: 'highlight', color: 'yellow' },
//       { from: 6, to: 9,  style: 'emphasis' }]
```

With the option, every outline item gets `formatting: PluginTextSpan[]` and every card gets `formatting: { heading, citeParagraphs, body, undertags }`, span lists parallel to the card's text fields (one list per paragraph). A span is `{ from, to, style, color? }`: `[from, to)` character offsets into that paragraph's plain text, as with `bodyRead`.

- `style` is `highlight`, `shading`, `underline`, `emphasis`, `cite`, `bold` or `italic`. It is a growing union, so skip values you don't know.
- `color` is set on `highlight` (Word's color name: `yellow`, `cyan`, `green`, `magenta`, `blue`, `red`, `darkBlue`, `darkCyan`, `darkGreen`, `darkMagenta`, `darkRed`, `darkYellow`, `darkGray`, `lightGray`, `black`; treat an unknown name as yellow) and on `shading` (`#rrggbb`).
- Spans of different styles overlap freely. Spans with the same style and color never overlap, and adjacent ones are merged. Lists are sorted by `from`.
- Only direct formatting is reported. What a paragraph's own style implies (tags are bold, cite paragraphs are small) is not, so render each part with its usual look and apply spans on top.
- The option costs a pass over every text run. Ask for it when you need it (an export, an analysis), not on every `events.onDocChange`.
- Builds before it existed ignore the option. Check `api.supports?.('doc.read.formatting')` first, or `card.formatting !== undefined` after the call.

<!-- permission-table:start -->
<!-- Generated from src/editor/plugin-permissions.ts and src/editor/plugin-call-rules.ts. Do not edit by hand: run `npm run docs:permissions`. -->

| Permission | Sensitivity | Shown to the user as | Unlocks |
| --- | --- | --- | --- |
| `collab.join` | high | Join co-editing sessions | `collab.join` |
| `collab.probe` | low | Check if a session is still live | `collab.probe` |
| `collab.read` | medium | See your live co-editing sessions | `collab.current`, `collab.roomIdOf`, `collab.localRecord` |
| `collab.server` | low | See which co-editing server you use | `collab.server`, `collab.reach`, `collab.parseAddress` |
| `collab.shareCode` | high | Read your session share codes | `collab.shareCode`, `collab.shareAddress` |
| `collab.viewCode` | medium | Read your sessions’ view-only links | `collab.viewCode`, `collab.viewAddress` |
| `doc.annotate` | low | Mark text in your documents | `annotations.set`, `annotations.clear` |
| `doc.create` | low | Open new documents | `doc.create` |
| `doc.delete` | critical | Delete content from your documents | `doc.remove` |
| `doc.edit` | high | Add content to your documents | `doc.insert` |
| `doc.events` | low | Notice when you edit or switch documents | `events.onDocChange`, `events.onSelectionChange`, `events.onFocusChange`, `events.onDocOpen`, `events.onDocClose` |
| `doc.modify` | high | Change text in your documents | `doc.replace` |
| `doc.open` | high | Open files from your computer | `doc.open` |
| `doc.read` | medium | Read your open documents | `doc.read`, `doc.jumpTo`, `doc.selection`, `doc.list` |
| `files.data` | medium | Store its own data in your documents | `files.onSave`, `files.onOpen`, `files.get`, `files.focusedDoc` |
| `files.pick` | medium | Read files you pick | `files.pick` |
| `files.save` | medium | Save files where you choose | `files.save` |
| `net.fetch` | high | Connect to websites | `net.fetch` |
| `print.pages` | low | Print and render pages | `print.toPdf`, `print.toImage`, `print.show` |
| `ui.contextMenu` | low | Add right-click menu items | `menu.add` |
| `ui.dialogs` | low | Show dialogs | `ui.choose`, `ui.confirm` |
| `ui.notices` | low | Post notices in the status bar | `notices.post` |
| `ui.panel` | low | Show a side panel | `panel.get` |

<!-- permission-table:end -->

#### Jumping to a card (`doc.jumpTo`, with `doc.read`)

```ts
const r = await api.doc?.jumpTo?.({ headingId: card.headingId!, part: 'cite' });
// r: { ok: true } | { ok: false, error: 'doc-not-open' | 'not-found' | 'bad-request' | 'needs-user-action' }
```

It moves the user's cursor, so it only works within 10 seconds of a trigger for your plugin. Triggers are the same as for permission prompts (see "Asking when a feature needs it"): the user running your command, clicking your menu item, notice button or panel, or a `files.onOpen` / `onFocusChange` / `onDocOpen` event. Outside that window it returns `needs-user-action` and the cursor stays put. Call it from the handler of what the user clicked, not from a timer or on load.

Takes any heading id the plugin got from `doc.read` (`PluginCard.headingId`, an outline item's `id`) or from a menu target. It puts the cursor there and scrolls to it. `part: 'cite'` lands on the start of the card's first cite paragraph instead (the heading when it has none). `docUid` targets another open document. A document in a background tab is brought to the front first, so the user sees where the cursor went. Headings inside live views and linked copies are never targets.

#### Marking text (`doc.annotate` → `api.annotations`)

Spellcheck-style marks with a note. They are display-only: never saved, never synced to a co-editing session, never in undo. Each `set` **replaces** all of the plugin's marks in that document. Between calls they move with the user's edits, so re-set them from `events.onDocChange`.

```ts
const r = api.annotations?.set([
  {
    headingId: card.headingId!,      // from doc.read
    part: 'cite',                    // 'heading' | 'cite' | 'body' | 'undertag'
    index: 0,                        // which paragraph of that part (default 0)
    match: 'Freelance writer',       // exact substring (default: the whole paragraph)
    occurrence: 0,                   // which match (default 0)
    severity: 'warning',             // 'error' | 'warning' | 'info'
    message: 'Vague quals',          // ≤ 200 chars; hover + right-click
    style: 'squiggle',               // optional: 'squiggle' | 'underline' | 'dotted' | 'tint' | 'box'
    color: 'amber',                  // optional: 'red' | 'amber' | 'blue' | 'green' | 'purple' | 'gray'
    key: 'quals:abc',                // optional, your own id
    actions: [{ label: 'Ignore for this card', run: () => ignore(card) }], // ≤ 2
  },
], { docUid });
// r: { ok: true, placed, unplaced } | { ok: false, error: 'no-doc' | 'hidden' }
api.annotations?.clear({ docUid });
```

- Anchors use ids, never positions. One that doesn't land (heading gone, no such paragraph, match not found) is skipped and counted in `unplaced`. Mirrored content (live views, linked copies) is never marked.
- `severity` sets the look unless you pass `style` / `color`: errors are red squiggles, warnings amber squiggles, info blue dots. Colors are theme colors picked by name, so they follow dark mode, the color-vision preset and the user's own color choices. There is no raw CSS.
- Unknown fields and unknown `style` / `color` values are ignored, so a plugin written for a newer CardMirror degrades instead of failing. At most 2,000 marks per document. A non-array throws.
- Right-clicking a mark shows its message labeled with your plugin's name, your actions, and **Hide markings from <plugin> in this document**. After that, `set` answers `hidden` in that document until CardMirror restarts. A misspelled word inside a mark keeps the spelling menu.
- Revoking `doc.annotate` removes every mark the plugin made.

#### Connecting to websites (`net.fetch` → `api.net`)

```ts
const r = await api.net?.fetch('https://api.crossref.org/works/10.1038/nature12373', {
  headers: { Accept: 'application/json' },
});
if (r?.ok && r.status === 200) JSON.parse(r.body);
```

- Only https, and only the hosts in `networkHosts` (manifest **and** definition) that the user saw when they allowed `net.fetch`. Anything else, including a redirect that leaves those hosts, answers `{ ok: false, error: 'host-not-granted' }`. An update that adds hosts asks for `net.fetch` again.
- `ok: true` means a reply arrived, whatever its status. Read `status`. Errors are a growing union: `host-not-granted`, `offline` (this build can't make requests), `timeout`, `too-large`, `network`, `bad-request`. Treat an unknown one like `network`.
- Requests run in CardMirror's desktop process. They carry no cookies or credentials, `Cookie`, `Host`, `Proxy-*` and hop-by-hop headers are dropped, and the User-Agent is `CardMirror-Plugin/1` unless you set one. Methods are `GET`, `HEAD` and `POST`. The request body is a string of at most 1 MB, and replies are capped at 5 MB, decoded as UTF-8. `timeoutMs` defaults to 15000 and is at most 30000.
- Anything you send can include the user's document text, and the consent copy says so. Send only what the feature needs, and never the user's identity unless they typed it into your settings for that purpose.

### Extraction rules

The selection rule:

- An explicit selection wins. Extraction walks only the selected range.
- A collapsed cursor expands to the enclosing heading section: from
  the nearest enclosing heading to the next heading of the same or a
  shallower level.
- A cursor above all headings returns `no-heading-at-cursor`. Core
  does not guess.
- A range that yields no items returns `empty-selection`.
- No focused document returns `no-active-doc`.

The item rules, in document order:

- Pocket, hat, block, tag, and analytic nodes emit their full text.
- Cite paragraphs emit the short cite only, with kind `cite`.
- Undertags always emit, with kind `undertag`. The plugin decides what
  to do with them: skip, treat as header, or treat as extension.
- Card bodies and loose paragraphs never emit. This rule is deliberate
  and has no override.
- Whitespace in each item collapses to single spaces. Empty items are
  dropped.

Heading attribution per item: pocket, hat, block, tag, and analytic
items carry their own heading UUID. An undertag or cite inside a card
carries the UUID of the parent card's tag or analytic. A top-level
undertag carries the UUID of the nearest preceding heading.

### The source token

Each extracted item carries one provenance string in `source`. The
current format starts with the `cmsrc1` prefix. The token is opaque:

- Store it.
- Pass it back verbatim, to `jumpToSource` or to the `/jump` route.
- Never parse it and never build one. Only CardMirror mints and parses
  tokens. A future format change bumps the prefix, and old tokens stay
  valid.

## 4. The cardmirror-bridge handshake

This section and section 5 are the frozen cross-app contract. Flowing
apps build against this file format and these routes. Changes require
a schema bump.

Each debate app announces its local HTTP endpoint in a shared
directory. The directory per platform:

- macOS: `~/Library/Application Support/cardmirror-bridge/`
- Windows: `%APPDATA%/cardmirror-bridge/`
- Linux: `$XDG_DATA_HOME/cardmirror-bridge/` (fallback
  `~/.local/share/cardmirror-bridge/`)

Each app writes TWO files, atomically (write a tmp file, then rename
it into place):

- `<appId>.json` — the IDENTITY file. Written on launch, **never
  deleted**. This is what app pickers list, so a closed app stays
  selectable in a peer's settings.
- `<appId>.session.json` — the SESSION file. Written on launch with a
  fresh token, **deleted on quit**. Its absence means the app isn't
  running right now.

CardMirror writes `cardmirror.json` / `cardmirror.session.json` with
`kind: "editor"`. Flowing apps register with `kind: "flow"`. The file
name (without the suffix) is the app id and must match
`^[a-z0-9][a-z0-9-]*$`.

Identity file, schema 1:

```json
{
  "schema": 1,
  "app": "ebb",
  "appVersion": "0.3.0",
  "kind": "flow"
}
```

Session file:

```json
{
  "port": 17700,
  "token": "hoyfR3k9vXqLmZ2wN8cT1bUj",
  "pid": 12345
}
```

Rules:

- The token is random and rotates each session — which is WHY the
  session data lives in its own deleted-on-quit file: a kept combined
  file would advertise a dead or wrong endpoint.
- Every request between apps carries the target's token in the
  `X-Bridge-Token` header. The receiver must compare it in constant
  time.
- Liveness: a reader sends `GET /ping` with the token before it trusts
  a session file. A stale session from a crashed process fails the
  ping and reads as "registered but not running" — never as absent.
  Sending to a registered app with no live session fails with
  `app-not-running`; a dead connection is a runtime error, not a
  reason to hide the app from selection.
- Before SENDING, check the session file's `pid` is still alive (e.g.
  `kill(pid, 0)`; treat EPERM as alive) and map a dead pid to
  `app-not-running` without touching the port. A dead writer proves
  the file is stale — whatever answers that port now is not the app
  that wrote it. This is cheaper than a ping and catches what a ping
  cannot (any process answers a knock); a crashed-and-relaunched app
  self-heals by writing a fresh session file, and pid recycling merely
  degrades the check to a plain failed send.
- Create the directory `0700` and write both files `0600` where the
  platform supports modes — session tokens must not be readable by
  other users on a shared machine.
- Bind the endpoint to `127.0.0.1` only. Never bind `0.0.0.0`.
- Compatibility: a reader should tolerate a combined single
  `<appId>.json` carrying `port`/`token` (the pre-split shape) by
  treating those fields as the session. Writers must produce the
  two-file form.

## 5. CardMirror's HTTP routes for flowing apps

CardMirror serves these routes on the port in `cardmirror.json`. All
routes require the token, in `X-Bridge-Token` or in the legacy
`X-FDP-Token` header. A request with an `Origin` or `Referer` header
is rejected with 403; those requests come from browser pages.

### Identity and consent (since 0.1.0-beta.23)

Every route EXCEPT `/ping` also requires an **`X-App-Id`** header: a
stable identifier for the sending app matching
`^[a-z0-9][a-z0-9-]{0,63}$` (use your bridge identity-file id, e.g.
`X-App-Id: ebb`). New routes added to this surface inherit this
requirement by default unless explicitly classed as discovery.

The user picks the overall policy in Settings → Plugins → External
apps: **Ask for each app** (the default — everything below describes
this mode), **Allow all** (every sender accepted, identification
optional — the pre-identity behavior, kept so legacy senders like old
Fast Debate Paste builds still work when the user opts into it), or
**Block all**. Clients MUST still send `X-App-Id` — the default mode
rejects requests without it.

The first request from an app raises a consent prompt in CardMirror
naming the app (name + version come from its registered identity file
when present, else the raw id): **Always Allow / Allow Once / Deny**.
Always/Deny are remembered and manageable under Settings → Plugins →
External apps; dismissing records nothing and asks again next time.
One decision covers the whole gated surface — a denied app can
neither insert nor jump. This is consent UX for cooperating local
apps, not a security boundary: identity is self-declared, and any
same-user process is inside the trust line regardless.

While the prompt is open, requests are **queued** (up to 10 per app,
arrival order) and answered with:

```json
{ "ok": true, "inserted": false, "pending": "consent" }
```

(`jumped` instead of `inserted` on `/jump`.) Do not retry — if the
user allows, the queued actions apply immediately, so their click is
the redo; if they deny or dismiss, the queue is discarded. Show
something neutral like "waiting for approval in CardMirror".

Consent-layer errors, all HTTP 200 with `ok: false`:

| Error | Meaning | Client behavior |
| --- | --- | --- |
| `unidentified` | No/invalid `X-App-Id`. CardMirror also tells its own user the sending app needs an update. | Terminal. Ship the header. |
| `inserts-disabled` | The user turned off "Accept inserts from external apps". | Terminal; surface it, don't retry. |
| `not-allowed` | The user denied this app (or its consent queue overflowed). | Terminal; surface it, don't retry. |

Never fall back to alternative delivery (keystroke synthesis etc.) on
these errors — that would bypass a decision the user made on purpose.
Reserve fallbacks for transport-level failures (connection refused,
timeout).

`/ping` stays identity-free — discovery has to work before identity
exists — and deliberately content-free: it must never grow doc
titles, paths, or previews. Anything content-bearing belongs behind
an identified, consented route.

### GET /ping

Liveness and capability probe. Response, schema 2:

```json
{
  "ok": true,
  "app": "cardmirror",
  "appVersion": "0.1.0-beta.18",
  "schema": 2,
  "hasActiveDoc": true
}
```

`schema: 2` signals that `/jump` is available.

### GET /docs (since 0.1.0-beta.23)

Every open document across every CardMirror window and pane — the
address book for doc-targeted inserts. Identified + consented (doc
titles are content; one per-app decision covers docs/insert/jump).

```json
{ "ok": true, "docs": [
  { "target": "u-3f9c…", "title": "1AC — Ports.cmir", "focusedWindow": true, "isSpeech": false },
  { "target": "u-88a1…", "title": null, "focusedWindow": false, "isSpeech": true }
] }
```

`target` is an opaque, SESSION-SCOPED token (it does not survive a
CardMirror restart — re-list rather than persisting it). `title` is
null for never-saved docs. `isSpeech` marks the doc currently
designated as the speech doc (at most one, across all windows) — a
client offering a "send to the speech doc" mode should re-list and
target it at send time rather than caching, since the designation
moves. While consent is pending the response is
`{ "ok": true, "docs": null, "pending": "consent" }` — re-query after
the user decides.

### POST /insert

Insert text into a document. This route predates the plugin API;
since 0.1.0-beta.23 it also requires `X-App-Id` and consent (see
above). The full wire contract is in `cardmirror-integration-spec.md`
in this folder. In short: the body is
`{ "text": "...", "role": "...", "newParagraph": true, "omitted": false }`,
and the response is `{ "ok": true, "inserted": true, "docTitle": "..." }`
or `{ "ok": false, "error": "no-target-doc" | "doc-readonly" | "bad-request" }`
— plus the consent-layer responses above.

**Roles** (since 0.1.0-beta.23; older CardMirrors degrade unknown
roles to `card` silently, so the failure mode against an old build is
wrong FORMAT, not an error):

| `role` | Result |
| --- | --- |
| `card` (default), `body`, `cite` | Body paragraphs at the cursor (the pre-role behavior). |
| `inline` | Bare characters at the cursor (`newParagraph: false` semantics). |
| `pocket` / `hat` / `block` | One doc-level heading per line of `text`, each with a fresh heading id. |
| `tag` | One new card per line, headed by that tag. |
| `analytic` | One new analytic_unit per line, headed by that analytic. |

Heading roles never insert at a raw caret — they snap to the nearest
outline slot a drag-and-drop would use (so a mid-card cursor can't
split the card) — and a heading role outranks `newParagraph`.

**Rich payloads** (since 1.5.0, additive): the body may carry an
optional `"html": "<...>"` field (2 MiB max) alongside `text`. A
rich-aware CardMirror parses it through the document schema in an
inert DOM — only schema-valid content survives, so scripts and
unknown markup are simply dropped — and inserts the result with full
fidelity: CardMirror-native HTML (the app's own serialization format,
which is what a copy from CardMirror produces) round-trips structure,
highlight colors, and cite/underline marks exactly. Whole cards and
headings snap to the nearest valid outline slot like the heading
roles; purely inline content follows `newParagraph`. **`text` remains
required** — it is the fallback rendered by an older CardMirror
(which ignores `html`) and by a rich-aware one when the html parses
to nothing, so always send a faithful plain-text version. When `html`
is used, `role` and `citeTokens` are ignored: the markup carries its
own structure and marks.

**Cite emphasis** (since 1.3.0, additive): a role-`cite` text insert
may include `"citeTokens": ["Smith", "24"]` — verbatim substrings of
the first line styled with the cite mark on arrival. Ignored by older
CardMirrors and when `html` is used.

**Targeting.** Two modes, the caller's choice per request:

- **Doc-targeted** (since 0.1.0-beta.23): include
  `"target": "<token from GET /docs>"` in the body. The text lands in
  that exact document — the right pane of a three-pane window, a
  background window, anywhere — without CardMirror needing or taking
  focus. A closed-since-listed doc answers
  `{ "ok": false, "error": "target-not-found" }`; never a fallback to
  a doc the caller didn't name.
- **Legacy / focus-follow** (no `target`): the focused CardMirror
  window's active pane, else the most recently focused window's (so a
  flow app can send while it holds focus itself). An app steering by
  window (an OS-window target picker) should activate that window
  before calling — focus is the only window-addressing this mode has.
  Never an arbitrary window.

### POST /jump

Inverse search: jump to the source of an extracted item. Requires
`X-App-Id` and consent (see above) — jump steers the user's editor
and steals focus, so a denied app can't do it either. Send the
stored source token, verbatim:

```json
{ "source": "cmsrc1.eyJkb2NJZCI6..." }
```

On success, CardMirror focuses the right window, scrolls to the
source, and selects it:

```json
{ "ok": true }
```

Error responses:

| Error | HTTP status | Meaning | Extra field |
| --- | --- | --- | --- |
| `doc-not-open` | 200 | The token's document is not open in any window. | `docTitle` - show "open `<docTitle>` first". |
| `not-found` | 200 | The document is open, but the heading and the text anchor both failed to resolve. | none |
| `bad-request` | 400 | The body is not JSON, `source` is missing, or the token does not parse. | none |

Example `doc-not-open` response:

```json
{ "ok": false, "error": "doc-not-open", "docTitle": "AT - Cap K" }
```

Any other path returns 404 with `{ "ok": false, "error": "bad-request" }`.

## 6. A minimal example plugin

`plugin.js` - registers one command. The command extracts the
selection and toasts the item count:

```js
// plugin.js - complete example bundle
window.__registerCardMirrorPlugin?.({
  id: 'item-counter',
  name: 'Item Counter',
  apiVersion: 1,
  settings: [
    {
      key: 'tags-only',
      label: 'Count tags only',
      type: 'boolean',
      default: false,
      description: 'Ignore every extracted kind except tags.',
    },
  ],
  commands: [
    {
      id: 'item-counter.countSelection',
      label: 'Count extracted items',
      keywords: ['count', 'extract'],
      defaultKey: null,
      run(api) {
        const result = api.extractSelection();
        if (!result.ok) {
          api.showToast('Extraction failed: ' + result.error);
          return;
        }
        const items = api.settings.get('tags-only')
          ? result.items.filter((i) => i.kind === 'tag')
          : result.items;
        const n = items.length;
        api.showToast(
          'Extracted ' + n + (n === 1 ? ' item from "' : ' items from "') +
            result.docTitle + '"',
        );
      },
    },
  ],
});
```

`cardmirror-plugin.json`:

```json
{
  "id": "item-counter",
  "name": "Item Counter",
  "version": "0.1.0",
  "description": "Count the items that selection extraction returns.",
  "author": "you",
  "apiVersion": 1,
  "minAppVersion": "0.1.0-beta.18"
}
```

To test it, open Settings, then Plugins, then "Load plugin from
file...", and pick `plugin.js`. Run "Count extracted items" from the
command palette.
