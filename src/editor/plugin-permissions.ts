/**
 * Plugin permissions — the extension mechanism for the plugin API.
 *
 * The problem: the v1 core gives every plugin the same small surface,
 * and some features (dialogs, co-editing, reading or marking documents,
 * the network) need more. Widening the core would hand every plugin
 * abilities it never asked for and the user never agreed to.
 *
 * The API grows by PERMISSION, not by `apiVersion`: a plugin lists the
 * permissions it wants (manifest + registration), the user consents at
 * install (and again when an update requests more), main persists the
 * granted set beside the install, and the registry mints each plugin's
 * api object with only the namespaces it was granted. A plugin that
 * declares nothing gets exactly the v1 surface (plus `api.permissions`).
 *
 * Compatibility rules for backwards and forwards compatibility:
 *   - Unknown permission strings are DROPPED, never rejected — a plugin
 *     built for a newer CardMirror still loads here with whatever this
 *     build supports, and the UI flatly lists the rest as unsupported.
 *   - `apiVersion` stays 1; bump it only for a breaking change (in line with semver).
 *
 * Permissions are a consent + supported-API contract, NOT a sandbox:
 * bundles run in the renderer's main world. The consent copy says so.
 *
 * The id-shape sanitizer (and PLUGIN_API_VERSION, in plugin-registry.ts)
 * are copied into apps/desktop/src/plugin-manager.ts, since main can't
 * import renderer modules. tests/editor/plugin-permissions.test.ts
 * ("main/renderer parity") fails the moment the copies drift.
 */

/** `namespace.action` (one or more dotted segments). */
export const PERMISSION_ID_RE = /^[a-z]+(\.[a-z][a-zA-Z]*)+$/;
/** Hard cap on how many permission strings one plugin may declare, so a
 *  manifest can't flood the consent dialog. Raising it later is safe:
 *  older builds just keep the first 32 declared. */
export const MAX_PERMISSIONS = 32;

/** `critical` is for abilities that can destroy the user's work (only
 *  `doc.delete` today): it gets its own row, a "Critical" badge, and its
 *  box starts UNticked in the install and update dialogs. */
export type PermissionSensitivity = 'low' | 'medium' | 'high' | 'critical';

export interface PluginPermissionInfo {
  /** Short name for the consent list. */
  label: string;
  /** One plain-language sentence on what granting it allows. */
  description: string;
  sensitivity: PermissionSensitivity;
}

/** Every permission THIS build implements. Adding an entry here is how
 *  the plugin API grows; anything not listed is "unsupported" here. */
export const PLUGIN_PERMISSIONS: Readonly<Record<string, PluginPermissionInfo>> = Object.freeze({
  'ui.dialogs': {
    label: 'Show dialogs',
    description:
      'Ask you to choose between options or confirm an action. Its dialogs are always labeled with the plugin’s name.',
    sensitivity: 'low',
  },
  'ui.notices': {
    label: 'Post notices in the status bar',
    description:
      'Leave a notice under the status-bar \u24d8 chip, optionally with up to two buttons. Its notices are always labeled with the plugin\u2019s name.',
    sensitivity: 'low',
  },
  'files.data': {
    label: 'Store its own data in your documents',
    description:
      'Save a small amount of its own data inside the .cmir files you save, and read it back when such a file is opened. Data from other plugins is never visible to it.',
    sensitivity: 'medium',
  },
  'collab.read': {
    label: 'See your live co-editing sessions',
    description:
      'See whether a document is in a live co-editing session, and that session\u2019s room and title. Never the session\u2019s key.',
    sensitivity: 'medium',
  },
  'collab.server': {
    label: 'See which co-editing server you use',
    description:
      'See the address of the server your co-editing sessions run on, and whether a session on another server can be reached from here.',
    sensitivity: 'low',
  },
  'collab.probe': {
    label: 'Check if a session is still live',
    description:
      'Ask the session\u2019s server whether the session behind a share code still exists, without joining it or showing you as present.',
    sensitivity: 'low',
  },
  'collab.shareCode': {
    label: 'Read your session share codes',
    description:
      'Read the share code of a live session you are in. Anyone who gets that code can join and edit the session.',
    sensitivity: 'high',
  },
  'collab.viewCode': {
    label: 'Read your sessions\u2019 view-only links',
    description:
      'Read the view-only link of a live session you are in. Anyone who gets that link can watch the session, but not edit it.',
    sensitivity: 'medium',
  },
  'collab.join': {
    label: 'Join co-editing sessions',
    description:
      'Join a live co-editing session from a share code. Joining connects to the session\u2019s server and shows you as present in that session.',
    sensitivity: 'high',
  },
  'doc.read': {
    label: 'Read your open documents',
    description:
      'Read the outline, cards (tags, cites, card text and its formatting, such as what is highlighted), word counts and what you have selected in documents you have open, and move your cursor to a heading in them right after you use the plugin.',
    sensitivity: 'medium',
  },
  'doc.edit': {
    label: 'Add content to your documents',
    description:
      'Insert cards, headings and text into your open documents. Each insert is a single step you can undo; nothing is added in read mode.',
    sensitivity: 'high',
  },
  'doc.modify': {
    label: 'Change text in your documents',
    description:
      'Replace text that is already in your open documents, such as fixing a cite or rewording a tag. It must name the exact text it replaces, and each change is a single step you can undo. It can\u2019t delete content, and it can\u2019t change the words or numbers of a card\u2019s evidence, only how they look.',
    sensitivity: 'high',
  },
  'doc.delete': {
    label: 'Delete content from your documents',
    description:
      'Remove text, or whole cards, from your open documents. It can\u2019t remove words from inside a card\u2019s evidence, only the whole card. Each removal is a single step you can undo, and large ones are announced with an Undo button.',
    sensitivity: 'critical',
  },
  'doc.create': {
    label: 'Open new documents',
    description:
      'Open new, unsaved documents filled with content it provides, right after you use the plugin. Nothing is saved unless you save it.',
    sensitivity: 'low',
  },
  'files.open': {
    label: 'Open files from your computer',
    description:
      'Open documents from your computer, from a file picker or a file it names, right after you use the plugin. It can then work with them like your other open documents. It can\u2019t name files in folders you exclude in Settings \u2192 Plugins.',
    sensitivity: 'high',
  },
  'files.pick': {
    label: 'Read files you pick',
    description:
      'Ask you to pick a file, and read the one you pick, right after you use the plugin. It never sees files you don\u2019t pick.',
    sensitivity: 'medium',
  },
  'files.save': {
    label: 'Save files where you choose',
    description:
      'Save a file it made (such as a PDF) where you choose in a save dialog, right after you use the plugin. It can\u2019t save programs or installers.',
    sensitivity: 'medium',
  },
  'print.pages': {
    label: 'Print and render pages',
    description:
      'Turn pages it makes, or part of an open document it can read, into a PDF or an image, or open the print dialog for them. The pages can\u2019t reach the internet or your files.',
    sensitivity: 'low',
  },
  'doc.events': {
    label: 'Notice when you edit or switch documents',
    description:
      'Be told when a document changes, when the selection moves, or when you switch documents (not what changed).',
    sensitivity: 'low',
  },
  'ui.panel': {
    label: 'Show a side panel',
    description:
      'Show its own panel at the right edge of the window. The panel’s tab always shows the plugin’s name, and you can hide it at any time.',
    sensitivity: 'low',
  },
  'ui.contextMenu': {
    label: 'Add right-click menu items',
    description:
      'Add up to 5 items to the right-click menus of the editor and the outline, each labeled with the plugin’s name.',
    sensitivity: 'low',
  },
  'doc.annotate': {
    label: 'Mark text in your documents',
    description:
      'Underline or tint text in your open documents, like spellcheck does, with a note labeled with the plugin\u2019s name. Marks are only shown to you: they are never saved, shared or added to your document.',
    sensitivity: 'low',
  },
  'net.fetch': {
    label: 'Connect to websites',
    description:
      'Send requests to the websites listed here and read their replies. What it sends can include text from your documents.',
    sensitivity: 'high',
  },
});

/** How the consent dialogs bundle permissions: one row (all / some /
 *  none) per group with a Details dropdown of its members. Display only —
 *  ids, grants and `status()` stay per permission. `subsets` names a
 *  group by exactly what a plugin declared from it (sorted ids joined
 *  with `+`); a group with one declared member shows that permission's
 *  own row. `critical` permissions never join a group. */
export interface PluginPermissionGroup {
  id: string;
  label: string;
  members: readonly string[];
  subsets?: Readonly<Record<string, string>>;
}

export const PLUGIN_PERMISSION_GROUPS: readonly PluginPermissionGroup[] = Object.freeze<PluginPermissionGroup[]>([
  {
    id: 'read',
    label: 'Read your documents',
    members: ['doc.read', 'doc.events', 'doc.annotate'],
    subsets: {
      'doc.events+doc.read': 'Read your documents and notice changes',
      'doc.annotate+doc.read': 'Read and mark text in your documents',
    },
  },
  {
    id: 'change',
    label: 'Change your documents',
    members: ['doc.edit', 'doc.modify', 'doc.create', 'files.open'],
    subsets: {
      'doc.create+files.open': 'Create and open documents',
      'doc.edit+doc.modify': 'Add and change text in your documents',
    },
  },
  {
    id: 'ui',
    label: 'Show windows and notices',
    members: ['ui.dialogs', 'ui.notices', 'ui.panel', 'ui.contextMenu'],
  },
  {
    id: 'collab',
    label: 'Use your co-editing sessions',
    members: ['collab.read', 'collab.server', 'collab.probe', 'collab.viewCode', 'collab.shareCode', 'collab.join'],
  },
  {
    id: 'files',
    label: 'Work with files you choose',
    members: ['files.pick', 'files.save', 'print.pages'],
    subsets: {
      'files.pick+files.save': 'Open and save files you choose',
      'files.pick+print.pages': 'Read files you pick, and print pages',
      'files.save+print.pages': 'Print pages, and save files where you choose',
    },
  },
  {
    id: 'data',
    label: 'Store data and connect to websites',
    members: ['files.data', 'net.fetch'],
  },
]);

/** Lay out a list of (known) permissions for a consent dialog, in
 *  catalog-group order: a group with 2+ declared members becomes a
 *  `group` entry (label from `subsets` when the declared set matches
 *  one), everything else a `single`. */
export type PermissionLayoutEntry =
  | { kind: 'single'; permission: string }
  | { kind: 'group'; id: string; label: string; members: string[] };

export function layoutPermissions(permissions: readonly string[]): PermissionLayoutEntry[] {
  const wanted = new Set(permissions);
  const out: PermissionLayoutEntry[] = [];
  const placed = new Set<string>();
  for (const g of PLUGIN_PERMISSION_GROUPS) {
    const members = g.members.filter((p) => wanted.has(p));
    members.forEach((p) => placed.add(p));
    if (members.length === 1) out.push({ kind: 'single', permission: members[0]! });
    else if (members.length > 1) {
      const key = [...members].sort().join('+');
      out.push({ kind: 'group', id: g.id, label: g.subsets?.[key] ?? g.label, members });
    }
  }
  for (const p of permissions) if (!placed.has(p)) out.push({ kind: 'single', permission: p });
  return out;
}

export function isKnownPermission(p: string): boolean {
  return Object.prototype.hasOwnProperty.call(PLUGIN_PERMISSIONS, p);
}

/** Features THIS build implements inside a permission's methods: a new
 *  field or option that an older build would ignore or refuse without
 *  saying why. Ids use the permission grammar,
 *  `<permission or namespace>.<method>.<feature>`. Like permissions, a
 *  feature id is never renamed or removed once released; add one for
 *  every such field (`api.supports` reports it). */
export const PLUGIN_FEATURES: ReadonlySet<string> = Object.freeze(
  new Set<string>([
    // `doc.read(…, { formatting: true })` (PluginTextSpan lists).
    'doc.read.formatting',
    // `PluginCard.bodyRead` (read-aloud ranges).
    'doc.read.bodyRead',
    // `doc.insert({ paragraphs })` (formatted paragraphs).
    'doc.insert.paragraphs',
    // A cleanup resolved by an async `activate` is honored.
    'plugin.activate.asyncCleanup',
    // The definition's `secrets` list + `api.secrets.get` (OS keychain).
    'plugin.secrets',
  ]),
);

export function isKnownFeature(f: string): boolean {
  return PLUGIN_FEATURES.has(f);
}

/** `api.supports(id)`: whether this build implements a permission or a
 *  feature id, granted or not. Anything that isn't a string is false. */
export function supportsId(id: unknown): boolean {
  return typeof id === 'string' && (isKnownPermission(id) || isKnownFeature(id));
}

/** This sanitizer normalizes an untrusted permission list: strings of the right format
 *  only, deduplicated, capped, sorted. Never throws; anything that isn't
 *  an array yields []. */
export function sanitizePermissionList(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out = new Set<string>();
  for (const p of raw) {
    if (out.size >= MAX_PERMISSIONS) break;
    if (typeof p === 'string' && PERMISSION_ID_RE.test(p)) out.add(p);
  }
  return [...out].sort();
}

/** `networkHosts` (manifest + definition): where `net.fetch` may
 *  connect. Each entry is an exact hostname (`api.crossref.org`: at
 *  least one dot, letters in the last label, so no IP literals and no
 *  `localhost` — loopback is `flowPost`'s job) or `"*"`, any https site.
 *  Copied into apps/desktop/src/plugin-manager.ts (parity-tested). */
export const NETWORK_HOST_RE =
  /^(?=.{4,253}$)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*\.[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
export const ANY_HOST = '*';
export const MAX_NETWORK_HOSTS = 16;

/** Normalize an untrusted `networkHosts` list: lowercase, trimmed, valid
 *  shape only, deduplicated, capped, sorted (`"*"` first). Never throws;
 *  off-shape entries are dropped (never fatal — a newer plugin may use
 *  a shape this build doesn't know). */
export function sanitizeNetworkHosts(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out = new Set<string>();
  for (const h of raw) {
    if (out.size >= MAX_NETWORK_HOSTS) break;
    if (typeof h !== 'string') continue;
    const host = h.trim().toLowerCase();
    if (host === ANY_HOST || NETWORK_HOST_RE.test(host)) out.add(host);
  }
  return [...out].sort((a, b) => (a === ANY_HOST ? -1 : b === ANY_HOST ? 1 : a < b ? -1 : a > b ? 1 : 0));
}

/** Whether `hostname` is covered by a (sanitized) host list. */
export function hostAllowed(hosts: readonly string[], hostname: string): boolean {
  const h = hostname.toLowerCase();
  return hosts.includes(ANY_HOST) || hosts.includes(h);
}

/** `a ∩ b` for host lists (`"*"` in one side admits all of the other). */
export function intersectHosts(a: readonly string[], b: readonly string[]): string[] {
  const left = sanitizeNetworkHosts(a);
  const right = sanitizeNetworkHosts(b);
  return sanitizeNetworkHosts(
    left.filter((h) => (h === ANY_HOST ? right.includes(ANY_HOST) : hostAllowed(right, h))).concat(
      left.includes(ANY_HOST) ? right : [],
    ),
  );
}

/** The `net.fetch` hosts to record with a consent list: none without
 *  it; the prior hosts (∩ the request) when it stays granted and was
 *  NOT just asked; the requested hosts — what the dialog showed — when
 *  it was just asked. */
export function consentedHosts(
  granted: readonly string[],
  requestedHosts: unknown,
  opts: { asked: boolean; priorHosts?: unknown },
): string[] {
  if (!granted.includes('net.fetch')) return [];
  const requested = sanitizeNetworkHosts(requestedHosts);
  return opts.asked ? requested : intersectHosts(sanitizeNetworkHosts(opts.priorHosts), requested);
}

/** Longest reason a plugin may give for one permission. */
export const PERMISSION_REASON_MAX = 200;

/** Normalize an untrusted `permissionReasons` map (manifest or
 *  definition): one plain-text line per permission the plugin declares,
 *  control characters and runs of whitespace collapsed, capped at
 *  PERMISSION_REASON_MAX. Keys not in `declared`, non-string values and
 *  empty strings are dropped; anything that isn't a plain object yields
 *  {}. A separate map rather than objects inside `permissions` on
 *  purpose: older builds drop non-string `permissions` entries, which
 *  would lose the permission itself. */
export function sanitizePermissionReasons(raw: unknown, declared: readonly string[]): Record<string, string> {
  const out: Record<string, string> = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const p of declared) {
    if (!Object.prototype.hasOwnProperty.call(raw, p)) continue;
    const v = (raw as Record<string, unknown>)[p];
    if (typeof v !== 'string') continue;
    // eslint-disable-next-line no-control-regex
    const text = v.replace(/[\u0000-\u001f\u007f\s]+/g, ' ').trim().slice(0, PERMISSION_REASON_MAX);
    if (text) out[p] = text;
  }
  return out;
}

/** Split a (sanitized) list into what this build supports and what it
 *  doesn't, for back/forwards compatibility. */
export function splitKnown(list: readonly string[]): { known: string[]; unknown: string[] } {
  const known: string[] = [];
  const unknown: string[] = [];
  for (const p of list) (isKnownPermission(p) ? known : unknown).push(p);
  return { known, unknown };
}

/** Why a plugin does or doesn't have a permission:
 *  - `granted`     — active now;
 *  - `denied`      — declared and supported, but the user declined or
 *                    revoked it (fix: Settings → Plugins);
 *  - `unsupported` — declared, but this CardMirror doesn't implement it
 *                    (fix: update CardMirror);
 *  - `undeclared`  — the running definition never asked for it.
 * It exists for feature detection: a plugin could infer most of this from
 * which namespaces are present, but `status` says WHY one is missing, so
 * the plugin can point the user at the right fix. */
export type PermissionStatus = 'granted' | 'denied' | 'unsupported' | 'undeclared';

export function permissionStatus(
  permission: string,
  declared: readonly string[],
  granted: ReadonlySet<string>,
): PermissionStatus {
  if (!declared.includes(permission)) return 'undeclared';
  if (!isKnownPermission(permission)) return 'unsupported';
  return granted.has(permission) ? 'granted' : 'denied';
}

/** The effective grant: supported here ∩ consented by the user ∩
 *  declared by the running definition. A definition can never widen
 *  what the user agreed to, and consent can't conjure a permission the
 *  bundle didn't ask for. */
export function resolveGrant(
  consented: readonly string[],
  declared: readonly string[],
): ReadonlySet<string> {
  const ok = new Set(sanitizePermissionList(consented));
  return new Set(sanitizePermissionList(declared).filter((p) => ok.has(p) && isKnownPermission(p)));
}
