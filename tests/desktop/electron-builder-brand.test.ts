// @vitest-environment node
/**
 * electron-builder.config.cjs overlays the brand profile on
 * apps/desktop/package.json's `build` block. package.json still names
 * the old product in a few user-facing fields (the macOS microphone
 * prompt, the .cmir type description, the package description that
 * becomes the MSIX Description and the Linux .desktop Comment), so the
 * overlay must replace every one of them, for both editions.
 */
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';

const require = createRequire(import.meta.url);
const CONFIG = require.resolve('../../apps/desktop/electron-builder.config.cjs');
const brand = JSON.parse(readFileSync('brand/cardreflex/brand.json', 'utf8')) as {
  productName: string;
  liteName: string;
  description: string;
  docTypeName: string;
  renamedFrom: string;
};

interface Config {
  productName: string;
  extraMetadata: { description: string };
  fileAssociations: { ext: string; name: string; description: string }[];
  mac: { extendInfo: Record<string, unknown>; entitlements: string; artifactName?: string };
}

function load(lite: boolean): Config {
  vi.stubEnv('BRAND', 'cardreflex');
  vi.stubEnv('VITE_LITE', lite ? '1' : '');
  delete require.cache[CONFIG];
  return require(CONFIG) as Config;
}

afterEach(() => {
  vi.unstubAllEnvs();
  delete require.cache[CONFIG];
});

describe('electron-builder brand overlay', () => {
  for (const lite of [false, true]) {
    const name = lite ? brand.liteName : brand.productName;
    describe(lite ? 'Lite' : 'standard', () => {
      it('replaces every user-facing string package.json still brands', () => {
        const c = load(lite);
        expect(c.productName).toBe(name);
        expect(c.extraMetadata.description).toBe(brand.description);
        const cmir = c.fileAssociations.find((a) => a.ext === 'cmir')!;
        expect(cmir.name).toBe(brand.docTypeName);
        expect(cmir.description).toBe(`${brand.productName} native document`);
        expect(c.mac.extendInfo['NSMicrophoneUsageDescription']).toBe(
          `${name} uses the microphone for voice control and dictation.`,
        );
        for (const s of [c.extraMetadata.description, cmir.name, cmir.description, String(c.mac.extendInfo['NSMicrophoneUsageDescription'])]) {
          expect(s).not.toContain(brand.renamedFrom);
        }
      });

      it('keeps the rest of the mac block', () => {
        const c = load(lite);
        expect(c.mac.entitlements).toBe('build/entitlements.mac.plist');
        expect(c.mac.extendInfo['NSAppSleepDisabled']).toBe(true);
        if (lite) expect(c.mac.artifactName).toContain(brand.liteName.replace(/\s+/g, '-'));
      });
    });
  }
});
