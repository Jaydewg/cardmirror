/**
 * `doc.edit` engine: one plugin insert = one transaction = one undo step.
 *
 * Content goes through the same builder as the external `/insert` bridge
 * (`buildExternalInsertTransaction`), so a plugin can't produce anything
 * an external app couldn't: schema-valid nodes, fresh heading ids, cards
 * never split. Every refusal is an explicit error — never a silent drop:
 *   read mode → `read-only`, spectator seat → `spectator`, a target
 *   inside a live view / linked copy → `mirrored`, an AI-locked region →
 *   `locked`, an unknown heading → `not-found`.
 *
 * Text landing in an existing card's body (evidence) is bracketed by
 * the host (`bracketForEvidence`), and refused as `body-text` when it
 * brings its own brackets. `insert` never overwrites the selection.
 */
import { closeHistory } from 'prosemirror-history';
import { Fragment, Slice, type Node as PMNode, type Schema } from 'prosemirror-model';
import { Selection, TextSelection, type EditorState, type Transaction } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import { coordinatorBlocks } from '../ai/edit-coordinator.js';
import { collabCopresenceFor, collabPluginSourceFor } from '../collab/collab-hooks.js';
import { buildExternalInsertTransaction, type ExternalInsertRole } from '../external-insert.js';
import { collectHeadings, computeHeadingRange } from '../headings.js';
import { insertAtCursorPos } from '../insert-position.js';
import { newHeadingId } from '../../schema/ids.js';
import type { PluginTextSpan } from './doc-read.js';
import { bracketForEvidence, stripInvisible } from './evidence.js';
import { cleanSpans, spansToText } from './text-spans.js';
import { inMirroredContent } from '../plugin-source-range.js';
import { REPEAT_IGNORE_META } from '../repeat-last-action.js';

/** Transaction meta naming the plugin that made an edit. */
export const PLUGIN_EDIT_META = 'cm-plugin-edit';
/** Largest insert one call may make (all paragraphs' text together). */
export const PLUGIN_INSERT_MAX_CHARS = 100_000;
/** Most `paragraphs` one call may carry. */
export const PLUGIN_INSERT_MAX_PARAGRAPHS = 2_000;
/** `doc.create`'s own, larger limits: a new document has no undo history
 *  to swamp, and in single-document mode it opens in another window, so a
 *  big import can't be added to it in pieces afterwards. */
export const PLUGIN_CREATE_MAX_CHARS = 2_000_000;
export const PLUGIN_CREATE_MAX_PARAGRAPHS = 50_000;

export type PluginInsertRole = ExternalInsertRole;
const ROLES = new Set<string>(['pocket', 'hat', 'block', 'tag', 'analytic', 'body', 'card', 'cite', 'inline']);

/** What one `paragraphs` entry becomes. Heading roles are the outline
 *  levels; `tag` / `analytic` start a card / analytic unit that the
 *  following `cite` / `body` / `undertag` entries fill. */
export type PluginParagraphRole =
  | 'pocket'
  | 'hat'
  | 'block'
  | 'tag'
  | 'analytic'
  | 'cite'
  | 'body'
  | 'undertag';

/** One paragraph of a formatted insert, in `doc.read`'s vocabulary:
 *  `formatting` uses the same `PluginTextSpan` offsets into `text`. */
export interface PluginInsertParagraph {
  role: PluginParagraphRole;
  /** One paragraph: no line breaks. */
  text: string;
  formatting?: PluginTextSpan[];
}

export interface PluginInsertRequest {
  /** Lines become paragraphs / headings per `role`. Give either `text`
   *  or `paragraphs`, not both. */
  text?: string;
  /** Formatted paragraphs, one undo step for all of them (feature id
   *  `doc.insert.paragraphs`; `role` and `newParagraph` don't apply). */
  paragraphs?: PluginInsertParagraph[];
  /** What the text becomes. Default `card` (body paragraphs). Heading
   *  roles insert a heading; `tag` / `analytic` insert a one-heading card
   *  or unit. */
  role?: PluginInsertRole;
  /** Where: the cursor (default), the end of the paragraph the cursor
   *  (or the end of the selection) is in, the end of the doc, or the end
   *  of a heading's section / card. `cursor` in the middle of a paragraph
   *  splits it; `paragraphEnd` never does. */
  at?: 'cursor' | 'paragraphEnd' | 'end' | { after: string };
  /** Start a new paragraph rather than joining the one at the target
   *  (body / card / cite / inline roles). Default true. */
  newParagraph?: boolean;
}

export type PluginEditError =
  | 'no-doc'
  | 'read-only'
  | 'spectator'
  | 'not-found'
  | 'mirrored'
  | 'locked'
  /** Text that would land in a card's evidence carries its own square
   *  brackets (or lookalikes). Words added to evidence are bracketed by
   *  CardMirror, so they can't contain brackets themselves. */
  | 'body-text'
  | 'bad-request';

export type PluginEditResult =
  /** `ignoredStyles`: span styles this build doesn't know, skipped (only
   *  when there were any). */
  | { ok: true; ignoredStyles?: string[] }
  | { ok: false; error: PluginEditError };

const PARAGRAPH_ROLES = new Set<string>(['pocket', 'hat', 'block', 'tag', 'analytic', 'cite', 'body', 'undertag']);
const HEADING_ROLES = new Set<string>(['pocket', 'hat', 'block', 'tag', 'analytic']);
/** Roles whose textblock is structural (underline_direct). */
const STRUCTURAL_ROLES = new Set<string>(['pocket', 'hat', 'block', 'tag', 'analytic', 'undertag']);

interface CleanParagraph {
  role: PluginParagraphRole;
  text: string;
  spans: NonNullable<ReturnType<typeof cleanSpans>>;
}

/** Validate an untrusted `paragraphs` list; null when malformed. */
function cleanParagraphs(
  raw: unknown,
  ignored: Set<string>,
  limits: { chars: number; paragraphs: number } = {
    chars: PLUGIN_INSERT_MAX_CHARS,
    paragraphs: PLUGIN_INSERT_MAX_PARAGRAPHS,
  },
): CleanParagraph[] | null {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > limits.paragraphs) return null;
  const out: CleanParagraph[] = [];
  let chars = 0;
  for (const p of raw as unknown[]) {
    if (!p || typeof p !== 'object') return null;
    const { role, text, formatting } = p as Record<string, unknown>;
    if (typeof role !== 'string' || !PARAGRAPH_ROLES.has(role)) return null;
    if (typeof text !== 'string' || /[\r\n]/.test(text)) return null;
    chars += text.length;
    if (chars > limits.chars) return null;
    const spans = cleanSpans(formatting, text.length, ignored);
    if (!spans) return null;
    // Invisible characters never enter a document from a plugin.
    const clean = stripInvisible(text, spans);
    // A paragraph is a cite because of its cite-formatted text (the
    // editor's cite classifier turns one without any into a body
    // paragraph on the next edit). Decide that here, so `insert` and
    // `create` agree and such an entry is bracketed like any body
    // paragraph added to an existing card's evidence.
    const r = role === 'cite' && !hasCiteText(clean.spans) ? 'body' : (role as PluginParagraphRole);
    out.push({ role: r, text: clean.text, spans: clean.spans });
  }
  return out;
}

/** Whether some character keeps a `cite` span (emphasis wins where the
 *  two overlap, so a cite fully under emphasis doesn't count). */
function hasCiteText(spans: CleanParagraph['spans']): boolean {
  const emph = spans.filter((s) => s.style === 'emphasis');
  return spans.some((s) => {
    if (s.style !== 'cite') return false;
    for (let i = s.from; i < s.to; i++) if (!emph.some((e) => e.from <= i && i < e.to)) return true;
    return false;
  });
}

/** Whether the selection sits inside a card / analytic unit. */
function inCardContainer(state: EditorState): boolean {
  const $from = state.selection.$from;
  for (let d = $from.depth; d > 0; d--) {
    const t = $from.node(d).type.name;
    if (t === 'card' || t === 'analytic_unit') return true;
  }
  return false;
}

/** One textblock node for paragraph `p`, of node type `name`. */
function paragraphNode(schema: Schema, name: string, p: CleanParagraph, attrs?: Record<string, unknown>): PMNode | null {
  const type = schema.nodes[name];
  if (!type) return null;
  return type.create(attrs ?? null, spansToText(schema, p.text, p.spans, STRUCTURAL_ROLES.has(p.role)));
}

/** The node type a non-heading entry becomes: inside a card / unit, or
 *  at doc level (`body` → a plain paragraph). */
const looseName = (role: PluginParagraphRole, inCard: boolean): string =>
  role === 'cite' ? 'cite_paragraph' : role === 'undertag' ? 'undertag' : inCard ? 'card_body' : 'paragraph';

/** Doc-level blocks for `paras`: a `tag` / `analytic` opens a card /
 *  unit that the following non-heading entries fill; other entries are
 *  doc-level blocks. Every heading gets a fresh id. */
function buildBlocks(schema: Schema, paras: CleanParagraph[]): PMNode[] | null {
  const blocks: PMNode[] = [];
  let container: { name: 'card' | 'analytic_unit'; children: PMNode[] } | null = null;
  const close = (): boolean => {
    if (!container) return true;
    const type = schema.nodes[container.name];
    if (!type) return false;
    blocks.push(type.create(null, container.children));
    container = null;
    return true;
  };
  for (const p of paras) {
    if (HEADING_ROLES.has(p.role)) {
      if (!close()) return null;
      const heading = paragraphNode(schema, p.role, p, { id: newHeadingId() });
      if (!heading) return null;
      if (p.role === 'tag' || p.role === 'analytic') {
        container = { name: p.role === 'tag' ? 'card' : 'analytic_unit', children: [heading] };
      } else {
        blocks.push(heading);
      }
    } else {
      const open = container as { children: PMNode[] } | null;
      const n = paragraphNode(schema, looseName(p.role, open != null), p);
      if (!n) return null;
      if (open) open.children.push(n);
      else blocks.push(n);
    }
  }
  return close() ? blocks : null;
}

/**
 * Build a `paragraphs` insert against `state` (selection = the target).
 *
 * - Leading `cite` / `body` / `undertag` entries (before any heading)
 *   land where `role: 'card'` text does: into the card at the cursor, or
 *   as doc-level blocks — a fresh sibling at the cursor, the cursor's
 *   trailing text joining the last one.
 * - From the first heading on, the rest is one block fragment
 *   (`buildBlocks`) placed at the outline slot a drag would use (cards
 *   are never split).
 */
function buildParagraphsTransaction(state: EditorState, paras: CleanParagraph[]): Transaction | null {
  const { schema } = state;
  const firstHeading = paras.findIndex((p) => HEADING_ROLES.has(p.role));
  const lead = firstHeading < 0 ? paras : paras.slice(0, firstHeading);
  const rest = firstHeading < 0 ? [] : paras.slice(firstHeading);

  let tr = state.tr;
  if (lead.length > 0) {
    const inCard = inCardContainer(state);
    const nodes: PMNode[] = [];
    for (const p of lead) {
      const n = paragraphNode(schema, looseName(p.role, inCard), p);
      if (!n) return null;
      nodes.push(n);
    }
    tr = tr.replaceSelection(new Slice(Fragment.fromArray(nodes), 0, 1));
  }

  if (rest.length > 0) {
    const blocks = buildBlocks(schema, rest);
    if (!blocks) return null;
    const content = Fragment.fromArray(blocks);
    const at = insertAtCursorPos(tr.doc, tr.selection.head, content);
    tr = tr.insert(at, content);
    tr.setSelection(Selection.near(tr.doc.resolve(at + content.size), -1));
  }
  tr.setStoredMarks([]);
  return tr;
}

/** A whole new document from an untrusted `paragraphs` list (`doc.create`):
 *  the blocks `buildBlocks` makes, plus a trailing empty paragraph for
 *  the cursor (a blank doc when `raw` is undefined). Null when malformed. */
export function buildPluginDocNode(
  schema: Schema,
  raw: unknown,
): { doc: PMNode; ignoredStyles?: string[] } | null {
  const ignored = new Set<string>();
  let blocks: PMNode[] = [];
  if (raw !== undefined) {
    const paras = cleanParagraphs(raw, ignored, {
      chars: PLUGIN_CREATE_MAX_CHARS,
      paragraphs: PLUGIN_CREATE_MAX_PARAGRAPHS,
    });
    if (!paras) return null;
    const built = buildBlocks(schema, paras);
    if (!built) return null;
    blocks = built;
  }
  const docType = schema.nodes['doc'];
  const para = schema.nodes['paragraph'];
  if (!docType || !para) return null;
  let doc: PMNode;
  try {
    doc = docType.createChecked(null, [...blocks, para.create()]);
  } catch {
    return null;
  }
  return ignored.size > 0 ? { doc, ignoredStyles: [...ignored].sort() } : { doc };
}

/** Build the insert against `state`. Pure: no dispatch. */
export function buildPluginInsert(
  state: EditorState,
  req: PluginInsertRequest,
  pluginId: string,
): { tr: Transaction; ignoredStyles?: string[] } | { error: PluginEditError } {
  if (!req || typeof req !== 'object') return { error: 'bad-request' };
  const hasText = req.text !== undefined;
  const hasParagraphs = req.paragraphs !== undefined;
  if (hasText === hasParagraphs) return { error: 'bad-request' };
  const ignored = new Set<string>();
  let paras: CleanParagraph[] | null = null;
  if (hasParagraphs) {
    paras = cleanParagraphs(req.paragraphs, ignored);
    if (!paras) return { error: 'bad-request' };
  } else if (typeof req.text !== 'string' || req.text.length > PLUGIN_INSERT_MAX_CHARS) {
    return { error: 'bad-request' };
  }
  const role = req.role ?? 'card';
  if (!paras && !ROLES.has(role)) return { error: 'bad-request' };
  const at = req.at ?? 'cursor';

  let target: Selection;
  if (at === 'cursor') {
    // `insert` only ever ADDS: a selection collapses to its end instead
    // of being overwritten. (The shared paste primitive replaces it,
    // which would be a delete/rewrite with only `doc.edit`, getting past
    // `doc.delete` and the evidence rule.)
    target = state.selection.empty ? state.selection : Selection.near(state.selection.$to, 1);
  } else if (at === 'paragraphEnd') {
    // After the paragraph instead of inside it: new paragraphs never
    // split it, inline text appends to it. Outside a textblock (a node
    // or gap selection) this is the cursor's target.
    const $to = state.selection.$to;
    target = $to.parent.isTextblock
      ? TextSelection.create(state.doc, $to.end())
      : state.selection.empty
        ? state.selection
        : Selection.near($to, 1);
  } else if (at === 'end') {
    target = Selection.atEnd(state.doc);
  } else if (at && typeof at === 'object' && typeof at.after === 'string') {
    const entry = collectHeadings(state.doc, { skipCite: true }).find(
      (e) => e.id === at.after && e.zonePos == null,
    );
    if (!entry) return { error: 'not-found' };
    const range = computeHeadingRange(state.doc, entry);
    if (!range) return { error: 'not-found' };
    target = Selection.near(state.doc.resolve(range.to), -1);
  } else {
    return { error: 'bad-request' };
  }
  if (inMirroredContent(state.doc, target.from)) return { error: 'mirrored' };

  // Build at the target selection, then replay onto ONE transaction from
  // the live state (a selection change doesn't alter the doc, so the
  // builder's steps apply unchanged).
  const base = target.eq(state.selection) ? state : state.apply(state.tr.setSelection(target));

  // Words added to an existing card's evidence go in brackets: inline
  // text when its paragraph is a card body; new body paragraphs (text
  // mode, or `paragraphs` before the first heading) anywhere in a card.
  const $t = base.selection.$from;
  let inCard = false;
  for (let d = $t.depth; d > 0; d--) if ($t.node(d).type.name === 'card') inCard = true;
  const inBody = $t.parent.type.name === 'card_body' && $t.depth >= 2 && $t.node($t.depth - 1).type.name === 'card';
  let text = paras ? '' : stripInvisible(req.text as string).text;
  if (paras) {
    if (inCard) {
      const firstHeading = paras.findIndex((p) => HEADING_ROLES.has(p.role));
      for (let i = 0; i < (firstHeading < 0 ? paras.length : firstHeading); i++) {
        const p = paras[i]!;
        if (p.role !== 'body' || !p.text.trim()) continue;
        const wrapped = bracketForEvidence(p.text);
        if (wrapped === null) return { error: 'body-text' };
        paras[i] = { ...p, text: wrapped, spans: p.spans.map((s) => ({ ...s, from: s.from + 1, to: s.to + 1 })) };
      }
    }
  } else if (!HEADING_ROLES.has(role) && (req.newParagraph === false ? inBody : inCard)) {
    const wrapped = bracketForEvidence(text);
    if (wrapped === null) return { error: 'body-text' };
    text = wrapped;
  }

  const built = paras
    ? buildParagraphsTransaction(base, paras)
    : (buildExternalInsertTransaction(base, {
        text,
        role,
        newParagraph: req.newParagraph !== false,
      })?.tr ?? null);
  if (!built) return { error: 'bad-request' };
  let tr = state.tr;
  if (base !== state) tr.setSelection(target);
  for (const step of built.steps) tr.step(step);
  tr.setSelection(Selection.fromJSON(tr.doc, built.selection.toJSON()));
  if (coordinatorBlocks(state, tr)) return { error: 'locked' };

  tr = closeHistory(tr);
  tr.setMeta('addToHistory', true);
  tr.setMeta(REPEAT_IGNORE_META, true); // Mod-Y must not repeat a plugin's edit
  tr.setMeta(PLUGIN_EDIT_META, pluginId);
  if (at === 'cursor' || at === 'paragraphEnd') tr.scrollIntoView();
  return ignored.size > 0 ? { tr, ignoredStyles: [...ignored].sort() } : { tr };
}

const viewDestroyed = (view: EditorView): boolean =>
  (view as unknown as { docView: unknown }).docView == null;

/** Dispatch a plugin insert into `view` (doc `uid`). Deferred one tick:
 *  a cross-view dispatch from inside a keydown handler (plugin commands
 *  run from keymaps) breaks the next Ctrl-Z — same reason as
 *  speech-doc-send. The state is read AFTER the deferral, so the edit is
 *  built against what the user sees at that moment. */
export function runPluginInsert(
  view: EditorView,
  uid: string,
  req: PluginInsertRequest,
  pluginId: string,
): Promise<PluginEditResult> {
  return new Promise((resolve) => {
    setTimeout(() => {
      if (viewDestroyed(view)) return resolve({ ok: false, error: 'no-doc' });
      if (!view.editable) return resolve({ ok: false, error: 'read-only' });
      if (collabCopresenceFor(uid)?.role === 'spectator') return resolve({ ok: false, error: 'spectator' });
      const built = buildPluginInsert(view.state, req, pluginId);
      if ('error' in built) return resolve({ ok: false, error: built.error });
      // A co-edited doc's undo is Loro's, which merges commits within a
      // second — isolate so this edit is its own step there too.
      collabPluginSourceFor(uid)?.isolateNextStep?.();
      view.dispatch(built.tr);
      resolve(built.ignoredStyles ? { ok: true, ignoredStyles: built.ignoredStyles } : { ok: true });
    }, 0);
  });
}
