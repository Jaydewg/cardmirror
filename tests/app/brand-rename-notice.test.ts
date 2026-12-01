// @vitest-environment jsdom
/**
 * The one-time "CardMirror is now CardReflex" dialog, single-pane, on
 * an install with stored settings AND a crash-recovery journal. The
 * recovery sidebar holds the boot until it is closed, so a notice
 * placed after recovery would wait for that; it must show at launch,
 * first, and recovery is offered once it is dismissed.
 * Whole app on a fake disk (see _harness.ts).
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { bootApp, cmirBytes, sampleDoc, type App } from './_harness.js';
import { BRAND } from '../../src/brand-build.js';

let app: App;

beforeAll(async () => {
  app = await bootApp({
    settings: {},
    renameNotice: true,
    journals: [
      {
        uid: 'u-lost',
        filename: 'Lost.cmir',
        handle: '/docs/Lost.cmir',
        format: 'cmir',
        savedAt: new Date().toISOString(),
        bytes: cmirBytes(sampleDoc('Unsaved words'), 'doc-id-9'),
      },
    ],
  });
}, 60_000);

describe.runIf(BRAND.renamedFrom)('brand rename dialog (single-pane)', () => {
  it('shows at launch, before the recovery offer', async () => {
    await app.until(() => app.dialog() !== null, 'the rename dialog');
    expect(app.dialog()!.textContent).toContain(`${BRAND.renamedFrom} is now ${BRAND.productName}`);
    expect(document.querySelector('.pmd-recovery-sidebar-row')).toBeNull();
  });

  it('offers recovery once dismissed', async () => {
    app.clickDialog('OK');
    await app.until(() => document.querySelector('.pmd-recovery-sidebar-row') !== null, 'the recovery offer');
    expect(app.dialog()?.textContent ?? '').not.toContain(`is now ${BRAND.productName}`);
  });

  it('is not shown again', async () => {
    const { migrateBrandRename } = await import('../../src/editor/settings.js');
    let again = false;
    migrateBrandRename(BRAND.renamedFrom, BRAND.productName, () => {
      again = true;
    });
    expect(again).toBe(false);
  });
});
