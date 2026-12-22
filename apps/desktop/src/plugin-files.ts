/**
 * `api.files.pick` / `api.files.save` (plugin permissions `files.pick`,
 * `files.save`), main-process half.
 *
 * Both always show a dialog: a plugin can read only the file the user
 * picks and write only where the user chooses. Neither takes a path.
 * This side is the authority on the rules in
 * src/editor/plugin-file-rules.ts: it re-checks the request, and checks
 * the name the user finally chose in the save dialog (renaming there
 * can't get around the program/installer refusal).
 *
 * The files touched here are NOT documents: no read scope is granted,
 * nothing joins recents, and the doc write guards don't apply.
 */
import { promises as fs } from 'node:fs';
import * as path from 'node:path';
import type { BrowserWindow, OpenDialogOptions, SaveDialogOptions } from 'electron';
import {
  PLUGIN_FILE_MAX_BYTES,
  cleanDescription,
  cleanExtensions,
  cleanFileName,
  refusedSaveName,
} from './plugin-file-rules.js';

export type PluginPickReply =
  | { ok: true; name: string; bytes: Uint8Array }
  | { ok: false; error: 'cancelled' | 'too-large' | 'unavailable' | 'bad-request' };

export type PluginSaveReply =
  | { ok: true; name: string }
  | { ok: false; error: 'cancelled' | 'too-large' | 'refused-type' | 'unavailable' | 'bad-request' };

/** The Electron pieces these handlers need, injected so they unit-test
 *  in plain Node. */
export interface PluginFileDeps {
  showOpenDialog(win: BrowserWindow | null, opts: OpenDialogOptions): Promise<{ canceled: boolean; filePaths: string[] }>;
  showSaveDialog(win: BrowserWindow | null, opts: SaveDialogOptions): Promise<{ canceled: boolean; filePath?: string }>;
  stat(p: string): Promise<{ size: number; isFile(): boolean }>;
  readFile(p: string): Promise<Uint8Array>;
  writeFile(p: string, bytes: Uint8Array): Promise<void>;
}

export const nodeFileDeps = (dialog: Electron.Dialog): PluginFileDeps => ({
  showOpenDialog: (win, opts) => (win ? dialog.showOpenDialog(win, opts) : dialog.showOpenDialog(opts)),
  showSaveDialog: (win, opts) => (win ? dialog.showSaveDialog(win, opts) : dialog.showSaveDialog(opts)),
  stat: (p) => fs.stat(p),
  readFile: async (p) => new Uint8Array(await fs.readFile(p)),
  writeFile: (p, bytes) => fs.writeFile(p, bytes),
});

const MAX_TITLE = 160;

function cleanTitle(raw: unknown): string | undefined {
  return typeof raw === 'string' && raw.trim() ? raw.replace(/[\r\n\t]+/g, ' ').trim().slice(0, MAX_TITLE) : undefined;
}

function filtersFor(extensions: string[], description: string | undefined): { name: string; extensions: string[] }[] {
  if (extensions.length === 0) return [];
  return [{ name: description ?? extensions.map((e) => e.toUpperCase()).join(', '), extensions }];
}

function asBytes(raw: unknown): Uint8Array | null {
  if (raw instanceof Uint8Array) return raw;
  if (raw instanceof ArrayBuffer) return new Uint8Array(raw);
  return null;
}

/** `files.pick`: `req` = `{ title?, extensions?, description?, maxBytes? }`. */
export async function pluginPickFile(
  win: BrowserWindow | null,
  req: unknown,
  deps: PluginFileDeps,
): Promise<PluginPickReply> {
  const r = (req && typeof req === 'object' ? req : null) as Record<string, unknown> | null;
  if (!r) return { ok: false, error: 'bad-request' };
  const extensions = cleanExtensions(r['extensions']);
  if (!extensions) return { ok: false, error: 'bad-request' };
  const maxRaw = r['maxBytes'];
  if (maxRaw !== undefined && (typeof maxRaw !== 'number' || !Number.isFinite(maxRaw) || maxRaw < 1)) {
    return { ok: false, error: 'bad-request' };
  }
  const maxBytes = Math.min(typeof maxRaw === 'number' ? Math.floor(maxRaw) : PLUGIN_FILE_MAX_BYTES, PLUGIN_FILE_MAX_BYTES);
  const result = await deps.showOpenDialog(win, {
    title: cleanTitle(r['title']),
    properties: ['openFile'],
    filters: filtersFor(extensions, cleanDescription(r['description'])),
  });
  if (result.canceled || result.filePaths.length === 0) return { ok: false, error: 'cancelled' };
  const file = result.filePaths[0]!;
  try {
    const st = await deps.stat(file);
    if (!st.isFile()) return { ok: false, error: 'unavailable' };
    if (st.size > maxBytes) return { ok: false, error: 'too-large' };
    const bytes = await deps.readFile(file);
    // The file may have grown between the stat and the read.
    if (bytes.byteLength > maxBytes) return { ok: false, error: 'too-large' };
    return { ok: true, name: path.basename(file), bytes };
  } catch (err) {
    console.error('[plugins] files.pick: reading the picked file failed:', err);
    return { ok: false, error: 'unavailable' };
  }
}

/** `files.save`: `req` = `{ title?, name, bytes, extensions? }`. */
export async function pluginSaveFile(
  win: BrowserWindow | null,
  req: unknown,
  deps: PluginFileDeps,
): Promise<PluginSaveReply> {
  const r = (req && typeof req === 'object' ? req : null) as Record<string, unknown> | null;
  if (!r) return { ok: false, error: 'bad-request' };
  const name = cleanFileName(r['name']);
  const extensions = cleanExtensions(r['extensions']);
  const bytes = asBytes(r['bytes']);
  if (!name || !extensions || !bytes) return { ok: false, error: 'bad-request' };
  if (bytes.byteLength > PLUGIN_FILE_MAX_BYTES) return { ok: false, error: 'too-large' };
  if (refusedSaveName(name, extensions)) return { ok: false, error: 'refused-type' };
  const result = await deps.showSaveDialog(win, {
    title: cleanTitle(r['title']),
    defaultPath: name,
    filters: filtersFor(extensions, undefined),
  });
  if (result.canceled || !result.filePath) return { ok: false, error: 'cancelled' };
  const chosen = path.basename(result.filePath);
  if (refusedSaveName(chosen, extensions)) return { ok: false, error: 'refused-type' };
  try {
    await deps.writeFile(result.filePath, bytes);
  } catch (err) {
    console.error('[plugins] files.save: writing failed:', err);
    return { ok: false, error: 'unavailable' };
  }
  return { ok: true, name: chosen };
}
