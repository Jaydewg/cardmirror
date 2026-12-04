/** `files.data` → `api.files`: the plugin's own JSON inside `.cmir`
 *  working-copy saves (host side: ../plugin-file-data.ts).
 *  `files.open` → `api.files.open`: open documents from disk.
 *  `files.pick` / `files.save` → `api.files.pick` / `api.files.save`:
 *  read a file the user picks, write one where the user chooses (main
 *  side: apps/desktop/src/plugin-files.ts; rules: ../plugin-file-rules.ts). */
import {
  getPluginFileData,
  registerPluginOpenHook,
  registerPluginSaveHook,
  type PluginDocContext,
  type PluginOpenHook,
  type PluginSaveHook,
} from '../plugin-file-data.js';
import { activationWindowOpen, notePluginActivation, userActivationOpen } from '../plugin-permission-requests.js';
import {
  PLUGIN_FILE_MAX_BYTES,
  cleanDescription,
  cleanExtensions,
  cleanFileName,
  refusedSaveName,
} from '../plugin-file-rules.js';
import { clip, targetDocUid, type CapabilityContext } from './context.js';

export type { PluginDocContext, PluginOpenHook, PluginSaveHook, PluginSaveResult } from '../plugin-file-data.js';

/** `files.data` permission: keep the plugin's own JSON inside `.cmir`
 *  working-copy saves (Save, Save As, autosave, crash journal — never
 *  exports), up to 64 KB per file. Other plugins' data is invisible.
 *  `files.open` adds `open`. The namespace exists with either permission;
 *  the `files.data` methods are always present (as before `files.open`
 *  existed) and throw `PluginPermissionError` without `files.data`, so
 *  check `api.permissions.has('files.data')` when declaring both. */
export interface PluginFilesApi {
  /** `files.data`. Called synchronously on every working-copy save of every doc.
   *  Return `{data, summary?}` to write (summary: a short ASCII notice
   *  that metadata readers can show — never secrets), `null` to remove
   *  your entry, or `undefined` to keep the stored entry unchanged.
   *  Must be fast and must not throw. One hook per plugin; registering
   *  again replaces it. Returns an unsubscribe. */
  onSave(hook: PluginSaveHook): () => void;
  /** `files.data`. Called once per opened doc that carries your entry
   *  (also for docs already open when the hook registers). Returns an
   *  unsubscribe. */
  onOpen(hook: PluginOpenHook): () => void;
  /** `files.data`. Your stored data for a doc (default: the focused
   *  doc), or null. */
  get(docUid?: string): unknown;
  /** `files.data`. The focused doc's identity, or null when none. */
  focusedDoc(): PluginDocContext | null;
  /** `files.open`. Open a document (.cmir, .docx or a recovery journal)
   *  from the system file picker, or straight from an absolute `path`
   *  (desktop only). It opens the way File → Open does: in a new window
   *  or, in the workspace, a pane the user picks. `docUid` is set when
   *  it opened in this window (so the other `api.doc` methods can reach
   *  it). Only within 10 seconds of a trigger for this plugin. */
  open?(req?: PluginOpenRequest): Promise<PluginOpenResult>;
  /** `files.pick`. Show the system file picker and read the file the
   *  user picks (any kind of file, at most 64 MB, or `maxBytes`). Never
   *  takes a path: the plugin sees only what the user picks. Only within
   *  10 seconds of the user using this plugin (an event doesn't count);
   *  picking a file counts as using it, so a call that needs that
   *  window (`doc.create`, `files.save`) can follow. */
  pick?(req?: PluginFilePickRequest): Promise<PluginFilePickResult>;
  /** `files.save`. Show the system save dialog, starting at `name`, and
   *  write `bytes` where the user chooses (at most 64 MB). Programs,
   *  scripts, installers and packages (`.exe`, `.sh`, `.deb`,
   *  `.AppImage`, …), hidden names, and (with `extensions`) any other
   *  extension are refused as `refused-type`, also when the user renames
   *  the file in the dialog. Same 10-second user window as `pick`. */
  save?(req: PluginFileSaveRequest): Promise<PluginFileSaveResult>;
}

/** `files.pick`'s request. Unknown fields are ignored. */
export interface PluginFilePickRequest {
  /** Extensions to offer in the picker, without the dot (`['pdf']`).
   *  Absent: any file. */
  extensions?: string[];
  /** The filter's label in the picker (`'PDF documents'`). */
  description?: string;
  /** Refuse a larger file as `too-large` (at most, and by default, 64 MB). */
  maxBytes?: number;
}

export type PluginFilePickResult =
  | { ok: true; name: string; bytes: Uint8Array }
  | { ok: false; error: 'cancelled' | 'needs-user-action' | 'too-large' | 'unavailable' | 'bad-request' };

/** `files.save`'s request. Unknown fields are ignored. */
export interface PluginFileSaveRequest {
  /** The suggested file name (a name, not a path). */
  name: string;
  bytes: Uint8Array;
  /** Extensions the saved file may have, without the dot (`['pdf']`).
   *  Also the dialog's filter. */
  extensions?: string[];
}

export type PluginFileSaveResult =
  /** `name`: the name the user saved it under (never the full path). */
  | { ok: true; name: string }
  | {
      ok: false;
      error: 'cancelled' | 'needs-user-action' | 'too-large' | 'refused-type' | 'unavailable' | 'bad-request';
    };

/** `files.open`'s request. Unknown fields are ignored. */
export interface PluginOpenRequest {
  /** An absolute path to open without asking. Absent: show the picker. */
  path?: string;
}

export type PluginOpenResult =
  | { ok: true; docUid: string | null }
  | {
      ok: false;
      error: 'cancelled' | 'needs-user-action' | 'unavailable' | 'not-found' | 'unsupported-format' | 'bad-request';
    };

/** Longest `files.open` path. */
const PATH_MAX = 4096;

export function buildFilesApi(ctx: CapabilityContext): PluginFilesApi | undefined {
  const data = ctx.granted.has('files.data');
  const opens = ctx.granted.has('files.open');
  const picks = ctx.granted.has('files.pick');
  const saves = ctx.granted.has('files.save');
  if (!data && !opens && !picks && !saves) return undefined;
  const { pluginId, deps } = ctx;
  const label = clip(ctx.name || pluginId, 60);
  // The data methods are built either way: without `files.data` the
  // call-time guard makes them throw (see the interface comment).
  const api: Partial<PluginFilesApi> & Pick<PluginFilesApi, 'onSave' | 'onOpen' | 'get' | 'focusedDoc'> = {
    onSave: (hook: PluginSaveHook) => {
      if (typeof hook !== 'function') throw new Error('files.onSave needs a function');
      return registerPluginSaveHook(pluginId, hook);
    },
    onOpen: (hook: PluginOpenHook) => {
      if (typeof hook !== 'function') throw new Error('files.onOpen needs a function');
      return registerPluginOpenHook(pluginId, hook);
    },
    get: (docUid?: string) => {
      const uid = targetDocUid(deps, docUid);
      return uid ? getPluginFileData(uid, pluginId) : null;
    },
    focusedDoc: (): PluginDocContext | null => {
      const uid = deps.getFocusedDocUid?.() ?? null;
      const ident = deps.getDocIdentity();
      if (!uid || !ident) return null;
      return { docUid: uid, docId: ident.docId, title: ident.docTitle };
    },
  };
  if (opens) {
    api.open = async (req) => {
      const r = (req === undefined ? {} : req) as Partial<PluginOpenRequest> | null;
      if (!r || typeof r !== 'object') return { ok: false, error: 'bad-request' };
      const path = r.path;
      if (
        path !== undefined &&
        (typeof path !== 'string' || !path || path.length > PATH_MAX || !isAbsolutePath(path))
      ) {
        return { ok: false, error: 'bad-request' };
      }
      if (!activationWindowOpen(pluginId)) return { ok: false, error: 'needs-user-action' };
      if (!deps.openFile) return { ok: false, error: 'unavailable' };
      const out = await deps.openFile(path ?? null);
      return typeof out === 'string' ? { ok: false, error: out } : { ok: true, docUid: out.docUid };
    };
  }
  if (picks) {
    api.pick = async (req) => {
      const r = (req === undefined ? {} : req) as Partial<PluginFilePickRequest> | null;
      if (!r || typeof r !== 'object') return { ok: false, error: 'bad-request' };
      const extensions = cleanExtensions(r.extensions);
      const max = r.maxBytes;
      if (!extensions || (max !== undefined && (typeof max !== 'number' || !Number.isFinite(max) || max < 1))) {
        return { ok: false, error: 'bad-request' };
      }
      if (!userActivationOpen(pluginId)) return { ok: false, error: 'needs-user-action' };
      if (!deps.pickFileBytes) return { ok: false, error: 'unavailable' };
      const out = await deps.pickFileBytes({
        title: `[${label}] Choose a file`,
        extensions,
        description: cleanDescription(r.description),
        maxBytes: Math.min(max === undefined ? PLUGIN_FILE_MAX_BYTES : Math.floor(max), PLUGIN_FILE_MAX_BYTES),
      });
      if (out.ok) notePluginActivation(pluginId, 'user');
      return out;
    };
  }
  if (saves) {
    api.save = async (req) => {
      const r = (req && typeof req === 'object' ? req : null) as Partial<PluginFileSaveRequest> | null;
      const name = r ? cleanFileName(r.name) : null;
      const extensions = r ? cleanExtensions(r.extensions) : null;
      if (!r || !name || !extensions || !(r.bytes instanceof Uint8Array)) return { ok: false, error: 'bad-request' };
      if (r.bytes.byteLength > PLUGIN_FILE_MAX_BYTES) return { ok: false, error: 'too-large' };
      if (refusedSaveName(name, extensions)) return { ok: false, error: 'refused-type' };
      if (!userActivationOpen(pluginId)) return { ok: false, error: 'needs-user-action' };
      if (!deps.saveFileBytes) return { ok: false, error: 'unavailable' };
      const out = await deps.saveFileBytes({ title: `[${label}] Save a file`, name, bytes: r.bytes, extensions });
      if (out.ok) notePluginActivation(pluginId, 'user');
      return out;
    };
  }
  return Object.freeze(api as PluginFilesApi);
}

/** POSIX `/…`, Windows `C:\…` / `C:/…`, or a UNC `\\server\share`. */
function isAbsolutePath(p: string): boolean {
  return p.startsWith('/') || /^[A-Za-z]:[\\/]/.test(p) || p.startsWith('\\\\');
}
