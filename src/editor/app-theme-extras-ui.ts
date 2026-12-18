/**
 * "More theme options": the side menu under the Theme colors picker in
 * Settings → Appearance. Curated palettes, accent colors, and a pattern
 * or image texture behind the chrome bars — the extras of
 * app-theme-extras.ts. Collapsed by default, so the picker above reads
 * exactly as it does without them.
 *
 * Like the picker, every change is written to the `appTheme` setting
 * at once. The image's own settings (fit, light/dark match, the
 * readability limit) are separate keys, read and written here directly.
 */

import { settings, type ChromeTextureMatch } from './settings.js';
import {
  ACCENT_PRESETS,
  CURATED_PALETTES,
  activePalette,
  deriveCustomAccent,
  pickPalette,
  resolveAccent,
  textureStrengthOf,
  type ExtendedAppTheme,
  type ThemeTexture,
} from './app-theme-extras.js';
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

/** Reads and writes the `appTheme` setting. The sections re-draw on
 *  any settings change (light/dark changes their swatches too). */
export interface ThemeExtrasDeps {
  get(): ExtendedAppTheme;
  set(theme: ExtendedAppTheme): void;
}

/** Whether the chrome is currently dark (drives which swatch variant to
 *  draw). Read from the attribute so 'system' resolves for free. */
function chromeIsDark(): boolean {
  return document.documentElement.getAttribute('data-theme') === 'dark';
}

function without<K extends keyof ExtendedAppTheme>(theme: ExtendedAppTheme, key: K): ExtendedAppTheme {
  const next = { ...theme };
  delete next[key];
  return next;
}

function sectionLabel(text: string): HTMLElement {
  const el = document.createElement('div');
  el.className = 'pmd-app-theme-more-label';
  el.textContent = text;
  return el;
}

/** Build the side menu. `destroy` drops every subscription. */
export function buildThemeExtrasPanel(deps: ThemeExtrasDeps): { el: HTMLElement; destroy: () => void } {
  const cleanups: (() => void)[] = [];
  const el = document.createElement('details');
  el.className = 'pmd-app-theme-more';
  const summary = document.createElement('summary');
  summary.textContent = 'More theme options';
  el.appendChild(summary);

  const body = document.createElement('div');
  body.className = 'pmd-app-theme-more-body';
  el.appendChild(body);

  const palettes = buildPalettes(deps);
  const accent = buildAccent(deps);
  const texture = buildTexture(deps);
  body.append(
    sectionLabel('Palettes'), palettes.el,
    sectionLabel('Accent color'), accent.el,
    sectionLabel('Background texture'), texture.el,
  );
  cleanups.push(palettes.destroy, accent.destroy, texture.destroy);

  // Open by default when an extra is in use, so it can be found again.
  const t = deps.get();
  el.open = !!(t.palette || t.accent || t.texture);

  return { el, destroy: () => cleanups.forEach((fn) => fn()) };
}

// ─── Palettes ──────────────────────────────────────────────────────

/** A card per palette with a mini ribbon / surface / accent preview in
 *  the current light/dark variant. A card stays pressed while the
 *  palette is in effect (the first edit in the picker ends it). */
function buildPalettes(deps: ThemeExtrasDeps): { el: HTMLElement; destroy: () => void } {
  const wrap = document.createElement('div');
  wrap.className = 'pmd-palette-editor';
  wrap.setAttribute('role', 'group');
  wrap.setAttribute('aria-label', 'Palettes');
  const cards = CURATED_PALETTES.map((p) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'pmd-palette-card';
    const preview = document.createElement('span');
    preview.className = 'pmd-palette-preview';
    preview.setAttribute('aria-hidden', 'true');
    const bar = document.createElement('span');
    bar.className = 'pmd-palette-preview-bar';
    const dot = document.createElement('span');
    dot.className = 'pmd-palette-preview-dot';
    const line = document.createElement('span');
    line.className = 'pmd-palette-preview-line';
    bar.appendChild(dot);
    preview.append(bar, line);
    const label = document.createElement('span');
    label.className = 'pmd-palette-card-label';
    label.textContent = p.label;
    btn.append(preview, label);
    btn.addEventListener('click', () => deps.set(pickPalette(deps.get(), p)));
    wrap.appendChild(btn);
    return { btn, p, preview, bar, dot, line };
  });
  function refresh(): void {
    const active = activePalette(deps.get());
    const mode = chromeIsDark() ? 'dark' : 'light';
    for (const c of cards) {
      const sw = c.p[mode];
      c.preview.style.background = sw.tokens['pmd-c-bg']!;
      c.bar.style.background = sw.tokens['pmd-c-surface']!;
      c.dot.style.background = sw.accent;
      c.line.style.background = sw.tokens['pmd-c-text']!;
      c.btn.setAttribute('aria-pressed', active === c.p ? 'true' : 'false');
    }
  }
  refresh();
  // Settings, not just the theme: the swatches follow light/dark.
  const unsub = settings.subscribe(refresh);
  return { el: wrap, destroy: unsub };
}

// ─── Accent ────────────────────────────────────────────────────────

/** A round swatch per accent preset plus a custom color; "Theme" leaves
 *  the accent to the theme colors. */
function buildAccent(deps: ThemeExtrasDeps): { el: HTMLElement; destroy: () => void } {
  const wrap = document.createElement('div');
  wrap.className = 'pmd-accent-editor';
  const row = document.createElement('div');
  row.className = 'pmd-accent-swatches';
  row.setAttribute('role', 'group');
  row.setAttribute('aria-label', 'Accent color');

  const auto = document.createElement('button');
  auto.type = 'button';
  auto.className = 'pmd-accent-swatch pmd-accent-swatch-auto';
  auto.title = 'Theme (from the theme colors)';
  auto.setAttribute('aria-label', 'Theme accent');
  auto.addEventListener('click', () => deps.set(without(deps.get(), 'accent')));
  row.appendChild(auto);

  const swatches = ACCENT_PRESETS.map((preset) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'pmd-accent-swatch';
    btn.dataset['value'] = preset.id;
    btn.title = preset.label;
    btn.setAttribute('aria-label', preset.label);
    btn.addEventListener('click', () => deps.set({ ...deps.get(), accent: preset.id }));
    row.appendChild(btn);
    return { btn, preset };
  });

  // Custom: the swatch opens the native color picker (kept in the DOM,
  // invisible, over the swatch so the OS picker anchors there).
  const customWrap = document.createElement('span');
  customWrap.className = 'pmd-accent-custom';
  const customBtn = document.createElement('button');
  customBtn.type = 'button';
  customBtn.className = 'pmd-accent-swatch pmd-accent-swatch-custom';
  customBtn.title = 'Custom color…';
  customBtn.setAttribute('aria-label', 'Custom color');
  const picker = document.createElement('input');
  picker.type = 'color';
  picker.className = 'pmd-accent-custom-input';
  picker.tabIndex = -1;
  picker.setAttribute('aria-hidden', 'true');
  customWrap.append(customBtn, picker);
  row.appendChild(customWrap);

  /** The last custom color, kept while a preset is picked so the
   *  custom swatch can return to it. */
  let lastCustom = '#2563eb';
  const isHex = (v: string | undefined): v is string => !!v && v.startsWith('#');
  customBtn.addEventListener('click', () => {
    const cur = deps.get().accent;
    picker.value = isHex(cur) ? cur : lastCustom;
    if (!isHex(cur)) deps.set({ ...deps.get(), accent: picker.value.toLowerCase() });
    try {
      picker.showPicker();
    } catch {
      picker.click();
    }
  });
  // Live preview while dragging in the picker, at most once a frame.
  let pendingColor: string | null = null;
  let frame = 0;
  picker.addEventListener('input', () => {
    pendingColor = picker.value.toLowerCase();
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      if (pendingColor) deps.set({ ...deps.get(), accent: pendingColor });
      pendingColor = null;
    });
  });
  picker.addEventListener('change', () => {
    pendingColor = null;
    deps.set({ ...deps.get(), accent: picker.value.toLowerCase() });
  });

  const customNote = document.createElement('div');
  customNote.className = 'pmd-accent-cvd-note';
  wrap.append(row, customNote);

  function refresh(): void {
    const theme = deps.get();
    const cur = theme.accent;
    const mode = chromeIsDark() ? 'dark' : 'light';
    const root = getComputedStyle(document.documentElement);
    // "Theme" shows what the theme gives without an extra accent: read
    // live, unless an extra accent is what's showing.
    auto.style.background = cur ? '' : root.getPropertyValue('--pmd-c-accent').trim();
    auto.setAttribute('aria-pressed', cur ? 'false' : 'true');
    for (const { btn, preset } of swatches) {
      btn.style.background = preset[mode].accent;
      btn.setAttribute('aria-pressed', cur === preset.id ? 'true' : 'false');
    }
    if (isHex(cur)) lastCustom = cur;
    const custom = deriveCustomAccent(lastCustom);
    customBtn.style.background = resolveAccent(lastCustom, mode)?.accent ?? '';
    customBtn.setAttribute('aria-pressed', isHex(cur) ? 'true' : 'false');
    customNote.hidden = !isHex(cur);
    customNote.textContent = custom.adjusted
      ? `Adjusted so text on it stays readable: using ${custom.light} (light) and ${custom.dark} (dark) for your ${lastCustom}.`
      : `Using ${custom.light} in light mode and a lighter ${custom.dark} in dark mode.`;
  }
  refresh();
  const unsub = settings.subscribe(refresh);
  return {
    el: wrap,
    destroy: () => {
      unsub();
      if (frame) cancelAnimationFrame(frame);
    },
  };
}

// ─── Texture ───────────────────────────────────────────────────────

const TEXTURE_TILES: readonly { value: ThemeTexture | 'none'; label: string }[] = [
  { value: 'none', label: 'None' },
  { value: 'dots', label: 'Dots' },
  { value: 'grid', label: 'Grid' },
  { value: 'linen', label: 'Linen' },
  { value: 'image', label: 'Custom image' },
];

/** Preview tiles for the patterns, a custom image slot (upload / remove
 *  / fit / light-dark match), and a strength slider whose right-click
 *  menu lifts the readability limit. */
function buildTexture(deps: ThemeExtrasDeps): { el: HTMLElement; destroy: () => void } {
  const cleanups: (() => void)[] = [];
  const wrap = document.createElement('div');
  wrap.className = 'pmd-texture-editor';
  const tiles = document.createElement('div');
  tiles.className = 'pmd-texture-tiles';
  tiles.setAttribute('role', 'group');
  tiles.setAttribute('aria-label', 'Background texture');

  const fileInput = document.createElement('input');
  fileInput.type = 'file';
  fileInput.accept = 'image/*';
  fileInput.hidden = true;

  const setTexture = (value: ThemeTexture | 'none'): void => {
    const theme = deps.get();
    if (value === 'none') deps.set(without(theme, 'texture'));
    else deps.set({ ...theme, texture: value });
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

  // Strength, stored 0–1, shown as a percentage.
  const intensityRow = document.createElement('label');
  intensityRow.className = 'pmd-texture-intensity';
  const intensityLabel = document.createElement('span');
  intensityLabel.textContent = 'Strength';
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
  slider.addEventListener('input', () => setStrength(Number(slider.value)));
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
    const cur: ThemeTexture | 'none' = theme.texture ?? 'none';
    for (const { btn, tex, opt } of tileEls) {
      tex.classList.toggle('pmd-texture-tile-tex-custom', opt.value === 'image');
      // Pattern tiles go through `--pmd-tile-tex` (painted faint by the
      // ::after in style.css); the image paints the tile directly.
      tex.style.backgroundImage = opt.value === 'image' && customUrl ? `url("${customUrl}")` : '';
      if (opt.value === 'image' || opt.value === 'none') tex.style.removeProperty('--pmd-tile-tex');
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
    const pct = strengthPct();
    if (document.activeElement !== slider) slider.value = String(pct);
    const uncapped = settings.get('chromeTextureUncapped');
    const fraction = uncapped ? readableFraction(settings.all()) : null;
    // Only ever "past" when beyond the tick (or when the limit is unknown).
    const past = uncapped && (fraction === null || pct > Math.round(fraction * 100));
    readout.textContent = past ? `${pct}% · past readable` : `${pct}%`;
    limitTick.hidden = fraction === null || fraction >= 1;
    if (fraction !== null) limitTick.style.setProperty('--pmd-limit', String(fraction));
    slider.title = uncapped
      ? 'The readability limit is off (right-click to turn it back on).'
      : '100% is as strong as the texture can be while every label stays readable.';
    uncapNote.hidden = !uncapped;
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
