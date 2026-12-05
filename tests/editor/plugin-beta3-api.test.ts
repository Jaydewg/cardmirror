// @vitest-environment jsdom
/** Beta-3 plugin API: `files.pick`, `files.save`, `print.pages`, the
 *  shared rules (plugin-file-rules.ts) and their main-process copy. */
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../src/editor/toast.js', () => ({ showToast: vi.fn() }));

import type { Node as PMNode } from 'prosemirror-model';
import { EditorState, TextSelection } from 'prosemirror-state';
import { EditorView } from 'prosemirror-view';
import { schema } from '../../src/schema/index.js';
import {
  cleanExtensions,
  cleanFileName,
  cleanImageOptions,
  cleanPrintOptions,
  printRequestAllowed,
  printTemplateHtml,
  refusedSaveName,
} from '../../src/editor/plugin-file-rules.js';
import {
  notePluginActivation,
  resetPluginPermissionRequestsForTests,
  userActivationOpen,
} from '../../src/editor/plugin-permission-requests.js';
import { layoutPermissions, PLUGIN_PERMISSIONS } from '../../src/editor/plugin-permissions.js';
import { buildPluginDocNode, PLUGIN_INSERT_MAX_PARAGRAPHS } from '../../src/editor/plugin-caps/doc-edit.js';
import type { PrintPagesRequest } from '../../src/editor/plugin-caps/print.js';
import { makeHarness } from './_plugin-harness.js';

beforeEach(() => {
  resetPluginPermissionRequestsForTests();
});

const PDF = new Uint8Array([0x25, 0x50, 0x44, 0x46]);

describe('plugin-file-rules', () => {
  it('cleans extensions, refusing malformed lists', () => {
    expect(cleanExtensions(undefined)).toEqual([]);
    expect(cleanExtensions(['.PDF', 'pdf', 'Txt'])).toEqual(['pdf', 'txt']);
    expect(cleanExtensions(['tar.gz'])).toBeNull();
    expect(cleanExtensions('pdf')).toBeNull();
    expect(cleanExtensions([3])).toBeNull();
  });

  it('keeps only a base name', () => {
    expect(cleanFileName('../../etc/passwd')).toBe('passwd');
    expect(cleanFileName('C:\\x\\1AC.pdf')).toBe('1AC.pdf');
    expect(cleanFileName('..')).toBeNull();
    expect(cleanFileName('')).toBeNull();
  });

  it('refuses programs, installers, packages and hidden names', () => {
    for (const n of [
      'a.exe', 'A.EXE', 'run.sh', 'x.deb', 'x.rpm', 'x.pkg.tar.zst', 'x.flatpak', 'x.AppImage', 'x.snap',
      'x.dmg', 'x.msi', 'x.desktop', 'x.lnk', 'x.exe.', 'x.exe  ', '.bashrc', 'a.pdf:evil', 'x.jar',
    ]) {
      expect(refusedSaveName(n), n).toBe('refused-type');
    }
    expect(refusedSaveName('1AC.pdf')).toBeNull();
    expect(refusedSaveName('notes')).toBeNull();
    expect(refusedSaveName('1AC.pdf', ['pdf'])).toBeNull();
    expect(refusedSaveName('1AC.txt', ['pdf'])).toBe('refused-type');
    expect(refusedSaveName('noext', ['pdf'])).toBe('refused-type');
  });

  it('validates print and image options', () => {
    expect(cleanPrintOptions({})).toMatchObject({ pageSize: 'Letter', landscape: false, outline: false });
    expect(cleanPrintOptions({ page: { widthIn: 5, heightIn: 8 } })?.pageSize).toEqual({ widthIn: 5, heightIn: 8 });
    expect(cleanPrintOptions({ page: 'Tabloid' })).toBeNull();
    expect(cleanPrintOptions({ margins: { top: 9 } })).toBeNull();
    expect(cleanPrintOptions({ outline: 'yes' })).toBeNull();
    // A footer needs room: the bottom margin grows to fit it.
    expect(cleanPrintOptions({ footer: '{page}', margins: { bottom: 0 } })?.margins.bottom).toBe(0.5);
    expect(cleanImageOptions({ width: 800 })).toEqual({ width: 800, format: 'png', scale: 1 });
    expect(cleanImageOptions({ width: 8 })).toBeNull();
    expect(cleanImageOptions({ width: 800, format: 'gif' })).toBeNull();
  });

  it('turns text templates into escaped Chromium templates', () => {
    const html = printTemplateHtml('<b>{title}</b> {page}/{pages}', 'A&B');
    expect(html).toContain('&#60;b&#62;A&#38;B&#60;/b&#62;');
    expect(html).toContain('<span class="pageNumber"></span>/<span class="totalPages"></span>');
  });

  it('lets the print window load only its page and data: URLs', () => {
    const page = 'https://print.cardmirror.invalid/abc';
    expect(printRequestAllowed(page, page)).toBe(true);
    expect(printRequestAllowed('data:image/png;base64,AA', page)).toBe(true);
    expect(printRequestAllowed('file:///etc/hostname', page)).toBe(false);
    expect(printRequestAllowed('https://example.com/x.png', page)).toBe(false);
    expect(printRequestAllowed('https://print.cardmirror.invalid/other', page)).toBe(false);
  });

  it('main/renderer parity: main keeps an identical copy', () => {
    const body = (p: string): string => {
      const s = readFileSync(p, 'utf8');
      return s.slice(s.indexOf('*/\n') + 3);
    };
    expect(body('apps/desktop/src/plugin-file-rules.ts')).toBe(body('src/editor/plugin-file-rules.ts'));
  });
});

describe('catalog', () => {
  it('lists the three permissions and groups them', () => {
    expect(PLUGIN_PERMISSIONS['files.pick']?.sensitivity).toBe('medium');
    expect(PLUGIN_PERMISSIONS['files.save']?.sensitivity).toBe('medium');
    expect(PLUGIN_PERMISSIONS['print.pages']?.sensitivity).toBe('low');
    expect(layoutPermissions(['files.pick', 'files.save'])).toEqual([
      { kind: 'group', id: 'files', label: 'Open and save files you choose', members: ['files.pick', 'files.save'] },
    ]);
  });
});

describe('user activation', () => {
  it('counts only the user, never an event', () => {
    notePluginActivation('p', 'event');
    expect(userActivationOpen('p')).toBe(false);
    notePluginActivation('p', 'user');
    expect(userActivationOpen('p')).toBe(true);
  });
});

describe('files.pick', () => {
  it('needs a user action, validates, and renews the window on success', async () => {
    const pickFileBytes = vi.fn(async () => ({ ok: true as const, name: 'a.pdf', bytes: PDF }));
    const h = makeHarness({}, { pickFileBytes });
    h.register('picker', ['files.pick']);
    const files = h.api('picker').files!;
    expect(await files.pick!({ extensions: ['pdf'] })).toEqual({ ok: false, error: 'needs-user-action' });
    notePluginActivation('picker', 'event');
    expect(await files.pick!({ extensions: ['pdf'] })).toEqual({ ok: false, error: 'needs-user-action' });
    notePluginActivation('picker', 'user');
    expect(await files.pick!({ extensions: ['x.y'] })).toEqual({ ok: false, error: 'bad-request' });
    expect(await files.pick!({ maxBytes: -1 })).toEqual({ ok: false, error: 'bad-request' });
    expect(pickFileBytes).not.toHaveBeenCalled();
    expect(await files.pick!({ extensions: ['PDF'], description: 'PDFs', maxBytes: 1e12 })).toEqual({
      ok: true,
      name: 'a.pdf',
      bytes: PDF,
    });
    expect(pickFileBytes).toHaveBeenCalledWith({
      title: '[PICKER] Choose a file',
      extensions: ['pdf'],
      description: 'PDFs',
      maxBytes: 64 * 1024 * 1024,
    });
  });

  it('is unavailable without a host hook; data methods stay refused', async () => {
    const h = makeHarness({}, {});
    h.register('picker', ['files.pick']);
    notePluginActivation('picker', 'user');
    const files = h.api('picker').files!;
    expect(await files.pick!()).toEqual({ ok: false, error: 'unavailable' });
    expect(files.save).toBeUndefined();
    expect(() => files.get()).toThrow(/files\.data/);
  });
});

describe('files.save', () => {
  it('refuses bad names before any dialog, then saves', async () => {
    const saveFileBytes = vi.fn(async () => ({ ok: true as const, name: 'Final.pdf' }));
    const h = makeHarness({}, { saveFileBytes });
    h.register('saver', ['files.save']);
    const files = h.api('saver').files!;
    notePluginActivation('saver', 'user');
    expect(await files.save!({ name: 'evil.sh', bytes: PDF })).toEqual({ ok: false, error: 'refused-type' });
    expect(await files.save!({ name: 'x.AppImage', bytes: PDF })).toEqual({ ok: false, error: 'refused-type' });
    expect(await files.save!({ name: 'a.txt', bytes: PDF, extensions: ['pdf'] })).toEqual({
      ok: false,
      error: 'refused-type',
    });
    expect(await files.save!({ name: 'a.pdf', bytes: 'nope' as unknown as Uint8Array })).toEqual({
      ok: false,
      error: 'bad-request',
    });
    expect(saveFileBytes).not.toHaveBeenCalled();
    expect(await files.save!({ name: '../1AC.pdf', bytes: PDF, extensions: ['pdf'] })).toEqual({
      ok: true,
      name: 'Final.pdf',
    });
    expect(saveFileBytes).toHaveBeenCalledWith({
      title: '[SAVER] Save a file',
      name: '1AC.pdf',
      bytes: PDF,
      extensions: ['pdf'],
    });
  });

  it('needs a user action', async () => {
    const h = makeHarness({}, { saveFileBytes: vi.fn() });
    h.register('saver', ['files.save']);
    expect(await h.api('saver').files!.save!({ name: 'a.pdf', bytes: PDF })).toEqual({
      ok: false,
      error: 'needs-user-action',
    });
  });
});

const { nodes, marks } = schema;

function doc(): PMNode {
  return nodes['doc']!.createChecked(null, [
    nodes['block']!.create({ id: 'block-1' }, schema.text('Advantage')),
    nodes['card']!.create(null, [
      nodes['tag']!.create({ id: 'tag-1' }, schema.text('Warming is real')),
      nodes['card_body']!.create(null, [
        schema.text('Read this ', [marks['highlight']!.create({ color: 'yellow' })]),
        schema.text('not this.'),
      ]),
    ]),
    nodes['card']!.create(null, [
      nodes['tag']!.create({ id: 'tag-2' }, schema.text('Second tag')),
      nodes['card_body']!.create(null, [schema.text('More text.')]),
    ]),
  ]);
}

function viewOf(d: PMNode): EditorView {
  return new EditorView(document.createElement('div'), { state: EditorState.create({ doc: d }) });
}

describe('print.pages', () => {
  const setup = (perms: string[], view: EditorView | null = viewOf(doc())) => {
    const printPages = vi.fn(async (req: PrintPagesRequest) =>
      req.op === 'show' ? { ok: true as const, printed: true } : { ok: true as const, bytes: PDF },
    );
    const rangeHtml = vi.fn((v: EditorView, from: number, to: number, title: string) =>
      `<title>${title}</title>${v.state.doc.textBetween(from, to, '|')}`,
    );
    const h = makeHarness(view ? { d1: view } : {}, { printPages, rangeHtml });
    h.register('printer', perms);
    return { api: h.api('printer'), printPages, rangeHtml, view };
  };

  it('renders plugin HTML with validated options', async () => {
    const { api, printPages } = setup(['print.pages']);
    expect(await api.print!.toPdf({ source: { html: '<p>x</p>' }, page: 'A4', outline: true })).toEqual({
      ok: true,
      bytes: PDF,
    });
    expect(printPages).toHaveBeenCalledWith({
      pluginId: 'printer',
      op: 'pdf',
      html: '<p>x</p>',
      options: { page: 'A4', outline: true },
    });
    expect(await api.print!.toPdf({ source: { html: 'x' }, page: 'Huge' as 'A4' })).toEqual({
      ok: false,
      error: 'bad-request',
    });
    expect(await api.print!.toImage({ source: { html: 'x' }, width: 2 })).toEqual({ ok: false, error: 'bad-request' });
    expect(await api.print!.toPdf({ source: {} as { html: string } })).toEqual({ ok: false, error: 'bad-request' });
  });

  it('a document source needs doc.read', async () => {
    const { api, printPages } = setup(['print.pages']);
    expect(await api.print!.toPdf({ source: { doc: 'all' } })).toEqual({ ok: false, error: 'needs-permission' });
    expect(printPages).not.toHaveBeenCalled();
  });

  it('prints all, a heading section, or the selection, titled after the doc', async () => {
    const { api, printPages, view } = setup(['print.pages', 'doc.read']);
    await api.print!.toPdf({ source: { doc: 'all' } });
    expect(printPages.mock.calls[0]![0].html).toContain('Advantage|Warming is real|Read this not this.|Second tag');
    expect(printPages.mock.calls[0]![0].options).toEqual({ title: 'd1.cmir' });

    await api.print!.toPdf({ source: { doc: { headingId: 'tag-1' } }, title: 'Mine' });
    const section = printPages.mock.calls[1]![0];
    expect(section.html).toContain('Warming is real|Read this not this.');
    expect(section.html).not.toContain('Second tag');
    expect(section.options).toEqual({ title: 'Mine' });

    expect(await api.print!.toPdf({ source: { doc: { headingId: 'nope' } } })).toEqual({ ok: false, error: 'no-doc' });
    expect(await api.print!.toPdf({ source: { doc: 'selection' } })).toEqual({ ok: false, error: 'bad-request' });
    view!.dispatch(view!.state.tr.setSelection(TextSelection.create(view!.state.doc, 2, 6)));
    await api.print!.toPdf({ source: { doc: 'selection' } });
    expect(printPages.mock.calls[2]![0].html).toContain('dvan');
    expect(await api.print!.toPdf({ source: { doc: 'all', docUid: 'other' } })).toEqual({ ok: false, error: 'no-doc' });
  });

  it('show needs a user action; pdf and image do not', async () => {
    const { api } = setup(['print.pages']);
    expect(await api.print!.show({ source: { html: 'x' } })).toEqual({ ok: false, error: 'needs-user-action' });
    expect((await api.print!.toImage({ source: { html: 'x' }, width: 400 })).ok).toBe(true);
    notePluginActivation('printer', 'user');
    expect(await api.print!.show({ source: { html: 'x' } })).toEqual({ ok: true, printed: true });
  });

  it('is unavailable without a host (the web)', async () => {
    const h = makeHarness({}, {});
    h.register('printer', ['print.pages']);
    expect(await h.api('printer').print!.toPdf({ source: { html: 'x' } })).toEqual({ ok: false, error: 'unavailable' });
  });
});

describe('ui dialogs renew the user window', () => {
  it('an answered confirm counts as using the plugin', async () => {
    vi.resetModules();
    vi.doMock('../../src/editor/text-prompt.js', () => ({
      confirmDialog: async () => true,
      promptForRouteChoice: async () => 'a',
    }));
    const { buildUiApi } = await import('../../src/editor/plugin-caps/ui.js');
    const perms = await import('../../src/editor/plugin-permission-requests.js');
    perms.resetPluginPermissionRequestsForTests();
    const ui = buildUiApi({ pluginId: 'q', name: 'Q', granted: new Set(['ui.dialogs']), deps: {} as never })!;
    expect(perms.userActivationOpen('q')).toBe(false);
    expect(await ui.confirm('ok?')).toBe(true);
    expect(perms.userActivationOpen('q')).toBe(true);
    perms.resetPluginPermissionRequestsForTests();
    expect(await ui.choose({ message: 'm', choices: [{ value: 'a', label: 'A' }] })).toBe('a');
    expect(perms.userActivationOpen('q')).toBe(true);
    vi.doUnmock('../../src/editor/text-prompt.js');
  });
});

describe('doc.create limits', () => {
  it('takes more paragraphs than insert does', () => {
    const paras = Array.from({ length: PLUGIN_INSERT_MAX_PARAGRAPHS + 1 }, (_, i) => ({ role: 'body', text: `p${i}` }));
    expect(buildPluginDocNode(schema, paras)).not.toBeNull();
  });
});
