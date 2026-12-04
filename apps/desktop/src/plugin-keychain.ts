/**
 * Plugin secrets (`secrets` in a plugin definition, `api.secrets.get`),
 * main-process half.
 *
 * One file per plugin, `<userData>/plugin-keychain/<id>.bin`: a JSON map
 * of key → value, encrypted whole with the OS keychain (Electron's
 * `safeStorage`). When the keychain isn't available (some Linux desktops
 * without a keyring), nothing is stored: `set` fails `unavailable` and
 * `get` returns null. Never plaintext, never in localStorage, never in a
 * settings export.
 *
 * What this protects: secrets at rest on disk. What it doesn't: other
 * plugins, which run in the same renderer main world and could call the
 * bridge with another id — permissions are a consent contract, not a
 * sandbox (PLUGINS.md says so).
 *
 * No Electron import (the crypto and the directory are injected), so it
 * unit-tests in plain Node.
 */
import { promises as fs } from 'node:fs';
import path from 'node:path';

/** Same shapes as the renderer's (plugin-registry.ts). */
const ID_RE = /^[a-z0-9][a-z0-9-]*$/;
export const SECRET_KEY_RE = /^[a-zA-Z0-9][a-zA-Z0-9_-]*$/;
export const SECRET_KEY_MAX = 64;
/** Longest secret value (API keys and tokens, not documents). */
export const SECRET_VALUE_MAX = 8192;
/** Most secrets one plugin may store. */
export const MAX_SECRETS = 16;

export interface SecretCrypto {
  available(): boolean;
  encrypt(plain: string): Buffer;
  decrypt(data: Buffer): string;
}

export type SecretSetResult = { ok: true } | { ok: false; error: 'unavailable' | 'bad-request' };

const validId = (id: unknown): id is string => typeof id === 'string' && ID_RE.test(id) && id.length <= 64;
const validKey = (key: unknown): key is string =>
  typeof key === 'string' && key.length <= SECRET_KEY_MAX && SECRET_KEY_RE.test(key);

export class PluginSecretStore {
  constructor(
    private readonly dir: () => string,
    private readonly crypto: SecretCrypto,
  ) {}

  private file(id: string): string {
    return path.join(this.dir(), `${id}.bin`);
  }

  private async load(id: string): Promise<Record<string, string>> {
    let data: Buffer;
    try {
      data = await fs.readFile(this.file(id));
    } catch {
      return {};
    }
    try {
      const parsed: unknown = JSON.parse(this.crypto.decrypt(data));
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
      const out: Record<string, string> = {};
      for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
        if (validKey(k) && typeof v === 'string') out[k] = v;
      }
      return out;
    } catch {
      // Unreadable (keychain changed, file damaged): treat as empty; the
      // next set rewrites it.
      return {};
    }
  }

  private async save(id: string, map: Record<string, string>): Promise<void> {
    const file = this.file(id);
    if (Object.keys(map).length === 0) {
      await fs.rm(file, { force: true });
      return;
    }
    await fs.mkdir(this.dir(), { recursive: true });
    const tmp = `${file}.tmp`;
    await fs.writeFile(tmp, this.crypto.encrypt(JSON.stringify(map)), { mode: 0o600 });
    await fs.rename(tmp, file);
  }

  available(): boolean {
    try {
      return this.crypto.available();
    } catch {
      return false;
    }
  }

  /** Which keys hold a value (never the values), and whether storing
   *  works here. */
  async status(id: unknown): Promise<{ available: boolean; set: string[] }> {
    const available = this.available();
    if (!validId(id) || !available) return { available, set: [] };
    return { available, set: Object.keys(await this.load(id)).sort() };
  }

  async get(id: unknown, key: unknown): Promise<string | null> {
    if (!validId(id) || !validKey(key) || !this.available()) return null;
    const map = await this.load(id);
    return Object.prototype.hasOwnProperty.call(map, key) ? map[key]! : null;
  }

  /** Store a value; an empty string clears the key. */
  async set(id: unknown, key: unknown, value: unknown): Promise<SecretSetResult> {
    if (!validId(id) || !validKey(key) || typeof value !== 'string' || value.length > SECRET_VALUE_MAX) {
      return { ok: false, error: 'bad-request' };
    }
    if (!this.available()) return { ok: false, error: 'unavailable' };
    const map = await this.load(id);
    if (value === '') delete map[key];
    else {
      if (!(key in map) && Object.keys(map).length >= MAX_SECRETS) return { ok: false, error: 'bad-request' };
      map[key] = value;
    }
    await this.save(id, map);
    return { ok: true };
  }

  /** Forget every secret of a plugin (uninstall). */
  async removeAll(id: unknown): Promise<void> {
    if (!validId(id)) return;
    await fs.rm(this.file(id), { force: true });
  }

  /** Remove the secrets of plugins no longer installed. */
  async prune(installed: readonly string[]): Promise<void> {
    const keep = new Set(installed);
    let names: string[];
    try {
      names = await fs.readdir(this.dir());
    } catch {
      return;
    }
    for (const name of names) {
      const id = name.endsWith('.bin') ? name.slice(0, -4) : name.endsWith('.bin.tmp') ? name.slice(0, -8) : null;
      if (id !== null && !keep.has(id)) await fs.rm(path.join(this.dir(), name), { force: true });
    }
  }
}
