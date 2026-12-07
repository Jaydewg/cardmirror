/**
 * PDF Export & Import, on the plugin API alone (no companion app):
 *
 *   - Export to PDF / Export Selection to PDF: CardMirror renders the
 *     document (or the selection) as the user sees it (`print.toPdf`,
 *     with bookmarks and page numbers); with the Hybrid setting the
 *     document is embedded for exact re-import; the user picks where it
 *     goes (`files.save`).
 *   - Import PDF: asks where the cards go (the open document or a new
 *     one), the user picks a PDF (`files.pick`), the plugin reads it
 *     here (pdf.js) and rebuilds the cards, and CardMirror builds them
 *     (`doc.insert` / `doc.create`).
 */
import type { CardMirrorPluginApi, PluginDefinition, PluginInsertParagraph } from '@cardmirror/plugin-api';
import { HYBRID_VERSION, makeHybrid, parseHybrid } from './hybrid.js';
import type { Para } from './model.js';
import { readPdf } from './pdf-read.js';
import { reconstruct } from './reconstruct.js';
import { snapshotToParas } from './snapshot.js';
import { chunkParagraphs, parasToInsert } from './to-insert.js';

export const PLUGIN_ID = 'pdf-transfer';
export const PLUGIN_NAME = 'PDF Export & Import';
/** Must equal `permissions` in cardmirror-plugin.json (a test checks). */
export const PLUGIN_PERMISSIONS = [
  'doc.read',
  'doc.edit',
  'doc.create',
  'files.pick',
  'files.save',
  'print.pages',
  'ui.dialogs',
  'ui.notices',
];
export const PERMISSION_REASONS: Record<string, string> = {
  'doc.read': 'To print your document to PDF, and to embed it in a Hybrid PDF.',
  'doc.edit': 'To add the cards from a PDF to the open document.',
  'doc.create': 'To open the cards from a PDF as a new document.',
  'files.pick': 'To read the PDF you pick to import.',
  'files.save': 'To save the PDF where you choose.',
  'print.pages': 'To turn your document into a PDF.',
  'ui.dialogs': 'To ask whether an imported PDF goes into this document or a new one.',
  'ui.notices': 'To offer a button to finish a long import or export.',
};

export const SETTING_HYBRID = 'hybrid';
export const SETTING_PAGE_SIZE = 'pageSize';

/** doc.insert's limits per call (PLUGINS.md). */
const INSERT_MAX_PARAS = 2_000;
const INSERT_MAX_CHARS = 100_000;
/** doc.create's limits. */
const CREATE_MAX_PARAS = 50_000;
const CREATE_MAX_CHARS = 2_000_000;

type PageSize = 'Letter' | 'A4';

function pageSize(api: CardMirrorPluginApi): PageSize {
  return api.settings.get(SETTING_PAGE_SIZE) === 'A4' ? 'A4' : 'Letter';
}

/** A file name stem from a document title: no extension, no path bits. */
export function fileStem(title: string): string {
  const base = title.replace(/\.(cmir|docx|pdf)$/i, '').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').trim();
  return base.slice(0, 120) || 'Untitled';
}

/** Tell the user why a permission this command needs is missing. */
function explainMissing(api: CardMirrorPluginApi, permissions: string[]): void {
  for (const p of permissions) {
    const status = api.permissions?.status(p);
    if (status === 'granted') continue;
    api.showToast(
      status === 'denied'
        ? `${PLUGIN_NAME} needs a permission you turned off. Allow it in Settings → Plugins.`
        : `${PLUGIN_NAME} needs a newer CardMirror.`,
    );
    return;
  }
  api.showToast(`${PLUGIN_NAME} needs a newer CardMirror.`);
}

/** Post a notice whose button finishes a step that needs the user's
 *  click (the 10-second window ran out while the plugin worked). */
function finishWithButton(
  api: CardMirrorPluginApi,
  key: string,
  title: string,
  body: string,
  label: string,
  run: () => void,
): boolean {
  if (!api.notices) return false;
  api.notices.post({ key, title, body, actions: [{ label, run }] });
  return true;
}

// ── Export ───────────────────────────────────────────────────────────

async function savePdf(api: CardMirrorPluginApi, name: string, bytes: Uint8Array): Promise<void> {
  const r = await api.files!.save!({ name, bytes, extensions: ['pdf'] });
  if (r.ok) {
    api.showToast(`Saved ${r.name}.`);
    return;
  }
  if (r.error === 'cancelled') return;
  if (r.error === 'needs-user-action') {
    const posted = finishWithButton(api, 'save', 'PDF ready', `${name} is ready to save.`, 'Save PDF', () => {
      void savePdf(api, name, bytes);
    });
    if (!posted) api.showToast('The PDF took too long to make. Run Export to PDF again.');
    return;
  }
  api.showToast(r.error === 'too-large' ? 'This PDF is too large to save (64 MB at most).' : `Couldn't save the PDF (${r.error}).`);
}

export async function exportPdf(api: CardMirrorPluginApi, which: 'all' | 'selection'): Promise<void> {
  if (!api.print?.toPdf || !api.files?.save || !api.doc?.read) {
    return explainMissing(api, ['print.pages', 'files.save', 'doc.read']);
  }
  const info = api.docInfo();
  const snapshot = api.doc.read();
  if (!snapshot) {
    api.showToast('Open a document to export it.');
    return;
  }
  const title = fileStem(info?.docTitle ?? snapshot.title);
  const r = await api.print.toPdf({
    source: { doc: which },
    page: pageSize(api),
    outline: true,
    footer: '{page} / {pages}',
    title,
  });
  if (!r.ok) {
    const why: Record<string, string> = {
      'no-doc': 'Open a document to export it.',
      'bad-request': which === 'selection' ? 'Select what to export first.' : `Couldn't make the PDF.`,
      busy: 'Still making the last PDF. Try again in a moment.',
      'too-large': 'This document is too large to export as one PDF.',
      unavailable: `${PLUGIN_NAME} works in the CardMirror desktop app only.`,
      'needs-permission': `${PLUGIN_NAME} needs “Read your open documents”. Allow it in Settings → Plugins.`,
    };
    api.showToast(why[r.error] ?? `Couldn't make the PDF (${r.error}).`);
    return;
  }
  let bytes = r.bytes;
  // A Hybrid PDF carries the whole document, so only whole exports are hybrid.
  if (which === 'all' && api.settings.get(SETTING_HYBRID) === true) {
    const withFormatting = api.doc.read(undefined, { formatting: true });
    if (withFormatting) bytes = await makeHybrid(bytes, title, withFormatting);
  }
  await savePdf(api, `${title}${which === 'selection' ? ' (selection)' : ''}.pdf`, bytes);
}

// ── Import ───────────────────────────────────────────────────────────

type Destination = { mode: 'insert'; target: string; title: string } | { mode: 'new' };

/** Where an import goes: the focused doc, a new doc, or nowhere. */
async function chooseDestination(api: CardMirrorPluginApi): Promise<Destination | null> {
  const snapshot = api.doc?.read?.() ?? null;
  const canInsert = snapshot !== null && typeof api.doc?.insert === 'function';
  const canCreate = typeof api.doc?.create === 'function';
  if (!canInsert) return canCreate ? { mode: 'new' } : null;
  if (!canCreate || !api.ui) return { mode: 'insert', target: snapshot.docUid, title: snapshot.title };
  const hasContent = snapshot.outline.length > 0 || snapshot.cards.length > 0;
  const newDoc = { value: 'new', label: 'New document', description: 'Opened as a new, unsaved document.' };
  const insert = {
    value: 'insert',
    label: hasContent ? `Add to “${snapshot.title}”` : `Into “${snapshot.title}”`,
    description: hasContent ? 'It already has content: the cards go in at the cursor.' : 'This document is empty.',
  };
  const choice = await api.ui.choose({
    message: 'Where should the PDF go?',
    // The safe choice comes first when the open document has content.
    choices: hasContent ? [newDoc, insert] : [insert, newDoc],
  });
  if (choice === 'new') return { mode: 'new' };
  if (choice === 'insert') return { mode: 'insert', target: snapshot.docUid, title: snapshot.title };
  return null;
}

/** The PDF's paragraphs: from its Hybrid attachment when it has a usable
 *  one, else rebuilt from the pages. */
export async function parasFromPdf(bytes: Uint8Array): Promise<{ paras: Para[]; exact: boolean; title?: string }> {
  const head = await readPdf(bytes, { pages: false });
  if (head.hybrid) {
    const env = parseHybrid(head.hybrid);
    if (env.kind === 'ok') return { paras: snapshotToParas(env.doc), exact: true, title: env.title };
  }
  const { pages } = await readPdf(bytes);
  return { paras: reconstruct(pages), exact: false };
}

async function insertAll(
  api: CardMirrorPluginApi,
  target: string,
  paragraphs: PluginInsertParagraph[],
): Promise<{ ok: true } | { ok: false; error: string }> {
  // In order at the cursor: each insert leaves the cursor after itself.
  for (const chunk of chunkParagraphs(paragraphs, INSERT_MAX_PARAS, INSERT_MAX_CHARS)) {
    const r = await api.doc!.insert!({ docUid: target, paragraphs: chunk });
    if (!r.ok) return { ok: false, error: r.error };
  }
  return { ok: true };
}

async function createDoc(api: CardMirrorPluginApi, title: string, paragraphs: PluginInsertParagraph[]): Promise<void> {
  const [first = [], ...rest] = chunkParagraphs(paragraphs, CREATE_MAX_PARAS, CREATE_MAX_CHARS);
  const r = await api.doc!.create!({ title, paragraphs: first });
  if (!r.ok) {
    if (r.error === 'needs-user-action') {
      const posted = finishWithButton(api, 'open', 'PDF read', `${title} is ready to open.`, 'Open document', () => {
        void createDoc(api, title, paragraphs);
      });
      if (!posted) api.showToast('Reading the PDF took too long. Run Import PDF again.');
      return;
    }
    api.showToast(r.error === 'unavailable' ? 'This CardMirror can’t open another document here.' : `Couldn't open the document (${r.error}).`);
    return;
  }
  let added = first.length;
  for (const chunk of rest) {
    // Only reachable when the new doc opened in this window (the workspace).
    const more = api.doc?.insert ? await api.doc.insert({ docUid: r.docUid, paragraphs: chunk, at: 'end' }) : null;
    if (!more?.ok) break;
    added += chunk.length;
  }
  if (added < paragraphs.length) {
    api.showToast(`Opened the first ${added} of ${paragraphs.length} paragraphs: the PDF is too large for one import here.`);
  } else {
    api.showToast(`Opened ${title} (${added} paragraphs).`);
  }
}

export async function importPdf(api: CardMirrorPluginApi): Promise<void> {
  if (!api.files?.pick) return explainMissing(api, ['files.pick']);
  if (!api.doc?.insert && !api.doc?.create) return explainMissing(api, ['doc.create', 'doc.edit']);
  const dest = await chooseDestination(api);
  if (!dest) return;
  const picked = await api.files.pick({ extensions: ['pdf'], description: 'PDF documents' });
  if (!picked.ok) {
    if (picked.error === 'too-large') api.showToast('That PDF is too large (64 MB at most).');
    else if (picked.error === 'needs-user-action') api.showToast('Run Import PDF again to pick a file.');
    else if (picked.error !== 'cancelled') api.showToast(`Couldn't read that file (${picked.error}).`);
    return;
  }
  let result: Awaited<ReturnType<typeof parasFromPdf>>;
  try {
    result = await parasFromPdf(picked.bytes);
  } catch (err) {
    console.error(`[${PLUGIN_ID}] reading the PDF failed:`, err);
    api.showToast(`${picked.name} couldn't be read as a PDF.`);
    return;
  }
  const paragraphs = parasToInsert(result.paras);
  if (paragraphs.length === 0) {
    api.showToast(`Found no text in ${picked.name}. A scanned PDF needs OCR first.`);
    return;
  }
  if (dest.mode === 'new') {
    await createDoc(api, fileStem(result.title ?? picked.name), paragraphs);
    return;
  }
  const r = await insertAll(api, dest.target, paragraphs);
  if (r.ok) api.showToast(`Added ${paragraphs.length} paragraphs from ${picked.name}.`);
  else if (r.error === 'no-doc') api.showToast(`“${dest.title}” was closed. Import into a new document instead.`);
  else api.showToast(`Couldn't add the cards here (${r.error}).`);
}

export function createPlugin(): PluginDefinition {
  return {
    id: PLUGIN_ID,
    name: PLUGIN_NAME,
    apiVersion: 1,
    permissions: [...PLUGIN_PERMISSIONS],
    permissionReasons: { ...PERMISSION_REASONS },
    settings: [
      {
        key: SETTING_HYBRID,
        label: 'Hybrid PDF',
        type: 'boolean',
        default: false,
        description: `Embed the document in exported PDFs (format version ${HYBRID_VERSION}), so importing them back is exact. Anyone with the PDF can extract it.`,
      },
      {
        key: SETTING_PAGE_SIZE,
        label: 'Page size',
        type: 'select',
        default: 'Letter',
        options: ['Letter', 'A4'],
      },
    ],
    commands: [
      {
        id: `${PLUGIN_ID}.export`,
        label: 'Export to PDF',
        keywords: ['pdf', 'print', 'save', 'export'],
        run: (api) => exportPdf(api, 'all'),
      },
      {
        id: `${PLUGIN_ID}.exportSelection`,
        label: 'Export Selection to PDF',
        keywords: ['pdf', 'print', 'save', 'export', 'selection'],
        run: (api) => exportPdf(api, 'selection'),
      },
      {
        id: `${PLUGIN_ID}.import`,
        label: 'Import PDF',
        keywords: ['pdf', 'open', 'import'],
        run: (api) => importPdf(api),
      },
    ],
  };
}
