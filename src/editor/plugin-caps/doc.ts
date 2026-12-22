/** `doc.read` / `doc.edit` / `doc.modify` / `doc.delete` / `doc.create`
 *  / `doc.open` → `api.doc` (methods per permission). */
import { schema } from '../../schema/index.js';
import { activationWindowOpen } from '../plugin-permission-requests.js';
import { targetDocUid, targetView, type CapabilityContext } from './context.js';
import { readDocStructure, type PluginDocStructure, type PluginReadOptions } from './doc-read.js';
import {
  buildPluginDocNode,
  runPluginInsert,
  type PluginEditResult,
  type PluginInsertParagraph,
  type PluginInsertRequest,
} from './doc-edit.js';
import { jumpToHeadingInView } from '../plugin-jump.js';
import {
  buildPluginRemove,
  buildPluginReplace,
  runPluginChange,
  type PluginChangeResult,
  type PluginRemoveRequest,
  type PluginReplaceRequest,
} from './doc-change.js';
import { pointAt, type PluginTextPoint } from './text-range.js';
import type { JumpResult } from '../plugin-api.js';

export type {
  PluginCard,
  PluginCardFormatting,
  PluginDocStats,
  PluginDocStructure,
  PluginHeadingType,
  PluginOutlineItem,
  PluginReadOptions,
  PluginTextSpan,
  PluginTextStyle,
} from './doc-read.js';
export type {
  PluginEditError,
  PluginEditResult,
  PluginInsertParagraph,
  PluginInsertRequest,
  PluginInsertRole,
  PluginParagraphRole,
} from './doc-edit.js';
export type {
  PluginChangeError,
  PluginChangeResult,
  PluginRemoveRequest,
  PluginRemoveTarget,
  PluginReplaceRequest,
  PluginTextEdit,
} from './doc-change.js';
export type { PluginTextPart, PluginTextPoint, PluginTextRange } from './text-range.js';

/** One entry of `doc.list()`: a document open in CardMirror. */
export interface PluginOpenDoc {
  /** Session handle: pass it to `read`, `insert`, `jumpTo`, … */
  docUid: string;
  /** Persistent id, or null for a doc that has none yet. */
  docId: string | null;
  /** File name, or "Untitled". */
  title: string;
  /** The doc the user is working in (only ever a doc in this window). */
  focused: boolean;
  /** The doc marked as the speech doc ("Send to speech" lands here). */
  speech: boolean;
  /** Open in this window. `insert` and `jumpTo` reach every listed doc;
   *  `read`, `selection`, `replace` and `remove` only docs `here`. */
  here: boolean;
}

const EDIT_ERRORS = new Set(['no-doc', 'read-only', 'spectator', 'not-found', 'mirrored', 'locked', 'body-text', 'bad-request']);
const JUMP_ERRORS = new Set(['doc-not-open', 'not-found', 'bad-request']);

/** A result relayed from another window, checked before a plugin sees it. */
function relayedEditResult(r: unknown): PluginEditResult {
  const o = (r && typeof r === 'object' ? r : {}) as Record<string, unknown>;
  if (o['ok'] === true) {
    const ignored = o['ignoredStyles'];
    return Array.isArray(ignored) && ignored.every((x) => typeof x === 'string')
      ? { ok: true, ignoredStyles: ignored as string[] }
      : { ok: true };
  }
  const error = typeof o['error'] === 'string' && EDIT_ERRORS.has(o['error']) ? o['error'] : 'no-doc';
  return { ok: false, error: error as Exclude<PluginEditResult, { ok: true }>['error'] };
}
function relayedJumpResult(r: unknown): JumpResult {
  const o = (r && typeof r === 'object' ? r : {}) as Record<string, unknown>;
  if (o['ok'] === true) return { ok: true };
  const error = typeof o['error'] === 'string' && JUMP_ERRORS.has(o['error']) ? o['error'] : 'doc-not-open';
  return { ok: false, error: error as 'doc-not-open' | 'not-found' | 'bad-request' };
}

/** `doc.selection`: where the user's selection is, in text addresses. */
export interface PluginSelection {
  docUid: string;
  /** A collapsed selection (just the cursor). */
  empty: boolean;
  /** The selected text, paragraphs joined by line breaks; at most
   *  PLUGIN_SELECTION_MAX_CHARS characters. */
  text: string;
  /** Present (true) when `text` was cut short. */
  truncated?: true;
  from: PluginTextPoint;
  to: PluginTextPoint;
}

/** Longest `PluginSelection.text`. */
export const PLUGIN_SELECTION_MAX_CHARS = 10_000;

export interface PluginDocSnapshot extends PluginDocStructure {
  docUid: string;
  docId: string | null;
  title: string;
}

/** `doc.create`'s request. Unknown fields are ignored. */
export interface PluginCreateRequest {
  /** The new document's name until the user saves it (default
   *  `Untitled`; at most 120 characters, no path separators). */
  title?: string;
  /** Content, as in `doc.insert({ paragraphs })`, but up to 50,000
   *  paragraphs and 2,000,000 characters. Default: a blank doc. */
  paragraphs?: PluginInsertParagraph[];
}

/** What `doc.create` resolves. */
export type PluginCreateResult =
  /** `docUid`: the new document. In the three-pane workspace it opens in
   *  this window; in single-document mode it opens in a NEW window, so
   *  this window's methods can't reach it. */
  | { ok: true; docUid: string; ignoredStyles?: string[] }
  | { ok: false; error: 'unavailable' | 'needs-user-action' | 'bad-request' };

/** Longest `doc.create` title. */
export const PLUGIN_DOC_TITLE_MAX = 120;

/** `doc.read` → `read` / `jumpTo`; `doc.edit` → `insert`; `doc.create` →
 *  `create`. Every call targets the focused doc unless `docUid` names
 *  another open one. */
export interface PluginDocApi {
  /** Outline, cards and stats of a doc, or null when no such doc is open.
   *  Live views and linked copies are skipped (their content lives
   *  elsewhere). Cheap enough to call on every `events.onDocChange`.
   *  `{ formatting: true }` adds each item's and card's direct formatting
   *  (highlight, underline, emphasis, cite, shading, bold, italic) as
   *  character spans — costlier, so ask only when you need it. Builds
   *  before it existed ignore the option: check `formatting !== undefined`. */
  read?(docUid?: string, opts?: PluginReadOptions): PluginDocSnapshot | null;
  /** Insert text as cards / headings / body, or formatted `paragraphs`
   *  (check `api.supports?.('doc.insert.paragraphs')` first). One undo
   *  step per call; refused (never silently dropped) in read mode, for
   *  spectators, in live views / linked copies, and in AI-locked regions. */
  insert?(req: PluginInsertRequest & { docUid?: string }): Promise<PluginEditResult>;
  /** Scroll to a heading (an id from `read`: `PluginOutlineItem.id`,
   *  `PluginCard.headingId`, or a menu target's `headingId`) and put the
   *  cursor there. `part: 'cite'` lands on the start of the first cite
   *  paragraph of the card it heads instead (the heading when there is
   *  none). Targets the focused doc unless `docUid` names another open
   *  one. `doc.read`. Moves the user's cursor, so it only works within
   *  10 seconds of a trigger for this plugin (the same window permission
   *  prompts use); otherwise `needs-user-action`. */
  jumpTo?(target: PluginJumpTarget): Promise<JumpResult | { ok: false; error: 'needs-user-action' }>;
  /** Open a new, unsaved document (`doc.create`), optionally filled with
   *  formatted paragraphs, and focus it. Only within 10 seconds of a
   *  trigger for this plugin; `unavailable` where this build can't open
   *  another document (the web version's single-document mode). */
  create?(req?: PluginCreateRequest): Promise<PluginCreateResult>;
  /** Open a document (.cmir or .docx) from the system file
   *  picker, or straight from an absolute `path` (desktop only). It opens
   *  the way File → Open does: in a new window or, in the workspace, a
   *  pane the user picks. `docUid` is set when the document is open in
   *  this window afterwards, including when it already was (so the other
   *  `api.doc` methods can reach it). `doc.open`. Only within 10
   *  seconds of a trigger for this plugin. */
  open?(req?: PluginOpenRequest): Promise<PluginOpenResult>;
  /** Every document open in CardMirror, in every window: this window's
   *  docs first, then the others. `here` says which are in this window.
   *  `doc.read`. */
  list?(): Promise<PluginOpenDoc[]>;
  /** The user's selection in a doc (focused unless `docUid` names another
   *  open one), or null when no such doc is open. `doc.read`. */
  selection?(docUid?: string): PluginSelection | null;
  /** Replace existing text (`doc.modify`). Each edit names the exact text
   *  it replaces (`range.match`); all edits apply as one undo step or
   *  none do. Not for deleting: empty text is refused, and shrinking
   *  text by more than half (and over 20 characters) needs `doc.delete`.
   *  A large burst outside 10 seconds of a trigger for this plugin fails
   *  with `needs-user-action`. */
  replace?(req: PluginReplaceRequest): Promise<PluginChangeResult>;
  /** Remove text (`match` required) or whole cards / analytic units
   *  (`doc.delete`). One undo step, all or nothing; large removals post
   *  a notice with an Undo button. */
  remove?(req: PluginRemoveRequest): Promise<PluginChangeResult>;
}

/** `doc.open`'s request. Unknown fields are ignored. */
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

/** Longest `doc.open` path. */
const PATH_MAX = 4096;

/** `doc.jumpTo`'s target. Unknown fields are ignored. */
export interface PluginJumpTarget {
  headingId: string;
  docUid?: string;
  /** Default `'heading'`. */
  part?: 'heading' | 'cite';
}

export function buildDocApi(ctx: CapabilityContext): PluginDocApi | undefined {
  const { deps, granted, pluginId } = ctx;
  const read = granted.has('doc.read');
  const edit = granted.has('doc.edit');
  const create = granted.has('doc.create');
  const modify = granted.has('doc.modify');
  const del = granted.has('doc.delete');
  const opens = granted.has('doc.open');
  if (!read && !edit && !create && !modify && !del && !opens) return undefined;
  const userActive = (): boolean => activationWindowOpen(pluginId);
  const holds = (p: string): boolean => (deps.isGranted ? deps.isGranted(pluginId, p) : granted.has(p));
  const api: PluginDocApi = {};
  if (read) {
    api.read = (docUid, opts) => {
      const hit = targetView(deps, docUid);
      if (!hit) return null;
      const ident =
        docUid == null ? deps.getDocIdentity() : deps.docIdentityForUid?.(hit.uid) ?? null;
      return {
        docUid: hit.uid,
        docId: ident?.docId ?? null,
        title: ident?.docTitle ?? 'Untitled',
        ...readDocStructure(hit.view.state.doc, {
          formatting: opts != null && typeof opts === 'object' && opts.formatting === true,
        }),
      };
    };
    api.jumpTo = async (target) => {
      const t = (target && typeof target === 'object' ? target : {}) as Partial<PluginJumpTarget>;
      if (typeof t.headingId !== 'string' || !t.headingId) return { ok: false, error: 'bad-request' };
      if (!activationWindowOpen(pluginId)) return { ok: false, error: 'needs-user-action' };
      const part = t.part === 'cite' ? 'cite' : 'heading';
      const docUid = t.docUid != null ? String(t.docUid) : undefined;
      const hit = targetView(deps, docUid);
      if (!hit) {
        // Another window's doc: that window jumps, and main raises it.
        if (docUid !== undefined && deps.relayDocOp) {
          try {
            const r = await deps.relayDocOp('jumpTo', pluginId, docUid, { headingId: t.headingId, part });
            if (r.relayed) return relayedJumpResult(r.result);
          } catch {
            /* host gone: report it as not open */
          }
        }
        return { ok: false, error: 'doc-not-open' };
      }
      // A background tab's editor is detached: raise it first, or the
      // cursor moves somewhere the user can't see (same as a /jump).
      deps.raiseDoc?.(hit.uid);
      return jumpToHeadingInView(hit.view, t.headingId, part) ? { ok: true } : { ok: false, error: 'not-found' };
    };
    api.list = async () => {
      const focused = deps.getFocusedDocUid?.() ?? null;
      const uids = deps.openDocUids?.() ?? (focused ? [focused] : []);
      const speech = deps.speechDocUid?.() ?? null;
      const out: PluginOpenDoc[] = [];
      for (const uid of new Set(uids)) {
        const ident =
          deps.docIdentityForUid?.(uid) ?? (uid === focused ? deps.getDocIdentity() : null);
        if (!ident) continue;
        out.push({
          docUid: uid,
          docId: ident.docId ?? null,
          title: ident.docTitle || 'Untitled',
          focused: uid === focused,
          speech: uid === speech,
          here: true,
        });
      }
      // Then the other windows' docs, from main's registry.
      const all = (await deps.listAllDocs?.()) ?? null;
      if (all) {
        const listed = new Set(out.map((d) => d.docUid));
        for (const d of all) {
          if (d.here || listed.has(d.uid)) continue;
          listed.add(d.uid);
          out.push({
            docUid: d.uid,
            docId: null,
            title: d.title || 'Untitled',
            focused: false,
            speech: d.speech,
            here: false,
          });
        }
      }
      return out;
    };
    api.selection = (docUid) => {
      const hit = targetView(deps, docUid);
      if (!hit) return null;
      const { doc, selection } = hit.view.state;
      const full = doc.textBetween(selection.from, selection.to, '\n');
      const text = full.length > PLUGIN_SELECTION_MAX_CHARS ? full.slice(0, PLUGIN_SELECTION_MAX_CHARS) : full;
      return {
        docUid: hit.uid,
        empty: selection.empty,
        text,
        ...(text.length < full.length ? { truncated: true as const } : {}),
        from: pointAt(doc, selection.from),
        to: pointAt(doc, selection.to),
      };
    };
  }
  if (modify) {
    api.replace = async (req) => {
      const docUid = req && typeof req === 'object' && req.docUid != null ? String(req.docUid) : undefined;
      const hit = targetView(deps, docUid);
      if (!hit) return { ok: false, error: 'no-doc' };
      return runPluginChange(
        hit.view,
        hit.uid,
        (state) => buildPluginReplace(state, req, pluginId, holds('doc.delete')),
        { pluginId, pluginName: ctx.name || pluginId, userActive, kind: 'replace' },
      );
    };
  }
  if (del) {
    api.remove = async (req) => {
      const docUid = req && typeof req === 'object' && req.docUid != null ? String(req.docUid) : undefined;
      const hit = targetView(deps, docUid);
      if (!hit) return { ok: false, error: 'no-doc' };
      return runPluginChange(hit.view, hit.uid, (state) => buildPluginRemove(state, req, pluginId), {
        pluginId,
        pluginName: ctx.name || pluginId,
        userActive,
        kind: 'remove',
      });
    };
  }
  if (edit) {
    api.insert = async (req) => {
      const docUid = req && req.docUid != null ? String(req.docUid) : undefined;
      const hit = targetView(deps, docUid);
      if (!hit || !targetDocUid(deps, docUid)) {
        // Another window's doc (the speech doc, say): that window inserts.
        if (docUid !== undefined && deps.relayDocOp && req && typeof req === 'object') {
          const { docUid: _target, ...payload } = req;
          try {
            const r = await deps.relayDocOp('insert', pluginId, docUid, payload);
            if (r.relayed) return relayedEditResult(r.result);
          } catch {
            return { ok: false, error: 'bad-request' }; // e.g. a payload that can't cross windows
          }
        }
        return { ok: false, error: 'no-doc' };
      }
      return runPluginInsert(hit.view, hit.uid, req, pluginId);
    };
  }
  if (create) {
    api.create = async (req) => {
      const r = (req === undefined ? {} : req) as Partial<PluginCreateRequest> | null;
      if (!r || typeof r !== 'object') return { ok: false, error: 'bad-request' };
      if (r.title !== undefined && typeof r.title !== 'string') return { ok: false, error: 'bad-request' };
      const built = buildPluginDocNode(schema, r.paragraphs);
      if (!built) return { ok: false, error: 'bad-request' };
      if (!userActive()) return { ok: false, error: 'needs-user-action' };
      if (!deps.createDoc) return { ok: false, error: 'unavailable' };
      const opened = await deps.createDoc(cleanTitle(r.title), built.doc);
      if (!opened) return { ok: false, error: 'unavailable' };
      return built.ignoredStyles
        ? { ok: true, docUid: opened.docUid, ignoredStyles: built.ignoredStyles }
        : { ok: true, docUid: opened.docUid };
    };
  }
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
      if (!userActive()) return { ok: false, error: 'needs-user-action' };
      if (!deps.openFile) return { ok: false, error: 'unavailable' };
      const out = await deps.openFile(path ?? null);
      return typeof out === 'string' ? { ok: false, error: out } : { ok: true, docUid: out.docUid };
    };
  }
  return Object.freeze(api);
}

/** A plugin-given title as a safe unsaved-doc name: no control
 *  characters or path separators, trimmed, capped; `Untitled` if empty. */
export function cleanTitle(raw: string | undefined): string {
  // eslint-disable-next-line no-control-regex
  const t = (raw ?? '').replace(/[\u0000-\u001f\u007f/\\:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim();
  return t.slice(0, PLUGIN_DOC_TITLE_MAX).trim() || 'Untitled';
}

/** POSIX `/…`, Windows `C:\…` / `C:/…`, or a UNC `\\server\share`. */
function isAbsolutePath(p: string): boolean {
  return p.startsWith('/') || /^[A-Za-z]:[\\/]/.test(p) || p.startsWith('\\\\');
}
