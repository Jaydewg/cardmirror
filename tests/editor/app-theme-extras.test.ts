/**
 * Theme extras (app-theme-extras.ts): curated palettes, accents, textures
 * on top of the generated app theme, their sanitizing, and the one-time
 * migration from the old Palette / Accent / Background texture settings.
 */
import { describe, it, expect } from 'vitest';
import { generateAppTheme, sanitizeAppTheme } from '../../src/editor/app-theme.js';
import {
  ACCENT_PRESETS,
  CURATED_PALETTES,
  DEFAULT_TEXTURE_STRENGTH,
  PALETTE_INTENSITY,
  activePalette,
  deriveCustomAccent,
  generateThemeWithExtras,
  migrateLegacyAppearance,
  pickPalette,
  resolveAccent,
  sanitizeExtendedAppTheme,
  STOCK_BG,
  type ExtendedAppTheme,
} from '../../src/editor/app-theme-extras.js';
import { WHITE, contrast, parseHex } from '../../src/editor/color-math.js';
import { settings } from '../../src/editor/settings.js';

const NONE: ExtendedAppTheme = { colors: [], intensity: 0.5, grain: 0 };
const sepia = CURATED_PALETTES.find((p) => p.id === 'sepia')!;
const slate = CURATED_PALETTES.find((p) => p.id === 'slate')!;

describe('activePalette / pickPalette', () => {
  it('a picked palette is active until its colors or intensity change', () => {
    const t = pickPalette(NONE, slate);
    expect(t).toMatchObject({ palette: 'slate', colors: [slate.seed], intensity: PALETTE_INTENSITY });
    expect(activePalette(t)).toBe(slate);
    expect(activePalette({ ...t, colors: [{ ...slate.seed, h: slate.seed.h + 1 }] })).toBeNull();
    expect(activePalette({ ...t, colors: [slate.seed, { h: 10, c: 1 }] })).toBeNull();
    expect(activePalette({ ...t, colors: [{ ...slate.seed, l: 0.5 }] })).toBeNull();
    expect(activePalette({ ...t, intensity: 0.6 })).toBeNull();
    expect(activePalette({ ...NONE, colors: [slate.seed] })).toBeNull();
  });

  it('brings its pairing only when the theme has no texture or grain', () => {
    expect(pickPalette(NONE, slate).texture).toBe('grid');
    expect(pickPalette(NONE, sepia)).toMatchObject({ grain: 0.25 });
    expect(pickPalette(NONE, sepia).texture).toBeUndefined();
    expect(pickPalette({ ...NONE, texture: 'image' }, slate).texture).toBe('image');
    expect(pickPalette({ ...NONE, grain: 0.1 }, slate)).toMatchObject({ grain: 0.1 });
    expect(pickPalette({ ...NONE, grain: 0.1 }, slate).texture).toBeUndefined();
  });

  it('keeps the accent', () => {
    expect(pickPalette({ ...NONE, accent: 'teal' }, slate).accent).toBe('teal');
  });
});

describe('generateThemeWithExtras', () => {
  it('without extras it is exactly the generator', () => {
    for (const t of [NONE, { colors: [{ h: 200, c: 0.8 }], intensity: 0.7, grain: 0.3 }, { colors: [{ h: 30, c: 1 }, { h: 90, c: 1 }], intensity: 0.4, grain: 0 }]) {
      for (const mode of ['light', 'dark'] as const) {
        expect(generateThemeWithExtras(t, mode)).toEqual(generateAppTheme(t, mode));
      }
    }
  });

  it('an active palette gives its exact hand-tuned tokens in both modes', () => {
    const t = pickPalette(NONE, sepia);
    for (const mode of ['light', 'dark'] as const) {
      const out = generateThemeWithExtras(t, mode)!;
      for (const [k, v] of Object.entries(sepia[mode].tokens)) expect(out.tokens[k], k).toBe(v);
      expect(out.tokens['pmd-c-accent']).toBe(sepia[mode].accent);
      expect(out.tokens['pmd-c-accent-hover']).toBe(sepia[mode].accentHover);
      expect(out.wash).toBeNull();
    }
    expect(generateThemeWithExtras(t, 'light')!.grain).toMatch(/^url\(/);
  });

  it('an edited palette falls back to the generator', () => {
    const t = { ...pickPalette(NONE, sepia), intensity: 0.8 };
    expect(generateThemeWithExtras(t, 'light')).toEqual(generateAppTheme(t, 'light'));
  });

  it('an accent replaces the accent family, with or without colors', () => {
    const plain = generateThemeWithExtras({ ...NONE, accent: 'teal' }, 'light')!;
    expect(plain.tokens).toMatchObject({ 'pmd-c-accent': '#0f766e', 'pmd-c-focus': '#0f766e', 'pmd-c-drop': '#0f766e' });
    expect(plain.tokens['pmd-c-bg']).toBeUndefined();
    expect(plain.grain).toBeNull();

    const colored = { colors: [{ h: 200, c: 0.8 }], intensity: 0.5, grain: 0, accent: 'violet' };
    const out = generateThemeWithExtras(colored, 'dark')!;
    const gen = generateAppTheme(colored, 'dark')!;
    expect(out.tokens['pmd-c-accent']).toBe('#8b74e8');
    expect(out.tokens['pmd-c-bg']).toBe(gen.tokens['pmd-c-bg']);

    const custom = generateThemeWithExtras({ ...NONE, accent: '#ffcc00' }, 'light')!;
    expect(custom.tokens['pmd-c-accent']).toBe(deriveCustomAccent('#ffcc00').light);
  });

  it('textures are not tokens', () => {
    expect(generateThemeWithExtras({ ...NONE, texture: 'dots', textureStrength: 1 }, 'light')).toBeNull();
  });

  it('resolveAccent ignores junk', () => {
    expect(resolveAccent(undefined, 'light')).toBeNull();
    expect(resolveAccent('plaid', 'light')).toBeNull();
    expect(resolveAccent('rose', 'dark')).toEqual(ACCENT_PRESETS.find((a) => a.id === 'rose')!.dark);
  });
});

describe('sanitizeExtendedAppTheme', () => {
  it('keeps valid extras and drops the rest', () => {
    expect(sanitizeExtendedAppTheme({ colors: [], intensity: 0.5, grain: 0, palette: 'forest', accent: '#AABBCC', texture: 'linen', textureStrength: 3 })).toEqual({
      colors: [], intensity: 0.5, grain: 0, palette: 'forest', accent: '#aabbcc', texture: 'linen', textureStrength: 1,
    });
    expect(sanitizeExtendedAppTheme({ colors: [], intensity: 0.5, grain: 0, palette: 'neon', accent: 'blue-ish', texture: 'plaid', textureStrength: 'x' })).toEqual(
      { colors: [], intensity: 0.5, grain: 0 },
    );
    expect(sanitizeExtendedAppTheme({ accent: 'amber' }).accent).toBe('amber');
  });

  it('a theme without extras sanitizes as upstream does', () => {
    const raw = { colors: [{ h: 400, c: 2 }], intensity: -1, grain: 0.5 };
    expect(sanitizeExtendedAppTheme(raw)).toEqual(sanitizeAppTheme(raw));
    expect(sanitizeExtendedAppTheme(null)).toEqual(sanitizeAppTheme(null));
  });
});

describe('migrateLegacyAppearance', () => {
  it('nothing to carry over for the stock look', () => {
    expect(migrateLegacyAppearance({})).toBeNull();
    expect(migrateLegacyAppearance({ themePalette: 'default', themeAccent: 'auto', chromeTexture: 'auto' })).toBeNull();
    expect(migrateLegacyAppearance({ chromeTexture: 'none' })).toBeNull();
  });

  it.each(CURATED_PALETTES.map((p) => p.id))('palette %s keeps its exact look', (id) => {
    const t = migrateLegacyAppearance({ themePalette: id, themeAccent: 'auto', chromeTexture: 'auto' })!;
    const p = CURATED_PALETTES.find((x) => x.id === id)!;
    expect(activePalette(t)).toBe(p);
    expect(generateThemeWithExtras(t, 'dark')!.tokens['pmd-c-surface']).toBe(p.dark.tokens['pmd-c-surface']);
  });

  it('"auto" texture becomes the palette pairing; sepia\'s grain becomes theme grain', () => {
    expect(migrateLegacyAppearance({ themePalette: 'slate' })).toMatchObject({ texture: 'grid', textureStrength: DEFAULT_TEXTURE_STRENGTH });
    const s = migrateLegacyAppearance({ themePalette: 'sepia', chromeTextureIntensity: 100 })!;
    expect(s.texture).toBeUndefined();
    expect(s.grain).toBeCloseTo(0.35);
  });

  it('accents: presets keep their id, custom keeps its color', () => {
    expect(migrateLegacyAppearance({ themeAccent: 'teal' })).toEqual({ ...NONE, accent: 'teal' });
    expect(migrateLegacyAppearance({ themeAccent: 'custom', themeAccentCustom: '#AA3300' })!.accent).toBe('#aa3300');
    expect(migrateLegacyAppearance({ themeAccent: 'custom', themeAccentCustom: 'junk' })!.accent).toBe('#2563eb');
  });

  it('textures: patterns, image, grain and none, with the old intensity', () => {
    expect(migrateLegacyAppearance({ chromeTexture: 'dots', chromeTextureIntensity: 40 })).toMatchObject({ texture: 'dots', textureStrength: 0.4 });
    expect(migrateLegacyAppearance({ chromeTexture: 'custom', chromeTextureIntensity: 90 })).toMatchObject({ texture: 'image', textureStrength: 0.9 });
    expect(migrateLegacyAppearance({ chromeTexture: 'grain', chromeTextureIntensity: 50 })!.grain).toBeCloseTo(0.18);
    expect(migrateLegacyAppearance({ themePalette: 'rose', chromeTexture: 'none' })!.texture).toBeUndefined();
  });

  it('runs once through the settings boundary, then the old keys are gone', () => {
    const before = settings.all();
    try {
      settings.replaceAll({ themePalette: 'forest', themeAccent: 'amber', chromeTexture: 'dots', chromeTextureIntensity: 30 });
      const t = settings.get('appTheme');
      expect(t).toMatchObject({ palette: 'forest', accent: 'amber', texture: 'dots', textureStrength: 0.3 });
      const all = settings.all() as unknown as Record<string, unknown>;
      for (const k of ['themePalette', 'themeAccent', 'themeAccentCustom', 'chromeTexture', 'chromeTextureIntensity']) {
        expect(k in all, k).toBe(false);
      }
      // A stored appTheme wins over leftover old keys.
      settings.replaceAll({ appTheme: { colors: [], intensity: 0.5, grain: 0 }, themePalette: 'forest' });
      expect(settings.get('appTheme').palette).toBeUndefined();
    } finally {
      settings.replaceAll(before);
    }
  });
});

describe('deriveCustomAccent', () => {
  const lightBgs = [STOCK_BG.light, ...CURATED_PALETTES.map((p) => p.light.tokens['pmd-c-bg']!)].map((h) => parseHex(h)!);
  const darkBgs = [STOCK_BG.dark, ...CURATED_PALETTES.map((p) => p.dark.tokens['pmd-c-bg']!)].map((h) => parseHex(h)!);
  it.each(['#2563eb', '#ffcc00', '#ffffff', '#000000', '#00ff00', '#ff00ff', '#7a3fd1', '#1a237e', '#87ceeb'])(
    '%s meets the preset bar in light and dark',
    (hex) => {
      const a = deriveCustomAccent(hex);
      const l = parseHex(a.light)!;
      const d = parseHex(a.dark)!;
      expect(contrast(WHITE, l)).toBeGreaterThanOrEqual(4.5);
      for (const bg of lightBgs) expect(contrast(l, bg)).toBeGreaterThanOrEqual(3);
      expect(contrast(WHITE, d)).toBeGreaterThanOrEqual(3);
      for (const bg of darkBgs) expect(contrast(d, bg)).toBeGreaterThanOrEqual(3);
    },
  );

  it('leaves a color that already passes alone, and flags a nudged one', () => {
    expect(deriveCustomAccent('#2563eb')).toMatchObject({ light: '#2563eb', adjusted: false });
    const y = deriveCustomAccent('#ffcc00');
    expect(y.adjusted).toBe(true);
    // Still recognizably the same hue: red > green > blue, like the pick.
    const [r, g, b] = parseHex(y.light)!;
    expect(r).toBeGreaterThan(g);
    expect(g).toBeGreaterThan(b);
  });
});
