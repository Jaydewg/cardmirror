/**
 * The Texture part of the Theme colors row in Settings → Appearance,
 * under the picker: one choice of texture for the chrome bars (None,
 * the theme's Grain, a Dots / Grid / Linen pattern, or the user's own
 * image) and one Texture slider for whichever is chosen. The slider's
 * right-click menu lifts the readability limit on patterns and images.
 * Palettes live in the picker's preset swatches (app-theme-extras.ts).
 *
 * Like the picker, every change is written to the `appTheme` setting
 * at once. The image's own settings (fit, light/dark match, the
 * readability limit) are separate keys, read and written here directly.
 */

import { settings, type ChromeTextureMatch } from './settings.js';
import {
  DEFAULT_GRAIN,
  textureStrengthOf,
  type ExtendedAppTheme,
  type ThemeTexture,
} from './app-theme-extras.js';
import { grainImage } from './app-theme.js';
import {
  isUserDark,
  onReadableCapChange,
  readableFraction,
  rescaleIntensity,
  resolveScheme,
} from './theme-apply.js';
import { getCustomChromeTextureUrl, importChromeTexture, removeChromeTexture } from './chrome-texture-store.js';
import { isRightClickContextMenu } from './context-menu-gate.js';
import { registerOpenContextMenu, clearOpenContextMenu } from './context-menu-registry.js';
import { showToast } from './toast.js';

/** Reads and writes the `appTheme` setting. */
export interface ThemeTextureDeps {
  get(): ExtendedAppTheme;
  set(theme: ExtendedAppTheme): void;
}

function without<K extends keyof ExtendedAppTheme>(theme: ExtendedAppTheme, key: K): ExtendedAppTheme {
  const next = { ...theme };
  delete next[key];
  return next;
}

type TextureChoice = ThemeTexture | 'grain' | 'none';

/** What the Texture choice shows for a theme. */
function textureChoice(theme: ExtendedAppTheme): TextureChoice {
  return theme.texture ?? (theme.grain > 0 ? 'grain' : 'none');
}

// ─── Texture ───────────────────────────────────────────────────────

const TEXTURE_TILES: readonly { value: TextureChoice; label: string }[] = [
  { value: 'none', label: 'None' },
  { value: 'grain', label: 'Grain' },
  { value: 'dots', label: 'Dots' },
  { value: 'grid', label: 'Grid' },
  { value: 'linen', label: 'Linen' },
  { value: 'image', label: 'Custom image' },
];

/** Preview tiles for grain and the patterns, a custom image slot
 *  (upload / remove / fit / light-dark match), and the Texture slider
 *  whose right-click menu lifts the readability limit. `destroy` drops
 *  every subscription. */
export function buildThemeTexturePanel(deps: ThemeTextureDeps): { el: HTMLElement; destroy: () => void } {
  const cleanups: (() => void)[] = [];
  const wrap = document.createElement('div');
  wrap.className = 'pmd-texture-editor';
  const tiles = document.createElement('div');
  tiles.className = 'pmd-texture-tiles';
  tiles.setAttribute('role', 'group');
  tiles.setAttribute('aria-label', 'Texture');

  const fileInput = document.createElement('input');
  fileInput.type = 'file';
  fileInput.accept = 'image/*';
  fileInput.hidden = true;

  // One texture at a time: grain and a pattern/image never stack.
  const setTexture = (value: TextureChoice): void => {
    const theme = without(deps.get(), 'texture');
    if (value === 'none') deps.set({ ...theme, grain: 0 });
    else if (value === 'grain') deps.set({ ...theme, grain: theme.grain > 0 ? theme.grain : DEFAULT_GRAIN });
    else deps.set({ ...theme, grain: 0, texture: value });
  };

  let customUrl = '';
  const tileEls = TEXTURE_TILES.map((opt) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'pmd-texture-tile';
    btn.dataset['value'] = opt.value;
    const tex = document.createElement('span');
    tex.className = 'pmd-texture-tile-tex';
    tex.setAttribute('aria-hidden', 'true');
    const label = document.createElement('span');
    label.className = 'pmd-texture-tile-label';
    label.textContent = opt.label;
    btn.append(tex, label);
    btn.addEventListener('click', () => {
      if (opt.value === 'image' && !customUrl) fileInput.click();
      else setTexture(opt.value);
    });
    tiles.appendChild(btn);
    return { btn, tex, opt };
  });

  const customRow = document.createElement('div');
  customRow.className = 'pmd-texture-custom-row';
  const chooseBtn = document.createElement('button');
  chooseBtn.type = 'button';
  chooseBtn.textContent = 'Choose image…';
  chooseBtn.addEventListener('click', () => fileInput.click());
  const removeBtn = document.createElement('button');
  removeBtn.type = 'button';
  removeBtn.textContent = 'Remove image';
  removeBtn.addEventListener('click', () => {
    void removeChromeTexture().then(() => {
      customUrl = '';
      refresh();
    });
  });
  const fit = document.createElement('div');
  fit.className = 'pmd-theme-editor';
  for (const o of [
    { value: 'tile', label: 'Repeat' },
    { value: 'cover', label: 'Fill' },
  ] as const) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'pmd-theme-editor-btn';
    b.textContent = o.label;
    b.dataset['value'] = o.value;
    b.addEventListener('click', () => settings.set('chromeTextureFit', o.value));
    fit.appendChild(b);
  }
  customRow.append(chooseBtn, removeBtn, fit);

  fileInput.addEventListener('change', () => {
    const file = fileInput.files?.[0];
    fileInput.value = '';
    if (!file) return;
    chooseBtn.disabled = true;
    void importChromeTexture(file)
      .then(async (res) => {
        if (!res.ok) {
          showToast(res.reason);
          return;
        }
        customUrl = await getCustomChromeTextureUrl();
        showToast(`Background image set (${res.width}×${res.height}, ${Math.max(1, Math.round(res.bytes / 1024))} KB).`);
      })
      .finally(() => {
        chooseBtn.disabled = false;
        refresh();
      });
  });

  // Light/dark match for an image: none, just the bars, or the whole
  // interface (theme-apply.ts resolveScheme).
  const matchRow = document.createElement('div');
  matchRow.className = 'pmd-texture-match';
  const matchLabel = document.createElement('span');
  matchLabel.className = 'pmd-texture-match-label';
  matchLabel.textContent = 'Match light/dark to the image';
  const matchSeg = document.createElement('div');
  matchSeg.className = 'pmd-theme-editor';
  matchSeg.setAttribute('role', 'group');
  matchSeg.setAttribute('aria-label', 'Match light/dark to the image');
  for (const o of [
    { value: 'off', label: 'Off' },
    { value: 'bars', label: 'Just the bars' },
    { value: 'interface', label: 'Whole interface' },
  ] as const satisfies readonly { value: ChromeTextureMatch; label: string }[]) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'pmd-theme-editor-btn';
    b.textContent = o.label;
    b.dataset['value'] = o.value;
    b.addEventListener('click', () => settings.set('chromeTextureMatch', o.value));
    matchSeg.appendChild(b);
  }
  const matchStatus = document.createElement('div');
  matchStatus.className = 'pmd-texture-match-status';
  matchRow.append(matchLabel, matchSeg, matchStatus);

  function matchStatusText(): string {
    const s = settings.all();
    if (!s.chromeTextureCustomTones) return 'Couldn\'t measure this image, so it\'s kept faint.';
    if (s.chromeTextureMatch === 'off') return 'Your theme stays as it is; the image is kept faint enough for every label to stay readable.';
    const base = isUserDark(s.theme) ? 'dark' : 'light';
    const img = resolveScheme(s, base === 'dark').imageScheme;
    if (!img) return 'This image has both deep darks and bright highlights, so switching wouldn\'t help; it\'s kept faint instead.';
    const kind = img === 'dark' ? 'Dark image' : 'Bright image';
    if (img === base) return `${kind}: it already suits your ${base} theme, so nothing switches.`;
    return s.chromeTextureMatch === 'bars'
      ? `${kind}: the ribbon, navigation pane, and status bar switch to ${img}.`
      : `${kind}: the interface switches to ${img}${s.themeAppliesToDocument ? '' : ' (the document stays paper-white)'}.`;
  }

  // The Texture slider: grain's strength when Grain is chosen, else the
  // pattern / image strength. Both stored 0–1, shown as a percentage.
  const intensityRow = document.createElement('label');
  intensityRow.className = 'pmd-texture-intensity';
  const intensityLabel = document.createElement('span');
  intensityLabel.textContent = 'Texture';
  const slider = document.createElement('input');
  slider.type = 'range';
  slider.min = '0';
  slider.max = '100';
  slider.step = '1';
  // While uncapped, a tick marks where the readable range ends.
  const sliderWrap = document.createElement('span');
  sliderWrap.className = 'pmd-texture-slider';
  const limitTick = document.createElement('span');
  limitTick.className = 'pmd-texture-limit-tick';
  limitTick.title = 'Readable limit';
  limitTick.setAttribute('aria-hidden', 'true');
  sliderWrap.append(slider, limitTick);
  const readout = document.createElement('span');
  readout.className = 'pmd-texture-intensity-value';
  const setStrength = (pct: number): void => {
    deps.set({ ...deps.get(), textureStrength: Math.max(0, Math.min(100, pct)) / 100 });
  };
  slider.addEventListener('input', () => {
    const pct = Number(slider.value);
    // Grain at 0 would read as "None"; the None tile is the way off.
    if (textureChoice(deps.get()) === 'grain') deps.set({ ...deps.get(), grain: Math.max(1, pct) / 100 });
    else setStrength(pct);
  });
  intensityRow.append(intensityLabel, sliderWrap, readout);

  const strengthPct = (): number => Math.round(textureStrengthOf(deps.get()) * 100);

  /** Turn the readability limit off/on without the texture jumping: the
   *  two scales differ (readable range vs. the fixed ceiling), so the
   *  stored strength is converted to keep the same look. */
  const setUncapped = (on: boolean): void => {
    if (on === settings.get('chromeTextureUncapped')) return;
    setStrength(rescaleIntensity(strengthPct(), on, readableFraction(settings.all())));
    settings.set('chromeTextureUncapped', on);
  };

  // Escape hatch past the readability cap: a right-click (or the Menu key
  // / Shift+F10) on the Strength row. Not a settings row on purpose —
  // you have to go looking for it — but announced under the slider while
  // it's on, with a way back.
  const uncapNote = document.createElement('div');
  uncapNote.className = 'pmd-texture-uncap-note';
  const uncapText = document.createElement('span');
  uncapText.textContent = 'Textures can go past the point where every label stays readable. ';
  const uncapOff = document.createElement('button');
  uncapOff.type = 'button';
  uncapOff.className = 'pmd-texture-uncap-off';
  uncapOff.textContent = 'Turn off';
  uncapOff.addEventListener('click', () => setUncapped(false));
  uncapNote.append(uncapText, uncapOff);

  let uncapMenu: HTMLElement | null = null;
  const closeUncapMenu = (refocus: boolean): void => {
    if (!uncapMenu) return;
    uncapMenu.remove();
    uncapMenu = null;
    window.removeEventListener('keydown', onUncapMenuKey, true);
    window.removeEventListener('mousedown', onUncapMenuPointer, true);
    clearOpenContextMenu(closeUncapMenuQuietly);
    if (refocus) slider.focus();
  };
  const closeUncapMenuQuietly = (): void => closeUncapMenu(false);
  // Window capture runs before the Settings dialog's own (document
  // capture) Escape handler, so Escape closes just this menu.
  function onUncapMenuKey(e: KeyboardEvent): void {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      closeUncapMenu(true);
    } else if (e.key === 'Tab') {
      closeUncapMenu(false);
    }
  }
  function onUncapMenuPointer(e: MouseEvent): void {
    if (uncapMenu && !uncapMenu.contains(e.target as Node)) closeUncapMenu(false);
  }
  intensityRow.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    if (!isRightClickContextMenu(e)) return;
    closeUncapMenu(false);
    const menu = document.createElement('div');
    menu.className = 'pmd-nav-context-menu pmd-texture-uncap-menu';
    menu.setAttribute('role', 'menu');
    const item = document.createElement('button');
    item.type = 'button';
    item.className = 'pmd-nav-context-item';
    item.setAttribute('role', 'menuitemcheckbox');
    const on = settings.get('chromeTextureUncapped');
    item.setAttribute('aria-checked', on ? 'true' : 'false');
    if (on) item.classList.add('pmd-nav-context-item-checked');
    item.textContent = 'Allow textures that make text harder to read';
    item.addEventListener('click', () => {
      setUncapped(!settings.get('chromeTextureUncapped'));
      closeUncapMenu(true);
    });
    menu.appendChild(item);
    // Positioned inside the row (not on <body>) so it stays within the
    // dialog's focus/key trap and scrolls with it. A keyboard-opened menu
    // has no pointer position: drop it under the slider.
    const rowRect = intensityRow.getBoundingClientRect();
    const fromPointer = e.button === 2 && (e.clientX !== 0 || e.clientY !== 0);
    menu.style.left = `${fromPointer ? e.clientX - rowRect.left : slider.offsetLeft}px`;
    menu.style.top = `${fromPointer ? e.clientY - rowRect.top : rowRect.height}px`;
    intensityRow.appendChild(menu);
    uncapMenu = menu;
    registerOpenContextMenu(closeUncapMenuQuietly);
    item.focus();
    setTimeout(() => {
      if (uncapMenu !== menu) return;
      window.addEventListener('keydown', onUncapMenuKey, true);
      window.addEventListener('mousedown', onUncapMenuPointer, true);
    });
  });
  cleanups.push(() => closeUncapMenu(false));

  wrap.append(tiles, customRow, matchRow, intensityRow, uncapNote, fileInput);

  function refresh(): void {
    const theme = deps.get();
    const cur = textureChoice(theme);
    const grain = cur === 'grain';
    for (const { btn, tex, opt } of tileEls) {
      tex.classList.toggle('pmd-texture-tile-tex-custom', opt.value === 'image');
      // Pattern tiles go through `--pmd-tile-tex` (painted faint by the
      // ::after in style.css); the image and grain paint the tile
      // directly.
      tex.style.backgroundImage =
        opt.value === 'image' && customUrl ? `url("${customUrl}")` : opt.value === 'grain' ? (grainImage(0.8) ?? '') : '';
      if (opt.value === 'image' || opt.value === 'none' || opt.value === 'grain') tex.style.removeProperty('--pmd-tile-tex');
      else tex.style.setProperty('--pmd-tile-tex', `var(--pmd-tex-${opt.value})`);
      btn.setAttribute('aria-pressed', opt.value === cur ? 'true' : 'false');
    }
    customRow.hidden = cur !== 'image' && !customUrl;
    removeBtn.hidden = !customUrl;
    fit.hidden = cur !== 'image';
    matchRow.hidden = cur !== 'image' || !customUrl;
    for (const b of matchSeg.querySelectorAll<HTMLButtonElement>('.pmd-theme-editor-btn')) {
      b.setAttribute('aria-pressed', b.dataset['value'] === settings.get('chromeTextureMatch') ? 'true' : 'false');
    }
    matchStatus.textContent = matchStatusText();
    for (const b of fit.querySelectorAll<HTMLButtonElement>('.pmd-theme-editor-btn')) {
      b.setAttribute('aria-pressed', b.dataset['value'] === settings.get('chromeTextureFit') ? 'true' : 'false');
    }
    const pct = grain ? Math.round(theme.grain * 100) : strengthPct();
    if (document.activeElement !== slider) slider.value = String(pct);
    // Grain stays clear of text and icons by design, so the limit is
    // only for patterns and images.
    const uncapped = !grain && settings.get('chromeTextureUncapped');
    const fraction = uncapped ? readableFraction(settings.all()) : null;
    // Only ever "past" when beyond the tick (or when the limit is unknown).
    const past = uncapped && (fraction === null || pct > Math.round(fraction * 100));
    readout.textContent = past ? `${pct}% · past readable` : `${pct}%`;
    limitTick.hidden = fraction === null || fraction >= 1;
    if (fraction !== null) limitTick.style.setProperty('--pmd-limit', String(fraction));
    slider.title = grain
      ? 'Strength of the grain.'
      : uncapped
        ? 'The readability limit is off (right-click to turn it back on).'
        : '100% is as strong as the texture can be while every label stays readable.';
    uncapNote.hidden = !settings.get('chromeTextureUncapped');
    const active = cur !== 'none';
    slider.disabled = !active;
    intensityRow.classList.toggle('pmd-texture-intensity-off', !active);
  }
  refresh();
  void getCustomChromeTextureUrl().then((url) => {
    customUrl = url;
    refresh();
  });
  cleanups.push(settings.subscribe(refresh));
  // The limit is measured after settings apply (a microtask later), so
  // re-draw the tick when it lands.
  cleanups.push(onReadableCapChange(refresh));
  return { el: wrap, destroy: () => cleanups.forEach((fn) => fn()) };
}
