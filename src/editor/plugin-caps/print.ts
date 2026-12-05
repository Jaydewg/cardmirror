/**
 * `print.pages` → `api.print`: turn a page into a PDF or an image, or
 * open the system print dialog for it.
 *
 * A page is either the plugin's own HTML or part of an open document
 * (the selection, the whole document, or one heading's section),
 * serialized here the way Copy does it, in the user's own look. The
 * document source also needs `doc.read`, since the result carries the
 * document's text. Rendering happens in the desktop main process, in a
 * window that can't load anything but the page itself (no scripts, no
 * network, no local files): apps/desktop/src/plugin-print.ts. Option
 * rules are shared with main: ../plugin-file-rules.ts.
 */
import { collectHeadings, computeHeadingRange } from '../headings.js';
import {
  PLUGIN_PRINT_HTML_MAX_CHARS,
  cleanImageOptions,
  cleanPrintOptions,
  type PrintMargins,
  type PrintPageSize,
} from '../plugin-file-rules.js';
import { userActivationOpen } from '../plugin-permission-requests.js';
import { targetView, type CapabilityContext } from './context.js';

/** What to render: the plugin's own self-contained HTML (inline styles,
 *  `data:` images and fonts; nothing else loads), or part of an open
 *  document (focused unless `docUid` names another): the selection, all
 *  of it, or the section a heading starts (a card, an analytic unit, or
 *  a pocket / hat / block with everything under it). */
export type PluginPrintSource =
  | { html: string }
  | { doc: 'selection' | 'all' | { headingId: string }; docUid?: string };

/** Page layout for `toPdf` and `show`. Unknown fields are ignored. */
export interface PluginPrintPageOptions {
  source: PluginPrintSource;
  /** Default `'Letter'`. A custom size is in inches (1 to 100). */
  page?: PrintPageSize;
  landscape?: boolean;
  /** Inches, 0 to 4 each; default 0.75. */
  margins?: Partial<PrintMargins>;
  /** One line of plain text at the top / bottom of every page. `{page}`,
   *  `{pages}` and `{title}` are filled in (`show` leaves page numbers to
   *  the print dialog). */
  header?: string;
  footer?: string;
  /** The PDF's title (default: the document's name for a document
   *  source). */
  title?: string;
}

export interface PluginPrintPdfRequest extends PluginPrintPageOptions {
  /** Bookmarks from the page's headings (h1–h4: pockets, hats, blocks,
   *  tags in a document source). */
  outline?: boolean;
  /** An accessible (tagged) PDF. */
  tagged?: boolean;
}

export interface PluginPrintImageRequest {
  source: PluginPrintSource;
  /** CSS pixels, 16 to 4096. */
  width: number;
  /** CSS pixels, 16 to 16384. Default: the page's full height. */
  height?: number;
  /** Default `'png'`. */
  format?: 'png' | 'jpeg';
  /** Device pixels per CSS pixel, 1 to 4. Default 1. */
  scale?: number;
}

export type PluginPrintError =
  | 'busy'
  | 'too-large'
  | 'failed'
  | 'no-doc'
  | 'needs-permission'
  | 'needs-user-action'
  | 'unavailable'
  | 'bad-request';

export type PluginPrintBytesResult = { ok: true; bytes: Uint8Array } | { ok: false; error: PluginPrintError };
/** `printed`: false when the user cancelled the print dialog. */
export type PluginPrintShowResult = { ok: true; printed: boolean } | { ok: false; error: PluginPrintError };

/** `print.pages` permission. Rendering a document source also needs
 *  `doc.read` (`needs-permission` otherwise). Results are at most 64 MB.
 *  One render per plugin at a time (`busy`). Desktop only: `unavailable`
 *  on the web. */
export interface PluginPrintApi {
  toPdf(req: PluginPrintPdfRequest): Promise<PluginPrintBytesResult>;
  toImage(req: PluginPrintImageRequest): Promise<PluginPrintBytesResult>;
  /** Open the system print dialog. Only within 10 seconds of the user
   *  using this plugin (`needs-user-action`). */
  show(req: PluginPrintPageOptions): Promise<PluginPrintShowResult>;
}

/** What the renderer hands the host (PluginApiDeps.printPages). */
export interface PrintPagesRequest {
  pluginId: string;
  op: 'pdf' | 'image' | 'show';
  html: string;
  /** The plugin's options, minus `source` (re-checked by the host). */
  options: Record<string, unknown>;
}

export type PrintPagesReply =
  | { ok: true; bytes: Uint8Array }
  | { ok: true; printed: boolean }
  | { ok: false; error: PluginPrintError };

export const PRINT_PERMISSION = 'print.pages';

type Resolved = { html: string; title?: string } | { error: PluginPrintError };

export function buildPrintApi(ctx: CapabilityContext): PluginPrintApi | undefined {
  if (!ctx.granted.has(PRINT_PERMISSION)) return undefined;
  const { pluginId, deps, granted } = ctx;
  const holds = (p: string): boolean => (deps.isGranted ? deps.isGranted(pluginId, p) : granted.has(p));

  const resolveSource = (raw: unknown): Resolved => {
    if (!raw || typeof raw !== 'object') return { error: 'bad-request' };
    const src = raw as Record<string, unknown>;
    if ('html' in src) {
      if (typeof src['html'] !== 'string') return { error: 'bad-request' };
      if (src['html'].length > PLUGIN_PRINT_HTML_MAX_CHARS) return { error: 'too-large' };
      return { html: src['html'] };
    }
    const which = src['doc'];
    if (which === undefined) return { error: 'bad-request' };
    if (!holds('doc.read')) return { error: 'needs-permission' };
    const docUid = src['docUid'] != null ? String(src['docUid']) : undefined;
    const hit = targetView(deps, docUid);
    if (!hit) return { error: 'no-doc' };
    if (!deps.rangeHtml) return { error: 'unavailable' };
    const doc = hit.view.state.doc;
    let from: number;
    let to: number;
    if (which === 'all') {
      from = 0;
      to = doc.content.size;
    } else if (which === 'selection') {
      ({ from, to } = hit.view.state.selection);
      if (from === to) return { error: 'bad-request' };
    } else if (which && typeof which === 'object' && typeof (which as { headingId?: unknown }).headingId === 'string') {
      const id = (which as { headingId: string }).headingId;
      const entry = collectHeadings(doc, { skipCite: true }).find((e) => e.id === id && e.zonePos == null);
      const range = entry ? computeHeadingRange(doc, entry) : null;
      if (!range) return { error: 'no-doc' };
      ({ from, to } = range);
    } else {
      return { error: 'bad-request' };
    }
    const ident = docUid == null ? deps.getDocIdentity() : deps.docIdentityForUid?.(hit.uid) ?? null;
    const title = ident?.docTitle ?? 'Untitled';
    const html = deps.rangeHtml(hit.view, from, to, title);
    if (html.length > PLUGIN_PRINT_HTML_MAX_CHARS) return { error: 'too-large' };
    return { html, title };
  };

  const run = async (
    op: PrintPagesRequest['op'],
    req: unknown,
  ): Promise<PrintPagesReply> => {
    if (!req || typeof req !== 'object') return { ok: false, error: 'bad-request' };
    const { source, ...options } = req as Record<string, unknown>;
    // Check the options before serializing anything.
    if (op === 'image' ? !cleanImageOptions(options) : !cleanPrintOptions(options)) {
      return { ok: false, error: 'bad-request' };
    }
    if (op === 'show' && !userActivationOpen(pluginId)) return { ok: false, error: 'needs-user-action' };
    const resolved = resolveSource(source);
    if ('error' in resolved) return { ok: false, error: resolved.error };
    if (!deps.printPages) return { ok: false, error: 'unavailable' };
    if (resolved.title && options['title'] === undefined) options['title'] = resolved.title;
    return deps.printPages({ pluginId, op, html: resolved.html, options });
  };

  return Object.freeze({
    toPdf: (req: PluginPrintPdfRequest) => run('pdf', req) as Promise<PluginPrintBytesResult>,
    toImage: (req: PluginPrintImageRequest) => run('image', req) as Promise<PluginPrintBytesResult>,
    show: (req: PluginPrintPageOptions) => run('show', req) as Promise<PluginPrintShowResult>,
  });
}
