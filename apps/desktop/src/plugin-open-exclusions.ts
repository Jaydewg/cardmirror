/**
 * Folders plugins can't open by path (Settings → Plugins).
 *
 * `api.files.open({ path })` opens a document without a picker. The user
 * can list folders here (a private prep folder, a team drive) that no
 * plugin may open that way. A refused open answers `not-found`, the
 * same as a missing file, so a plugin learns nothing about what's there.
 *
 * The picker form isn't covered (the user chose the file), and neither
 * are documents the user opens themselves: once open, a plugin with
 * `doc.read` can read them like any other. Like read-scope.ts this is
 * defense-in-depth, not a sandbox: plugins are full-trust in the
 * renderer. Folders are only ADDED through a main-side folder dialog.
 *
 * Comparisons are realpath-canonical (symlinks and `..` resolved) and
 * case-insensitive on Windows/macOS, using read-scope's helpers.
 */
import { app } from 'electron';
import { promises as fs } from 'node:fs';
import * as path from 'node:path';
import { fold, realOrRaw, within } from './read-scope.js';

const FILE_NAME = 'plugin-open-exclusions.json';

let folders: string[] | null = null;
let loading: Promise<string[]> | null = null;

function filePath(): string {
  return path.join(app.getPath('userData'), FILE_NAME);
}

function load(): Promise<string[]> {
  if (folders) return Promise.resolve(folders);
  if (!loading) {
    loading = (async () => {
      let list: string[] = [];
      try {
        const raw = JSON.parse(await fs.readFile(filePath(), 'utf8')) as { folders?: unknown };
        if (Array.isArray(raw.folders)) {
          list = raw.folders.filter((f): f is string => typeof f === 'string' && path.isAbsolute(f));
        }
      } catch {
        /* missing or unreadable: no exclusions */
      }
      folders = list;
      return list;
    })();
  }
  return loading;
}

async function save(list: string[]): Promise<void> {
  folders = list;
  const finalPath = filePath();
  const tmp = `${finalPath}.tmp`;
  await fs.writeFile(tmp, JSON.stringify({ version: 1, folders: list }, null, 2), { mode: 0o600 });
  await fs.rename(tmp, finalPath);
}

/** The excluded folders, as the user picked them. */
export async function listExcludedFolders(): Promise<string[]> {
  return [...(await load())];
}

/** Add `folder` (absolute). Already listed (after folding): no change. */
export async function addExcludedFolder(folder: string): Promise<string[]> {
  const list = await load();
  if (typeof folder !== 'string' || !path.isAbsolute(folder)) return [...list];
  const clean = path.resolve(folder); // drops `..` and trailing separators
  const key = fold(clean);
  if (list.some((f) => fold(f) === key)) return [...list];
  await save([...list, clean]);
  return [...folders!];
}

/** Remove `folder` (matched after folding). */
export async function removeExcludedFolder(folder: string): Promise<string[]> {
  const list = await load();
  if (typeof folder !== 'string' || !folder) return [...list];
  const key = fold(path.resolve(folder));
  const next = list.filter((f) => fold(path.resolve(f)) !== key);
  if (next.length !== list.length) await save(next);
  return [...folders!];
}

/** Is `p` inside an excluded folder? Checks both the path as given and
 *  its canonical form against both forms of every folder. */
export async function isOpenExcluded(p: string): Promise<boolean> {
  const list = await load();
  if (!list.length) return false;
  const candidates = [fold(path.resolve(p)), fold(await realOrRaw(p))];
  for (const f of list) {
    const bases = [fold(f), fold(await realOrRaw(f))];
    if (candidates.some((c) => bases.some((b) => within(c, b)))) return true;
  }
  return false;
}

/** Test hook: forget the cached list. */
export function resetOpenExclusionsForTests(): void {
  folders = null;
  loading = null;
}
