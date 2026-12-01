/**
 * CardReflex additions to DocumentHost (document-host.ts), kept apart
 * from upstream's document-host.test.ts so upstream merges stay clean:
 *   - `.docx` live saves: a `.docx` autosaves on its own idle window
 *     (no max wait), never when clean, never with live links;
 *   - plugin `files.data` rides along in `.cmir` journals, autosaves
 *     and Saves (and never in a `.docx`).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Node as PMNode } from 'prosemirror-model';
import { EditorState } from 'prosemirror-state';
import { schema } from '../../src/schema/index.js';
import { DocumentHost, type DocIdentity } from '../../src/editor/document-host.js';
import { AUTOSAVE_DELAY_MS, DOCX_AUTOSAVE_IDLE_MS } from '../../src/editor/autosave-policy.js';
import { createSelfRefNode } from '../../src/editor/self-transclusion.js';
import { parseNative } from '../../src/native/index.js';
import * as hostModule from '../../src/editor/host/index.js';
import type { JournalEntry } from '../../src/editor/host/types.js';
import type { PluginFileBag } from '../../src/native/plugin-data.js';

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const para = (text: string): PMNode => schema.nodes['paragraph']!.create(null, schema.text(text));
const plainDoc = schema.nodes['doc']!.createChecked(null, [para('hello')]);
const linkedDoc = schema.nodes['doc']!.createChecked(null, [para('hello'), createSelfRefNode(schema, 'heading-1', 'Section')]);

function fakeJournal() {
  const written: JournalEntry[] = [];
  vi.spyOn(hostModule, 'getHost').mockReturnValue({
    journalsSupported: true,
    writeJournal: async (entry: JournalEntry) => void written.push(entry),
    deleteJournal: async () => {},
  } as never);
  return written;
}

function makeHost(over: Partial<DocIdentity>, doc: PMNode = plainDoc, bag: PluginFileBag | null = null) {
  const writes: Array<{ handle: unknown; bytes: Uint8Array }> = [];
  const pluginCalls: Array<{ uid: string; docId: string | null; title: string }> = [];
  let current = EditorState.create({ doc });
  const host = new DocumentHost(
    { uid: 'doc-1', filename: 'File.cmir', handle: '/tmp/File.cmir', format: 'cmir', docId: 'learn-id', ...over },
    {
      io: {
        supportsInPlaceSave: () => true,
        snapshotVersion: () => {},
        writeInPlaceQuietly: async (handle, bytes) => void writes.push({ handle, bytes }),
        writeInPlace: async (handle, bytes) => {
          writes.push({ handle, bytes });
          return 'done';
        },
        saveAs: async () => null,
        warnIfSlow: (work) => work,
        docxOptions: () => ({ defaultFont: 'Calibri', generator: { application: 'T', version: '0' } }),
        isChangedOnDisk: () => false,
      },
      view: () => ({
        get state() {
          return current;
        },
        dispatch: (tr) => {
          current = current.apply(tr);
        },
      }),
      autosaveEnabled: () => true,
      keepBoth: async () => true,
      adoptFile: () => {},
      onAutosaved: () => {},
      onAutosaveFailure: (err) => {
        throw err;
      },
      onAutosaveCrash: (err) => {
        throw err;
      },
      pluginData: (identity) => {
        pluginCalls.push(identity);
        return bag;
      },
    },
  );
  return { host, writes, pluginCalls };
}

const DOCX = { filename: 'File.docx', handle: '/tmp/File.docx', format: 'docx' as const };
const BAG: PluginFileBag = { 'test-plugin': { name: 'Test Plugin', data: { n: 1 } } };

describe('DocumentHost — CardReflex .docx live saves', () => {
  it('autosaves a dirty .docx without live links', async () => {
    const { host, writes } = makeHost(DOCX);
    host.noteEdit();
    await host.autosaveNow();
    expect(writes).toHaveLength(1);
    expect(writes[0]!.handle).toBe('/tmp/File.docx');
    // A Word file (zip), not a .cmir.
    expect(writes[0]!.bytes[0]).toBe(0x50);
    expect(host.dirty).toBe(false);
  });

  it('never rewrites a clean .docx', async () => {
    const { host, writes } = makeHost(DOCX);
    await host.autosaveNow();
    expect(writes).toHaveLength(0);
  });

  it('never autosaves a .docx with live views or linked copies', async () => {
    const { host, writes } = makeHost(DOCX, linkedDoc);
    host.noteEdit();
    await host.autosaveNow();
    expect(writes).toHaveLength(0);
    expect(host.dirty).toBe(true);
  });

  it('still autosaves a .cmir with live links', async () => {
    const { host, writes } = makeHost({}, linkedDoc);
    host.noteEdit();
    await host.autosaveNow();
    expect(writes).toHaveLength(1);
  });

  it('times the debounce by the current format: long idle window for .docx', async () => {
    fakeJournal();
    const { host, writes } = makeHost(DOCX);
    host.noteEdit();
    host.autosave.schedule();
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS);
    expect(writes).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(DOCX_AUTOSAVE_IDLE_MS - AUTOSAVE_DELAY_MS);
    await host.autosave.settled();
    expect(writes).toHaveLength(1);

    // Switching the document to .cmir (Save As) switches the timing too.
    host.format = 'cmir';
    host.handle = '/tmp/File.cmir';
    host.noteEdit();
    host.autosave.schedule();
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS);
    await host.autosave.settled();
    expect(writes).toHaveLength(2);
  });

  it('has no max wait for .docx: steady edits keep pushing it back', async () => {
    fakeJournal();
    const { host, writes } = makeHost(DOCX);
    for (let t = 0; t < 4 * DOCX_AUTOSAVE_IDLE_MS; t += DOCX_AUTOSAVE_IDLE_MS / 2) {
      host.noteEdit();
      host.autosave.schedule();
      await vi.advanceTimersByTimeAsync(DOCX_AUTOSAVE_IDLE_MS / 2);
    }
    expect(writes).toHaveLength(0);
  });
});

describe('DocumentHost — CardReflex plugin files.data', () => {
  it('embeds the plugin bag in a .cmir autosave and Save', async () => {
    const { host, writes, pluginCalls } = makeHost({}, plainDoc, BAG);
    host.noteEdit();
    await host.autosaveNow();
    host.noteEdit();
    await host.saveInPlace({ docId: 'learn-id' });
    expect(writes).toHaveLength(2);
    for (const w of writes) expect(parseNative(w.bytes).plugins).toEqual(BAG);
    expect(pluginCalls[0]).toEqual({ uid: 'doc-1', docId: 'learn-id', title: 'File.cmir' });
  });

  it('embeds the plugin bag in the journal entry', async () => {
    const written = fakeJournal();
    const { host } = makeHost({}, plainDoc, BAG);
    expect(await host.writeJournalNow()).toBe(true);
    expect(written).toHaveLength(1);
    expect(parseNative(written[0]!.bytes).plugins).toEqual(BAG);
  });

  it('writes no plugin field when there is no data', async () => {
    const { host, writes } = makeHost({}, plainDoc, null);
    host.noteEdit();
    await host.autosaveNow();
    expect(parseNative(writes[0]!.bytes).plugins ?? {}).toEqual({});
  });
});
