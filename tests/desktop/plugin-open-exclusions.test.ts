// @vitest-environment node
// Folders plugins can't open (Settings → Plugins): plugin `files.open`
// with a `path` is refused inside a listed folder. See
// plugin-open-exclusions.ts for what it does and doesn't cover.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { promises as fs } from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';
import { app } from './_electron-stub.js';
import {
  addExcludedFolder,
  isOpenExcluded,
  listExcludedFolders,
  removeExcludedFolder,
  resetOpenExclusionsForTests,
} from '../../apps/desktop/src/plugin-open-exclusions.js';

let dir: string;
beforeEach(async () => {
  dir = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'cm-excl-')));
  (app as { __userData: string }).__userData = dir;
  resetOpenExclusionsForTests();
});
afterEach(async () => {
  resetOpenExclusionsForTests();
  await fs.rm(dir, { recursive: true, force: true });
});

const touch = async (p: string): Promise<string> => {
  await fs.mkdir(path.dirname(p), { recursive: true });
  await fs.writeFile(p, 'x');
  return p;
};

describe('plugin open exclusions', () => {
  it('excludes nothing by default', async () => {
    expect(await listExcludedFolders()).toEqual([]);
    expect(await isOpenExcluded(await touch(path.join(dir, 'a', 'aff.cmir')))).toBe(false);
  });

  it('excludes files in a listed folder and its subfolders, not siblings', async () => {
    const prep = path.join(dir, 'prep');
    await addExcludedFolder(prep);
    expect(await isOpenExcluded(await touch(path.join(prep, 'aff.cmir')))).toBe(true);
    expect(await isOpenExcluded(await touch(path.join(prep, 'deep', 'neg.docx')))).toBe(true);
    // A name that only starts with the folder's name is not inside it.
    expect(await isOpenExcluded(await touch(path.join(dir, 'prep-public', 'aff.cmir')))).toBe(false);
  });

  it('sees through `..` and symlinks', async () => {
    const prep = path.join(dir, 'prep');
    await addExcludedFolder(prep);
    const f = await touch(path.join(prep, 'aff.cmir'));
    expect(await isOpenExcluded(path.join(dir, 'other', '..', 'prep', 'aff.cmir'))).toBe(true);
    const link = path.join(dir, 'link.cmir');
    await fs.symlink(f, link);
    expect(await isOpenExcluded(link)).toBe(true);
    const dirLink = path.join(dir, 'alias');
    await fs.symlink(prep, dirLink, 'dir');
    expect(await isOpenExcluded(path.join(dirLink, 'aff.cmir'))).toBe(true);
  });

  it('is case-insensitive only where the file system is', async () => {
    const prep = path.join(dir, 'Prep');
    await addExcludedFolder(prep);
    const f = path.join(dir, 'prep', 'aff.cmir');
    const folds = process.platform === 'win32' || process.platform === 'darwin';
    expect(await isOpenExcluded(f)).toBe(folds);
  });

  it('dedupes, removes, and persists across restarts', async () => {
    const a = path.join(dir, 'a');
    const b = path.join(dir, 'b');
    await addExcludedFolder(a);
    await addExcludedFolder(b);
    expect(await addExcludedFolder(a + path.sep)).toEqual([a, b]);
    expect(await addExcludedFolder('relative/path')).toEqual([a, b]);
    resetOpenExclusionsForTests();
    expect(await listExcludedFolders()).toEqual([a, b]);
    expect(await removeExcludedFolder(a)).toEqual([b]);
    resetOpenExclusionsForTests();
    expect(await listExcludedFolders()).toEqual([b]);
  });

  it('treats a corrupt list as empty', async () => {
    await fs.writeFile(path.join(dir, 'plugin-open-exclusions.json'), '{not json');
    expect(await listExcludedFolders()).toEqual([]);
  });
});
