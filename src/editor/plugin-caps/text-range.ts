/**
 * Plugin text addresses: how plugins name a stretch of existing text
 * without ever seeing document positions.
 *
 * An address is the vocabulary `doc.read` already hands out: a heading
 * id, which part of the card / analytic unit that heading starts, which
 * paragraph of that part (the index into `PluginCard.citeParagraphs` /
 * `body` / `undertags`), and optionally an exact substring. `doc.annotate`
 * (marks), `doc.modify` (`replace`), `doc.delete` (`remove`) and
 * `doc.selection` (the reverse direction) all share it. Mirrored content
 * (live views, linked copies) is never addressable — `doc.read` doesn't
 * report it either.
 */
import type { Node as PMNode } from 'prosemirror-model';

export type PluginTextPart = 'heading' | 'cite' | 'body' | 'undertag';
export const TEXT_PARTS: readonly PluginTextPart[] = ['heading', 'cite', 'body', 'undertag'];

/** A stretch of existing text. `doc.modify` / `doc.delete` require
 *  `match` (the exact text there now); `doc.annotate` defaults to the
 *  whole paragraph without it. */
export interface PluginTextRange {
  /** `PluginCard.headingId`, an outline item's id, or a menu target's. */
  headingId: string;
  /** `heading` = the heading itself; the others are paragraphs of the
   *  card / analytic unit that heading starts. */
  part: PluginTextPart;
  /** Which paragraph of that part (default 0); ignored for `heading`. */
  index?: number;
  /** Exact text of (part of) that paragraph. */
  match?: string;
  /** Which occurrence of `match` in the paragraph (default 0). */
  occurrence?: number;
}

/** A point in a document, in the same vocabulary. `headingId` (and
 *  `part`) are null where text isn't addressable: outside any card or
 *  heading, or inside a live view / linked copy. `offset` counts
 *  characters into that paragraph's text. */
export interface PluginTextPoint {
  headingId: string | null;
  part: PluginTextPart | null;
  index: number;
  offset: number;
}

export const PART_NODE: Record<Exclude<PluginTextPart, 'heading'>, string> = {
  cite: 'cite_paragraph',
  body: 'card_body',
  undertag: 'undertag',
};
const NODE_PART: Record<string, PluginTextPart> = {
  cite_paragraph: 'cite',
  card_body: 'body',
  undertag: 'undertag',
};
const MIRROR_NODES = new Set(['self_ref', 'transclusion_ref']);

/** Position of the textblock with heading id `id` outside mirrored
 *  content, or -1. */
export function findHeading(doc: PMNode, id: string): number {
  let found = -1;
  doc.descendants((node, pos) => {
    if (found >= 0) return false;
    if (MIRROR_NODES.has(node.type.name)) return false;
    if (node.isTextblock) {
      if (node.attrs['id'] === id) found = pos;
      return false;
    }
    return true;
  });
  return found;
}

/** The doc position of text offset `offset` inside the textblock at
 *  `blockPos` (offsets count text the way `textContent` does). */
export function textOffsetToPos(block: PMNode, blockPos: number, offset: number): number {
  let acc = 0;
  let out = blockPos + 1 + block.content.size;
  let done = false;
  block.forEach((child, childOffset) => {
    if (done) return;
    const len = child.isText ? child.text!.length : child.textContent.length;
    if (offset <= acc + len) {
      const start = blockPos + 1 + childOffset;
      out = child.isText ? start + (offset - acc) : start;
      done = true;
      return;
    }
    acc += len;
  });
  return out;
}

export interface ResolvedAnchor {
  headingId: string;
  part: PluginTextPart;
  index: number;
  /** null = the whole paragraph. */
  match: string | null;
  occurrence: number;
}

export type ResolveOutcome =
  | { ok: true; from: number; to: number; blockPos: number; block: PMNode }
  /** `missing`: no such heading / paragraph. `changed`: the paragraph is
   *  there but `match` isn't (the text changed since it was read). */
  | { ok: false; reason: 'missing' | 'changed' };

/** The textblock an anchor names (heading or nth paragraph of a part). */
function anchorBlock(
  doc: PMNode,
  headingPositions: Map<string, number>,
  a: ResolvedAnchor,
): { blockPos: number; block: PMNode } | null {
  let headPos = headingPositions.get(a.headingId);
  if (headPos === undefined) {
    headPos = findHeading(doc, a.headingId);
    headingPositions.set(a.headingId, headPos);
  }
  if (headPos < 0) return null;
  let blockPos = headPos;
  if (a.part !== 'heading') {
    const $head = doc.resolve(headPos);
    const unit = $head.parent;
    if (unit.type.name !== 'card' && unit.type.name !== 'analytic_unit') return null;
    const want = PART_NODE[a.part];
    let seen = 0;
    blockPos = -1;
    unit.forEach((child, offset, i) => {
      if (blockPos >= 0 || i === 0 || child.type.name !== want) return;
      if (seen++ === a.index) blockPos = $head.start() + offset;
    });
    if (blockPos < 0) return null;
  }
  const block = doc.nodeAt(blockPos);
  if (!block || !block.isTextblock) return null;
  return { blockPos, block };
}

/** Resolve an anchor to a doc range. A null `match` covers the whole
 *  paragraph (and fails on a blank one). */
export function resolveAnchor(
  doc: PMNode,
  headingPositions: Map<string, number>,
  a: ResolvedAnchor,
): ResolveOutcome {
  const hit = anchorBlock(doc, headingPositions, a);
  if (!hit) return { ok: false, reason: 'missing' };
  const { blockPos, block } = hit;
  const text = block.textContent;
  if (a.match === null) {
    if (!text.trim()) return { ok: false, reason: 'changed' };
    return { ok: true, from: blockPos + 1, to: blockPos + 1 + block.content.size, blockPos, block };
  }
  let at = -1;
  for (let n = 0, from = 0; n <= a.occurrence; n++) {
    at = text.indexOf(a.match, from);
    if (at < 0) return { ok: false, reason: 'changed' };
    from = at + 1;
  }
  const from = textOffsetToPos(block, blockPos, at);
  const to = textOffsetToPos(block, blockPos, at + a.match.length);
  return to > from ? { ok: true, from, to, blockPos, block } : { ok: false, reason: 'changed' };
}

/** Back-compat shape for annotations: a range or null. */
export function resolveRange(
  doc: PMNode,
  headingPositions: Map<string, number>,
  a: ResolvedAnchor,
): { from: number; to: number } | null {
  const r = resolveAnchor(doc, headingPositions, a);
  return r.ok ? { from: r.from, to: r.to } : null;
}

/** Whether `pos` sits inside a live view / linked copy. */
function inMirror(doc: PMNode, pos: number): boolean {
  const $pos = doc.resolve(pos);
  for (let d = $pos.depth; d > 0; d--) if (MIRROR_NODES.has($pos.node(d).type.name)) return true;
  return false;
}

/** The address of doc position `pos` (the reverse of `resolveAnchor`). */
export function pointAt(doc: PMNode, pos: number): PluginTextPoint {
  const $pos = doc.resolve(Math.max(0, Math.min(pos, doc.content.size)));
  const block = $pos.parent;
  const offset = block.isTextblock ? block.textBetween(0, $pos.parentOffset).length : 0;
  const none: PluginTextPoint = { headingId: null, part: null, index: 0, offset };
  if (!block.isTextblock || inMirror(doc, $pos.pos)) return none;
  const ownId = block.attrs['id'];
  if (typeof ownId === 'string' && ownId) return { headingId: ownId, part: 'heading', index: 0, offset };
  const part = NODE_PART[block.type.name];
  if (!part || $pos.depth < 2) return none;
  const unit = $pos.node($pos.depth - 1);
  if (unit.type.name !== 'card' && unit.type.name !== 'analytic_unit') return none;
  const head = unit.firstChild;
  const headId = head?.attrs['id'];
  if (typeof headId !== 'string' || !headId) return none;
  const mine = $pos.index($pos.depth - 1);
  let index = 0;
  for (let i = 1; i < mine; i++) if (unit.child(i).type.name === block.type.name) index++;
  return { headingId: headId, part, index, offset };
}
