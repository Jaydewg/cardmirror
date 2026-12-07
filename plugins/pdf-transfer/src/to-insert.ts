/**
 * Paras → `PluginInsertParagraph`s, the shape `doc.insert({ paragraphs })`
 * and `doc.create({ paragraphs })` take. CardMirror builds the cards
 * itself from these, so the plugin carries no CardMirror code.
 *
 * Point sizes (`Run.sizePt`) have no span style, so they are dropped:
 * CardMirror sizes each paragraph by its role.
 */
import type { PluginInsertParagraph, PluginTextSpan, PluginTextStyle } from '@cardmirror/plugin-api';
import type { Para, ParaRole, Run } from './model.js';

const ROLE: Record<ParaRole, PluginInsertParagraph['role']> = {
  pocket: 'pocket',
  hat: 'hat',
  block: 'block',
  tag: 'tag',
  analytic: 'analytic',
  cite: 'cite',
  undertag: 'undertag',
  body: 'body',
  // Outside a card: a plain paragraph where it lands.
  paragraph: 'body',
};

const FLAGS = ['underline', 'emphasis', 'cite', 'bold', 'italic'] as const;

/** The styles one run carries, as `style` + optional color keys. */
function stylesOf(r: Run): { style: PluginTextStyle; color?: string }[] {
  const out: { style: PluginTextStyle; color?: string }[] = [];
  if (r.highlight) out.push({ style: 'highlight', color: r.highlight });
  if (r.shading) out.push({ style: 'shading', color: r.shading });
  for (const f of FLAGS) if (r[f]) out.push({ style: f });
  return out;
}

/** One paragraph's text (single line) and its spans, merged per style. */
export function paraToInsert(p: Para): PluginInsertParagraph {
  let text = '';
  const open = new Map<string, PluginTextSpan>();
  const spans: PluginTextSpan[] = [];
  for (const r of p.runs) {
    // A paragraph is one line: breaks and tabs read as spaces.
    const t = r.text.replace(/[\r\n\t\u000b\f\u2028\u2029]+/g, ' ');
    if (!t) continue;
    const from = text.length;
    text += t;
    const here = new Set<string>();
    for (const s of stylesOf(r)) {
      const key = `${s.style}|${s.color ?? ''}`;
      here.add(key);
      const prev = open.get(key);
      if (prev && prev.to === from) prev.to = text.length;
      else {
        const span: PluginTextSpan = { from, to: text.length, style: s.style };
        if (s.color) span.color = s.color;
        open.set(key, span);
        spans.push(span);
      }
    }
    for (const key of [...open.keys()]) if (!here.has(key)) open.delete(key);
  }
  spans.sort((a, b) => a.from - b.from || a.to - b.to);
  const out: PluginInsertParagraph = { role: ROLE[p.role], text };
  if (spans.length) out.formatting = spans;
  return out;
}

/** Every paragraph with text in it. */
export function parasToInsert(paras: readonly Para[]): PluginInsertParagraph[] {
  return paras.map(paraToInsert).filter((p) => p.text.trim().length > 0);
}

/** Cut into calls of at most `maxParas` paragraphs and `maxChars`
 *  characters (one longer paragraph gets a call of its own). */
export function chunkParagraphs(
  paras: readonly PluginInsertParagraph[],
  maxParas: number,
  maxChars: number,
): PluginInsertParagraph[][] {
  const out: PluginInsertParagraph[][] = [];
  let cur: PluginInsertParagraph[] = [];
  let chars = 0;
  for (const p of paras) {
    if (cur.length && (cur.length >= maxParas || chars + p.text.length > maxChars)) {
      out.push(cur);
      cur = [];
      chars = 0;
    }
    cur.push(p);
    chars += p.text.length;
  }
  if (cur.length) out.push(cur);
  return out;
}
