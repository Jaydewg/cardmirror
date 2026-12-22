import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { PluginSecretStore, type SecretCrypto } from '../../apps/desktop/src/plugin-keychain.js';

/** A stand-in keychain: reversible, and visibly not plaintext. */
function fakeCrypto(available = true): SecretCrypto & { on: boolean } {
  const c = {
    on: available,
    available: () => c.on,
    encrypt: (plain: string) => Buffer.from(`enc:${Buffer.from(plain).toString('base64')}`),
    decrypt: (data: Buffer) => {
      const s = data.toString();
      if (!s.startsWith('enc:')) throw new Error('bad');
      return Buffer.from(s.slice(4), 'base64').toString();
    },
  };
  return c;
}

describe('PluginSecretStore', () => {
  let dir: string;
  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'cm-keychain-'));
  });
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it('stores encrypted, reads back, lists keys (never values), clears', async () => {
    const store = new PluginSecretStore(() => dir, fakeCrypto());
    expect(await store.set('cite-check', 'apiKey', 'sk-123')).toEqual({ ok: true });
    expect(await store.get('cite-check', 'apiKey')).toBe('sk-123');
    expect(await store.get('cite-check', 'other')).toBeNull();
    expect(await store.get('someone-else', 'apiKey')).toBeNull();
    expect(await store.status('cite-check')).toEqual({ available: true, set: ['apiKey'] });
    const raw = await readFile(path.join(dir, 'cite-check.bin'), 'utf8');
    expect(raw).not.toContain('sk-123');
    expect(await store.set('cite-check', 'apiKey', '')).toEqual({ ok: true });
    expect(await store.get('cite-check', 'apiKey')).toBeNull();
    expect(await readdir(dir)).toEqual([]); // last key gone: file removed
  });

  it('without a keychain: refuses to store, never writes plaintext', async () => {
    const crypto = fakeCrypto(false);
    const store = new PluginSecretStore(() => dir, crypto);
    expect(await store.set('p', 'k', 'v')).toEqual({ ok: false, error: 'unavailable' });
    expect(await store.get('p', 'k')).toBeNull();
    expect(await store.status('p')).toEqual({ available: false, set: [] });
    expect(await readdir(dir)).toEqual([]);
  });

  it('rejects bad ids, keys and oversized values', async () => {
    const store = new PluginSecretStore(() => dir, fakeCrypto());
    expect(await store.set('../evil', 'k', 'v')).toEqual({ ok: false, error: 'bad-request' });
    expect(await store.set('p', 'bad key', 'v')).toEqual({ ok: false, error: 'bad-request' });
    expect(await store.set('p', 'k', 'x'.repeat(10_000))).toEqual({ ok: false, error: 'bad-request' });
    expect(await store.set('p', 'k', 5)).toEqual({ ok: false, error: 'bad-request' });
  });

  it('an unreadable file reads as empty', async () => {
    await writeFile(path.join(dir, 'p.bin'), 'garbage');
    const store = new PluginSecretStore(() => dir, fakeCrypto());
    expect(await store.get('p', 'k')).toBeNull();
    expect(await store.set('p', 'k', 'v')).toEqual({ ok: true });
    expect(await store.get('p', 'k')).toBe('v');
  });

  it('removeAll and prune drop a plugin’s secrets', async () => {
    const store = new PluginSecretStore(() => dir, fakeCrypto());
    await store.set('a', 'k', '1');
    await store.set('b', 'k', '2');
    await store.set('c', 'k', '3');
    await store.removeAll('a');
    expect(await store.get('a', 'k')).toBeNull();
    await store.prune(['b']);
    expect((await readdir(dir)).sort()).toEqual(['b.bin']);
  });
});
