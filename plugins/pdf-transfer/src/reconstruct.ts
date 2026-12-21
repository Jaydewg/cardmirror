/**
 * PDF page geometry → paras: what a reader sees on the page, rebuilt
 * into CardMirror's structure.
 *
 *   1. Style each glyph from the shapes around it: a filled box behind it
 *      is a highlight (a Word color when close to one, else shading); a
 *      thin rule just under the baseline is an underline.
 *   2. Group glyphs into lines (shared baseline), lines into paragraphs
 *      (extra vertical space, a short previous line, or a change between
 *      heading-like and text-like lines).
 *   3. Give each paragraph a role from its size and boldness, on a size
 *      ladder read from the document itself (`readLadder`), because
 *      exports print at the user's own display sizes: the commonest
 *      size is body text, the commonest bold size above it is a
 *      tag/analytic, and the bigger sizes are pockets, hats and blocks.
 *      Verbatim's sizes (11 body, 13 tag, 16 block, 22 hat, 26 pocket,
 *      also CardMirror's defaults) are one case of this.
 */
import { WORD_HIGHLIGHT_COLORS } from './highlight-colors.js';
import type { Glyph, PageGeometry, Shape } from './geometry.js';
import { normalizeRuns, type Para, type ParaRole, type Run } from './model.js';

interface Char {
  ch: string;
  x0: number;
  x1: number;
  y: number;
  size: number;
  bold: boolean;
  italic: boolean;
  underline: boolean;
  /** Inside a drawn box about one line tall (how CardMirror prints emphasis). */
  boxed: boolean;
  highlight?: string;
  shading?: string;
}

export interface Line {
  chars: Char[];
  y: number;
  x0: number;
  x1: number;
  size: number;
  page: number;
  /** The text-area edges of its page. */
  pageLeft: number;
  pageRight: number;
}

/** The document's size ladder, in points. */
export interface Ladder {
  body: number;
  tag: number;
  /** At or above: a pocket, hat or block (`level`). */
  bigCut: number;
  /** At or above, all bold: a tag or analytic. */
  tagCut: number;
  /** Leading bold characters at or above: a cite. */
  citeCut: number;
  /** At or above (and under `tagCut`): an undertag. */
  undertagCut: number;
  /** The big-heading sizes found, each with its role. */
  levels: { size: number; role: 'pocket' | 'hat' | 'block' }[];
}

/** Verbatim's pocket / hat / block sizes over its tag size (26, 22, 16 over 13). */
const LEVEL_RATIOS = [
  { role: 'pocket', ratio: 26 / 13 },
  { role: 'hat', ratio: 22 / 13 },
  { role: 'block', ratio: 16 / 13 },
] as const;

const WS = /\s/;

function hexRgb(hex: string): [number, number, number] | null {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  return m ? [parseInt(m[1]!, 16), parseInt(m[2]!, 16), parseInt(m[3]!, 16)] : null;
}

const PALETTE = WORD_HIGHLIGHT_COLORS.map((c) => ({ name: c.name, rgb: hexRgb(c.rgb)! }));

/** A fill color as a Word highlight name, or as shading when no Word color is close. */
export function classifyFill(hex: string): { highlight: string } | { shading: string } | null {
  const rgb = hexRgb(hex);
  if (!rgb) return null;
  if (rgb.every((v) => v >= 0xf0)) return null; // white-ish: paper, not a highlight
  let best: { name: string; d: number } | null = null;
  for (const p of PALETTE) {
    const d = Math.hypot(rgb[0] - p.rgb[0], rgb[1] - p.rgb[1], rgb[2] - p.rgb[2]);
    if (!best || d < best.d) best = { name: p.name, d };
  }
  // Printed colors arrive exact; keep the match tight so CardMirror's
  // default grey shading (#d2d2d2) isn't taken for Word's light grey.
  if (best && best.d <= 12) return { highlight: best.name };
  return { shading: `#${hex.replace(/^#/, '').toLowerCase()}` };
}

const BAND = 4;

/** Shapes indexed by 4pt horizontal bands, for quick lookup near a point. */
function bandIndex(shapes: Shape[]): Map<number, Shape[]> {
  const idx = new Map<number, Shape[]>();
  for (const s of shapes) {
    const lo = Math.floor(s.y0 / BAND);
    const hi = Math.floor(s.y1 / BAND);
    if (hi - lo > 60) continue; // taller than a few lines: a background or a box
    for (let b = lo; b <= hi; b++) {
      let list = idx.get(b);
      if (!list) idx.set(b, (list = []));
      list.push(s);
    }
  }
  return idx;
}

function styleGlyphs(page: PageGeometry): Char[] {
  const area = page.width * page.height;
  const shapes = page.shapes.filter((s) => (s.x1 - s.x0) * (s.y1 - s.y0) < area * 0.5);
  const idx = bandIndex(shapes);
  const order = new Map(shapes.map((s, i) => [s, i]));
  const near = (y: number): Shape[] => idx.get(Math.floor(y / BAND)) ?? [];
  return page.glyphs.map((g: Glyph): Char => {
    const cx = (g.x0 + g.x1) / 2;
    const c: Char = { ...g, underline: false, boxed: false };
    // Highlight: the LAST-drawn fill that covers the glyph's middle.
    const midY = g.y + 0.3 * g.size;
    let hl: Shape | null = null;
    for (const s of near(midY)) {
      if (s.kind !== 'fill') continue;
      const h = s.y1 - s.y0;
      if (h < 0.5 * g.size || h > 3 * g.size) continue;
      if (cx < s.x0 || cx > s.x1 || midY < s.y0 || midY > s.y1) continue;
      if (!hl || order.get(s)! > order.get(hl)!) hl = s;
    }
    if (hl) {
      const f = classifyFill(hl.color);
      if (f && 'highlight' in f) c.highlight = f.highlight;
      else if (f) c.shading = f.shading;
    }
    // Underline: a thin rule centered just below the baseline.
    const maxThick = Math.max(2, 0.18 * g.size);
    for (const y of [g.y - 0.3 * g.size, g.y - 0.1 * g.size, g.y]) {
      for (const s of near(y)) {
        const h = s.y1 - s.y0;
        if (h > maxThick || s.x1 - s.x0 < 0.5) continue;
        const cy = (s.y0 + s.y1) / 2;
        if (cy < g.y - 0.4 * g.size || cy > g.y + 0.05 * g.size) continue;
        if (cx >= s.x0 && cx <= s.x1) {
          c.underline = true;
          break;
        }
      }
      if (c.underline) break;
    }
    // Box: a stroked rectangle about one line tall around the glyph.
    for (const s of near(midY)) {
      if (s.kind !== 'stroke') continue;
      const h = s.y1 - s.y0;
      if (h < 0.9 * g.size || h > 2 * g.size) continue;
      if (cx >= s.x0 && cx <= s.x1 && s.y0 <= g.y && s.y1 >= g.y + 0.6 * g.size) {
        c.boxed = true;
        break;
      }
    }
    return c;
  });
}

/** Styles both neighbors share: what a synthetic space should carry. */
function commonStyle(a: Char | undefined, b: Char | undefined, at: { x: number; y: number; size: number }): Char {
  const both = <K extends keyof Char>(k: K): Char[K] | undefined => (a && b && a[k] === b[k] ? a[k] : undefined);
  return {
    ch: ' ',
    x0: at.x,
    x1: at.x,
    y: at.y,
    size: at.size,
    bold: both('bold') === true,
    italic: both('italic') === true,
    underline: both('underline') === true,
    boxed: both('boxed') === true,
    highlight: both('highlight'),
    shading: both('shading'),
  };
}

function dominantSize(chars: Char[]): number {
  const counts = new Map<number, number>();
  for (const c of chars) {
    if (WS.test(c.ch)) continue;
    const k = Math.round(c.size * 2) / 2;
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  let best = 0;
  let n = -1;
  for (const [k, v] of counts) if (v > n || (v === n && k > best)) [best, n] = [k, v];
  return best;
}

function buildLines(chars: Char[], page: number): Line[] {
  const sorted = [...chars].sort((a, b) => b.y - a.y || a.x0 - b.x0);
  const groups: Char[][] = [];
  let cur: Char[] = [];
  let curY = Number.NaN;
  let curSize = 0;
  for (const c of sorted) {
    if (cur.length && Math.abs(c.y - curY) <= 0.35 * Math.max(c.size, curSize)) {
      cur.push(c);
      curSize = Math.max(curSize, c.size);
      continue;
    }
    if (cur.length) groups.push(cur);
    cur = [c];
    curY = c.y;
    curSize = c.size;
  }
  if (cur.length) groups.push(cur);

  const lines: Line[] = [];
  for (const g of groups) {
    g.sort((a, b) => a.x0 - b.x0);
    const out: Char[] = [];
    for (const c of g) {
      const prev = out[out.length - 1];
      if (prev && !WS.test(prev.ch) && !WS.test(c.ch) && c.x0 - prev.x1 > 0.2 * Math.min(prev.size, c.size)) {
        out.push(commonStyle(prev, c, { x: prev.x1, y: prev.y, size: prev.size }));
      }
      out.push(c);
    }
    const text = out.filter((c) => !WS.test(c.ch));
    if (!text.length) continue;
    lines.push({
      chars: out,
      y: text[0]!.y,
      x0: text[0]!.x0,
      x1: text[text.length - 1]!.x1,
      size: dominantSize(out),
      page,
      pageLeft: 0,
      pageRight: 0,
    });
  }
  const left = Math.min(...lines.map((l) => l.x0));
  const right = Math.max(...lines.map((l) => l.x1));
  for (const l of lines) {
    l.pageLeft = left;
    l.pageRight = right;
  }
  return lines;
}

const allBold = (chars: Char[]): boolean => chars.every((c) => WS.test(c.ch) || c.bold);

/** The most frequent value (ties: the smallest), or null. */
function mode(values: number[]): number | null {
  const counts = new Map<number, number>();
  for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1);
  let best: number | null = null;
  let n = 0;
  for (const [v, c] of counts) if (c > n || (c === n && best !== null && v < best)) [best, n] = [v, c];
  return best;
}

/** Group sizes within 0.75pt of each other; each group is named by its
 *  commonest size. Largest first. */
function clusterSizes(sizes: number[]): number[] {
  const sorted = [...sizes].sort((a, b) => b - a);
  const groups: number[][] = [];
  for (const s of sorted) {
    const g = groups[groups.length - 1];
    if (g && g[g.length - 1]! - s <= 0.75) g.push(s);
    else groups.push([s]);
  }
  return groups.map((g) => mode(g)!);
}

/** Give each big size a level. Up to three sizes take the ordered set of
 *  levels whose Verbatim ratios to the tag size fit best (so a document
 *  with only blocks and tags doesn't read its blocks as pockets); more
 *  than three go by rank, extras becoming blocks. */
function assignLevels(big: number[], tag: number): Ladder['levels'] {
  if (big.length === 0) return [];
  if (big.length > 3) {
    return big.map((size, i) => ({ size, role: i === 0 ? 'pocket' : i === 1 ? 'hat' : 'block' }));
  }
  const cost = (size: number, ratio: number): number => Math.abs(Math.log(size / tag) - Math.log(ratio));
  let best: { total: number; roles: Ladder['levels'] } | null = null;
  const pick = (from: number, chosen: number[]): void => {
    if (chosen.length === big.length) {
      const total = chosen.reduce((sum, li, i) => sum + cost(big[i]!, LEVEL_RATIOS[li]!.ratio), 0);
      if (!best || total < best.total) {
        best = { total, roles: chosen.map((li, i) => ({ size: big[i]!, role: LEVEL_RATIOS[li]!.role })) };
      }
      return;
    }
    for (let li = from; li < LEVEL_RATIOS.length; li++) pick(li + 1, [...chosen, li]);
  };
  pick(0, []);
  return best!.roles;
}

/** Read the size ladder from every line of the document. */
export function readLadder(lines: Line[]): Ladder {
  // Body text is the commonest size of the plain (non-bold) text: in a
  // short document the bold headings can outnumber it.
  const all = lines.flatMap((l) => l.chars);
  const body = dominantSize(all.filter((c) => !c.bold)) || dominantSize(all) || 11;
  const boldSizes = lines.filter((l) => l.size >= body + 0.75 && allBold(l.chars)).map((l) => l.size);
  // The tag size: the commonest bold size above body, among sizes that
  // aren't far bigger than body (pockets and hats can be bold too).
  const tag = mode(boldSizes.filter((s) => s <= body * 1.5)) ?? Math.round(((body * 13) / 11) * 2) / 2;
  const bigCut = tag + 1;
  const levels = assignLevels(clusterSizes(lines.map((l) => l.size).filter((s) => s >= bigCut)), tag);
  const tagCut = tag - 0.6;
  return {
    body,
    tag,
    bigCut,
    tagCut,
    citeCut: Math.min(tagCut, body + 1),
    undertagCut: body + 0.6,
    levels,
  };
}

/** A big heading's role: the level of the nearest big size found. */
function levelOf(size: number, ladder: Ladder): 'pocket' | 'hat' | 'block' {
  let best: Ladder['levels'][number] | null = null;
  for (const l of ladder.levels) if (!best || Math.abs(l.size - size) < Math.abs(best.size - size)) best = l;
  return best?.role ?? 'block';
}

const headingLike = (l: Line, ladder: Ladder): boolean =>
  l.size >= ladder.bigCut || (l.size >= ladder.tagCut && allBold(l.chars));

function startsParagraph(prev: Line, cur: Line, ladder: Ladder): boolean {
  if (headingLike(prev, ladder) !== headingLike(cur, ladder)) return true;
  if (Math.abs(prev.size - cur.size) >= 2 && (prev.size >= ladder.bigCut || cur.size >= ladder.bigCut)) return true;
  const short = prev.x1 < prev.pageRight - Math.max(3 * prev.size, 0.12 * (prev.pageRight - prev.pageLeft));
  if (prev.page !== cur.page) return short;
  const pitch = Math.max(prev.size, cur.size) * 1.15;
  if (prev.y - cur.y > pitch * 1.25 + 1) return true;
  return short;
}

function joinLines(lines: Line[]): Char[] {
  const out: Char[] = [];
  for (const l of lines) {
    const prev = out[out.length - 1];
    const first = l.chars[0];
    if (prev && first && !WS.test(prev.ch) && !WS.test(first.ch)) {
      const before = out[out.length - 2];
      const hyphenated = prev.ch === '-' && before !== undefined && /\p{L}/u.test(before.ch) && /\p{L}/u.test(first.ch);
      if (!hyphenated) out.push(commonStyle(prev, first, { x: prev.x1, y: prev.y, size: prev.size }));
    }
    out.push(...l.chars);
  }
  // Trim edge whitespace.
  while (out.length && WS.test(out[0]!.ch)) out.shift();
  while (out.length && WS.test(out[out.length - 1]!.ch)) out.pop();
  return out;
}

type Candidate = 'pocket' | 'hat' | 'block' | 'heading' | 'cite' | 'undertag' | 'text';

interface Block {
  chars: Char[];
  size: number;
  cand: Candidate;
  /** How many leading characters are the 13pt bold cite. */
  citeLen: number;
}

function leadingCiteLength(chars: Char[], ladder: Ladder): number {
  let n = 0;
  let solid = 0;
  for (const c of chars) {
    if (WS.test(c.ch)) {
      n++;
      continue;
    }
    if (!c.bold || c.size < ladder.citeCut) break;
    n++;
    solid++;
  }
  // Don't swallow the space after the cite.
  while (n > 0 && WS.test(chars[n - 1]!.ch)) n--;
  return solid >= 2 ? n : 0;
}

function candidate(chars: Char[], ladder: Ladder): Block {
  const size = dominantSize(chars);
  let cand: Candidate = 'text';
  let citeLen = 0;
  if (size >= ladder.bigCut) cand = levelOf(size, ladder);
  else if (size >= ladder.tagCut && allBold(chars)) cand = 'heading';
  else if ((citeLen = leadingCiteLength(chars, ladder)) > 0) cand = 'cite';
  else if (size >= ladder.undertagCut && size < ladder.tagCut) cand = 'undertag';
  return { chars, size, cand, citeLen };
}

function bodySizeOf(blocks: Block[]): number {
  const text = blocks.filter((b) => b.cand === 'text').flatMap((b) => b.chars);
  return dominantSize(text) || 11;
}

const sizeOrUndefined = (size: number, base: number): number | undefined =>
  Math.abs(size - base) >= 0.75 ? Math.round(size * 2) / 2 : undefined;

function runsFor(role: ParaRole, b: Block, bodySize: number): Run[] {
  const heading = role === 'pocket' || role === 'hat' || role === 'block' || role === 'tag' || role === 'analytic';
  const runs = b.chars.map((c, i): Run => {
    const r: Run = { text: c.ch };
    if (c.highlight) r.highlight = c.highlight;
    else if (c.shading) r.shading = c.shading;
    if (c.italic) r.italic = true;
    if (heading) {
      if (c.underline) r.underline = true;
      return r;
    }
    if (role === 'cite' && i < b.citeLen) {
      r.cite = true;
      return r;
    }
    // Emphasis prints underlined and bold (Verbatim) or underlined in a box (CardMirror).
    if (c.underline && (c.bold || c.boxed) && role !== 'undertag') r.emphasis = true;
    else {
      if (c.underline) r.underline = true;
      if (c.bold) r.bold = true;
    }
    if (role !== 'undertag') {
      const s = sizeOrUndefined(c.size, bodySize);
      if (s !== undefined && !WS.test(c.ch)) r.sizePt = s;
    }
    return r;
  });
  return normalizeRuns(runs);
}

const lineText = (l: Line): string => l.chars.map((c) => c.ch).join('').trim();
const PAGE_NUMBER = /^(page\s*)?\d{1,4}(\s*(\/|of)\s*\d{1,4})?$/i;

/** Drop running headers and footers: the top or bottom line of a page,
 *  set apart from the text by a gap, that is a page number or whose text
 *  (digits aside) recurs at that edge on at least half the pages (two or
 *  more). Never part of the document, and in the way of paragraphs that
 *  continue across a page break. Exported for tests. */
export function dropPageFurniture(pages: Line[][]): Line[][] {
  const key = (l: Line): string => lineText(l).replace(/\d+/g, '#').replace(/\s+/g, ' ');
  const apart = (edge: Line, next: Line | undefined): boolean =>
    !next || Math.abs(edge.y - next.y) > 1.8 * Math.max(edge.size, next.size) * 1.15;
  const edgeOf = (ls: Line[], top: boolean): Line | null => {
    if (ls.length < 2) return null;
    const edge = top ? ls[0]! : ls[ls.length - 1]!;
    return apart(edge, top ? ls[1] : ls[ls.length - 2]) ? edge : null;
  };
  const drop = new Set<Line>();
  for (const top of [true, false]) {
    const edges = pages.map((ls) => edgeOf(ls, top));
    const counts = new Map<string, number>();
    for (const e of edges) if (e) counts.set(key(e), (counts.get(key(e)) ?? 0) + 1);
    for (const e of edges) {
      if (!e) continue;
      const n = counts.get(key(e)) ?? 0;
      if (PAGE_NUMBER.test(lineText(e)) || (n >= 2 && n * 2 >= pages.length)) drop.add(e);
    }
  }
  return pages.map((ls) => ls.filter((l) => !drop.has(l)));
}

export function reconstruct(pages: PageGeometry[]): Para[] {
  const lines = dropPageFurniture(pages.map((p, i) => buildLines(styleGlyphs(p), i))).flat();
  const ladder = readLadder(lines);
  const groups: Line[][] = [];
  for (const l of lines) {
    const last = groups[groups.length - 1];
    if (last && !startsParagraph(last[last.length - 1]!, l, ladder)) last.push(l);
    else groups.push([l]);
  }
  const blocks = groups.map((g) => candidate(joinLines(g), ladder)).filter((b) => b.chars.length > 0);
  const bodySize = bodySizeOf(blocks);

  const paras: Para[] = [];
  let inCard = false;
  let prevRole: ParaRole | null = null;
  blocks.forEach((b, i) => {
    let role: ParaRole;
    switch (b.cand) {
      case 'pocket':
      case 'hat':
      case 'block':
        role = b.cand;
        inCard = false;
        break;
      case 'heading': {
        const next = blocks[i + 1]?.cand;
        role = next === 'cite' || next === 'text' || next === 'undertag' ? 'tag' : 'analytic';
        inCard = true;
        break;
      }
      case 'cite':
        role = inCard ? 'cite' : 'paragraph';
        break;
      case 'undertag':
        role = prevRole === 'tag' || prevRole === 'undertag' ? 'undertag' : inCard ? 'body' : 'paragraph';
        break;
      default:
        role = inCard ? 'body' : 'paragraph';
    }
    paras.push({ role, runs: runsFor(role, b, bodySize) });
    prevRole = role;
  });
  return paras;
}
