/**
 * Rules shared by the renderer and the desktop main process for
 * `files.pick`, `files.save` and `print.pages` (plugin-caps/files.ts,
 * plugin-caps/print.ts; apps/desktop/src/plugin-files.ts,
 * apps/desktop/src/plugin-print.ts). Dependency-free; main keeps a copy
 * of everything below this comment (apps/desktop/src/plugin-file-rules.ts,
 * held identical by a parity test), so both sides enforce exactly the
 * same rules: main is the
 * authority (it sees the name the user finally chose), the renderer
 * checks first so a bad request never opens a dialog, and the web
 * edition, which has no main process, still gets the same rules.
 */

/** The largest file `files.pick` reads and `files.save` writes, and the
 *  largest PDF or image `print.pages` returns. */
export const PLUGIN_FILE_MAX_BYTES = 64 * 1024 * 1024;
/** The largest page `print.pages` renders from plugin HTML. */
export const PLUGIN_PRINT_HTML_MAX_CHARS = 32 * 1024 * 1024;
/** How long one render may take before it fails. */
export const PLUGIN_PRINT_TIMEOUT_MS = 60_000;

const MAX_EXTENSIONS = 16;
const EXTENSION_RE = /^[a-z0-9]{1,16}$/;
const MAX_NAME = 255;
const MAX_DESCRIPTION = 80;

/** File-name suffixes `files.save` refuses: programs, scripts, launchers,
 *  libraries and package/installer formats, which a plugin could
 *  otherwise talk a user into saving somewhere they'd run them. Compared
 *  lowercased against the end of the name; multi-part suffixes
 *  (`pkg.tar.zst`, Arch's pacman packages) are listed whole. */
export const REFUSED_SAVE_SUFFIXES: readonly string[] = Object.freeze([
  // Windows programs, scripts and launchers
  'exe', 'com', 'scr', 'pif', 'bat', 'cmd', 'ps1', 'psm1', 'vbs', 'vbe', 'js', 'jse', 'wsf', 'wsh', 'hta',
  'msi', 'msp', 'mst', 'msix', 'msixbundle', 'appx', 'appxbundle', 'appinstaller', 'appref-ms', 'cpl',
  'msc', 'reg', 'scf', 'lnk', 'url', 'inf', 'dll', 'sys',
  // macOS
  'app', 'command', 'tool', 'dmg', 'pkg', 'mpkg', 'workflow', 'webloc', 'dylib', 'kext',
  // Linux and other Unix
  'sh', 'bash', 'zsh', 'csh', 'ksh', 'fish', 'desktop', 'run', 'so', 'deb', 'rpm', 'snap', 'flatpak',
  'flatpakref', 'flatpakrepo', 'appimage', 'pkg.tar.zst', 'pkg.tar.xz', 'pkg.tar.gz', 'pkg.tar',
  // Cross-platform
  'jar', 'apk', 'xpi', 'crx',
]);

/** Extensions for a file dialog's filter: lowercased, without the dot,
 *  letters and digits only; anything else is dropped. Null when `raw` is
 *  present but not an array of strings (a bad request). */
export function cleanExtensions(raw: unknown): string[] | null {
  if (raw === undefined) return [];
  if (!Array.isArray(raw)) return null;
  const out: string[] = [];
  for (const e of raw) {
    if (typeof e !== 'string') return null;
    const ext = e.trim().toLowerCase().replace(/^\.+/, '');
    if (!EXTENSION_RE.test(ext)) return null;
    if (!out.includes(ext)) out.push(ext);
    if (out.length > MAX_EXTENSIONS) return null;
  }
  return out;
}

/** A dialog filter label: one line, at most 80 characters. */
export function cleanDescription(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const s = raw.replace(/[\r\n\t]+/g, ' ').trim();
  return s ? s.slice(0, MAX_DESCRIPTION) : undefined;
}

/** The base name of a suggested file name: path parts and control
 *  characters dropped. Null when nothing usable is left. */
export function cleanFileName(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const base = raw.split(/[\\/]/).pop() ?? '';
  // eslint-disable-next-line no-control-regex
  const s = base.replace(/[\u0000-\u001f\u007f]/g, '').trim();
  if (!s || s === '.' || s === '..' || s.length > MAX_NAME) return null;
  return s;
}

/** Why `files.save` refuses a name, or null when it may be written.
 *  Checked on the suggested name AND on the name the user finally chose
 *  in the dialog, so renaming there can't get around it:
 *   - `refused-type`: a program or installer suffix
 *     (`REFUSED_SAVE_SUFFIXES`), a hidden name (`.bashrc`), a Windows
 *     stream name (`a.pdf:x`), or, when the request listed `extensions`,
 *     an extension outside that list.
 *  Trailing dots and spaces are ignored, as Windows ignores them. */
export function refusedSaveName(name: string, allowed: readonly string[] = []): 'refused-type' | null {
  const n = name.replace(/[. ]+$/, '').toLowerCase();
  if (!n || n.startsWith('.') || n.includes(':')) return 'refused-type';
  for (const suffix of REFUSED_SAVE_SUFFIXES) {
    if (n.endsWith(`.${suffix}`)) return 'refused-type';
  }
  if (allowed.length > 0) {
    const ext = /\.([^.]+)$/.exec(n)?.[1];
    if (!ext || !allowed.includes(ext)) return 'refused-type';
  }
  return null;
}

// ── print.pages ──────────────────────────────────────────────────────

export type PrintPageSize = 'Letter' | 'A4' | 'Legal' | { widthIn: number; heightIn: number };

export interface PrintMargins {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

/** Validated `toPdf` / `show` options, inches throughout. */
export interface CleanPrintOptions {
  pageSize: PrintPageSize;
  landscape: boolean;
  margins: PrintMargins;
  outline: boolean;
  tagged: boolean;
  header?: string;
  footer?: string;
  title?: string;
}

/** Validated `toImage` options, CSS pixels. */
export interface CleanImageOptions {
  width: number;
  height?: number;
  format: 'png' | 'jpeg';
  scale: number;
}

const MAX_TEMPLATE = 200;
const MAX_TITLE = 200;
const DEFAULT_MARGINS: PrintMargins = Object.freeze({ top: 0.75, bottom: 0.75, left: 0.75, right: 0.75 });
/** Room `header` / `footer` need: a margin under this grows to it. */
const TEMPLATE_MARGIN_IN = 0.5;

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

function cleanPageSize(raw: unknown): PrintPageSize | null {
  if (raw === undefined) return 'Letter';
  if (raw === 'Letter' || raw === 'A4' || raw === 'Legal') return raw;
  if (raw && typeof raw === 'object') {
    const { widthIn, heightIn } = raw as { widthIn?: unknown; heightIn?: unknown };
    if (finite(widthIn) && finite(heightIn) && widthIn >= 1 && widthIn <= 100 && heightIn >= 1 && heightIn <= 100) {
      return { widthIn, heightIn };
    }
  }
  return null;
}

function cleanMargins(raw: unknown): PrintMargins | null {
  if (raw === undefined) return { ...DEFAULT_MARGINS };
  if (!raw || typeof raw !== 'object') return null;
  const out = { ...DEFAULT_MARGINS };
  for (const side of ['top', 'bottom', 'left', 'right'] as const) {
    const v = (raw as Record<string, unknown>)[side];
    if (v === undefined) continue;
    if (!finite(v) || v < 0 || v > 4) return null;
    out[side] = v;
  }
  return out;
}

function cleanTemplate(raw: unknown): string | undefined | null {
  if (raw === undefined) return undefined;
  if (typeof raw !== 'string') return null;
  const s = raw.replace(/[\r\n\t]+/g, ' ').trim();
  return s ? s.slice(0, MAX_TEMPLATE) : undefined;
}

/** `toPdf` / `show` options, or null when any given value is invalid.
 *  Unknown fields are ignored. */
export function cleanPrintOptions(raw: unknown): CleanPrintOptions | null {
  const r = (raw ?? {}) as Record<string, unknown>;
  if (typeof r !== 'object') return null;
  const pageSize = cleanPageSize(r['page']);
  const margins = cleanMargins(r['margins']);
  const header = cleanTemplate(r['header']);
  const footer = cleanTemplate(r['footer']);
  if (!pageSize || !margins || header === null || footer === null) return null;
  for (const flag of ['landscape', 'outline', 'tagged'] as const) {
    if (r[flag] !== undefined && typeof r[flag] !== 'boolean') return null;
  }
  if (r['title'] !== undefined && typeof r['title'] !== 'string') return null;
  if (header) margins.top = Math.max(margins.top, TEMPLATE_MARGIN_IN);
  if (footer) margins.bottom = Math.max(margins.bottom, TEMPLATE_MARGIN_IN);
  const title = typeof r['title'] === 'string' ? r['title'].replace(/[\r\n\t]+/g, ' ').trim().slice(0, MAX_TITLE) : '';
  return {
    pageSize,
    landscape: r['landscape'] === true,
    margins,
    outline: r['outline'] === true,
    tagged: r['tagged'] === true,
    ...(header ? { header } : {}),
    ...(footer ? { footer } : {}),
    ...(title ? { title } : {}),
  };
}

/** `toImage` options, or null when any given value is invalid. */
export function cleanImageOptions(raw: unknown): CleanImageOptions | null {
  const r = (raw ?? {}) as Record<string, unknown>;
  if (typeof r !== 'object') return null;
  const { width, height, format, scale } = r;
  if (!finite(width) || width < 16 || width > 4096) return null;
  if (height !== undefined && (!finite(height) || height < 16 || height > 16384)) return null;
  if (format !== undefined && format !== 'png' && format !== 'jpeg') return null;
  if (scale !== undefined && (!finite(scale) || scale < 1 || scale > 4)) return null;
  return {
    width: Math.round(width),
    ...(finite(height) ? { height: Math.round(height) } : {}),
    format: format === 'jpeg' ? 'jpeg' : 'png',
    scale: finite(scale) ? scale : 1,
  };
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

/** A plain-text header/footer template as Chromium's print template
 *  HTML: the text escaped, `{page}` / `{pages}` / `{title}` filled in.
 *  Plugins never supply template HTML of their own. */
export function printTemplateHtml(template: string, title: string): string {
  const parts = template.split(/(\{page\}|\{pages\}|\{title\})/);
  const body = parts
    .map((p) =>
      p === '{page}'
        ? '<span class="pageNumber"></span>'
        : p === '{pages}'
          ? '<span class="totalPages"></span>'
          : p === '{title}'
            ? escapeHtml(title)
            : escapeHtml(p),
    )
    .join('');
  return `<div style="font-size:9pt;font-family:sans-serif;width:100%;text-align:center;color:#444">${body}</div>`;
}

/** Whether the print window may load `url`: only its own page and
 *  `data:` URLs (inline images and fonts). Everything else (the web,
 *  local files, other schemes) is refused, so nothing outside the page
 *  can end up in the bytes handed back to the plugin. */
export function printRequestAllowed(url: string, pageUrl: string): boolean {
  return url === pageUrl || url.startsWith('data:');
}
