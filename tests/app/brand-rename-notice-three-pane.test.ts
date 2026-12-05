// @vitest-environment jsdom
/**
 * The one-time "CardMirror is now CardReflex" dialog in the three-pane
 * workspace, whose boot path has no first-window block of its own.
 * Whole app on a fake disk (see _harness.ts).
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { bootApp, type App } from './_harness.js';
import { BRAND } from '../../src/brand-build.js';

let app: App;

beforeAll(async () => {
  app = await bootApp({ settings: { multiDocWorkspace: true }, renameNotice: true });
}, 60_000);

describe.runIf(BRAND.renamedFrom)('brand rename dialog (three-pane)', () => {
  it('shows at launch on an install that had settings', async () => {
    await app.until(() => document.querySelector('.pmd-multi-row') !== null, 'the three-pane workspace');
    await app.until(() => app.dialog() !== null, 'the rename dialog');
    expect(app.dialog()!.textContent).toContain(`${BRAND.renamedFrom} is now ${BRAND.productName}`);
    app.clickDialog('OK');
    await app.until(() => app.dialog() === null, 'the dialog to close');
  });
});
