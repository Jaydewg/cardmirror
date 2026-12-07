import { describe, expect, it, vi } from 'vitest';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { createFakePluginApi, type FakePluginApiOptions } from '@cardmirror/plugin-api/testing';
import type {
  PluginChoiceOption,
  PluginCreateRequest,
  PluginDocSnapshot,
  PluginFileSaveRequest,
  PluginInsertParagraph,
  PluginPrintPdfRequest,
} from '@cardmirror/plugin-api';
import manifest from '../cardmirror-plugin.json';
import {
  createPlugin,
  exportPdf,
  fileStem,
  importPdf,
  PERMISSION_REASONS,
  PLUGIN_PERMISSIONS,
  SETTING_HYBRID,
  SETTING_PAGE_SIZE,
} from '../src/plugin.js';
import { makeHybrid } from '../src/hybrid.js';
import { readPdf } from '../src/pdf-read.js';
import { SNAP } from './fixtures.js';

const snapshot = (over: Partial<PluginDocSnapshot> = {}): PluginDocSnapshot => ({ ...SNAP, docUid: 'u-1', ...over });

async function plainPdf(lines: { text: string; size: number; bold?: boolean }[]): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const reg = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const page = doc.addPage([612, 792]);
  let y = 720;
  for (const l of lines) {
    y -= l.size * 1.15 + 8;
    page.drawText(l.text, { x: 72, y, size: l.size, font: l.bold ? bold : reg });
  }
  return doc.save();
}

function fake(opts: FakePluginApiOptions = {}) {
  return createFakePluginApi({
    granted: PLUGIN_PERMISSIONS,
    settings: { [SETTING_HYBRID]: false, [SETTING_PAGE_SIZE]: 'Letter' },
    core: { docInfo: () => ({ docId: 'd-1', docTitle: '1AC.cmir' }) },
    ...opts,
  });
}

describe('definition', () => {
  it('matches the manifest', () => {
    const def = createPlugin();
    expect(def.id).toBe(manifest.id);
    expect(def.permissions).toEqual(manifest.permissions);
    expect(def.permissionReasons).toEqual(manifest.permissionReasons);
    expect(Object.keys(PERMISSION_REASONS).sort()).toEqual([...PLUGIN_PERMISSIONS].sort());
    expect(def.commands.map((c) => c.id)).toEqual([
      'pdf-transfer.export',
      'pdf-transfer.exportSelection',
      'pdf-transfer.import',
    ]);
  });

  it('makes file names from titles', () => {
    expect(fileStem('1AC.cmir')).toBe('1AC');
    expect(fileStem('a/b:c.docx')).toBe('a b c');
    expect(fileStem('')).toBe('Untitled');
  });
});

describe('Export to PDF', () => {
  it('prints the whole document and saves it', async () => {
    const PDF = new Uint8Array([1, 2, 3]);
    const toPdf = vi.fn(async (_req: PluginPrintPdfRequest) => ({ ok: true as const, bytes: PDF }));
    const save = vi.fn(async (_req: PluginFileSaveRequest) => ({ ok: true as const, name: 'Out.pdf' }));
    const f = fake({ doc: { read: () => snapshot() }, print: { toPdf }, files: { save }, settings: { [SETTING_PAGE_SIZE]: 'A4' } });
    await exportPdf(f.api, 'all');
    expect(toPdf).toHaveBeenCalledWith({
      source: { doc: 'all' },
      page: 'A4',
      outline: true,
      footer: '{page} / {pages}',
      title: '1AC',
    });
    expect(save).toHaveBeenCalledWith({ name: '1AC.pdf', bytes: PDF, extensions: ['pdf'] });
    expect(f.toasts).toEqual(['Saved Out.pdf.']);
  });

  it('embeds the document in a Hybrid PDF, read back exactly', async () => {
    const base = await plainPdf([{ text: 'printed', size: 11 }]);
    let saved: Uint8Array | null = null;
    const f = fake({
      settings: { [SETTING_HYBRID]: true },
      doc: { read: () => snapshot() },
      print: { toPdf: async () => ({ ok: true, bytes: base }) },
      files: {
        save: async (req) => {
          saved = req.bytes;
          return { ok: true, name: req.name };
        },
      },
    });
    await exportPdf(f.api, 'all');
    expect(saved).not.toBeNull();
    expect((await readPdf(saved!, { pages: false })).hybrid).not.toBeNull();
  });

  it('exports a selection, never as a Hybrid PDF', async () => {
    const toPdf = vi.fn(async (_req: PluginPrintPdfRequest) => ({ ok: true as const, bytes: new Uint8Array([9]) }));
    const save = vi.fn(async (_req: PluginFileSaveRequest) => ({ ok: true as const, name: 'x.pdf' }));
    const read = vi.fn(() => snapshot());
    const f = fake({ settings: { [SETTING_HYBRID]: true }, doc: { read }, print: { toPdf }, files: { save } });
    await exportPdf(f.api, 'selection');
    expect(toPdf.mock.calls[0]![0]).toMatchObject({ source: { doc: 'selection' } });
    expect(read).toHaveBeenCalledTimes(1); // no formatted read for a hybrid
    expect(save.mock.calls[0]![0]).toMatchObject({ name: '1AC (selection).pdf', bytes: new Uint8Array([9]) });
  });

  it('explains failures', async () => {
    const f = fake({
      doc: { read: () => snapshot() },
      print: { toPdf: async () => ({ ok: false, error: 'bad-request' }) },
    });
    await exportPdf(f.api, 'selection');
    expect(f.toasts).toEqual(['Select what to export first.']);

    const none = fake({ doc: { read: () => null } });
    await exportPdf(none.api, 'all');
    expect(none.toasts).toEqual(['Open a document to export it.']);

    const old = fake({ unsupported: ['print.pages'] });
    await exportPdf(old.api, 'all');
    expect(old.toasts).toEqual(['PDF Export & Import needs a newer CardMirror.']);

    const off = fake({ granted: PLUGIN_PERMISSIONS.filter((p) => p !== 'files.save'), declared: PLUGIN_PERMISSIONS });
    await exportPdf(off.api, 'all');
    expect(off.toasts[0]).toMatch(/Allow it in Settings/);
  });

  it('offers a Save button when the PDF took too long to make', async () => {
    const save = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, error: 'needs-user-action' })
      .mockResolvedValueOnce({ ok: true, name: 'Later.pdf' });
    const f = fake({
      doc: { read: () => snapshot() },
      print: { toPdf: async () => ({ ok: true, bytes: new Uint8Array([1]) }) },
      files: { save },
    });
    await exportPdf(f.api, 'all');
    expect(f.notices).toHaveLength(1);
    expect(f.notices[0]!.actions![0]!.label).toBe('Save PDF');
    f.notices[0]!.actions![0]!.run();
    await vi.waitFor(() => expect(f.toasts).toEqual(['Saved Later.pdf.']));
  });
});

describe('Import PDF', () => {
  const picked = (bytes: Uint8Array, name = 'cards.pdf') => async () => ({ ok: true as const, name, bytes });

  it('reads a Hybrid PDF exactly into a new document', async () => {
    const bytes = await makeHybrid(await plainPdf([{ text: 'anything', size: 11 }]), 'Neg', SNAP);
    const create = vi.fn(async (_req?: PluginCreateRequest) => ({ ok: true as const, docUid: 'new-1' }));
    const f = fake({ doc: { read: () => null, create }, files: { pick: picked(bytes) } });
    await importPdf(f.api);
    const req = create.mock.calls[0]![0] as { title: string; paragraphs: PluginInsertParagraph[] };
    expect(req.title).toBe('Neg');
    expect(req.paragraphs.map((p) => p.role)).toEqual(['pocket', 'tag', 'undertag', 'cite', 'body', 'analytic']);
    const body = req.paragraphs[4]!;
    expect(body.text).toBe('The planet is warming fast');
    expect(body.formatting).toContainEqual({ from: 4, to: 10, style: 'highlight', color: 'cyan' });
    expect(f.toasts).toEqual(['Opened Neg (6 paragraphs).']);
  });

  it('rebuilds a plain PDF and inserts it at the cursor when chosen', async () => {
    const bytes = await plainPdf([
      { text: 'Warming is real', size: 13, bold: true },
      { text: 'The planet is warming.', size: 11 },
    ]);
    const insert = vi.fn(async () => ({ ok: true as const }));
    const choose = vi.fn(async (_o: { message: string; choices: PluginChoiceOption[] }) => 'insert');
    const f = fake({
      doc: { read: () => snapshot({ outline: [], cards: [] }), insert },
      ui: { choose },
      files: { pick: picked(bytes) },
    });
    await importPdf(f.api);
    // Empty document: inserting comes first.
    expect(choose.mock.calls[0]![0].choices.map((c) => c.value)).toEqual([
      'insert',
      'new',
    ]);
    expect(insert).toHaveBeenCalledWith({
      docUid: 'u-1',
      paragraphs: [
        { role: 'tag', text: 'Warming is real' },
        { role: 'body', text: 'The planet is warming.' },
      ],
    });
    expect(f.toasts).toEqual(['Added 2 paragraphs from cards.pdf.']);
  });

  it('puts New document first when the open one has content', async () => {
    const choose = vi.fn(async (_o: { message: string; choices: PluginChoiceOption[] }): Promise<string | null> => null);
    const pick = vi.fn();
    const f = fake({ doc: { read: () => snapshot() }, ui: { choose }, files: { pick } });
    await importPdf(f.api);
    expect(choose.mock.calls[0]![0].choices[0]!.value).toBe('new');
    expect(pick).not.toHaveBeenCalled(); // cancelled before the picker
  });

  it('reports a PDF without text, and a file that is not a PDF', async () => {
    const empty = await PDFDocument.create();
    empty.addPage();
    const f = fake({ doc: { read: () => null }, files: { pick: picked(await empty.save(), 'scan.pdf') } });
    await importPdf(f.api);
    expect(f.toasts).toEqual(['Found no text in scan.pdf. A scanned PDF needs OCR first.']);

    const junk = fake({ doc: { read: () => null }, files: { pick: picked(new TextEncoder().encode('hello'), 'a.pdf') } });
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    await importPdf(junk.api);
    spy.mockRestore();
    expect(junk.toasts).toEqual(["a.pdf couldn't be read as a PDF."]);
  });

  it('offers an Open button when reading took too long', async () => {
    const bytes = await makeHybrid(await plainPdf([{ text: 'x', size: 11 }]), 'Big', SNAP);
    const create = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, error: 'needs-user-action' })
      .mockResolvedValueOnce({ ok: true, docUid: 'n' });
    const f = fake({ doc: { read: () => null, create }, files: { pick: picked(bytes) } });
    await importPdf(f.api);
    expect(f.notices[0]!.actions![0]!.label).toBe('Open document');
    f.notices[0]!.actions![0]!.run();
    await vi.waitFor(() => expect(create).toHaveBeenCalledTimes(2));
  });

  it('needs a newer CardMirror without files.pick', async () => {
    const f = fake({ unsupported: ['files.pick'] });
    await importPdf(f.api);
    expect(f.toasts).toEqual(['PDF Export & Import needs a newer CardMirror.']);
  });
});
