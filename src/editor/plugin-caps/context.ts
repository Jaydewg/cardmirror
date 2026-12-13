/**
 * Shared plumbing for the plugin API's optional namespaces
 * (`plugin-caps/*`). Each namespace module exports a builder
 * `(ctx: CapabilityContext) => Namespace | undefined`; `createPluginApi`
 * runs them from one table, so adding a namespace never touches the
 * others.
 */
import type { PluginPermissionRequestResult } from '../plugin-api.js';
import type { Node as PMNode } from 'prosemirror-model';
import type { EditorView } from 'prosemirror-view';
import type { PluginCollabBridge } from './collab.js';
import type { PluginFilePickResult, PluginFileSaveResult } from './files.js';
import type { PrintPagesReply, PrintPagesRequest } from './print.js';

/** What the editor hands the plugin API (wired in index.ts initPlugins). */
export interface PluginApiDeps {
  appVersion: string;
  getView(): EditorView | null;
  /** Live view of any pane in this window holding `docId` (focused or
   *  not), or null. Lets a jump land locally without the IPC hop even
   *  when the target doc is in an unfocused pane. `raise` surfaces a
   *  background pane, which a jump wants and the silent bridge routes
   *  (`/replace`, `/insert-after`) must never ask for. */
  findViewForDocId(docId: string, opts?: { raise?: boolean }): EditorView | null;
  /** Identity of the focused doc; docId null until minted. */
  getDocIdentity(): { docId: string | null; docTitle: string } | null;
  /** Mint + stamp a docId for the focused doc; null when no doc. */
  ensureDocId(): string | null;
  /** Session uid of the focused doc; null when none. Optional so older
   *  test doubles keep compiling. */
  getFocusedDocUid?(): string | null;
  /** Live view of the doc with session uid `uid` (any pane), or null. */
  viewForUid?(uid: string): EditorView | null;
  /** Session uids of every doc open in THIS window (the doc registry,
   *  all panes and stacks). Absent (tests, legacy callers): only the
   *  focused doc. */
  openDocUids?(): string[];
  /** Session uid of the doc marked as the speech doc, or null. It may be
   *  open in another window. Absent: none. */
  speechDocUid?(): string | null;
  /** Every doc open in the APP (all windows), from main's registry;
   *  null where there's no host to ask (tests, the web edition). */
  listAllDocs?(): Promise<{ uid: string; title: string | null; here: boolean; speech: boolean }[] | null>;
  /** Run a plugin's `insert` / `jumpTo` in the window that owns `uid`
   *  (main relays it; that window re-checks the permission). */
  relayDocOp?(
    op: 'insert' | 'jumpTo',
    pluginId: string,
    uid: string,
    payload: unknown,
  ): Promise<{ relayed: true; result: unknown } | { relayed: false; reason: string }>;
  /** Identity of the doc with session uid `uid`, or null when not open. */
  docIdentityForUid?(uid: string): { docId: string | null; docTitle: string } | null;
  /** Bring the open doc `uid` to the front of its pane, so a jump into a
   *  background tab lands where the user can see it. Absent: no-op. */
  raiseDoc?(uid: string): void;
  /** `doc.create`: open `doc` as a new unsaved document named `title`
   *  and focus it; resolves its session uid, or null where this build
   *  can't open another document. Absent (tests, legacy callers): null. */
  createDoc?(title: string, doc: PMNode): Promise<{ docUid: string } | null>;
  /** `files.open`: open a document from the picker (`path` null) or a
   *  path; resolves the doc's uid when it opened in this window. Absent
   *  (tests, legacy callers): `unavailable`. */
  openFile?(
    path: string | null,
  ): Promise<{ docUid: string | null } | 'cancelled' | 'unavailable' | 'not-found' | 'unsupported-format'>;
  /** `files.pick`: show the picker and read the picked file (the request
   *  is already validated). Absent (tests, legacy callers): `unavailable`. */
  pickFileBytes?(req: {
    title: string;
    extensions: string[];
    description?: string;
    maxBytes: number;
  }): Promise<PluginFilePickResult>;
  /** `files.save`: show the save dialog and write (validated request;
   *  the host re-checks the name the user chose). */
  saveFileBytes?(req: {
    title: string;
    name: string;
    bytes: Uint8Array;
    extensions: string[];
  }): Promise<PluginFileSaveResult>;
  /** `print.pages`: render finished HTML (`op`), in an isolated window.
   *  Absent (tests, the web edition): `unavailable`. */
  printPages?(req: PrintPagesRequest): Promise<PrintPagesReply>;
  /** `print.pages` with a document source: the range `[from, to)` of a
   *  view as a printable HTML page (CardMirror's copy serializer, the
   *  user's look). Absent (tests): `unavailable`. */
  rangeHtml?(view: EditorView, from: number, to: number, title: string): string;
  /** `collab.*` host bridge; absent where co-editing isn't available. */
  collab?: PluginCollabBridge;
  /** Whether the plugin holds `permission` RIGHT NOW (the registry's
   *  live grant). Every namespace method re-checks it when called, so a
   *  reference kept from before a revoke stops working. Absent (tests,
   *  legacy callers): the minted grant is final. */
  isGranted?(pluginId: string, permission: string): boolean;
  /** `api.permissions.request` (the registry's requestPluginPermission).
   *  Absent (tests, legacy callers): requests never prompt. */
  requestPermission?(
    pluginId: string,
    permission: string,
    opts?: { reason?: string },
  ): Promise<PluginPermissionRequestResult>;
}

/** Everything a namespace builder needs about one plugin. */
export interface CapabilityContext {
  pluginId: string;
  /** Display name — labels plugin-originated UI. */
  name: string;
  /** Effective grant (registry-resolved snapshot). */
  granted: ReadonlySet<string>;
  deps: PluginApiDeps;
}

/** Cap a third-party string (ellipsis when cut). */
export function clip(text: unknown, max: number): string {
  const s = String(text ?? '');
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

/** The doc a call targets: the given session uid, else the focused doc. */
export function targetDocUid(deps: PluginApiDeps, docUid?: string): string | null {
  return docUid != null ? String(docUid) : deps.getFocusedDocUid?.() ?? null;
}

/** The live view for a target doc (given uid, else focused), or null. */
export function targetView(deps: PluginApiDeps, docUid?: string): { uid: string; view: EditorView } | null {
  const uid = targetDocUid(deps, docUid);
  if (!uid) return null;
  const view =
    docUid == null ? deps.getView() ?? deps.viewForUid?.(uid) ?? null : deps.viewForUid?.(uid) ?? null;
  return view ? { uid, view } : null;
}
