/**
 * Extras on top of the app theme (app-theme.ts): curated palettes,
 * accent presets, and pattern / image textures. Settings → Appearance
 * shows them under "More theme options" in the Theme colors row.
 *
 * Every extra is an optional field on the stored `appTheme`; a theme
 * without them is exactly the upstream theme. They compose with the
 * generator rather than replacing it:
 *
 *   - `palette`: a hand-tuned light/dark token set (Sepia, Slate,
 *     Forest, Rosé). It stands in for the generated tokens only while
 *     the theme's colors and intensity still equal the palette's seed,
 *     so the first edit in the picker turns it into an ordinary
 *     generated theme, starting from a similar color.
 *   - `accent`: a preset id or `#rrggbb`. Replaces the accent family
 *     (whatever the colors would give it), with a light and a dark
 *     variant, both held to the stock accent's contrast bar.
 *   - `texture` + `textureStrength`: a pattern (dots / grid / linen) or
 *     the user's own image behind the ribbon, navigation pane and
 *     status bar. Painted by themes.css; theme-apply.ts caps its
 *     opacity so every label stays readable. Independent of the
 *     theme's own grain, and shown with built-in colors too.
 *
 * Tokens follow the same layering as the generator's: they are written
 * inline on the root by `applyColorTokens` (index.ts), under the
 * per-token Color overrides.
 */

import {
  generateAppTheme,
  grainImage,
  sanitizeAppTheme,
  type AppTheme,
  type AppThemeColor,
  type AppThemeMode,
  type GeneratedAppTheme,
} from './app-theme.js';
import { BLACK, WHITE, contrast, mix, parseHex, smallestPassing, toHex, type RGB } from './color-math.js';

// ─── Types ─────────────────────────────────────────────────────────

export const THEME_PALETTE_IDS = ['sepia', 'slate', 'forest', 'rose'] as const;
export type ThemePaletteId = (typeof THEME_PALETTE_IDS)[number];

export const THEME_ACCENT_IDS = ['blue', 'teal', 'violet', 'rose', 'amber', 'green'] as const;
export type ThemeAccentId = (typeof THEME_ACCENT_IDS)[number];

export const THEME_TEXTURES = ['dots', 'grid', 'linen', 'image'] as const;
export type ThemeTexture = (typeof THEME_TEXTURES)[number];

export interface ThemeExtras {
  /** Curated palette, in effect while the colors and intensity equal
   *  its seed (see `activePalette`). */
  palette?: ThemePaletteId;
  /** Accent preset id or `#rrggbb` (lowercase). */
  accent?: ThemeAccentId | string;
  /** Pattern or image behind the chrome bars. */
  texture?: ThemeTexture;
  /** 0–1. 1 is as strong as keeps every label readable (unless the
   *  readability limit is turned off). */
  textureStrength?: number;
}

export type ExtendedAppTheme = AppTheme & ThemeExtras;

export const DEFAULT_TEXTURE_STRENGTH = 0.7;

// ─── Curated palettes ──────────────────────────────────────────────

/** A palette's chrome colors for one mode. Tokens a palette leaves out
 *  keep their stock values. */
export interface PaletteTokens {
  accent: string;
  accentHover: string;
  /** Token name (no `--`) to `#rrggbb`. */
  tokens: Readonly<Record<string, string>>;
}

export interface CuratedPalette {
  id: ThemePaletteId;
  label: string;
  /** Where the palette sits in the picker's field. Picking the palette
   *  writes these colors, so the handle shows a similar color and
   *  dragging it continues from there. */
  seed: AppThemeColor;
  /** What the palette comes with, applied when picked if the theme
   *  has no texture or grain yet: a pattern, or the theme's grain at
   *  this strength. */
  pairing: { texture: Exclude<ThemeTexture, 'image'> } | { grain: number };
  light: PaletteTokens;
  dark: PaletteTokens;
}

/** Intensity a palette is written with; part of what keeps it active. */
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

export const CURATED_PALETTES: readonly CuratedPalette[] = [
  {
    id: 'sepia',
    label: 'Sepia',
    seed: { h: 80, c: 0.7 },
    pairing: { grain: 0.25 },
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
    seed: { h: 250, c: 0.3 },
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
    seed: { h: 140, c: 0.45 },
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
    seed: { h: 4, c: 0.45 },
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

export function curatedPalette(id: string | undefined): CuratedPalette | null {
  return CURATED_PALETTES.find((p) => p.id === id) ?? null;
}

/** The stock chrome background, the backdrop the accent is checked on
 *  when no palette is active. */
export const STOCK_BG: Readonly<Record<AppThemeMode, string>> = { light: '#ffffff', dark: '#1a1a1a' };

function sameColor(a: AppThemeColor, b: AppThemeColor): boolean {
  return a.h === b.h && a.c === b.c && a.l === b.l;
}

/** The palette in effect for `theme`: named, and its colors and
 *  intensity untouched since it was picked. */
export function activePalette(theme: ExtendedAppTheme): CuratedPalette | null {
  const p = curatedPalette(theme.palette);
  if (!p) return null;
  const [only, ...rest] = theme.colors;
  if (!only || rest.length > 0 || !sameColor(only, p.seed)) return null;
  return Math.abs(theme.intensity - PALETTE_INTENSITY) < 1e-9 ? p : null;
}

/** The theme that picking `p` writes: its seed and intensity, plus its
 *  pairing when the theme has no texture or grain of its own. Accent,
 *  texture and grain the user chose are kept. */
export function pickPalette(theme: ExtendedAppTheme, p: CuratedPalette): ExtendedAppTheme {
  const next: ExtendedAppTheme = {
    ...theme,
    colors: [{ ...p.seed }],
    intensity: PALETTE_INTENSITY,
    palette: p.id,
  };
  if (!theme.texture && theme.grain === 0) {
    if ('texture' in p.pairing) next.texture = p.pairing.texture;
    else next.grain = p.pairing.grain;
  }
  return next;
}

// ─── Accents ───────────────────────────────────────────────────────

export interface AccentPreset {
  id: ThemeAccentId;
  label: string;
  light: { accent: string; hover: string };
  dark: { accent: string; hover: string };
}

export const ACCENT_PRESETS: readonly AccentPreset[] = [
  { id: 'blue', label: 'Blue', light: { accent: '#2563eb', hover: '#1d4ed8' }, dark: { accent: '#5a8fff', hover: '#7aa5ff' } },
  { id: 'teal', label: 'Teal', light: { accent: '#0f766e', hover: '#115e59' }, dark: { accent: '#2a9d8f', hover: '#3fb3a5' } },
  { id: 'violet', label: 'Violet', light: { accent: '#6d4fd8', hover: '#5b3cc4' }, dark: { accent: '#8b74e8', hover: '#a08ced' } },
  { id: 'rose', label: 'Rose', light: { accent: '#be2f5c', hover: '#a3264e' }, dark: { accent: '#d4577c', hover: '#de7393' } },
  { id: 'amber', label: 'Amber', light: { accent: '#a85a06', hover: '#8f4c04' }, dark: { accent: '#c27a0e', hover: '#d18f2a' } },
  { id: 'green', label: 'Green', light: { accent: '#18803d', hover: '#146c33' }, dark: { accent: '#2f9e55', hover: '#45b36a' } },
];

const HEX6 = /^#[0-9a-f]{6}$/i;

/** Backgrounds a custom accent must show against: stock and every
 *  palette, per mode. */
const LIGHT_BGS: readonly RGB[] = [STOCK_BG.light, ...CURATED_PALETTES.map((p) => p.light.tokens['pmd-c-bg']!)].map(
  (h) => parseHex(h)!,
);
const DARK_BGS: readonly RGB[] = [STOCK_BG.dark, ...CURATED_PALETTES.map((p) => p.dark.tokens['pmd-c-bg']!)].map(
  (h) => parseHex(h)!,
);

export interface CustomAccent {
  light: string;
  lightHover: string;
  dark: string;
  darkHover: string;
  /** The light variant differs from the picked color (it was nudged
   *  darker to pass). */
  adjusted: boolean;
}

/** Light and dark accents from one picked color, held to the same bar
 *  as the presets: white text on it >= 4.5:1 in light (3:1 in dark),
 *  and >= 3:1 against every palette background. Moves only as far as
 *  needed, keeping the hue. */
export function deriveCustomAccent(hex: string): CustomAccent {
  const pick = parseHex(hex) ?? parseHex('#2563eb')!;
  // Judge the color as it will be written (rounded to #rrggbb), so
  // rounding can't drop it a hair under the bar.
  const toward = (from: RGB, to: RGB, t: number): RGB => parseHex(toHex(mix(from, to, t)))!;

  const lightFill = (c: RGB): boolean => contrast(WHITE, c) >= 4.5;
  const lightMark = (c: RGB): boolean => LIGHT_BGS.every((b) => contrast(c, b) >= 3);
  const light = toward(pick, BLACK, smallestPassing((t) => {
    const c = toward(pick, BLACK, t);
    return lightFill(c) && lightMark(c);
  }));

  // Dark mode: a lighter shade of the pick, as the presets do, then into
  // the band where white text reads (>= 3:1) and it shows on dark
  // backgrounds (>= 3:1). Each bound is monotone along its own direction.
  const darkFill = (c: RGB): boolean => contrast(WHITE, c) >= 3;
  const darkMark = (c: RGB): boolean => DARK_BGS.every((b) => contrast(c, b) >= 3);
  let dark = toward(pick, WHITE, 0.2);
  if (!darkFill(dark)) {
    const start = dark;
    dark = toward(start, BLACK, smallestPassing((t) => darkFill(toward(start, BLACK, t))));
  } else if (!darkMark(dark)) {
    const start = dark;
    dark = toward(start, WHITE, smallestPassing((t) => darkMark(toward(start, WHITE, t))));
  }

  const lightHex = toHex(light);
  return {
    light: lightHex,
    lightHover: toHex(mix(light, BLACK, 0.15)),
    dark: toHex(dark),
    darkHover: toHex(mix(dark, WHITE, 0.15)),
    adjusted: lightHex !== toHex(pick),
  };
}

/** The accent pair `accent` names for `mode`, or null for none. */
export function resolveAccent(accent: string | undefined, mode: AppThemeMode): { accent: string; hover: string } | null {
  if (!accent) return null;
  const preset = ACCENT_PRESETS.find((p) => p.id === accent);
  if (preset) return preset[mode];
  if (!HEX6.test(accent)) return null;
  const c = deriveCustomAccent(accent);
  return mode === 'light' ? { accent: c.light, hover: c.lightHover } : { accent: c.dark, hover: c.darkHover };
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

// ─── Generation ────────────────────────────────────────────────────

/** The generator's output with the extras applied, or null when the
 *  theme sets nothing (built-in colors, no accent). Textures are not
 *  tokens; theme-apply.ts paints them. */
export function generateThemeWithExtras(theme: ExtendedAppTheme, mode: AppThemeMode): GeneratedAppTheme | null {
  const palette = activePalette(theme);
  let out: GeneratedAppTheme | null;
  if (palette) {
    const p = palette[mode];
    out = {
      tokens: { ...p.tokens, ...accentFamily(p.accent, p.accentHover, p.tokens['pmd-c-bg']!) },
      wash: null,
      grain: grainImage(theme.grain),
    };
  } else {
    out = generateAppTheme(theme, mode);
  }
  const accent = resolveAccent(theme.accent, mode);
  if (accent) {
    const bg = out?.tokens['pmd-c-bg'] ?? STOCK_BG[mode];
    const family = accentFamily(accent.accent, accent.hover, bg);
    out = out
      ? { ...out, tokens: { ...out.tokens, ...family } }
      : { tokens: family, wash: null, grain: null };
  }
  return out;
}

// ─── Persistence ───────────────────────────────────────────────────

function clamp01(v: number): number {
  return Math.min(1, Math.max(0, v));
}

/** `sanitizeAppTheme` plus the extras: unknown values dropped. */
export function sanitizeExtendedAppTheme(raw: unknown): ExtendedAppTheme {
  const theme: ExtendedAppTheme = sanitizeAppTheme(raw);
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return theme;
  const r = raw as Record<string, unknown>;
  if (typeof r['palette'] === 'string' && (THEME_PALETTE_IDS as readonly string[]).includes(r['palette'])) {
    theme.palette = r['palette'] as ThemePaletteId;
  }
  const accent = r['accent'];
  if (typeof accent === 'string') {
    if ((THEME_ACCENT_IDS as readonly string[]).includes(accent)) theme.accent = accent;
    else if (HEX6.test(accent)) theme.accent = accent.toLowerCase();
  }
  if (typeof r['texture'] === 'string' && (THEME_TEXTURES as readonly string[]).includes(r['texture'])) {
    theme.texture = r['texture'] as ThemeTexture;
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

/**
 * The theme for settings saved before Theme colors existed, from the
 * old Palette / Accent / Background texture keys (`themePalette`,
 * `themeAccent`, `themeAccentCustom`, `chromeTexture`,
 * `chromeTextureIntensity`). Returns null when there is nothing to
 * carry over. Used once: the result is saved as `appTheme` and the old
 * keys are dropped.
 */
export function migrateLegacyAppearance(s: Record<string, unknown>): ExtendedAppTheme | null {
  const palette = typeof s['themePalette'] === 'string' ? s['themePalette'] : 'default';
  const accent = typeof s['themeAccent'] === 'string' ? s['themeAccent'] : 'auto';
  const texture = typeof s['chromeTexture'] === 'string' ? s['chromeTexture'] : 'auto';
  if (palette === 'default' && accent === 'auto' && (texture === 'auto' || texture === 'none')) return null;

  let theme: ExtendedAppTheme = { colors: [], intensity: 0.5, grain: 0 };
  const curated = curatedPalette(palette);
  if (curated) theme = { ...theme, colors: [{ ...curated.seed }], intensity: PALETTE_INTENSITY, palette: curated.id };

  if ((THEME_ACCENT_IDS as readonly string[]).includes(accent)) {
    theme.accent = accent;
  } else if (accent === 'custom') {
    const custom = s['themeAccentCustom'];
    theme.accent = typeof custom === 'string' && HEX6.test(custom) ? custom.toLowerCase() : '#2563eb';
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
