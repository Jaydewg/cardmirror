// @vitest-environment jsdom
/** Beta-2 plugin API members outside api.doc: `files.open` and `api.secrets`. */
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

describe('files.open', () => {
  it('needs a user action, validates the path, and reports the host outcome', async () => {
    const openFile = vi.fn(async (p: string | null) => (p === '/gone.cmir' ? ('not-found' as const) : { docUid: 'new-1' }));
    const h = makeHarness({}, { openFile });
    h.register('opener', ['files.open']);
    const files = h.api('opener').files!;
    expect(await files.open!()).toEqual({ ok: false, error: 'needs-user-action' });
    notePluginActivation('opener', 'user');
    expect(await files.open!()).toEqual({ ok: true, docUid: 'new-1' });
    expect(openFile).toHaveBeenLastCalledWith(null);
    expect(await files.open!({ path: '/docs/a.cmir' })).toEqual({ ok: true, docUid: 'new-1' });
    expect(await files.open!({ path: '/gone.cmir' })).toEqual({ ok: false, error: 'not-found' });
    expect(await files.open!({ path: 'relative.cmir' })).toEqual({ ok: false, error: 'bad-request' });
    expect(await files.open!({ path: 'C:\\docs\\a.cmir' })).toEqual({ ok: true, docUid: 'new-1' });
  });

  it('without files.data the data methods are present but refused', () => {
    const h = makeHarness({}, {});
    h.register('opener', ['files.open']);
    const files = h.api('opener').files!;
    expect(typeof files.open).toBe('function');
    expect(() => files.get()).toThrow(/no longer granted|files\.data/);
  });

  it('is unavailable without a host hook', async () => {
    const h = makeHarness({}, {});
    h.register('opener', ['files.open']);
    notePluginActivation('opener', 'user');
    expect(await h.api('opener').files!.open!()).toEqual({ ok: false, error: 'unavailable' });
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
