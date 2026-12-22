/**
 * Host side of `files.pick`, `files.save` and `print.pages` for the
 * plugin api (wired into PluginApiDeps in index.ts).
 *
 * Desktop: everything runs in main (apps/desktop/src/plugin-files.ts,
 * plugin-print.ts), which re-checks every rule and the name the user
 * finally chose. Web: `pick` uses the browser's file input; `save` and
 * `print` are unavailable, because the browser writes a download before
 * anything could check the name the user gave it, and there's no
 * isolated print window (WEB-RELEASE-TODO.md).
 */
import type { EditorView } from 'prosemirror-view';
import { getElectronHost, getHost } from './host/index.js';
import { serializeRangeForPrint } from './clipboard-slice.js';
import { frozenAppearanceFromSettings } from './clipboard-styles.js';
import type { PluginFilePickResult, PluginFileSaveResult } from './plugin-caps/files.js';
import type { PrintPagesReply, PrintPagesRequest } from './plugin-caps/print.js';

type PickReq = { title: string; extensions: string[]; description?: string; maxBytes: number };
type SaveReq = { title: string; name: string; bytes: Uint8Array; extensions: string[] };

const PICK_ERRORS = new Set(['cancelled', 'too-large', 'unavailable', 'bad-request']);
const SAVE_ERRORS = new Set(['cancelled', 'too-large', 'refused-type', 'unavailable', 'bad-request']);
const PRINT_ERRORS = new Set(['busy', 'too-large', 'failed', 'bad-request', 'unavailable']);

function asBytes(raw: unknown): Uint8Array | null {
  if (raw instanceof Uint8Array) return new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength);
  if (raw instanceof ArrayBuffer) return new Uint8Array(raw);
  return null;
}

function errorOf<E extends string>(raw: Record<string, unknown> | null, known: Set<string>): E {
  const e = raw?.['error'];
  return (typeof e === 'string' && known.has(e) ? e : 'unavailable') as E;
}

export async function pickFileBytes(req: PickReq): Promise<PluginFilePickResult> {
  const electron = getElectronHost();
  if (electron) {
    if (!electron.pluginPickBytes) return { ok: false, error: 'unavailable' };
    const raw = (await electron.pluginPickBytes(req).catch(() => null)) as Record<string, unknown> | null;
    const bytes = raw?.['ok'] === true ? asBytes(raw['bytes']) : null;
    if (bytes && typeof raw?.['name'] === 'string') return { ok: true, name: raw['name'], bytes };
    return { ok: false, error: errorOf(raw, PICK_ERRORS) };
  }
  // Web: the browser's own picker (no title; the filter is advisory).
  let opened: Awaited<ReturnType<ReturnType<typeof getHost>['openFile']>>;
  try {
    opened = await getHost().openFile({
      filters: req.extensions.length ? [{ name: req.description ?? 'Files', extensions: req.extensions }] : [],
    });
  } catch {
    return { ok: false, error: 'unavailable' };
  }
  if (!opened) return { ok: false, error: 'cancelled' };
  if (opened.bytes.byteLength > req.maxBytes) return { ok: false, error: 'too-large' };
  return { ok: true, name: opened.name, bytes: opened.bytes };
}

export async function saveFileBytes(req: SaveReq): Promise<PluginFileSaveResult> {
  const electron = getElectronHost();
  if (!electron?.pluginSaveBytes) return { ok: false, error: 'unavailable' };
  const raw = (await electron.pluginSaveBytes(req).catch(() => null)) as Record<string, unknown> | null;
  if (raw?.['ok'] === true && typeof raw['name'] === 'string') return { ok: true, name: raw['name'] };
  return { ok: false, error: errorOf(raw, SAVE_ERRORS) };
}

export async function printPages(req: PrintPagesRequest): Promise<PrintPagesReply> {
  const electron = getElectronHost();
  if (!electron?.pluginPrint) return { ok: false, error: 'unavailable' };
  const raw = (await electron.pluginPrint(req).catch(() => null)) as Record<string, unknown> | null;
  if (raw?.['ok'] === true) {
    if (typeof raw['printed'] === 'boolean') return { ok: true, printed: raw['printed'] };
    const bytes = asBytes(raw['bytes']);
    if (bytes) return { ok: true, bytes };
  }
  return { ok: false, error: errorOf(raw, PRINT_ERRORS) };
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

/** A printable page for `[from, to)` of `view`: Copy's HTML (the user's
 *  sizes, colors and font, light palette) in a plain white page. The
 *  frozen styles carry everything but the bold the editor's stylesheet
 *  gives headings and cites, which the page's own rules add back. */
export function rangeHtml(view: EditorView, from: number, to: number, title: string): string {
  const body = serializeRangeForPrint(view, { from, to });
  const font = frozenAppearanceFromSettings().bodyFont.replace(/["<>]/g, '');
  return (
    '<!doctype html><html><head><meta charset="utf-8">' +
    `<title>${escapeHtml(title)}</title>` +
    '<style>' +
    `body{margin:0;color:#000;background:#fff;font-family:"${font}",serif}` +
    'h1,h2,h3,h4{font-weight:bold;margin:0 0 6pt;break-after:avoid}' +
    'h1,h2,h3{break-before:auto}' +
    'p{margin:0 0 4pt}' +
    '.pmd-cite{font-weight:bold}' +
    'img{max-width:100%}' +
    '</style></head><body>' +
    body +
    '</body></html>'
  );
}
