/**
 * Plugin secrets, renderer half: `api.secrets.get` and the settings
 * modal's secret rows talk to main's OS-keychain store
 * (apps/desktop/src/plugin-keychain.ts) through these. A plugin can only
 * read keys it declared in its definition's `secrets` list. Values never
 * touch localStorage, and the modal never shows a stored value back.
 */
import { getElectronHost } from './host/index.js';
import { pluginSecretDefs } from './plugin-registry.js';

/** What `api.secrets` offers (feature id `plugin.secrets`). */
export interface PluginSecretsApi {
  /** The value the user entered for a secret declared in the
   *  definition's `secrets`, or null: not entered, not declared, no OS
   *  keychain on this computer, or not the desktop app. Read it when you
   *  need it rather than caching it in storage. */
  get(key: string): Promise<string | null>;
}

const declares = (pluginId: string, key: unknown): key is string =>
  typeof key === 'string' && pluginSecretDefs(pluginId).some((d) => d.key === key);

export async function readPluginSecret(pluginId: string, key: unknown): Promise<string | null> {
  if (!declares(pluginId, key)) return null;
  const host = getElectronHost();
  if (!host?.pluginSecretGet) return null;
  try {
    const v = await host.pluginSecretGet(pluginId, key);
    return typeof v === 'string' ? v : null;
  } catch {
    return null;
  }
}

/** Whether storing works here, and which declared keys hold a value. */
export async function pluginSecretStatus(pluginId: string): Promise<{ available: boolean; set: string[] }> {
  const host = getElectronHost();
  if (!host?.pluginSecretStatus) return { available: false, set: [] };
  try {
    const s = await host.pluginSecretStatus(pluginId);
    return { available: s.available === true, set: Array.isArray(s.set) ? s.set.filter((k) => declares(pluginId, k)) : [] };
  } catch {
    return { available: false, set: [] };
  }
}

/** Store (or, with '', clear) a declared secret. */
export async function writePluginSecret(
  pluginId: string,
  key: string,
  value: string,
): Promise<{ ok: true } | { ok: false; error: 'unavailable' | 'bad-request' }> {
  if (!declares(pluginId, key)) return { ok: false, error: 'bad-request' };
  const host = getElectronHost();
  if (!host?.pluginSecretSet) return { ok: false, error: 'unavailable' };
  try {
    return await host.pluginSecretSet(pluginId, key, value);
  } catch {
    return { ok: false, error: 'unavailable' };
  }
}

export function buildSecretsApi(pluginId: string): PluginSecretsApi {
  return Object.freeze({ get: (key: string) => readPluginSecret(pluginId, key) });
}
