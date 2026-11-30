/** `doc.read` / `doc.edit` / `doc.create` → `api.doc` (methods per permission). */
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
  /** Content, as in `doc.insert({ paragraphs })`. Default: a blank doc. */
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
}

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
  if (!read && !edit && !create) return undefined;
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
      if (!hit) return { ok: false, error: 'doc-not-open' };
      // A background tab's editor is detached: raise it first, or the
      // cursor moves somewhere the user can't see (same as a /jump).
      deps.raiseDoc?.(hit.uid);
      return jumpToHeadingInView(hit.view, t.headingId, part) ? { ok: true } : { ok: false, error: 'not-found' };
    };
  }
  if (edit) {
    api.insert = async (req) => {
      const docUid = req && req.docUid != null ? String(req.docUid) : undefined;
      const hit = targetView(deps, docUid);
      if (!hit || !targetDocUid(deps, docUid)) return { ok: false, error: 'no-doc' };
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
      if (!activationWindowOpen(pluginId)) return { ok: false, error: 'needs-user-action' };
      if (!deps.createDoc) return { ok: false, error: 'unavailable' };
      const opened = await deps.createDoc(cleanTitle(r.title), built.doc);
      if (!opened) return { ok: false, error: 'unavailable' };
      return built.ignoredStyles
        ? { ok: true, docUid: opened.docUid, ignoredStyles: built.ignoredStyles }
        : { ok: true, docUid: opened.docUid };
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
