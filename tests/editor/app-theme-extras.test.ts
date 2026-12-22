/**
 * app-theme-extras.ts: palettes as three-color presets, grain as one
 * texture choice, and the one-time migration of the pre-Theme-colors
 * appearance keys.
 */
import { describe, expect, it } from 'vitest';
import {
  CURATED_PALETTES,
  DEFAULT_GRAIN,
  PALETTE_INTENSITY,
  PALETTE_PRESET_PAGE,
  accentSeedFromHex,
  accentFamily,
  activePalette,
  generateThemeWithExtras,
  matchingPalette,
  migrateLegacyAppearance,
  pickPreset,
  sanitizeExtendedAppTheme,
  type ExtendedAppTheme,
} from '../../src/editor/app-theme-extras.js';
import { APP_THEME_PRESET_PAGES, generateAppTheme, grainImage } from '../../src/editor/app-theme.js';
import { contrast, parseHex } from '../../src/editor/color-math.js';
import { settings } from '../../src/editor/settings.js';

const stock: ExtendedAppTheme = { colors: [], intensity: 0.5, grain: 0 };
const sepia = CURATED_PALETTES.find((p) => p.id === 'sepia')!;
const slate = CURATED_PALETTES.find((p) => p.id === 'slate')!;

describe('palette presets', () => {
  it('the Palettes page holds the four palettes, no more than a built-in page', () => {
    expect(PALETTE_PRESET_PAGE.label).toBe('Palettes');
    expect(PALETTE_PRESET_PAGE.presets.map((p) => p.label)).toEqual(['Sepia', 'Slate', 'Forest', 'Rosé']);
    expect(PALETTE_PRESET_PAGE.presets.length).toBeLessThanOrEqual(APP_THEME_PRESET_PAGES[0]!.presets.length);
  });

  it('picking a palette writes its three colors, the palette intensity, and its pairing', () => {
    const t = pickPreset({ ...stock, intensity: 0.9 }, slate);
    expect(t.colors).toEqual(slate.colors);
    expect(t.colors).not.toBe(slate.colors);
    expect(t.intensity).toBe(PALETTE_INTENSITY);
    expect(t.texture).toBe('grid');
    expect(pickPreset(stock, sepia).grain).toBe(DEFAULT_GRAIN);
  });

  it('a texture or grain the user chose is kept', () => {
    expect(pickPreset({ ...stock, texture: 'dots' }, slate).texture).toBe('dots');
    const grained = pickPreset({ ...stock, grain: 0.6 }, slate);
    expect(grained.grain).toBe(0.6);
    expect(grained.texture).toBeUndefined();
  });

  it('a built-in preset writes only its colors', () => {
    const preset = APP_THEME_PRESET_PAGES[0]!.presets[0]!;
    const t = pickPreset({ ...stock, intensity: 0.9 }, preset);
    expect(t).toEqual({ ...stock, intensity: 0.9, colors: preset.colors });
  });

  it('hand-tuned colors stay in use until the colors or intensity change', () => {
    const picked = pickPreset(stock, sepia);
    expect(activePalette(picked)).toBe(sepia);
    expect(activePalette({ ...picked, grain: 0.9 })).toBe(sepia);
    expect(activePalette({ ...picked, intensity: 0.6 })).toBeNull();
    expect(matchingPalette({ ...picked, intensity: 0.6 })).toBe(sepia);
    const dragged = pickPreset(stock, sepia);
    dragged.colors[2] = { h: 61, c: 0.5 };
    expect(matchingPalette(dragged)).toBeNull();
  });

  it('every palette accent is its own color, reached through color 2, and the fade is on', () => {
    for (const p of CURATED_PALETTES) {
      const full = generateAppTheme({ colors: p.colors, intensity: PALETTE_INTENSITY, grain: 0 }, 'light')!;
      const baseOnly = generateAppTheme({ colors: [p.colors[0]], intensity: PALETTE_INTENSITY, grain: 0 }, 'light')!;
      expect(full.tokens['pmd-c-accent'], p.id).not.toBe(baseOnly.tokens['pmd-c-accent']);
      expect(full.wash, p.id).toMatch(/^linear-gradient/);
    }
  });
});

describe('generateThemeWithExtras', () => {
  it('an untouched palette shows its hand-tuned colors in each mode, with a fade from its own surface', () => {
    const t = { ...pickPreset(stock, slate), grain: 0.3 };
    for (const mode of ['light', 'dark'] as const) {
      const out = generateThemeWithExtras(t, mode)!;
      const p = slate[mode];
      expect(out.tokens).toEqual({ ...p.tokens, ...accentFamily(p.accent, p.accentHover, p.tokens['pmd-c-bg']!) });
      expect(out.wash!.startsWith(`linear-gradient(90deg, ${p.tokens['pmd-c-surface']},`)).toBe(true);
      expect(out.grain).toBe(grainImage(0.3));
    }
  });

  it('is the generator once a palette is edited, and for any other colors', () => {
    const t = { ...pickPreset(stock, sepia), intensity: 0.7 };
    expect(generateThemeWithExtras(t, 'dark')).toEqual(generateAppTheme(t, 'dark'));
    const other = { ...stock, colors: [{ h: 200, c: 0.8 }] };
    expect(generateThemeWithExtras(other, 'light')).toEqual(generateAppTheme(other, 'light'));
  });

  it('gives grain with the built-in colors, and nothing for the stock look', () => {
    expect(generateThemeWithExtras(stock, 'light')).toBeNull();
    expect(generateThemeWithExtras({ ...stock, grain: 0.4 }, 'light')).toEqual({ tokens: {}, wash: null, grain: grainImage(0.4) });
  });
});

describe('sanitizeExtendedAppTheme', () => {
  it('keeps known extras and drops the rest', () => {
    const t = sanitizeExtendedAppTheme({ ...stock, texture: 'linen', textureStrength: 3, accent: 'teal', palette: 'sepia' });
    expect(t).toEqual({ ...stock, texture: 'linen', textureStrength: 1 });
    expect(sanitizeExtendedAppTheme({ ...stock, texture: 'grain' }).texture).toBeUndefined();
  });

  it('one texture at a time: a texture clears grain', () => {
    expect(sanitizeExtendedAppTheme({ ...stock, grain: 0.5, texture: 'dots' }).grain).toBe(0);
    expect(sanitizeExtendedAppTheme({ ...stock, grain: 0.5 }).grain).toBe(0.5);
  });
});

describe('accentSeedFromHex', () => {
  it('lands the generated light accent near the old accent', () => {
    for (const hex of ['#2563eb', '#be2f5c', '#18803d', '#a85a06']) {
      const seed = accentSeedFromHex(hex);
      const accent = generateAppTheme({ colors: [{ h: 0, c: 0 }, seed], intensity: 0.5, grain: 0 }, 'light')!.tokens['pmd-c-accent']!;
      // Same family and weight: the two barely differ in lightness.
      expect(contrast(parseHex(accent)!, parseHex(hex)!), hex).toBeLessThan(1.6);
    }
  });

  it('never goes grey, even for a dull color', () => {
    expect(accentSeedFromHex('#777777').c).toBeGreaterThanOrEqual(0.12);
  });
});

describe('migrateLegacyAppearance', () => {
  it('returns null for the stock look', () => {
    expect(migrateLegacyAppearance({})).toBeNull();
    expect(migrateLegacyAppearance({ themePalette: 'default', themeAccent: 'auto', chromeTexture: 'none' })).toBeNull();
  });

  it('a palette becomes its three colors and paired texture', () => {
    expect(migrateLegacyAppearance({ themePalette: 'slate' })).toEqual({
      colors: slate.colors,
      intensity: PALETTE_INTENSITY,
      grain: 0,
      texture: 'grid',
      textureStrength: 0.7,
    });
    expect(migrateLegacyAppearance({ themePalette: 'sepia' })!.grain).toBeCloseTo(0.7 * 0.35);
  });

  it('an accent becomes color 2: after a grey color 1, or replacing the palette accent', () => {
    const blue = migrateLegacyAppearance({ themeAccent: 'blue' })!;
    expect(blue.colors[0]).toEqual({ h: 0, c: 0 });
    expect(blue.colors[1]).toEqual(accentSeedFromHex('#2563eb'));
    const custom = migrateLegacyAppearance({ themePalette: 'forest', themeAccent: 'custom', themeAccentCustom: '#AA3300' })!;
    expect(custom.colors).toHaveLength(3);
    expect(custom.colors[1]).toEqual(accentSeedFromHex('#aa3300'));
    expect(migrateLegacyAppearance({ themeAccent: 'custom', themeAccentCustom: 'junk' })!.colors[1]).toEqual(
      accentSeedFromHex('#2563eb'),
    );
  });

  it('textures carry their strength; custom becomes image', () => {
    expect(migrateLegacyAppearance({ chromeTexture: 'dots', chromeTextureIntensity: 40 })).toMatchObject({
      texture: 'dots',
      textureStrength: 0.4,
    });
    expect(migrateLegacyAppearance({ chromeTexture: 'custom' })).toMatchObject({ texture: 'image' });
    expect(migrateLegacyAppearance({ chromeTexture: 'grain', chromeTextureIntensity: 100 })!.grain).toBe(0.35);
  });

  it('runs through the settings boundary', () => {
    const before = settings.all();
    try {
      settings.replaceAll({ themePalette: 'rose', themeAccent: 'teal' } as never);
      const t = settings.get('appTheme');
      expect(t.colors[0]).toEqual(CURATED_PALETTES.find((p) => p.id === 'rose')!.colors[0]);
      expect(t.colors[1]).toEqual(accentSeedFromHex('#0f766e'));
      expect(t.texture).toBe('dots');
    } finally {
      settings.replaceAll(before);
    }
  });
});
