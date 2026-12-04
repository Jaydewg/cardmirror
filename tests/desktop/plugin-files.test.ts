/** Main-process half of `files.pick` / `files.save` (plugin-files.ts). */
import { describe, expect, it, vi } from 'vitest';
import { pluginPickFile, pluginSaveFile, type PluginFileDeps } from '../../apps/desktop/src/plugin-files.js';

const PDF = new Uint8Array([1, 2, 3, 4]);

function deps(over: Partial<PluginFileDeps> = {}): PluginFileDeps & { written: Map<string, Uint8Array> } {
  const written = new Map<string, Uint8Array>();
  return {
    written,
    showOpenDialog: vi.fn(async () => ({ canceled: false, filePaths: ['/home/u/1AC.pdf'] })),
    showSaveDialog: vi.fn(async () => ({ canceled: false, filePath: '/home/u/Out.pdf' })),
    stat: vi.fn(async () => ({ size: PDF.byteLength, isFile: () => true })),
    readFile: vi.fn(async () => PDF),
    writeFile: vi.fn(async (p: string, b: Uint8Array) => void written.set(p, b)),
    ...over,
  };
}

describe('pluginPickFile', () => {
  it('reads the picked file and filters the dialog', async () => {
    const d = deps();
    expect(await pluginPickFile(null, { title: 'T', extensions: ['pdf'], description: 'PDFs' }, d)).toEqual({
      ok: true,
      name: '1AC.pdf',
      bytes: PDF,
    });
    expect(d.showOpenDialog).toHaveBeenCalledWith(null, {
      title: 'T',
      properties: ['openFile'],
      filters: [{ name: 'PDFs', extensions: ['pdf'] }],
    });
  });

  it('reports cancel, size limits and bad requests', async () => {
    expect(await pluginPickFile(null, {}, deps({ showOpenDialog: async () => ({ canceled: true, filePaths: [] }) }))).toEqual({
      ok: false,
      error: 'cancelled',
    });
    expect(await pluginPickFile(null, { maxBytes: 2 }, deps())).toEqual({ ok: false, error: 'too-large' });
    expect(await pluginPickFile(null, { extensions: 'pdf' }, deps())).toEqual({ ok: false, error: 'bad-request' });
    expect(await pluginPickFile(null, null, deps())).toEqual({ ok: false, error: 'bad-request' });
    expect(
      await pluginPickFile(null, {}, deps({ stat: async () => ({ size: 1, isFile: () => false }) })),
    ).toEqual({ ok: false, error: 'unavailable' });
  });
});

describe('pluginSaveFile', () => {
  it('writes where the user chose', async () => {
    const d = deps();
    expect(await pluginSaveFile(null, { name: '1AC.pdf', bytes: PDF, extensions: ['pdf'] }, d)).toEqual({
      ok: true,
      name: 'Out.pdf',
    });
    expect(d.written.get('/home/u/Out.pdf')).toBe(PDF);
  });

  it('refuses a program name typed into the dialog, without writing', async () => {
    for (const chosen of ['/home/u/run.sh', '/home/u/x.deb', '/home/u/x.AppImage', '/home/u/.profile']) {
      const d = deps({ showSaveDialog: async () => ({ canceled: false, filePath: chosen }) });
      expect(await pluginSaveFile(null, { name: 'a.pdf', bytes: PDF }, d), chosen).toEqual({
        ok: false,
        error: 'refused-type',
      });
      expect(d.written.size).toBe(0);
    }
    const d = deps({ showSaveDialog: async () => ({ canceled: false, filePath: '/home/u/a.txt' }) });
    expect(await pluginSaveFile(null, { name: 'a.pdf', bytes: PDF, extensions: ['pdf'] }, d)).toEqual({
      ok: false,
      error: 'refused-type',
    });
  });

  it('refuses a refused suggestion before opening the dialog', async () => {
    const d = deps();
    expect(await pluginSaveFile(null, { name: 'setup.exe', bytes: PDF }, d)).toEqual({ ok: false, error: 'refused-type' });
    expect(d.showSaveDialog).not.toHaveBeenCalled();
  });

  it('reports cancel, bad requests and write failures', async () => {
    expect(
      await pluginSaveFile(null, { name: 'a.pdf', bytes: PDF }, deps({ showSaveDialog: async () => ({ canceled: true }) })),
    ).toEqual({ ok: false, error: 'cancelled' });
    expect(await pluginSaveFile(null, { name: 'a.pdf', bytes: 'x' }, deps())).toEqual({ ok: false, error: 'bad-request' });
    expect(await pluginSaveFile(null, { name: '', bytes: PDF }, deps())).toEqual({ ok: false, error: 'bad-request' });
    expect(
      await pluginSaveFile(
        null,
        { name: 'a.pdf', bytes: PDF },
        deps({
          writeFile: async () => {
            throw new Error('EACCES');
          },
        }),
      ),
    ).toEqual({ ok: false, error: 'unavailable' });
  });
});
