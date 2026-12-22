// @vitest-environment jsdom
/** Beta-2 plugin API members: `doc.open` and `api.secrets`. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../src/editor/toast.js', () => ({ showToast: vi.fn() }));

const hostMock = vi.hoisted(() => ({ host: null as Record<string, unknown> | null }));
vi.mock('../../src/editor/host/index.js', async (orig) => ({
  ...(await orig<typeof import('../../src/editor/host/index.js')>()),
  getElectronHost: () => hostMock.host,
}));

import { createPluginApi } from '../../src/editor/plugin-api.js';
import {
  installPluginRegistry,
  registerPluginDefinition,
  resetPluginRegistryForTests,
  sanitizeSecretDefs,
  setPluginConsent,
} from '../../src/editor/plugin-registry.js';
import {
  notePluginActivation,
  resetPluginPermissionRequestsForTests,
} from '../../src/editor/plugin-permission-requests.js';
import { supportsId } from '../../src/editor/plugin-permissions.js';
import { makeHarness } from './_plugin-harness.js';

beforeEach(() => {
  resetPluginPermissionRequestsForTests();
  hostMock.host = null;
});
afterEach(() => {
  resetPluginRegistryForTests();
});

describe('doc.open', () => {
  it('needs a user action, validates the path, and reports the host outcome', async () => {
    const openFile = vi.fn(async (p: string | null) => (p === '/gone.cmir' ? ('not-found' as const) : { docUid: 'new-1' }));
    const h = makeHarness({}, { openFile });
    h.register('opener', ['doc.open']);
    const doc = h.api('opener').doc!;
    expect(await doc.open!()).toEqual({ ok: false, error: 'needs-user-action' });
    notePluginActivation('opener', 'user');
    expect(await doc.open!()).toEqual({ ok: true, docUid: 'new-1' });
    expect(openFile).toHaveBeenLastCalledWith(null);
    expect(await doc.open!({ path: '/docs/a.cmir' })).toEqual({ ok: true, docUid: 'new-1' });
    expect(await doc.open!({ path: '/gone.cmir' })).toEqual({ ok: false, error: 'not-found' });
    expect(await doc.open!({ path: 'relative.cmir' })).toEqual({ ok: false, error: 'bad-request' });
    expect(await doc.open!({ path: 'C:\\docs\\a.cmir' })).toEqual({ ok: true, docUid: 'new-1' });
  });

  it('lives on api.doc alone: no files namespace, no other doc methods', () => {
    const h = makeHarness({}, {});
    h.register('opener', ['doc.open']);
    const api = h.api('opener');
    expect(api.files).toBeUndefined();
    expect(Object.keys(api.doc!)).toEqual(['open']);
  });

  it('is unavailable without a host hook', async () => {
    const h = makeHarness({}, {});
    h.register('opener', ['doc.open']);
    notePluginActivation('opener', 'user');
    expect(await h.api('opener').doc!.open!()).toEqual({ ok: false, error: 'unavailable' });
  });
});

describe('secrets', () => {
  it('sanitizes declarations (off-shape dropped, never fatal)', () => {
    expect(
      sanitizeSecretDefs([
        { key: 'apiKey', label: 'API key', description: 'From the dashboard' },
        { key: 'apiKey', label: 'dup' },
        { key: 'bad key', label: 'x' },
        { key: 'noLabel' },
        'junk',
      ]),
    ).toEqual([{ key: 'apiKey', label: 'API key', description: 'From the dashboard' }]);
    expect(sanitizeSecretDefs('nope')).toEqual([]);
    expect(supportsId('plugin.secrets')).toBe(true);
  });

  it('api.secrets.get reads only declared keys, through the host', async () => {
    const pluginSecretGet = vi.fn(async (_id: string, key: string) => (key === 'apiKey' ? 'sk-1' : null));
    hostMock.host = { pluginSecretGet };
    installPluginRegistry((id, grant) =>
      createPluginApi(id, { appVersion: 't', getView: () => null, findViewForDocId: () => null, getDocIdentity: () => null, ensureDocId: () => null }, grant),
    );
    let api: { secrets?: { get(k: string): Promise<string | null> } } | null = null;
    setPluginConsent('keyed', []);
    const res = registerPluginDefinition({
      id: 'keyed',
      name: 'Keyed',
      apiVersion: 1,
      secrets: [{ key: 'apiKey', label: 'API key' }],
      commands: [{ id: 'keyed.go', label: 'Go', run: (a) => void (api = a) }],
    });
    expect(res.ok).toBe(true);
    const { runPluginCommand } = await import('../../src/editor/plugin-registry.js');
    runPluginCommand('keyed.go');
    await Promise.resolve();
    expect(await api!.secrets!.get('apiKey')).toBe('sk-1');
    expect(await api!.secrets!.get('undeclared')).toBeNull();
    expect(pluginSecretGet).toHaveBeenCalledTimes(1);
    hostMock.host = null; // web / no bridge
    expect(await api!.secrets!.get('apiKey')).toBeNull();
  });

  it('an unknown setting type still rejects, but `secrets` never does', () => {
    installPluginRegistry((id, grant) =>
      createPluginApi(id, { appVersion: 't', getView: () => null, findViewForDocId: () => null, getDocIdentity: () => null, ensureDocId: () => null }, grant),
    );
    const res = registerPluginDefinition({
      id: 'lenient',
      name: 'L',
      apiVersion: 1,
      secrets: [{ nonsense: true }] as never,
      commands: [{ id: 'lenient.go', label: 'Go', run: () => {} }],
    });
    expect(res.ok).toBe(true);
  });
});
