/**
 * `PluginTextSpan` ↔ ProseMirror marks, both directions in one place so
 * what `doc.read({ formatting })` reports and what
 * `doc.insert({ paragraphs })` accepts can't drift apart:
 *   - `textSpans` (read): a textblock's direct formatting as spans;
 *   - `spansToText` (insert): a paragraph's text + spans as marked text
 *     nodes.
 */
import type { Mark, Node as PMNode, Schema } from 'prosemirror-model';
import { HIGHLIGHT_BAND } from '../../schema/marks.js';
import type { PluginTextSpan, PluginTextStyle } from './doc-read.js';

/** The styles (with colors) one text run carries. */
function runStyles(node: PMNode): { style: PluginTextStyle; color?: string }[] {
  const out: { style: PluginTextStyle; color?: string }[] = [];
  for (const m of node.marks) {
    switch (m.type.name) {
      case 'highlight': {
        const color = String(m.attrs['color'] ?? 'yellow');
        if (color !== 'none') out.push({ style: 'highlight', color });
        break;
      }
      case 'shading': {
        const hex = String(m.attrs['color'] ?? 'D2D2D2').replace(/^#/, '').toLowerCase();
        out.push({ style: 'shading', color: `#${/^[0-9a-f]{6}$/.test(hex) ? hex : 'd2d2d2'}` });
        break;
      }
      case 'underline_mark':
      case 'underline_direct':
        if (!out.some((s) => s.style === 'underline')) out.push({ style: 'underline' });
        break;
      case 'emphasis_mark':
        out.push({ style: 'emphasis' });
        break;
      case 'cite_mark':
        out.push({ style: 'cite' });
        break;
      case 'bold':
        out.push({ style: 'bold' });
        break;
      case 'italic':
        out.push({ style: 'italic' });
        break;
    }
  }
  return out;
}

/** Formatting spans of one textblock, with offsets into its
 *  `textContent` (text-node characters only, as in `readRanges`). */
export function textSpans(block: PMNode): PluginTextSpan[] {
  const out: PluginTextSpan[] = [];
  /** Open span per style+color key, extendable while runs stay adjacent. */
  const open = new Map<string, PluginTextSpan>();
  let offset = 0;
  block.descendants((node) => {
    if (!node.isText) return true;
    const len = node.text?.length ?? 0;
    if (len === 0) return false;
    for (const s of runStyles(node)) {
      const key = s.color ? `${s.style}|${s.color}` : s.style;
      const prev = open.get(key);
      if (prev && prev.to === offset) {
        prev.to = offset + len;
      } else {
        const span: PluginTextSpan =
          s.color ? { from: offset, to: offset + len, style: s.style, color: s.color }
                  : { from: offset, to: offset + len, style: s.style };
        out.push(span);
        open.set(key, span);
      }
    }
    offset += len;
    return false;
  });
  // Pushed in order of first appearance, so already sorted by `from`;
  // stable-sort anyway to keep the documented order independent of that.
  return out.sort((a, b) => a.from - b.from);
}

/** Every style `spansToText` knows. A newer plugin may send more; those
 *  are skipped and reported, never applied. */
const KNOWN_STYLES = new Set<string>(['highlight', 'shading', 'underline', 'emphasis', 'cite', 'bold', 'italic']);
const SHADING_RE = /^#[0-9a-fA-F]{6}$/;

/** A span after validation: a known style with its color normalized. */
interface CleanSpan {
  from: number;
  to: number;
  style: PluginTextStyle;
  color?: string;
}

/** Validate one paragraph's untrusted span list against `textLength`.
 *  Returns `null` for a malformed list (not an array, a span that isn't
 *  an object, offsets that aren't integers in `0 ≤ from < to ≤ length`,
 *  a `shading` color that isn't `#rrggbb`). Unknown styles are dropped
 *  and their names added to `ignored`; an unknown highlight color becomes
 *  yellow, as on read. */
export function cleanSpans(raw: unknown, textLength: number, ignored: Set<string>): CleanSpan[] | null {
  if (raw === undefined) return [];
  if (!Array.isArray(raw)) return null;
  const out: CleanSpan[] = [];
  for (const s of raw as unknown[]) {
    if (!s || typeof s !== 'object') return null;
    const { from, to, style, color } = s as Record<string, unknown>;
    if (!Number.isInteger(from) || !Number.isInteger(to)) return null;
    const f = from as number;
    const t = to as number;
    if (f < 0 || t > textLength || f >= t) return null;
    if (typeof style !== 'string') return null;
    if (!KNOWN_STYLES.has(style)) {
      ignored.add(style.slice(0, 40));
      continue;
    }
    if (style === 'highlight') {
      const c = typeof color === 'string' && Object.hasOwn(HIGHLIGHT_BAND, color) && color !== 'none' ? color : 'yellow';
      out.push({ from: f, to: t, style, color: c });
    } else if (style === 'shading') {
      if (typeof color !== 'string' || !SHADING_RE.test(color)) return null;
      out.push({ from: f, to: t, style, color: color.toLowerCase() });
    } else {
      out.push({ from: f, to: t, style: style as PluginTextStyle });
    }
  }
  return out;
}

/** The marks for one run covered by `styles`. `structural` textblocks
 *  (headings, undertags) take `underline_direct`, body-like ones
 *  `underline_mark` — the named-style normalizer's invariant. Cite,
 *  emphasis and named underline exclude each other: emphasis beats cite,
 *  and either drops a named underline (the normalizer's precedence).
 *  Highlight and shading colors: the last span listed wins. */
function runMarks(schema: Schema, styles: CleanSpan[], structural: boolean): readonly Mark[] {
  const has = (st: PluginTextStyle) => styles.some((s) => s.style === st);
  const colorOf = (st: PluginTextStyle) => styles.filter((s) => s.style === st).pop()?.color;
  const m = schema.marks;
  const marks: Mark[] = [];
  const add = (name: string, attrs?: Record<string, unknown>) => {
    const type = m[name];
    if (type) marks.push(type.create(attrs));
  };
  if (has('bold')) add('bold');
  if (has('italic')) add('italic');
  if (has('emphasis')) add('emphasis_mark');
  else if (has('cite')) add('cite_mark');
  if (has('underline')) {
    if (structural) add('underline_direct');
    else if (!has('emphasis') && !has('cite')) add('underline_mark');
  }
  const hl = colorOf('highlight');
  if (hl) add('highlight', { color: hl });
  const sh = colorOf('shading');
  if (sh) add('shading', { color: sh.slice(1).toUpperCase() });
  return marks.reduce<readonly Mark[]>((set, mark) => mark.addToSet(set), []);
}

/** `text` with `spans` applied, as text nodes (empty for empty text). */
export function spansToText(schema: Schema, text: string, spans: CleanSpan[], structural: boolean): PMNode[] {
  if (!text) return [];
  const cuts = new Set<number>([0, text.length]);
  for (const s of spans) {
    cuts.add(s.from);
    cuts.add(s.to);
  }
  const points = [...cuts].sort((a, b) => a - b);
  const nodes: PMNode[] = [];
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i]!;
    const b = points[i + 1]!;
    const covering = spans.filter((s) => s.from <= a && s.to >= b);
    nodes.push(schema.text(text.slice(a, b), runMarks(schema, covering, structural)));
  }
  return nodes;
}
