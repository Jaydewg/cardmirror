/**
 * `api.print.toPdf / toImage / show` (plugin permission `print.pages`),
 * main-process half.
 *
 * The renderer hands over finished HTML: a plugin's own page, or a range
 * of a document serialized by CardMirror (plugin-caps/print.ts). It is
 * rendered in a hidden window that is shut off from everything else:
 *   - JavaScript off, sandboxed, no node, its own in-memory session;
 *   - on that session, `https` serves only this page (any other https
 *     URL gets a 403), and `http` and `file` always get a 403, so a page
 *     can't pull local files (`<iframe src=file:///…>`) or the web into
 *     the bytes the plugin gets back;
 *   - a webRequest filter as a second layer: only the page itself and
 *     `data:` URLs load;
 *   - no navigation, no popups, no downloads, no permissions.
 * One render per plugin at a time, 60 s at most, the window always
 * destroyed afterwards.
 */
import { BrowserWindow, session, type Session } from 'electron';
import { randomBytes } from 'node:crypto';
import {
  PLUGIN_FILE_MAX_BYTES,
  PLUGIN_PRINT_HTML_MAX_CHARS,
  PLUGIN_PRINT_TIMEOUT_MS,
  cleanImageOptions,
  cleanPrintOptions,
  printRequestAllowed,
  printTemplateHtml,
  type CleanPrintOptions,
} from './plugin-file-rules.js';

export type PluginPrintReply =
  | { ok: true; bytes: Uint8Array }
  | { ok: true; printed: boolean }
  | { ok: false; error: 'busy' | 'too-large' | 'failed' | 'bad-request' | 'unavailable' };

/** A made-up origin: the session answers it, nothing on the network does. */
const PAGE_ORIGIN = 'https://print.cardmirror.invalid/';
const PARTITION = 'cardmirror-plugin-print'; // no `persist:` → in memory only
const MAX_RENDERS = 3;
const CSS_PX_PER_IN = 96;
const MICRONS_PER_IN = 25_400;

const pages = new Map<string, string>();
const busy = new Set<string>();
let printSession: Session | null = null;

function isolatedSession(): Session {
  if (printSession) return printSession;
  const s = session.fromPartition(PARTITION, { cache: false });
  const forbidden = (): Response => new Response(null, { status: 403 });
  s.protocol.handle('https', (req) => {
    const html = pages.get(req.url);
    return html === undefined
      ? forbidden()
      : new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8' } });
  });
  s.protocol.handle('http', forbidden);
  s.protocol.handle('file', forbidden);
  s.webRequest.onBeforeRequest({ urls: ['<all_urls>'] }, (details, cb) => {
    const ok = [...pages.keys()].some((page) => printRequestAllowed(details.url, page));
    cb({ cancel: !ok });
  });
  s.setPermissionRequestHandler((_wc, _perm, cb) => cb(false));
  s.setPermissionCheckHandler(() => false);
  s.on('will-download', (e) => e.preventDefault());
  printSession = s;
  return s;
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

/** Give the page a `<title>` (the PDF's title metadata) when asked. */
function withTitle(html: string, title: string | undefined): string {
  if (!title) return html;
  const tag = `<title>${escapeHtml(title)}</title>`;
  const doctype = /^\s*<!doctype[^>]*>/i.exec(html);
  return doctype ? doctype[0] + tag + html.slice(doctype[0].length) : tag + html;
}

/** Ask the page itself to print backgrounds (highlights, shading). With
 *  the system dialog, Chromium takes its settings from the dialog and
 *  `printBackground` is lost, so highlighting vanished from what `show`
 *  printed; `print-color-adjust: exact` holds whatever the dialog says.
 *  Zero specificity, first in the page: a page that wants otherwise can
 *  still say so. */
const EXACT_COLORS = '<style>*{-webkit-print-color-adjust:exact!important;print-color-adjust:exact!important}</style>';

function withExactColors(html: string): string {
  const doctype = /^\s*<!doctype[^>]*>/i.exec(html);
  return doctype ? doctype[0] + EXACT_COLORS + html.slice(doctype[0].length) : EXACT_COLORS + html;
}

/** Load the page and wait until it stops loading. Not `loadURL`'s own
 *  promise: it also rejects when a blocked subframe (an `<iframe>` or
 *  `<object>` pointing at a file or the web) fails, which is exactly
 *  what's meant to happen here. Only the page itself failing counts. */
function loadPage(w: BrowserWindow, url: string): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    let mainFailed: string | null = null;
    const wc = w.webContents;
    const onFail = (_e: unknown, code: number, desc: string, _url: string, isMainFrame: boolean): void => {
      if (isMainFrame && code !== -3) mainFailed = `${desc} (${code})`;
    };
    wc.on('did-fail-load', onFail);
    wc.once('did-stop-loading', () => {
      wc.off('did-fail-load', onFail);
      if (mainFailed || wc.getURL() !== url) reject(new Error(`print page failed to load: ${mainFailed ?? wc.getURL()}`));
      else resolve();
    });
    wc.loadURL(url).catch(() => {
      // Settled by the listeners above.
    });
  });
}

async function withPage<T>(
  html: string,
  win: { width: number; height: number; offscreen: boolean },
  run: (w: BrowserWindow, size: () => { width: number; height: number } | null) => Promise<T>,
): Promise<T> {
  const url = `${PAGE_ORIGIN}${randomBytes(16).toString('hex')}`;
  pages.set(url, html);
  const w = new BrowserWindow({
    show: false,
    width: win.width,
    height: win.height,
    webPreferences: {
      session: isolatedSession(),
      javascript: false,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true,
      spellcheck: false,
      offscreen: win.offscreen,
      enablePreferredSizeMode: true,
      backgroundThrottling: false,
    },
  });
  let preferred: { width: number; height: number } | null = null;
  w.webContents.on('preferred-size-changed', (_e, size) => {
    preferred = size;
  });
  w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  w.webContents.on('will-navigate', (e) => e.preventDefault());
  w.webContents.on('will-redirect', (e) => e.preventDefault());
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error('print timed out')), PLUGIN_PRINT_TIMEOUT_MS);
    });
    return await Promise.race([
      (async () => {
        await loadPage(w, url);
        return run(w, () => preferred);
      })(),
      timeout,
    ]);
  } finally {
    clearTimeout(timer);
    pages.delete(url);
    if (!w.isDestroyed()) w.destroy();
  }
}

function pdfPageSize(o: CleanPrintOptions): Electron.PrintToPDFOptions['pageSize'] {
  return typeof o.pageSize === 'string' ? o.pageSize : { width: o.pageSize.widthIn, height: o.pageSize.heightIn };
}

async function renderPdf(html: string, o: CleanPrintOptions): Promise<Uint8Array> {
  return withPage(withTitle(html, o.title), { width: 816, height: 1056, offscreen: false }, async (w) => {
    const title = o.title ?? '';
    const templates = o.header || o.footer;
    const pdf = await w.webContents.printToPDF({
      printBackground: true,
      preferCSSPageSize: false,
      landscape: o.landscape,
      pageSize: pdfPageSize(o),
      margins: { ...o.margins },
      generateDocumentOutline: o.outline,
      generateTaggedPDF: o.tagged,
      displayHeaderFooter: Boolean(templates),
      headerTemplate: o.header ? printTemplateHtml(o.header, title) : '<span></span>',
      footerTemplate: o.footer ? printTemplateHtml(o.footer, title) : '<span></span>',
    });
    return new Uint8Array(pdf);
  });
}

async function renderImage(html: string, raw: unknown): Promise<Uint8Array | 'bad-request'> {
  const o = cleanImageOptions(raw);
  if (!o) return 'bad-request';
  // Without a height, start 16 px tall: the preferred size reports at
  // least the window's height, so only a short window reveals the
  // content's own height (there's no JavaScript to measure it with).
  const startHeight = o.height ?? 16;
  return withPage(
    html,
    { width: Math.round(o.width * o.scale), height: Math.round(startHeight * o.scale), offscreen: true },
    async (w, size) => {
      w.webContents.setZoomFactor(o.scale);
      if (o.height === undefined) {
        for (let i = 0; i < 20 && !size(); i++) await new Promise((r) => setTimeout(r, 25));
        const h = Math.min(Math.max(size()?.height ?? 600, 16), 16_384);
        w.setContentSize(Math.round(o.width * o.scale), Math.round(h * o.scale));
        await new Promise((r) => setTimeout(r, 100));
      }
      const image = await w.webContents.capturePage();
      return new Uint8Array(o.format === 'jpeg' ? image.toJPEG(90) : image.toPNG());
    },
  );
}

async function showPrintDialog(html: string, o: CleanPrintOptions): Promise<boolean> {
  return withPage(withTitle(withExactColors(html), o.title), { width: 816, height: 1056, offscreen: false }, (w) => {
    const title = o.title ?? '';
    // The system dialog takes plain-text header and footer lines; page
    // numbers are the dialog's own option there.
    const plain = (t: string | undefined): string | undefined =>
      t ? t.replace(/\{title\}/g, title).replace(/\{pages?\}/g, '').trim() || undefined : undefined;
    const pageSize =
      typeof o.pageSize === 'string'
        ? o.pageSize
        : { width: Math.round(o.pageSize.widthIn * MICRONS_PER_IN), height: Math.round(o.pageSize.heightIn * MICRONS_PER_IN) };
    return new Promise<boolean>((resolve) => {
      w.webContents.print(
        {
          silent: false,
          printBackground: true,
          landscape: o.landscape,
          pageSize,
          margins: {
            marginType: 'custom',
            top: Math.round(o.margins.top * CSS_PX_PER_IN),
            bottom: Math.round(o.margins.bottom * CSS_PX_PER_IN),
            left: Math.round(o.margins.left * CSS_PX_PER_IN),
            right: Math.round(o.margins.right * CSS_PX_PER_IN),
          },
          ...(plain(o.header) ? { header: plain(o.header) } : {}),
          ...(plain(o.footer) ? { footer: plain(o.footer) } : {}),
        },
        (success) => resolve(success),
      );
    });
  });
}

/** `host:plugin-print`. `req` = `{ pluginId, op: 'pdf' | 'image' | 'show', html, options }`. */
export async function pluginPrint(req: unknown): Promise<PluginPrintReply> {
  const r = (req && typeof req === 'object' ? req : null) as Record<string, unknown> | null;
  if (!r) return { ok: false, error: 'bad-request' };
  const { pluginId, op, html, options } = r;
  if (typeof pluginId !== 'string' || !pluginId || typeof html !== 'string') return { ok: false, error: 'bad-request' };
  if (op !== 'pdf' && op !== 'image' && op !== 'show') return { ok: false, error: 'bad-request' };
  if (html.length > PLUGIN_PRINT_HTML_MAX_CHARS) return { ok: false, error: 'too-large' };
  const printOpts = op === 'image' ? null : cleanPrintOptions(options);
  if (op !== 'image' && !printOpts) return { ok: false, error: 'bad-request' };
  if (busy.has(pluginId) || busy.size >= MAX_RENDERS) return { ok: false, error: 'busy' };
  busy.add(pluginId);
  try {
    if (op === 'show') return { ok: true, printed: await showPrintDialog(html, printOpts!) };
    const out = op === 'pdf' ? await renderPdf(html, printOpts!) : await renderImage(html, options);
    if (out === 'bad-request') return { ok: false, error: 'bad-request' };
    if (out.byteLength > PLUGIN_FILE_MAX_BYTES) return { ok: false, error: 'too-large' };
    return { ok: true, bytes: out };
  } catch (err) {
    console.error(`[plugins] print.pages (${op}) failed for ${pluginId}:`, err);
    return { ok: false, error: 'failed' };
  } finally {
    busy.delete(pluginId);
  }
}
