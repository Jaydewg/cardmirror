/**
 * Curated palettes and themes.css textures: structure and contrast
 * guardrails.
 *
 * - the stock color blocks in style.css also target the re-schemed bars;
 * - every palette's hand-tuned colors set the same tokens in light and
 *   dark (a token set in one mode only would leak the stock value);
 * - WCAG contrast for each palette's chrome text and accent as shown,
 *   and for text over the strongest bundled texture.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { CURATED_PALETTES, PALETTE_INTENSITY, generateThemeWithExtras } from '../../src/editor/app-theme-extras.js';
import type { AppThemeMode } from '../../src/editor/app-theme.js';
import { MAX_TEXTURE_OPACITY, TEXTURED_BARS, TILE_COVERAGE, maxTextureOpacity } from '../../src/editor/theme-apply.js';
import { BLACK, WHITE, contrast as contrastRgb, mix as mixRgb, parseHex } from '../../src/editor/color-math.js';

const themes = readFileSync(resolve(process.cwd(), 'src/editor/themes.css'), 'utf8');
const style = readFileSync(resolve(process.cwd(), 'src/editor/style.css'), 'utf8');

/** Declarations of every top-level rule whose selector list STARTS with
 *  exactly `selector` (a `data-bar-scheme` twin may follow it), merged in
 *  source order. */
function block(css: string, selector: string): Record<string, string> {
  const esc = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`(?:^|\\n)${esc}\\s*(?:,[^{]*)?\\{([^}]*)\\}`, 'g');
  const out: Record<string, string> = {};
  let m: RegExpExecArray | null;
  let found = false;
  while ((m = re.exec(css))) {
    found = true;
    const body = m[1]!.replace(/\/\*[\s\S]*?\*\//g, '');
    for (const decl of body.split(';')) {
      const i = decl.indexOf(':');
      if (i < 0) continue;
      out[decl.slice(0, i).trim()] = decl.slice(i + 1).trim();
    }
  }
  if (!found) throw new Error(`no rule for ${selector}`);
  return out;
}

function contrast(a: string, b: string): number {
  return contrastRgb(parseHex(a)!, parseHex(b)!);
}

function norm(h: string): string {
  const x = h.replace('#', '').toLowerCase();
  return '#' + (x.length === 3 ? [...x].map((c) => c + c).join('') : x);
}

const stockLight = block(style, ':root');
const stockDark = block(style, ':root[data-theme="dark"]');
const IDS = CURATED_PALETTES.map((p) => p.id);

/** A palette's tokens for one mode, as shown right after picking it
 *  (its hand-tuned colors). */
function paletteTokens(id: string, mode: AppThemeMode): Record<string, string> {
  const p = CURATED_PALETTES.find((x) => x.id === id)!;
  return generateThemeWithExtras({ colors: p.colors, intensity: PALETTE_INTENSITY, grain: 0 }, mode)!.tokens;
}

describe('curated palettes', () => {
  it('each sets three distinct colors, the second vivid enough to be the accent', () => {
    for (const p of CURATED_PALETTES) {
      expect(p.colors).toHaveLength(3);
      expect(new Set(p.colors.map((c) => JSON.stringify(c))).size, p.id).toBe(3);
      // app-theme.ts treats a seed under 0.12 as grey (stock accent).
      expect(p.colors[1].c, p.id).toBeGreaterThanOrEqual(0.12);
    }
  });

  it.each(IDS)('%s sets the same tokens in light and dark, all #rrggbb', (id) => {
    const p = CURATED_PALETTES.find((x) => x.id === id)!;
    expect(Object.keys(p.dark.tokens).sort()).toEqual(Object.keys(p.light.tokens).sort());
    for (const mode of [p.light, p.dark]) {
      for (const v of [mode.accent, mode.accentHover, ...Object.values(mode.tokens)]) expect(v).toMatch(/^#[0-9a-f]{6}$/);
      for (const token of Object.keys(mode.tokens)) expect(stockLight[`--${token}`], token).toBeTruthy();
    }
  });

  it.each(IDS)('%s: the accent is the palette\'s own, not the stock blue', (id) => {
    for (const mode of ['light', 'dark'] as const) {
      const t = paletteTokens(id, mode);
      expect(t['pmd-c-accent']).toMatch(/^#[0-9a-f]{6}$/);
      expect(t['pmd-c-accent']).not.toBe(norm((mode === 'light' ? stockLight : { ...stockLight, ...stockDark })['--pmd-c-accent']!));
    }
  });
});

describe('themes.css structure', () => {
  it('every stock color block also targets the re-schemed bars (data-bar-scheme)', () => {
    const bars = `:is(${TEXTURED_BARS})`;
    /** The selector list of the rule whose list starts with `first,`. */
    const selectorList = (css: string, first: string): string => {
      const i = css.search(new RegExp(`(?:^|\\n)${first.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*,`));
      expect(i, first).toBeGreaterThanOrEqual(0);
      return css.slice(i, css.indexOf('{', i));
    };
    const twins: [string, string][] = [
      [':root', ':root[data-bar-scheme="light"]'],
      [':root[data-theme="dark"]', ':root[data-bar-scheme="dark"]'],
      [':root[data-cvd="friendly"]', ':root[data-bar-scheme="light"][data-cvd="friendly"]'],
      [':root[data-theme="dark"][data-cvd="friendly"]', ':root[data-bar-scheme="dark"][data-cvd="friendly"]'],
    ];
    for (const [first, twin] of twins) {
      const list = selectorList(style, first).replace(/\s+/g, ' ');
      expect(list, first).toContain(`${twin} ${bars}`);
    }
  });

  it('the stock color tokens are split from layout values (inline --nav-width must not be reset on the bars)', () => {
    const layout = block(style, ':root');
    expect(layout['--nav-width']).toBeTruthy();
    const colorRule = /\n:root,\n:root\[data-bar-scheme="light"\][^{]*\{([^}]*)\}/.exec(style);
    expect(colorRule).toBeTruthy();
    expect(colorRule![1]).toContain('--pmd-c-text:');
    expect(colorRule![1]).not.toContain('--nav-width');
    expect(colorRule![1]).not.toContain('--pmd-ui-font');
  });

  it('themes.css carries textures only: no color tokens, no grain tile', () => {
    expect(themes).not.toMatch(/--pmd-c-[a-z-]+\s*:/);
    expect(themes).not.toContain('data-palette');
    expect(themes).not.toContain('--pmd-tex-grain');
  });

  it('bundled texture tiles stay under 1 KB each', () => {
    for (const t of Object.keys(TILE_COVERAGE)) {
      const m = new RegExp(`--pmd-tex-${t}: (url\\("[^"]*"\\));`).exec(themes);
      expect(m, t).toBeTruthy();
      expect(m![1]!.length, t).toBeLessThan(1024);
    }
  });
});

describe('contrast', () => {
  const TEXT = ['pmd-c-text', 'pmd-c-text-secondary', 'pmd-c-text-muted'];

  it.each(IDS)('palette %s: chrome text >= 4.5:1 on bg and surface', (id) => {
    for (const tokens of [paletteTokens(id, 'light'), paletteTokens(id, 'dark')]) {
      for (const t of TEXT) {
        for (const bgKey of ['pmd-c-bg', 'pmd-c-surface', 'pmd-c-surface-alt']) {
          expect(contrast(tokens[t]!, tokens[bgKey]!), `${id} ${t} on ${bgKey}`).toBeGreaterThanOrEqual(4.5);
        }
      }
    }
  });

  it.each(IDS)('palette %s: accent readable as a fill and as a mark', (id) => {
    const l = paletteTokens(id, 'light');
    const d = paletteTokens(id, 'dark');
    // Palettes leave text-on-accent at the stock white.
    expect(contrast('#ffffff', l['pmd-c-accent']!)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(l['pmd-c-accent']!, l['pmd-c-bg']!)).toBeGreaterThanOrEqual(3);
    expect(contrast('#ffffff', d['pmd-c-accent']!)).toBeGreaterThanOrEqual(3);
    expect(contrast(d['pmd-c-accent']!, d['pmd-c-bg']!)).toBeGreaterThanOrEqual(3);
  });

  const fromPalette = (id: string, mode: AppThemeMode): Record<string, string> => {
    const t = paletteTokens(id, mode);
    return { ...t, accent: t['pmd-c-accent']! };
  };
  const fromStock = (css: Record<string, string>): Record<string, string> =>
    Object.fromEntries([
      ...['pmd-c-bg', 'pmd-c-surface', ...TEXT].map((t) => [t, norm(css[`--${t}`]!)]),
      ['accent', norm(css['--pmd-c-accent']!)],
    ]);

  /** Light/dark token sets the bars can show with a pattern: stock and
   *  the curated palettes. (Other themes are held to their own floors in
   *  app-theme.ts; the live cap measures whatever is on screen.) */
  const tokenSets = (): [string, Record<string, string>, boolean][] => [
    ['stock light', fromStock(stockLight), false],
    ['stock dark', fromStock({ ...stockLight, ...stockDark }), true],
    ...CURATED_PALETTES.flatMap((p): [string, Record<string, string>, boolean][] => [
      [`${p.id} light`, fromPalette(p.id, 'light'), false],
      [`${p.id} dark`, fromPalette(p.id, 'dark'), true],
    ]),
  ];

  it('the live texture cap keeps every chrome text color >= 4.5:1 (accent 3:1) and stays visible', () => {
    for (const [name, t, isDark] of tokenSets()) {
      const fgs = [
        ...TEXT.map((k) => ({ color: parseHex(t[k]!)!, min: 4.5 })),
        { color: parseHex(t['accent']!)!, min: 3 },
      ];
      // Ribbon / status bar sit on surface; the nav pane on bg.
      for (const bgKey of ['pmd-c-surface', 'pmd-c-bg']) {
        const bg = parseHex(t[bgKey]!)!;
        for (const [tile, coverage] of Object.entries(TILE_COVERAGE)) {
          const pixel = isDark ? WHITE : BLACK;
          const cap = maxTextureOpacity(bg, fgs, [{ color: pixel, coverage }], MAX_TEXTURE_OPACITY);
          const shown = mixRgb(bg, pixel, cap * coverage);
          for (const { color, min } of fgs) {
            expect(contrastRgb(color, shown), `${name} ${bgKey} ${tile}`).toBeGreaterThanOrEqual(min);
          }
          // Faint, not invisible: the darkest pixel still moves the
          // surface by a few levels.
          expect(cap * coverage, `${name} ${bgKey} ${tile}`).toBeGreaterThanOrEqual(0.04);
        }
      }
    }
  });
});
