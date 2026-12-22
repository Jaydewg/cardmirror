/**
 * Extras on top of the app theme (app-theme.ts): curated palettes and
 * pattern / image textures, shown in the Theme colors row of
 * Settings → Appearance.
 *
 *   - Palettes (Sepia, Slate, Forest, Rosé) are a page of the picker's
 *     preset swatches. Each writes three colors (surface tint, accent,
 *     the last stop of the toolbar fade) and has hand-tuned light and
 *     dark colors. The hand-tuned colors are used while the theme's
 *     colors and intensity still equal the palette's; the first edit in
 *     the picker hands over to the generator, starting from the same
 *     three colors. That hand-over shifts the look slightly, most in the
 *     dark-mode accent and Sepia's light text (the generator makes one
 *     accent for both modes; the palettes tune each mode). Picking one
 *     can also bring a paired texture. Nothing about a palette is stored
 *     beyond its colors.
 *   - `texture` + `textureStrength`: a pattern (dots / grid / linen) or
 *     the user's own image behind the ribbon, navigation pane and status
 *     bar. Painted by themes.css; theme-apply.ts caps its opacity so
 *     every label stays readable. The theme's own `grain` is offered as
 *     one more texture choice: a theme has grain or a texture, never
 *     both, and either works with the built-in colors too.
 *
 * A theme without the extras is exactly the upstream theme.
 */

import { BLACK, WHITE, mix, parseHex, toHex } from './color-math.js';
import {
  generateAppTheme,
  grainImage,
  sanitizeAppTheme,
  type AppTheme,
  type AppThemeColor,
  type AppThemeMode,
  type AppThemePreset,
  type AppThemePresetPage,
  type GeneratedAppTheme,
} from './app-theme.js';

// ─── Types ─────────────────────────────────────────────────────────

export const THEME_TEXTURES = ['dots', 'grid', 'linen', 'image'] as const;
export type ThemeTexture = (typeof THEME_TEXTURES)[number];

export interface ThemeExtras {
  /** Pattern or image behind the chrome bars. */
  texture?: ThemeTexture;
  /** 0–1. 1 is as strong as keeps every label readable (unless the
   *  readability limit is turned off). */
  textureStrength?: number;
}

export type ExtendedAppTheme = AppTheme & ThemeExtras;

export const DEFAULT_TEXTURE_STRENGTH = 0.7;

/** Grain a theme gets when Grain is picked as its texture. */
export const DEFAULT_GRAIN = 0.25;

// ─── Curated palettes ──────────────────────────────────────────────

export const THEME_PALETTE_IDS = ['sepia', 'slate', 'forest', 'rose'] as const;
export type ThemePaletteId = (typeof THEME_PALETTE_IDS)[number];

/** A palette's hand-tuned chrome colors for one mode. Tokens a palette
 *  leaves out keep their stock values. */
export interface PaletteTokens {
  accent: string;
  accentHover: string;
  /** Token name (no `--`) to `#rrggbb`. */
  tokens: Readonly<Record<string, string>>;
}

export interface CuratedPalette extends AppThemePreset {
  id: ThemePaletteId;
  /** Surface tint, accent, and the last stop of the toolbar fade. The
   *  generator's starting point once the palette is edited. */
  colors: [AppThemeColor, AppThemeColor, AppThemeColor];
  /** What the palette comes with when the theme has no texture or grain
   *  yet: a pattern, or grain at this strength. */
  pairing: { texture: Exclude<ThemeTexture, 'image'> } | { grain: number };
  light: PaletteTokens;
  dark: PaletteTokens;
}

/** Intensity a palette is written with; part of what keeps its
 *  hand-tuned colors in use. */
export const PALETTE_INTENSITY = 0.5;

function surfaces(
  bg: string, bgSoft: string, surfaceSoft: string, surface: string, surfaceAlt: string,
  border: string, borderSoft: string, divider: string, dividerFaint: string,
  hover: string, hoverStrong: string,
  text: string, textSecondary: string, textMuted: string, textFaint: string,
): Record<string, string> {
  return {
    'pmd-c-bg': bg,
    'pmd-c-bg-soft': bgSoft,
    'pmd-c-surface-soft': surfaceSoft,
    'pmd-c-surface': surface,
    'pmd-c-surface-alt': surfaceAlt,
    'pmd-c-border': border,
    'pmd-c-border-soft': borderSoft,
    'pmd-c-divider': divider,
    'pmd-c-divider-faint': dividerFaint,
    'pmd-c-hover': hover,
    'pmd-c-hover-strong': hoverStrong,
    'pmd-c-text': text,
    'pmd-c-text-secondary': textSecondary,
    'pmd-c-text-muted': textMuted,
    'pmd-c-text-faint': textFaint,
  };
}

/** The accents carry a depth so they land near the hand-tuned accents
 *  these palettes had before Theme colors (sienna, steel blue, pine,
 *  raspberry). */
export const CURATED_PALETTES: readonly CuratedPalette[] = [
  {
    id: 'sepia',
    label: 'Sepia',
    colors: [{ h: 80, c: 0.55 }, { h: 45, c: 0.17, l: 0.63 }, { h: 60, c: 0.45 }],
    pairing: { grain: DEFAULT_GRAIN },
    light: {
      accent: '#a0522d',
      accentHover: '#8a4424',
      tokens: surfaces(
        '#fbf6ec', '#f6efe1', '#f8f1e4', '#efe5d2', '#e6d9c1',
        '#cdbb9b', '#d6c6a8', '#e2d5bd', '#ebe0cc', '#eadfc9', '#e0d2b7',
        '#3b2f22', '#5c4a36', '#6e5a44', '#8c7860',
      ),
    },
    dark: {
      accent: '#c27a45',
      accentHover: '#d08f5e',
      tokens: surfaces(
        '#1c1814', '#241f1a', '#211c17', '#2a241e', '#332c24',
        '#54493c', '#433a30', '#352e26', '#2c2620', '#3a3229', '#463d32',
        '#ece3d6', '#c4b6a3', '#a39480', '#85776a',
      ),
    },
  },
  {
    id: 'slate',
    label: 'Slate',
    colors: [{ h: 250, c: 0.3 }, { h: 246, c: 0.15, l: 0.54 }, { h: 215, c: 0.3 }],
    pairing: { texture: 'grid' },
    light: {
      accent: '#33658f',
      accentHover: '#28557a',
      tokens: surfaces(
        '#f7f9fc', '#f1f4f8', '#f4f6fa', '#e9eef4', '#dfe6ee',
        '#bcc7d4', '#c9d2dd', '#dbe2ea', '#e6ebf1', '#e2e8ef', '#d6dee8',
        '#1e2733', '#445163', '#556275', '#7a8698',
      ),
    },
    dark: {
      accent: '#5a8cc6',
      accentHover: '#76a2d4',
      tokens: surfaces(
        '#141a22', '#1a212b', '#171e27', '#1f2733', '#27313f',
        '#435064', '#344052', '#29323f', '#212935', '#2c3644', '#384456',
        '#e3e9f1', '#b3bfcd', '#93a0b1', '#717e90',
      ),
    },
  },
  {
    id: 'forest',
    label: 'Forest',
    colors: [{ h: 140, c: 0.45 }, { h: 148, c: 0.15, l: 0.5 }, { h: 105, c: 0.45 }],
    pairing: { texture: 'linen' },
    light: {
      accent: '#2f6b3a',
      accentHover: '#25582f',
      tokens: surfaces(
        '#f6f9f5', '#eff4ed', '#f2f6f0', '#e5ede2', '#d9e4d5',
        '#b5c6ae', '#c4d2be', '#d6e1d2', '#e3eadf', '#dfe8db', '#d2dfcd',
        '#1f2a1e', '#435241', '#546451', '#778674',
      ),
    },
    dark: {
      accent: '#4e9a5c',
      accentHover: '#66ad73',
      tokens: surfaces(
        '#141a15', '#1a221b', '#171e18', '#1f2920', '#283328',
        '#435343', '#354435', '#2a352a', '#222b22', '#2d392d', '#394839',
        '#e2ebe0', '#b5c4b2', '#95a692', '#748572',
      ),
    },
  },
  {
    id: 'rose',
    label: 'Rosé',
    colors: [{ h: 4, c: 0.45 }, { h: 4, c: 0.49, l: 0.57 }, { h: 330, c: 0.4 }],
    pairing: { texture: 'dots' },
    light: {
      accent: '#a3385a',
      accentHover: '#8a2c4b',
      tokens: surfaces(
        '#fdf7f8', '#f9eff1', '#fbf3f4', '#f3e4e7', '#ead6da',
        '#d4b6bd', '#dfc6cc', '#ecdadd', '#f2e5e7', '#f0dfe2', '#e7d0d5',
        '#33232a', '#5a4249', '#6c535a', '#8f7880',
      ),
    },
    dark: {
      accent: '#c75a7c',
      accentHover: '#d47591',
      tokens: surfaces(
        '#1d1519', '#251c21', '#21181d', '#2b2127', '#352930',
        '#574450', '#45363f', '#372b32', '#2d2329', '#3b2e36', '#483842',
        '#f0e3e8', '#cbb5be', '#a8929c', '#8a7580',
      ),
    },
  },
];

/** The palettes as a page of the picker's preset swatches. */
export const PALETTE_PRESET_PAGE: AppThemePresetPage = { label: 'Palettes', presets: [...CURATED_PALETTES] };

export function curatedPalette(id: string | undefined): CuratedPalette | null {
  return CURATED_PALETTES.find((p) => p.id === id) ?? null;
}

function sameColors(a: readonly AppThemeColor[], b: readonly AppThemeColor[]): boolean {
  return a.length === b.length && a.every((c, i) => c.h === b[i]!.h && c.c === b[i]!.c && c.l === b[i]!.l);
}

/** The palette whose colors the theme has, if any (the pressed
 *  swatch). */
export function matchingPalette(theme: AppTheme): CuratedPalette | null {
  return CURATED_PALETTES.find((p) => sameColors(p.colors, theme.colors)) ?? null;
}

/** The palette whose hand-tuned colors are in use: its colors and the
 *  palette intensity, untouched since it was picked. */
export function activePalette(theme: AppTheme): CuratedPalette | null {
  const p = matchingPalette(theme);
  return p && Math.abs(theme.intensity - PALETTE_INTENSITY) < 1e-9 ? p : null;
}

/** The accent family from one accent pair, as the stock stylesheet
 *  relates them: tint and drop shades mixed toward the background. */
export function accentFamily(accent: string, hover: string, bg: string): Record<string, string> {
  const a = parseHex(accent) ?? BLACK;
  const b = parseHex(bg) ?? WHITE;
  return {
    'pmd-c-accent': accent,
    'pmd-c-accent-hover': hover,
    'pmd-c-accent-soft': `rgba(${a[0]}, ${a[1]}, ${a[2]}, 0.14)`,
    'pmd-c-focus': accent,
    'pmd-c-drop': accent,
    'pmd-c-drop-soft': toHex(mix(b, a, 0.1)),
    'pmd-c-drop-mid': toHex(mix(b, a, 0.2)),
  };
}

/** The theme a preset swatch writes. Every preset writes its colors;
 *  a palette also resets the intensity and brings its pairing when the
 *  theme has no texture or grain of its own. */
export function pickPreset(theme: ExtendedAppTheme, preset: AppThemePreset): ExtendedAppTheme {
  const colors = preset.colors.map((c) => ({ ...c }));
  const p = CURATED_PALETTES.find((x) => x === preset);
  if (!p) return { ...theme, colors };
  const next: ExtendedAppTheme = { ...theme, colors, intensity: PALETTE_INTENSITY };
  if (!theme.texture && theme.grain === 0) {
    if ('texture' in p.pairing) next.texture = p.pairing.texture;
    else next.grain = p.pairing.grain;
  }
  return next;
}

// ─── Generation ────────────────────────────────────────────────────

/** The toolbar fade for an untouched palette. The fade is drawn over
 *  the ribbon's surface color, so it starts from the palette's own
 *  surface, passes a hint of its accent, and ends on the surface the
 *  generator gives the third color. */
function paletteWash(palette: CuratedPalette, mode: AppThemeMode): string {
  const p = palette[mode];
  const surface = parseHex(p.tokens['pmd-c-surface']!)!;
  const middle = toHex(mix(surface, parseHex(p.accent)!, 0.06));
  const third = generateAppTheme({ colors: [palette.colors[2]], intensity: PALETTE_INTENSITY, grain: 0 }, mode)!;
  return `linear-gradient(90deg, ${toHex(surface)}, ${middle}, ${third.tokens['pmd-c-surface']!})`;
}

/** The tokens for a theme: a palette's hand-tuned colors while it is
 *  untouched (with the generator's toolbar fade from its three colors),
 *  else the generator's output, plus grain when the theme has grain but
 *  no colors. Null when the theme sets nothing. Textures are not
 *  tokens; theme-apply.ts paints them. */
export function generateThemeWithExtras(theme: ExtendedAppTheme, mode: AppThemeMode): GeneratedAppTheme | null {
  const out = generateAppTheme(theme, mode);
  const palette = activePalette(theme);
  if (out && palette) {
    const p = palette[mode];
    return {
      ...out,
      tokens: { ...p.tokens, ...accentFamily(p.accent, p.accentHover, p.tokens['pmd-c-bg']!) },
      wash: paletteWash(palette, mode),
    };
  }
  if (out) return out;
  const grain = grainImage(theme.grain);
  return grain ? { tokens: {}, wash: null, grain } : null;
}

// ─── Persistence ───────────────────────────────────────────────────

function clamp01(v: number): number {
  return Math.min(1, Math.max(0, v));
}

/** `sanitizeAppTheme` plus the extras: unknown values dropped, and
 *  grain cleared when a texture is set (one texture at a time). */
export function sanitizeExtendedAppTheme(raw: unknown): ExtendedAppTheme {
  const theme: ExtendedAppTheme = sanitizeAppTheme(raw);
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return theme;
  const r = raw as Record<string, unknown>;
  if (typeof r['texture'] === 'string' && (THEME_TEXTURES as readonly string[]).includes(r['texture'])) {
    theme.texture = r['texture'] as ThemeTexture;
    theme.grain = 0;
  }
  const strength = r['textureStrength'];
  if (typeof strength === 'number' && Number.isFinite(strength)) theme.textureStrength = clamp01(strength);
  return theme;
}

/** Strength of the theme's texture, default when unset. */
export function textureStrengthOf(theme: ExtendedAppTheme): number {
  return theme.textureStrength ?? DEFAULT_TEXTURE_STRENGTH;
}

/** Share of upstream's grain range that the old "Grain" texture at
 *  100% maps to. The old grain was faint black noise; the theme's grain
 *  is stronger at the same setting. */
const LEGACY_GRAIN_SCALE = 0.35;

const LEGACY_PALETTE_TEXTURE: Readonly<Record<string, string>> = {
  default: 'none',
  sepia: 'grain',
  slate: 'grid',
  forest: 'linen',
  rose: 'dots',
};

/** The old accent presets' light-mode colors. */
const LEGACY_ACCENTS: Readonly<Record<string, string>> = {
  blue: '#2563eb',
  teal: '#0f766e',
  violet: '#6d4fd8',
  rose: '#be2f5c',
  amber: '#a85a06',
  green: '#18803d',
};

const HEX6 = /^#[0-9a-f]{6}$/i;

/** OKLCH of a `#rrggbb` color. */
function hexToOklch(hex: string): { l: number; c: number; h: number } {
  const n = parseInt(hex.slice(1), 16);
  const lin = (v: number): number => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => lin(v / 255)) as [number, number, number];
  const l_ = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m_ = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s_ = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const L = 0.2104542553 * l_ + 0.793617785 * m_ - 0.0040720468 * s_;
  const A = 1.9779984951 * l_ - 2.428592205 * m_ + 0.4505937099 * s_;
  const B = 0.0259040371 * l_ + 0.7827717662 * m_ - 0.808675766 * s_;
  const h = (Math.atan2(B, A) * 180) / Math.PI;
  return { l: L, c: Math.hypot(A, B), h: h < 0 ? h + 360 : h };
}

/** The accent seed (a theme's second color) that comes closest to an
 *  old accent color. Inverts the generator's light-mode accent: chroma
 *  0.1 + 0.09 × vividness, lightness 0.56 at standard depth moving
 *  0.385 per unit of depth. Vividness stays above the grey cut-off so
 *  it is always used as an accent. */
export function accentSeedFromHex(hex: string): AppThemeColor {
  const { l, c, h } = hexToOklch(hex);
  const vivid = Math.round(Math.min(1, Math.max(0.15, (c - 0.1) / 0.09)) * 100) / 100;
  const depth = Math.round(Math.min(0.85, Math.max(0.3, 0.72 - (0.56 - l) / 0.385)) * 100) / 100;
  const seed: AppThemeColor = { h: Math.round(h), c: vivid };
  return Math.abs(depth - 0.72) < 0.005 ? seed : { ...seed, l: depth };
}

/**
 * The theme for settings saved before Theme colors existed, from the
 * old Palette / Accent / Background texture keys (`themePalette`,
 * `themeAccent`, `themeAccentCustom`, `chromeTexture`,
 * `chromeTextureIntensity`). Returns null when there is nothing to
 * carry over. Used once: the result is saved as `appTheme` and the old
 * keys are dropped.
 *
 * A palette becomes its three colors; an accent becomes the second
 * color (after a grey first color, which tints nothing, when there was
 * no palette).
 */
export function migrateLegacyAppearance(s: Record<string, unknown>): ExtendedAppTheme | null {
  const palette = typeof s['themePalette'] === 'string' ? s['themePalette'] : 'default';
  const accent = typeof s['themeAccent'] === 'string' ? s['themeAccent'] : 'auto';
  const texture = typeof s['chromeTexture'] === 'string' ? s['chromeTexture'] : 'auto';
  if (palette === 'default' && accent === 'auto' && (texture === 'auto' || texture === 'none')) return null;

  const theme: ExtendedAppTheme = { colors: [], intensity: 0.5, grain: 0 };
  const curated = curatedPalette(palette);
  if (curated) {
    theme.colors = curated.colors.map((c) => ({ ...c }));
    theme.intensity = PALETTE_INTENSITY;
  }

  let accentHex: string | null = LEGACY_ACCENTS[accent] ?? null;
  if (accent === 'custom') {
    const custom = s['themeAccentCustom'];
    accentHex = typeof custom === 'string' && HEX6.test(custom) ? custom.toLowerCase() : '#2563eb';
  }
  if (accentHex) {
    const seed = accentSeedFromHex(accentHex);
    if (theme.colors.length === 0) theme.colors = [{ h: 0, c: 0 }, seed];
    else theme.colors[1] = seed;
  }

  const intensity = s['chromeTextureIntensity'];
  const strength = typeof intensity === 'number' && Number.isFinite(intensity) ? clamp01(intensity / 100) : DEFAULT_TEXTURE_STRENGTH;
  const resolved = texture === 'auto' ? (LEGACY_PALETTE_TEXTURE[palette] ?? 'none') : texture;
  if (resolved === 'grain') {
    theme.grain = Math.round(strength * LEGACY_GRAIN_SCALE * 100) / 100;
  } else if (resolved === 'dots' || resolved === 'grid' || resolved === 'linen') {
    theme.texture = resolved;
    theme.textureStrength = strength;
  } else if (resolved === 'custom') {
    theme.texture = 'image';
    theme.textureStrength = strength;
  }
  return theme;
}
