/**
 * `doc.modify` (`replace`) and `doc.delete` (`remove`) engines: changing
 * and removing text that is already in a document.
 *
 * Same contract as `doc.insert` (doc-edit.ts): one call = one
 * transaction = one undo step, all-or-nothing, every refusal an explicit
 * error. Targets use the text addresses of text-range.ts, and every text
 * target must carry `match`, the exact text there now: a plugin can only
 * change what it has read, and a document that moved on underneath it
 * fails with `changed` instead of being edited blind.
 *
 * Three guards keep `replace` from being a back door to wiping a file:
 *   - a replacement that SHRINKS its text by more than
 *     SHRINK_MIN_CHARS and more than half is a deletion, and needs
 *     `doc.delete` (`needs-delete`);
 *   - a volume budget per plugin per document (edits and characters, per
 *     call and over a rolling window): past it, the call only runs right
 *     after the user used the plugin (`needs-user-action`);
 *   - a large change posts a status-bar notice with an Undo button.
 * They are a consent contract, like every permission, not a sandbox.
 *
 * Card bodies are evidence (evidence.ts): a `replace` or a text `remove`
 * there must leave what the paragraph says unchanged (`body-text`), and
 * new text loses invisible characters.
 */
import { closeHistory, undo as historyUndo } from 'prosemirror-history';
import type { Node as PMNode } from 'prosemirror-model';
import type { EditorState, Transaction } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import { coordinatorBlocks } from '../ai/edit-coordinator.js';
import { collabCopresenceFor, collabPluginSourceFor } from '../collab/collab-hooks.js';
import { REPEAT_IGNORE_META } from '../repeat-last-action.js';
import { postNotice } from '../status-notices.js';
import { showToast } from '../toast.js';
import { PLUGIN_EDIT_META, PLUGIN_INSERT_MAX_CHARS, type PluginEditError } from './doc-edit.js';
import type { PluginTextSpan } from './doc-read.js';
import { firstEvidenceChange, isCardBody, stripInvisible, type ParagraphEdit } from './evidence.js';
import { cleanSpans, spansToText } from './text-spans.js';
import { TEXT_PARTS, findHeading, resolveAnchor, type PluginTextPart, type PluginTextRange } from './text-range.js';

/** One `replace` edit. */
export interface PluginTextEdit {
  /** What to replace; `match` is required. */
  range: PluginTextRange;
  /** The new text: one paragraph's worth (no line breaks), not empty —
   *  removing text is `doc.delete`'s job. */
  text: string;
  /** Formatting of the new text, as in `doc.insert({ paragraphs })`.
   *  Without it the new text takes the formatting of the first character
   *  it replaces. */
  formatting?: PluginTextSpan[];
}

export interface PluginReplaceRequest {
  docUid?: string;
  edits: PluginTextEdit[];
}

/** One `remove` target: a stretch of text (`match` required), or a
 *  whole card / analytic unit by its heading id. */
export type PluginRemoveTarget = PluginTextRange | { headingId: string };

export interface PluginRemoveRequest {
  docUid?: string;
  targets: PluginRemoveTarget[];
}

export type PluginChangeError =
  | PluginEditError
  /** The paragraph is there but `match` isn't: re-read and retry. */
  | 'changed'
  /** A `replace` shrinks text so much it is a deletion (`doc.delete`). */
  | 'needs-delete'
  /** The change would alter the words or numbers of a card's body
   *  (quoted evidence). Formatting, spacing and punctuation may change;
   *  what the card says may not. */
  | 'body-text'
  /** Over the volume budget, outside the window after the user used the
   *  plugin. */
  | 'needs-user-action';

export type PluginChangeResult =
  | { ok: true; ignoredStyles?: string[] }
  /** `editIndex`: which edit / target failed, when one did. */
  | { ok: false; error: PluginChangeError; editIndex?: number };

/** Most edits / targets one call may carry (hard limit: `bad-request`). */
export const PLUGIN_CHANGE_MAX_ITEMS = 500;
/** Longest `match`. */
export const PLUGIN_MATCH_MAX = 10_000;
/** A replacement removing more than this many characters AND more than
 *  half of `match` is a deletion. */
export const SHRINK_MIN_CHARS = 20;
/** Volume budget, per plugin per document, per call and over the window:
 *  past either limit the call needs a recent user action. */
export const BUDGET_EDITS = 50;
export const BUDGET_CHARS = 5_000;
export const BUDGET_WINDOW_MS = 10_000;
/** A change this large posts an Undo notice. */
export const NOTICE_EDITS = 20;
export const NOTICE_CHARS = 2_000;

const STRUCTURAL_NODES = new Set(['pocket', 'hat', 'block', 'tag', 'analytic', 'undertag']);

const isNonNegInt = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0;

interface CleanRange {
  headingId: string;
  part: PluginTextPart;
  index: number;
  match: string;
  occurrence: number;
}

/** Validate an untrusted text range; `match` required. */
function cleanRange(raw: unknown): CleanRange | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const { headingId, part, index, match, occurrence } = r;
  if (typeof headingId !== 'string' || !headingId) return null;
  if (typeof part !== 'string' || !(TEXT_PARTS as readonly string[]).includes(part)) return null;
  if (index !== undefined && !isNonNegInt(index)) return null;
  if (occurrence !== undefined && !isNonNegInt(occurrence)) return null;
  if (typeof match !== 'string' || !match || match.length > PLUGIN_MATCH_MAX) return null;
  return {
    headingId,
    part: part as PluginTextPart,
    index: (index as number | undefined) ?? 0,
    match,
    occurrence: (occurrence as number | undefined) ?? 0,
  };
}

/** Card-body edits grouped by paragraph, checked once all are planned. */
class BodyEdits {
  private byBlock = new Map<number, { text: string; edits: ParagraphEdit[] }>();
  add(doc: PMNode, hit: { from: number; to: number; blockPos: number; block: PMNode }, text: string, item: number): void {
    if (!isCardBody(doc, hit.blockPos)) return;
    const start = hit.blockPos + 1;
    let entry = this.byBlock.get(hit.blockPos);
    if (!entry) {
      entry = { text: hit.block.textContent, edits: [] };
      this.byBlock.set(hit.blockPos, entry);
    }
    entry.edits.push({
      from: hit.block.textBetween(0, hit.from - start).length,
      to: hit.block.textBetween(0, hit.to - start).length,
      text,
      item,
    });
  }
  /** The first item that changes what a card body says, or null. */
  firstViolation(): number | null {
    let first: number | null = null;
    for (const { text, edits } of this.byBlock.values()) {
      const bad = firstEvidenceChange(text, edits);
      if (bad !== null && (first === null || bad < first)) first = bad;
    }
    return first;
  }
}

interface Planned {
  from: number;
  to: number;
  item: number;
  content: PMNode[];
}

export interface BuiltChange {
  tr: Transaction;
  ignoredStyles?: string[];
  /** For the budget and the notice. */
  items: number;
  chars: number;
}
type BuildOutcome = BuiltChange | { error: PluginChangeError; editIndex?: number };

/** Apply planned replacements as one undoable transaction. */
function finish(
  state: EditorState,
  planned: Planned[],
  pluginId: string,
  extra: { chars: number; ignored?: Set<string> },
): BuildOutcome {
  const sorted = [...planned].sort((a, b) => a.from - b.from);
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i]!.from < sorted[i - 1]!.to) return { error: 'bad-request', editIndex: sorted[i]!.item };
  }
  let tr = state.tr;
  try {
    // Back to front: earlier positions stay valid without mapping.
    for (let i = sorted.length - 1; i >= 0; i--) {
      const p = sorted[i]!;
      if (p.content.length > 0) tr.replaceWith(p.from, p.to, p.content);
      else tr.delete(p.from, p.to);
    }
    // A doc must keep a block for the cursor.
    if (tr.doc.childCount === 0) tr.insert(0, state.schema.nodes['paragraph']!.create());
  } catch {
    return { error: 'bad-request' };
  }
  if (coordinatorBlocks(state, tr)) return { error: 'locked' };
  tr = closeHistory(tr);
  tr.setMeta('addToHistory', true);
  tr.setMeta(REPEAT_IGNORE_META, true);
  tr.setMeta(PLUGIN_EDIT_META, pluginId);
  const ignored = extra.ignored && extra.ignored.size > 0 ? [...extra.ignored].sort() : undefined;
  return { tr, items: planned.length, chars: extra.chars, ...(ignored ? { ignoredStyles: ignored } : {}) };
}

/** Build a `replace` against `state`. Pure: no dispatch. `canDelete`:
 *  whether the plugin holds `doc.delete` (shrinking replacements). */
export function buildPluginReplace(
  state: EditorState,
  req: PluginReplaceRequest,
  pluginId: string,
  canDelete: boolean,
): BuildOutcome {
  const edits = req && typeof req === 'object' ? (req as { edits?: unknown }).edits : undefined;
  if (!Array.isArray(edits) || edits.length === 0 || edits.length > PLUGIN_CHANGE_MAX_ITEMS) {
    return { error: 'bad-request' };
  }
  const ignored = new Set<string>();
  const positions = new Map<string, number>();
  const planned: Planned[] = [];
  const body = new BodyEdits();
  let chars = 0;
  for (let i = 0; i < edits.length; i++) {
    const e = edits[i] as Partial<PluginTextEdit> | null;
    if (!e || typeof e !== 'object') return { error: 'bad-request', editIndex: i };
    const range = cleanRange(e.range);
    const raw = e.text;
    if (!range || typeof raw !== 'string' || !raw || /[\r\n]/.test(raw) || raw.length > PLUGIN_INSERT_MAX_CHARS) {
      return { error: 'bad-request', editIndex: i };
    }
    const rawSpans = e.formatting === undefined ? null : cleanSpans(e.formatting, raw.length, ignored);
    if (e.formatting !== undefined && !rawSpans) return { error: 'bad-request', editIndex: i };
    const stripped = stripInvisible(raw, rawSpans ?? []);
    const text = stripped.text;
    if (!text) return { error: 'bad-request', editIndex: i };
    const spans = rawSpans ? stripped.spans : null;
    const hit = resolveAnchor(state.doc, positions, range);
    if (!hit.ok) return { error: hit.reason === 'missing' ? 'not-found' : 'changed', editIndex: i };
    const removed = range.match.length - text.length;
    if (!canDelete && removed > SHRINK_MIN_CHARS && removed > range.match.length / 2) {
      return { error: 'needs-delete', editIndex: i };
    }
    const content = spans
      ? spansToText(state.schema, text, spans, STRUCTURAL_NODES.has(hit.block.type.name))
      : [state.schema.text(text, state.doc.nodeAt(hit.from)?.marks ?? [])];
    planned.push({ from: hit.from, to: hit.to, item: i, content });
    body.add(state.doc, hit, text, i);
    chars += Math.max(range.match.length, text.length);
  }
  const violation = body.firstViolation();
  if (violation !== null) return { error: 'body-text', editIndex: violation };
  return finish(state, planned, pluginId, { chars, ignored });
}

/** Build a `remove` against `state`. Pure: no dispatch. */
export function buildPluginRemove(state: EditorState, req: PluginRemoveRequest, pluginId: string): BuildOutcome {
  const targets = req && typeof req === 'object' ? (req as { targets?: unknown }).targets : undefined;
  if (!Array.isArray(targets) || targets.length === 0 || targets.length > PLUGIN_CHANGE_MAX_ITEMS) {
    return { error: 'bad-request' };
  }
  const positions = new Map<string, number>();
  const planned: Planned[] = [];
  const body = new BodyEdits();
  let chars = 0;
  for (let i = 0; i < targets.length; i++) {
    const t = targets[i] as Record<string, unknown> | null;
    if (!t || typeof t !== 'object') return { error: 'bad-request', editIndex: i };
    if (t['part'] === undefined) {
      // A whole card / analytic unit.
      const id = t['headingId'];
      if (typeof id !== 'string' || !id) return { error: 'bad-request', editIndex: i };
      const headPos = findHeading(state.doc, id);
      if (headPos < 0) return { error: 'not-found', editIndex: i };
      const $head = state.doc.resolve(headPos);
      const unit = $head.parent;
      if ((unit.type.name !== 'card' && unit.type.name !== 'analytic_unit') || $head.index() !== 0) {
        // Only cards and analytic units are removable whole; a pocket /
        // hat / block has no single extent to remove.
        return { error: 'bad-request', editIndex: i };
      }
      planned.push({ from: $head.before(), to: $head.after(), item: i, content: [] });
      chars += unit.textContent.length;
      continue;
    }
    const range = cleanRange(t);
    if (!range) return { error: 'bad-request', editIndex: i };
    const hit = resolveAnchor(state.doc, positions, range);
    if (!hit.ok) return { error: hit.reason === 'missing' ? 'not-found' : 'changed', editIndex: i };
    planned.push({ from: hit.from, to: hit.to, item: i, content: [] });
    body.add(state.doc, hit, '', i);
    chars += range.match.length;
  }
  const violation = body.firstViolation();
  if (violation !== null) return { error: 'body-text', editIndex: violation };
  return finish(state, planned, pluginId, { chars });
}

// ── Volume budget ─────────────────────────────────────────────────────

/** `pluginId \0 docUid` → recent changes. */
const recent = new Map<string, { at: number; items: number; chars: number }[]>();

/** Whether a change of this size fits the budget now (this call plus the
 *  plugin's recent changes to the same doc). */
export function withinBudget(pluginId: string, uid: string, items: number, chars: number, now = Date.now()): boolean {
  const key = `${pluginId}\u0000${uid}`;
  const kept = (recent.get(key) ?? []).filter((r) => now - r.at < BUDGET_WINDOW_MS);
  recent.set(key, kept);
  const sumItems = kept.reduce((n, r) => n + r.items, items);
  const sumChars = kept.reduce((n, r) => n + r.chars, chars);
  return sumItems <= BUDGET_EDITS && sumChars <= BUDGET_CHARS;
}

export function recordChange(pluginId: string, uid: string, items: number, chars: number, now = Date.now()): void {
  const key = `${pluginId}\u0000${uid}`;
  const list = recent.get(key) ?? [];
  list.push({ at: now, items, chars });
  recent.set(key, list);
}

export function __resetChangeBudgetForTests(): void {
  recent.clear();
}

// ── Running ───────────────────────────────────────────────────────────

const viewDestroyed = (view: EditorView): boolean =>
  (view as unknown as { docView: unknown }).docView == null;

export interface ChangeRunContext {
  pluginId: string;
  pluginName: string;
  /** Whether the user just used the plugin (the activation window). */
  userActive: () => boolean;
  kind: 'replace' | 'remove';
}

/** Undo the plugin's change, but only while it is still the latest thing
 *  that happened to the doc — otherwise Undo would revert the user's own
 *  later edit instead. */
function undoIfLatest(view: EditorView, uid: string, after: PMNode): void {
  if (viewDestroyed(view)) return;
  if (view.state.doc !== after) {
    showToast('The document has changed since. Use Undo (Ctrl+Z) to step back through the changes.');
    return;
  }
  const src = collabPluginSourceFor(uid);
  if (src?.ownsUndo()) src.undo(view.state, view.dispatch);
  else historyUndo(view.state, view.dispatch);
}

/** Dispatch a `replace` / `remove` built by `build` into `view` (doc
 *  `uid`). Deferred one tick like `runPluginInsert`, so the change is
 *  built against what the user sees at that moment. */
export function runPluginChange(
  view: EditorView,
  uid: string,
  build: (state: EditorState) => BuildOutcome,
  ctx: ChangeRunContext,
): Promise<PluginChangeResult> {
  return new Promise((resolve) => {
    setTimeout(() => {
      if (viewDestroyed(view)) return resolve({ ok: false, error: 'no-doc' });
      if (!view.editable) return resolve({ ok: false, error: 'read-only' });
      if (collabCopresenceFor(uid)?.role === 'spectator') return resolve({ ok: false, error: 'spectator' });
      const built = build(view.state);
      if ('error' in built) {
        return resolve(
          built.editIndex !== undefined
            ? { ok: false, error: built.error, editIndex: built.editIndex }
            : { ok: false, error: built.error },
        );
      }
      if (!withinBudget(ctx.pluginId, uid, built.items, built.chars) && !ctx.userActive()) {
        return resolve({ ok: false, error: 'needs-user-action' });
      }
      collabPluginSourceFor(uid)?.isolateNextStep?.();
      view.dispatch(built.tr);
      recordChange(ctx.pluginId, uid, built.items, built.chars);
      if (built.items >= NOTICE_EDITS || built.chars >= NOTICE_CHARS) {
        const after = view.state.doc;
        const what = ctx.kind === 'remove' ? 'removed' : 'changed';
        const places = built.items === 1 ? '1 place' : `${built.items} places`;
        postNotice({
          key: `plugin-change:${ctx.pluginId}:${uid}`,
          severity: 'warning',
          title: `[${ctx.pluginName}] ${what} text in ${places}`,
          body: `${ctx.pluginName} ${what} ${built.chars.toLocaleString()} characters in ${places}. Undo reverses it while nothing else has changed since.`,
          actions: [{ label: 'Undo', run: () => undoIfLatest(view, uid, after) }],
        });
      }
      resolve(built.ignoredStyles ? { ok: true, ignoredStyles: built.ignoredStyles } : { ok: true });
    }, 0);
  });
}
