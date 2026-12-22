// @vitest-environment jsdom
/**
 * Appearance → <html> attributes (theme-apply.ts): theme, texture, and
 * the light/dark match for an image, plus the settings boundary for the
 * image keys. Palettes and accents are theme tokens now: see
 * app-theme-extras.test.ts.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  applyAppearance,
  applyThemeTokens,
  FALLBACK_TEXTURE_OPACITY,
  MAX_CUSTOM_TEXTURE_OPACITY,
  MAX_TEXTURE_OPACITY,
  imageScheme,
  rescaleIntensity,
  textureCeiling,
  maxTextureOpacity,
  resolveScheme,
  type AppearanceSettings,
} from '../../src/editor/theme-apply.js';
import { BLACK, WHITE, contrast, mix, parseCssColor, parseHex } from '../../src/editor/color-math.js';
import type { ExtendedAppTheme } from '../../src/editor/app-theme-extras.js';
import { generateAppTheme } from '../../src/editor/app-theme.js';
import { settings, SETTING_METADATA, SETTINGS_DEFAULTS } from '../../src/editor/settings.js';

const NO_THEME: ExtendedAppTheme = { colors: [], intensity: 0.5, grain: 0 };
const base: AppearanceSettings = {
  theme: 'light',
  themeAppliesToDocument: false,
  appTheme: { ...NO_THEME, textureStrength: 0.4 },
  customColorOverrides: {},
  chromeTextureFit: 'tile',
  chromeTextureCustomTones: null,
  chromeTextureMatch: 'bars',
  chromeTextureUncapped: false,
};
/** `base` with these theme fields. */
function tex(extra: Partial<ExtendedAppTheme>): Pick<AppearanceSettings, 'appTheme'> {
  return { appTheme: { ...base.appTheme, ...extra } };
}
const DARK_PHOTO = { darkest: '#050505', lightest: '#5a5a5a' };
const BRIGHT_PHOTO = { darkest: '#9a9a9a', lightest: '#ffffff' };

function attrs(root: HTMLElement): Record<string, string | null> {
  const names = ['data-theme', 'data-theme-doc', 'data-texture', 'data-bar-scheme'];
  return Object.fromEntries(names.map((n) => [n, root.getAttribute(n)]));
}

describe('applyAppearance', () => {
  let root: HTMLElement;
  beforeEach(() => {
    root = document.createElement('html');
  });

  it('writes nothing themed for the stock light look', () => {
    applyAppearance(base, root);
    expect(attrs(root)).toEqual({
      'data-theme': null,
      'data-theme-doc': null,
      'data-texture': null,
      'data-bar-scheme': null,
    });
  });

  it('keeps the dark-mode behavior (paper doc unless applied)', () => {
    applyAppearance({ ...base, theme: 'dark' }, root);
    expect(root.getAttribute('data-theme')).toBe('dark');
    expect(root.getAttribute('data-theme-doc')).toBeNull();
    applyAppearance({ ...base, theme: 'dark', themeAppliesToDocument: true }, root);
    expect(root.getAttribute('data-theme-doc')).toBe('dark');
  });

  it('sets and clears the texture', () => {
    applyAppearance({ ...base, ...tex({ texture: 'dots' }) }, root);
    expect(root.getAttribute('data-texture')).toBe('dots');
    applyAppearance(base, root);
    expect(root.getAttribute('data-texture')).toBeNull();
  });

  it('starts from a safe placeholder opacity until the cap is measured', () => {
    applyAppearance({ ...base, ...tex({ texture: 'dots', textureStrength: 1 }) }, root);
    expect(Number(root.style.getPropertyValue('--pmd-chrome-texture-opacity'))).toBeCloseTo(FALLBACK_TEXTURE_OPACITY);
    applyAppearance({ ...base, ...tex({ texture: 'dots', textureStrength: 0.5 }) }, root);
    expect(Number(root.style.getPropertyValue('--pmd-chrome-texture-opacity'))).toBeCloseTo(FALLBACK_TEXTURE_OPACITY / 2, 2);
    applyAppearance({ ...base, ...tex({ texture: 'image' }), chromeTextureFit: 'cover' }, root);
    expect(root.style.getPropertyValue('--pmd-chrome-texture-size')).toBe('cover');
    applyAppearance({ ...base, ...tex({ texture: 'grid' }) }, root);
    expect(root.style.getPropertyValue('--pmd-chrome-texture-size')).toBe('');
  });

  it('uncapped: 100% means the fixed ceiling, no measuring needed', () => {
    applyAppearance({ ...base, ...tex({ texture: 'dots', textureStrength: 1 }), chromeTextureUncapped: true }, root);
    expect(Number(root.style.getPropertyValue('--pmd-chrome-texture-opacity'))).toBeCloseTo(MAX_TEXTURE_OPACITY);
    applyAppearance({ ...base, ...tex({ texture: 'image', textureStrength: 0.5 }), chromeTextureUncapped: true }, root);
    expect(Number(root.style.getPropertyValue('--pmd-chrome-texture-opacity'))).toBeCloseTo(MAX_CUSTOM_TEXTURE_OPACITY / 2, 2);
    expect(textureCeiling(tex({}))).toBeNull();
    expect(textureCeiling(tex({ texture: 'linen' }))).toBe(MAX_TEXTURE_OPACITY);
  });

  it('a dark image re-schemes just the bars on a light theme ("Just the bars")', () => {
    const img = { ...base, ...tex({ texture: 'image' }) };
    applyAppearance({ ...img, chromeTextureCustomTones: DARK_PHOTO }, root);
    expect(root.getAttribute('data-bar-scheme')).toBe('dark');
    expect(root.getAttribute('data-theme')).toBeNull();
    // Already dark: nothing to switch.
    applyAppearance({ ...img, theme: 'dark', chromeTextureCustomTones: DARK_PHOTO }, root);
    expect(root.getAttribute('data-bar-scheme')).toBeNull();
    // A bright image on dark chrome goes the other way.
    applyAppearance({ ...img, theme: 'dark', chromeTextureCustomTones: BRIGHT_PHOTO }, root);
    expect(root.getAttribute('data-bar-scheme')).toBe('light');
    expect(root.getAttribute('data-theme')).toBe('dark');
  });

  it('"Whole interface" flips the page theme instead, keeping the document paper', () => {
    applyAppearance({ ...base, ...tex({ texture: 'image' }), chromeTextureCustomTones: DARK_PHOTO, chromeTextureMatch: 'interface' }, root);
    expect(root.getAttribute('data-theme')).toBe('dark');
    expect(root.getAttribute('data-theme-doc')).toBeNull();
    expect(root.getAttribute('data-bar-scheme')).toBeNull();
  });

  it('matching is off for "Off", patterns, and unmeasured images', () => {
    for (const s of [
      { ...base, ...tex({ texture: 'image' }), chromeTextureCustomTones: DARK_PHOTO, chromeTextureMatch: 'off' as const },
      { ...base, ...tex({ texture: 'dots' }), chromeTextureCustomTones: DARK_PHOTO },
      { ...base, ...tex({ texture: 'image' }), chromeTextureCustomTones: null },
    ]) {
      applyAppearance(s, root);
      expect(root.getAttribute('data-bar-scheme')).toBeNull();
      expect(root.getAttribute('data-theme')).toBeNull();
    }
  });
});

describe('applyThemeTokens (timer popout)', () => {
  it('writes the theme and overrides inline, and removes what the theme stops setting', () => {
    const root = document.createElement('html');
    const colors = [{ h: 80, c: 0.7 }];
    const want = generateAppTheme({ colors, intensity: 0.5, grain: 0 }, 'light')!.tokens['pmd-c-bg']!;
    applyThemeTokens({ ...base, ...tex({ colors }), customColorOverrides: { 'pmd-c-text': '#123456' } }, root);
    expect(root.style.getPropertyValue('--pmd-c-bg')).toBe(want);
    expect(root.style.getPropertyValue('--pmd-c-text')).toBe('#123456');
    applyThemeTokens(base, root);
    expect(root.style.getPropertyValue('--pmd-c-bg')).toBe('');
    expect(root.style.getPropertyValue('--pmd-c-text')).toBe('');
  });

  it('follows the resolved light/dark', () => {
    const root = document.createElement('html');
    root.setAttribute('data-theme', 'dark');
    const colors = [{ h: 0, c: 0 }, { h: 190, c: 0.8 }];
    applyThemeTokens({ ...base, ...tex({ colors }) }, root);
    expect(root.style.getPropertyValue('--pmd-c-accent')).toBe(
      generateAppTheme({ colors, intensity: 0.5, grain: 0 }, 'dark')!.tokens['pmd-c-accent'],
    );
  });
});

describe('imageScheme / resolveScheme', () => {
  it('reads dark and bright images', () => {
    expect(imageScheme(DARK_PHOTO)).toBe('dark');
    expect(imageScheme(BRIGHT_PHOTO)).toBe('light');
    // Deep blacks and bright whites: neither helps, so nothing switches.
    expect(imageScheme({ darkest: '#000000', lightest: '#ffffff' })).toBeNull();
    const r = document.createElement('html');
    applyAppearance({ ...base, ...tex({ texture: 'image' }), chromeTextureCustomTones: { darkest: '#000000', lightest: '#ffffff' } }, r);
    expect(r.getAttribute('data-bar-scheme')).toBeNull();
  });

  it('only matches a custom image with measured tones', () => {
    const custom = { ...base, ...tex({ texture: 'image' }), chromeTextureCustomTones: DARK_PHOTO };
    expect(resolveScheme(custom, false)).toEqual({ dark: false, barScheme: 'dark', imageScheme: 'dark' });
    expect(resolveScheme({ ...custom, chromeTextureMatch: 'interface' }, false)).toEqual({ dark: true, barScheme: null, imageScheme: 'dark' });
    expect(resolveScheme({ ...custom, chromeTextureMatch: 'off' }, false).imageScheme).toBeNull();
  });
});

describe('maxTextureOpacity', () => {
  const surface = parseHex('#f3f3f3')!;
  const muted = { color: parseHex('#666666')!, min: 4.5 };

  it('finds the strongest opacity that keeps every color passing', () => {
    const a = maxTextureOpacity(surface, [muted], [{ color: BLACK, coverage: 1 }], 0.35);
    expect(a).toBeGreaterThan(0.03);
    expect(contrast(muted.color, mix(surface, BLACK, a))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(muted.color, mix(surface, BLACK, a + 0.01))).toBeLessThan(4.5);
  });

  it('partial coverage allows proportionally more, up to the ceiling', () => {
    const full = maxTextureOpacity(surface, [muted], [{ color: BLACK, coverage: 1 }], 0.35);
    const half = maxTextureOpacity(surface, [muted], [{ color: BLACK, coverage: 0.5 }], 0.35);
    expect(half).toBeCloseTo(Math.min(0.35, full * 2), 2);
  });

  it('a light pixel under dark text costs nothing; a color failing on plain bg is skipped', () => {
    expect(maxTextureOpacity(surface, [muted], [{ color: WHITE, coverage: 1 }], 0.35)).toBe(0.35);
    const failing = { color: parseHex('#dddddd')!, min: 4.5 };
    expect(maxTextureOpacity(surface, [failing], [{ color: BLACK, coverage: 1 }], 0.35)).toBe(0.35);
  });
});

describe('parseCssColor', () => {
  it('reads the forms getComputedStyle returns', () => {
    expect(parseCssColor('rgb(243, 243, 243)')).toEqual({ rgb: [243, 243, 243], alpha: 1 });
    expect(parseCssColor('rgba(0, 0, 0, 0)')!.alpha).toBe(0);
    expect(parseCssColor(' #222')).toEqual({ rgb: [34, 34, 34], alpha: 1 });
    expect(parseCssColor('color(srgb 1 0.5 0)')!.rgb).toEqual([255, 127.5, 0]);
    expect(parseCssColor('var(--x)')).toBeNull();
  });
});

describe('appearance settings', () => {
  it('defaults leave the stock look untouched', () => {
    expect(SETTINGS_DEFAULTS.appTheme).toEqual({ colors: [], intensity: 0.5, grain: 0 });
    for (const key of ['themePalette', 'themeAccent', 'themeAccentCustom', 'chromeTexture', 'chromeTextureIntensity']) {
      expect(key in SETTINGS_DEFAULTS, key).toBe(false);
    }
  });

  it('sanitizes the image keys', () => {
    const before = settings.all();
    try {
      settings.replaceAll({
        chromeTextureFit: 'stretch',
        chromeTextureCustomRev: 7,
        chromeTextureMatch: 'always',
        chromeTextureCustomTones: { darkest: '#00', lightest: 5 },
        chromeTextureUncapped: 'yes',
      });
      expect(settings.get('chromeTextureUncapped')).toBe(false);
      expect(settings.get('chromeTextureFit')).toBe('tile');
      expect(settings.get('chromeTextureCustomRev')).toBe('');
      expect(settings.get('chromeTextureMatch')).toBe('bars');
      expect(settings.get('chromeTextureCustomTones')).toBeNull();

      settings.replaceAll({
        chromeTextureMatch: 'interface',
        chromeTextureCustomTones: { darkest: '#0A0A0A', lightest: '#fafafa' },
      });
      expect(settings.get('chromeTextureMatch')).toBe('interface');
      expect(settings.get('chromeTextureCustomTones')).toEqual({ darkest: '#0a0a0a', lightest: '#fafafa' });
    } finally {
      settings.replaceAll(before);
    }
  });

  it('one Theme colors row under Appearance → Theme & chrome, with the extras findable by search', () => {
    const meta = SETTING_METADATA.find((m) => m.key === 'appTheme')!;
    expect(meta.category).toBe('appearance');
    expect(meta.section).toBe('Theme & chrome');
    expect(meta.kind).toBe('appTheme');
    for (const alias of ['palette', 'sepia', 'wallpaper', 'background image']) expect(meta.aliases).toContain(alias);
    expect(SETTING_METADATA.some((m) => (m.kind as string) === 'themePalette' || (m.kind as string) === 'chromeTexture')).toBe(false);
  });

  it('main windows and the timer popout both go through applyAppearance', () => {
    const index = readFileSync(resolve(process.cwd(), 'src/editor/index.ts'), 'utf8');
    const popout = readFileSync(resolve(process.cwd(), 'src/editor/timer-popout.ts'), 'utf8');
    expect(index).not.toMatch(/function applyTheme\(/);
    expect(index).toContain('applyAppearance(s)');
    expect(index).toContain('initChromeTexture()');
    expect(index).toContain('generateThemeWithExtras(theme, mode)');
    expect(popout).toContain('applyAppearance(s)');
    expect(popout).toContain('applyThemeTokens(s)');
  });

  it('themes.css loads after style.css in every page that loads style.css', () => {
    for (const page of ['index.html', 'timer.html']) {
      const html = readFileSync(resolve(process.cwd(), page), 'utf8');
      const a = html.indexOf('/src/editor/style.css');
      const b = html.indexOf('/src/editor/themes.css');
      expect(a, page).toBeGreaterThan(-1);
      expect(b, page).toBeGreaterThan(a);
    }
  });
});

describe('rescaleIntensity', () => {
  it('keeps the same strength across the readable and uncapped scales', () => {
    // Readable limit at 44% of the ceiling: 70% of the readable range is
    // 0.7 × 0.44 = 31% of the ceiling, and back.
    expect(rescaleIntensity(70, true, 0.44)).toBe(31);
    expect(rescaleIntensity(31, false, 0.44)).toBe(70);
    // Past the limit, switching the cap back on clamps to the readable max.
    expect(rescaleIntensity(80, false, 0.44)).toBe(100);
  });

  it('leaves the value alone when the limit is unknown', () => {
    expect(rescaleIntensity(70, true, null)).toBe(70);
    expect(rescaleIntensity(70, false, 0)).toBe(70);
  });
});
