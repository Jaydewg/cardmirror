/**
 * Per-plugin settings modal — opened from the gear on a plugin's row in
 * Settings → Plugins. Renders the controls the plugin declared in its
 * definition's `settings` array (shape enforced at registration, so the
 * rendering here can trust it) and applies every change immediately,
 * matching how the rest of the settings dialog behaves — the Done
 * button just closes. Rides the shared overlay stack so Escape closes
 * this modal alone, not the settings dialog under it.
 */
import { isTopOverlay, popOverlay, pushOverlay } from './overlay-stack.js';
import {
  pluginSecretDefs,
  pluginSettingsDefs,
  type PluginSecretDef,
  type PluginSettingDef,
  type PluginSettingValue,
} from './plugin-registry.js';
import { pluginSecretStatus, writePluginSecret } from './plugin-keychain.js';
import { getPluginSettingValue, setPluginSettingValue } from './plugin-settings.js';
import { captureFocusForDialog } from './text-prompt.js';
import { isBackdropClick } from './backdrop-click.js';

/** Live value for a declared def (the registry guarantees the key is
 *  declared here, so the undefined arm never fires in practice). */
function currentValue(pluginId: string, def: PluginSettingDef): PluginSettingValue {
  return getPluginSettingValue(pluginId, def.key) ?? def.default;
}

export function openPluginSettingsModal(pluginId: string, pluginName: string): void {
  const defs = pluginSettingsDefs(pluginId);
  const secrets = pluginSecretDefs(pluginId);
  if (defs.length === 0 && secrets.length === 0) return;

  const restoreFocus = captureFocusForDialog();
  const overlayToken = pushOverlay();
  const overlay = document.createElement('div');
  overlay.className = 'pmd-route-overlay';
  const dialog = document.createElement('div');
  dialog.className = 'pmd-route-dialog pmd-plugin-settings-dialog';

  const header = document.createElement('div');
  header.className = 'pmd-route-header';
  header.textContent = `${pluginName} settings`;
  dialog.appendChild(header);

  const rows = document.createElement('div');
  rows.className = 'pmd-plugin-settings-rows';
  for (const def of defs) rows.appendChild(buildRow(pluginId, def));
  if (secrets.length > 0) rows.appendChild(buildSecretRows(pluginId, secrets));
  dialog.appendChild(rows);

  const buttons = document.createElement('div');
  buttons.className = 'pmd-text-prompt-buttons';
  const done = document.createElement('button');
  done.type = 'button';
  done.className = 'pmd-text-prompt-ok';
  done.textContent = 'Done';
  buttons.appendChild(done);
  dialog.appendChild(buttons);

  const close = (): void => {
    overlay.remove();
    document.removeEventListener('keydown', onKey);
    popOverlay(overlayToken);
    restoreFocus();
  };
  done.addEventListener('click', close);
  overlay.appendChild(dialog);
  overlay.addEventListener('click', (e) => {
    if (isBackdropClick(e, overlay)) close();
  });
  const onKey = (e: KeyboardEvent): void => {
    if (e.key === 'Escape' && isTopOverlay(overlayToken)) {
      e.preventDefault();
      close();
    }
  };
  document.addEventListener('keydown', onKey);
  document.body.appendChild(overlay);
  setTimeout(() => {
    const first = rows.querySelector<HTMLElement>('input, select, textarea');
    (first ?? done).focus();
  }, 0);
}

function buildRow(pluginId: string, def: PluginSettingDef): HTMLElement {
  const row = document.createElement('div');
  row.className = 'pmd-plugin-settings-row';
  const label = document.createElement('label');
  label.className = 'pmd-plugin-settings-label';
  const title = document.createElement('span');
  title.className = 'pmd-plugin-settings-title';
  title.textContent = def.label;
  // A textarea beside the title would be a cramped sliver — the stacked
  // class lays multiline rows out full-width underneath instead.
  if (def.type === 'multiline') label.classList.add('pmd-plugin-settings-label-stacked');
  label.append(title, buildControl(pluginId, def));
  row.appendChild(label);
  if (def.description) {
    const desc = document.createElement('p');
    desc.className = 'pmd-settings-row-desc';
    desc.textContent = def.description;
    row.appendChild(desc);
  }
  return row;
}

function buildControl(pluginId: string, def: PluginSettingDef): HTMLElement {
  const current = currentValue(pluginId, def);
  switch (def.type) {
    case 'boolean': {
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.className = 'pmd-settings-toggle';
      input.checked = current === true;
      input.addEventListener('change', () => {
        setPluginSettingValue(pluginId, def.key, input.checked);
      });
      return input;
    }
    case 'text': {
      const input = document.createElement('input');
      input.type = 'text';
      input.className = 'pmd-settings-text';
      input.autocomplete = 'off';
      input.spellcheck = false;
      input.value = String(current);
      input.addEventListener('change', () => {
        setPluginSettingValue(pluginId, def.key, input.value);
      });
      return input;
    }
    case 'multiline': {
      const input = document.createElement('textarea');
      input.className = 'pmd-settings-text pmd-plugin-settings-multiline';
      input.spellcheck = false;
      input.rows = 6;
      input.value = String(current);
      input.addEventListener('change', () => {
        setPluginSettingValue(pluginId, def.key, input.value);
      });
      return input;
    }
    case 'number': {
      const input = document.createElement('input');
      input.type = 'number';
      input.className = 'pmd-settings-text';
      input.value = String(current);
      input.addEventListener('change', () => {
        const n = Number.parseFloat(input.value);
        if (Number.isFinite(n)) {
          setPluginSettingValue(pluginId, def.key, n);
        } else {
          // Unparseable entry: snap the field back to the live value
          // rather than storing garbage or silently keeping stale text.
          input.value = String(currentValue(pluginId, def));
        }
      });
      return input;
    }
    case 'select': {
      const select = document.createElement('select');
      select.className = 'pmd-settings-text pmd-plugin-settings-select';
      for (const option of def.options ?? []) {
        const opt = document.createElement('option');
        opt.value = option;
        opt.textContent = option;
        if (option === current) opt.selected = true;
        select.appendChild(opt);
      }
      select.addEventListener('change', () => {
        setPluginSettingValue(pluginId, def.key, select.value);
      });
      return select;
    }
  }
}

/** The declared secrets: a masked field per key that is never filled
 *  with the stored value, a Save button, and Clear once one is stored.
 *  Values go straight to the OS keychain (plugin-keychain.ts). Without a
 *  keychain the fields are disabled and say why. */
function buildSecretRows(pluginId: string, secrets: readonly PluginSecretDef[]): HTMLElement {
  const wrap = document.createElement('div');
  wrap.className = 'pmd-plugin-secrets';
  const note = document.createElement('p');
  note.className = 'pmd-settings-row-desc pmd-plugin-secrets-note';
  note.textContent = 'Stored encrypted with your computer’s keychain. Saved values are never shown again.';
  wrap.appendChild(note);
  const rows = secrets.map((def) => {
    const row = document.createElement('div');
    row.className = 'pmd-plugin-settings-row pmd-plugin-secret-row';
    row.dataset.secret = def.key;
    const label = document.createElement('label');
    label.className = 'pmd-plugin-settings-label';
    const title = document.createElement('span');
    title.className = 'pmd-plugin-settings-title';
    title.textContent = def.label;
    const state = document.createElement('span');
    state.className = 'pmd-plugin-secret-state';
    state.textContent = '…';
    title.append(' ', state);
    const input = document.createElement('input');
    input.type = 'password';
    input.className = 'pmd-settings-text';
    input.autocomplete = 'off';
    input.spellcheck = false;
    input.placeholder = 'Enter a new value';
    input.disabled = true;
    label.append(title, input);
    const save = document.createElement('button');
    save.type = 'button';
    save.className = 'pmd-route-cancel pmd-plugin-secret-save';
    save.textContent = 'Save';
    save.disabled = true;
    const clear = document.createElement('button');
    clear.type = 'button';
    clear.className = 'pmd-route-cancel pmd-plugin-secret-clear';
    clear.textContent = 'Clear';
    clear.hidden = true;
    const buttons = document.createElement('div');
    buttons.className = 'pmd-plugin-secret-buttons';
    buttons.append(save, clear);
    row.append(label, buttons);
    if (def.description) {
      const desc = document.createElement('p');
      desc.className = 'pmd-settings-row-desc';
      desc.textContent = def.description;
      row.appendChild(desc);
    }
    const show = (isSet: boolean): void => {
      state.textContent = isSet ? '(saved)' : '(not set)';
      clear.hidden = !isSet;
    };
    const write = async (value: string): Promise<void> => {
      save.disabled = true;
      const r = await writePluginSecret(pluginId, def.key, value);
      if (r.ok) {
        input.value = '';
        show(value !== '');
      } else {
        state.textContent = r.error === 'unavailable' ? '(no keychain: not saved)' : '(not saved)';
      }
      save.disabled = input.value === '';
    };
    input.addEventListener('input', () => {
      save.disabled = input.value === '';
    });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && input.value) {
        e.preventDefault();
        void write(input.value);
      }
    });
    save.addEventListener('click', () => void write(input.value));
    clear.addEventListener('click', () => void write(''));
    return { row, input, show, state };
  });
  for (const r of rows) wrap.appendChild(r.row);
  void pluginSecretStatus(pluginId).then((status) => {
    if (!status.available) {
      note.textContent =
        'Secrets need your computer’s keychain, which isn’t available here, so they can’t be saved. ' +
        '(On Linux, a keyring such as GNOME Keyring or KWallet provides it.)';
      for (const r of rows) r.state.textContent = '(unavailable)';
      return;
    }
    for (const r of rows) {
      r.input.disabled = false;
      r.show(status.set.includes(r.row.dataset.secret ?? ''));
    }
  });
  return wrap;
}
