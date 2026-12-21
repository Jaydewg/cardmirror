import { describe, expect, it } from 'vitest';
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import { readPdf } from '../src/pdf-read.js';
import { classifyFill, reconstruct } from '../src/reconstruct.js';
import { fontStyleFromName } from '../src/geometry.js';
import { makeHybrid, parseHybrid } from '../src/hybrid.js';
import { snapshotToParas } from '../src/snapshot.js';
import { paraText } from '../src/model.js';
import { SNAP } from './fixtures.js';

interface Seg {
  text: string;
  size?: number;
  bold?: boolean;
  highlight?: [number, number, number];
  underline?: boolean;
  /** A stroked box around the text, as CardMirror prints emphasis. */
  box?: boolean;
}

/** Draw lines of styled segments, top-down, like a printed debate doc. */
async function makePdf(
  lines: { segs: Seg[]; gapBefore?: number }[],
  pages = 1,
  edges: { header?: string; footer?: (page: number, pages: number) => string } = {},
): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const reg = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const perPage = Math.ceil(lines.length / pages);
  let page: PDFPage | null = null;
  let y = 0;
  lines.forEach((line, i) => {
    if (i % perPage === 0) {
      page = doc.addPage([612, 792]);
      y = 720;
    }
    const size = Math.max(...line.segs.map((s) => s.size ?? 11));
    y -= (line.gapBefore ?? 0) + size * 1.15;
    let x = 72;
    for (const s of line.segs) {
      const font: PDFFont = s.bold ? bold : reg;
      const sz = s.size ?? 11;
      const w = font.widthOfTextAtSize(s.text, sz);
      if (s.highlight) {
        page!.drawRectangle({ x, y: y - 0.25 * sz, width: w, height: sz * 1.15, color: rgb(...s.highlight) });
      }
      page!.drawText(s.text, { x, y, size: sz, font });
      if (s.underline) {
        page!.drawRectangle({ x, y: y - 0.15 * sz, width: w, height: 0.7, color: rgb(0, 0, 0) });
      }
      if (s.box) {
        page!.drawRectangle({ x: x - 1, y: y - 0.3 * sz, width: w + 2, height: sz * 1.25, borderColor: rgb(0.2, 0.2, 0.2), borderWidth: 0.75 });
      }
      x += w;
    }
  });
  const all = doc.getPages();
  all.forEach((pg, i) => {
    if (edges.header) pg.drawText(edges.header, { x: 280, y: 760, size: 9, font: reg });
    if (edges.footer) pg.drawText(edges.footer(i + 1, all.length), { x: 300, y: 30, size: 9, font: reg });
  });
  return doc.save();
}

const YELLOW: [number, number, number] = [1, 1, 0];
const CYAN: [number, number, number] = [0, 1, 1];

describe('classifyFill', () => {
  it('maps fills to Word highlights, shading or nothing', () => {
    expect(classifyFill('#ffff00')).toEqual({ highlight: 'yellow' });
    expect(classifyFill('#00fff8')).toEqual({ highlight: 'cyan' });
    expect(classifyFill('#d2d2d2')).toEqual({ shading: '#d2d2d2' });
    expect(classifyFill('#ffffff')).toBeNull();
  });
});

describe('fontStyleFromName', () => {
  it('reads bold and italic from subset names', () => {
    expect(fontStyleFromName('ABCDEF+Calibri-BoldItalic')).toEqual({ bold: true, italic: true });
    expect(fontStyleFromName('Carlito')).toEqual({ bold: false, italic: false });
    expect(fontStyleFromName('Arial,Bold')).toEqual({ bold: true, italic: false });
  });
});

describe('reconstruct', () => {
  it('rebuilds headings, cards, highlight and underline from a page', async () => {
    const pdf = await makePdf([
      { segs: [{ text: '1AC', size: 26, bold: true }] },
      { segs: [{ text: 'Warming is real', size: 13, bold: true }], gapBefore: 10 },
      { segs: [{ text: 'Smith 24', size: 13, bold: true }, { text: ' (Professor of Climate)' }], gapBefore: 6 },
      {
        segs: [
          { text: 'The ' },
          { text: 'planet', highlight: YELLOW, underline: true },
          { text: ' is ' },
          { text: 'warming', highlight: CYAN, underline: true, bold: true },
          { text: ' fast.' },
        ],
        gapBefore: 6,
      },
      { segs: [{ text: 'Extend the card', size: 13, bold: true }], gapBefore: 10 },
      { segs: [{ text: 'Second analytic', size: 13, bold: true }], gapBefore: 10 },
    ]);
    const { pages, hybrid } = await readPdf(new Uint8Array(pdf));
    expect(hybrid).toBeNull();
    const paras = reconstruct(pages);
    expect(paras.map((p) => [p.role, paraText(p)])).toEqual([
      ['pocket', '1AC'],
      ['tag', 'Warming is real'],
      ['cite', 'Smith 24 (Professor of Climate)'],
      ['body', 'The planet is warming fast.'],
      ['analytic', 'Extend the card'],
      ['analytic', 'Second analytic'],
    ]);
    expect(paras[2]!.runs[0]).toEqual({ text: 'Smith 24', cite: true });
    const body = paras[3]!.runs;
    expect(body.find((r) => r.text === 'planet')).toEqual({ text: 'planet', highlight: 'yellow', underline: true });
    expect(body.find((r) => r.text === 'warming')).toEqual({ text: 'warming', highlight: 'cyan', emphasis: true });
    expect(body.filter((r) => r.highlight).map((r) => r.text)).toEqual(['planet', 'warming']);
  });

  it('joins wrapped lines into one paragraph, across a page break', async () => {
    const long = 'word '.repeat(19).trim(); // fills most of the line
    const pdf = await makePdf(
      [
        { segs: [{ text: 'Tag', size: 13, bold: true }] },
        { segs: [{ text: long + ' and' }], gapBefore: 6 },
        { segs: [{ text: long + ' more' }] }, // wrapped: no extra gap
        { segs: [{ text: 'end of it.' }] }, // page 2: still the same paragraph
        { segs: [{ text: 'A new paragraph.' }], gapBefore: 6 },
      ],
      2,
    );
    const paras = reconstruct((await readPdf(new Uint8Array(pdf))).pages);
    expect(paras.map((p) => p.role)).toEqual(['tag', 'body', 'body']);
    expect(paraText(paras[1]!)).toBe(`${long} and ${long} more end of it.`);
  });

  it('reads boxed, underlined text as emphasis', async () => {
    const pdf = await makePdf([
      { segs: [{ text: 'Tag', size: 13, bold: true }] },
      { segs: [{ text: 'It ' }, { text: 'causes', underline: true, box: true }, { text: ' ' }, { text: 'harm', underline: true }, { text: '.' }], gapBefore: 6 },
    ]);
    const body = reconstruct((await readPdf(new Uint8Array(pdf))).pages)[1]!.runs;
    expect(body.find((r) => r.text === 'causes')).toEqual({ text: 'causes', emphasis: true });
    expect(body.find((r) => r.text === 'harm')).toEqual({ text: 'harm', underline: true });
  });

  it('drops page numbers and running headers, and joins across them', async () => {
    const long = 'word '.repeat(19).trim();
    const pdf = await makePdf(
      [
        { segs: [{ text: 'Tag', size: 13, bold: true }] },
        { segs: [{ text: long + ' and' }], gapBefore: 6 },
        { segs: [{ text: 'end of it.' }] }, // page 2
      ],
      2,
      { header: 'Aff file', footer: (n, of) => `${n} / ${of}` },
    );
    const paras = reconstruct((await readPdf(new Uint8Array(pdf))).pages);
    expect(paras.map((p) => [p.role, paraText(p)])).toEqual([
      ['tag', 'Tag'],
      ['body', `${long} and end of it.`],
    ]);
  });

  it('keeps a lone page number that is part of the text', async () => {
    // One page, no gap: the "12" belongs to the text above it.
    const pdf = await makePdf([
      { segs: [{ text: 'Tag', size: 13, bold: true }] },
      { segs: [{ text: 'The count was' }], gapBefore: 6 },
      { segs: [{ text: '12' }], gapBefore: 6 },
    ]);
    const paras = reconstruct((await readPdf(new Uint8Array(pdf))).pages);
    expect(paras.map(paraText).join(' ')).toContain('12');
  });

  it('reads a Hybrid PDF attachment exactly', async () => {
    const plain = await makePdf([{ segs: [{ text: 'whatever is printed' }] }]);
    const hybrid = await makeHybrid(new Uint8Array(plain), '1AC', SNAP);
    const read = await readPdf(hybrid, { pages: false });
    expect(read.hybrid).not.toBeNull();
    const env = parseHybrid(read.hybrid!);
    expect(env.kind).toBe('ok');
    if (env.kind === 'ok') expect(snapshotToParas(env.doc)).toEqual(snapshotToParas(SNAP));
  });
});

describe('size ladder', () => {
  const roles = async (lines: { segs: Seg[]; gapBefore?: number }[]) =>
    reconstruct((await readPdf(new Uint8Array(await makePdf(lines)))).pages).map((p) => [p.role, paraText(p)]);

  it('reads a document printed at bigger, non-Verbatim sizes', async () => {
    // body 12, tag 15, block 19, hat 25, pocket 30 (a user's own display sizes)
    expect(
      await roles([
        { segs: [{ text: 'Neg', size: 30, bold: true }] },
        { segs: [{ text: 'Off case', size: 25, bold: true }], gapBefore: 10 },
        { segs: [{ text: 'Politics DA', size: 19, bold: true }], gapBefore: 10 },
        { segs: [{ text: 'PC is key', size: 15, bold: true }], gapBefore: 10 },
        { segs: [{ text: 'Jones 25', size: 15, bold: true }, { text: ' (reporter)', size: 12 }], gapBefore: 6 },
        { segs: [{ text: 'Capital is finite and the bill needs it.', size: 12 }], gapBefore: 6 },
        { segs: [{ text: 'More capital text here.', size: 12 }], gapBefore: 6 },
      ]),
    ).toEqual([
      ['pocket', 'Neg'],
      ['hat', 'Off case'],
      ['block', 'Politics DA'],
      ['tag', 'PC is key'],
      ['cite', 'Jones 25 (reporter)'],
      ['body', 'Capital is finite and the bill needs it.'],
      ['body', 'More capital text here.'],
    ]);
  });

  it('keeps blocks as blocks when a document has no pockets or hats', async () => {
    expect(
      await roles([
        { segs: [{ text: 'Advantage', size: 16, bold: true }] },
        { segs: [{ text: 'Warming bad', size: 13, bold: true }], gapBefore: 10 },
        { segs: [{ text: 'Text of the card.', size: 11 }], gapBefore: 6 },
        { segs: [{ text: 'Second block', size: 16, bold: true }], gapBefore: 10 },
        { segs: [{ text: 'Another tag', size: 13, bold: true }], gapBefore: 10 },
        { segs: [{ text: 'More card text.', size: 11 }], gapBefore: 6 },
      ]),
    ).toEqual([
      ['block', 'Advantage'],
      ['tag', 'Warming bad'],
      ['body', 'Text of the card.'],
      ['block', 'Second block'],
      ['tag', 'Another tag'],
      ['body', 'More card text.'],
    ]);
  });
});
