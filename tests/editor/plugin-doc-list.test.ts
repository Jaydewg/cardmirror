// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { EditorState } from 'prosemirror-state';
import { EditorView } from 'prosemirror-view';
import { schema } from '../../src/schema/index.js';
import { runRelayedDocOp, type PluginDocRelayDeps } from '../../src/editor/plugin-doc-relay.js';
import { notePluginActivation } from '../../src/editor/plugin-permission-requests.js';
import { makeHarness } from './_plugin-harness.js';

function mount(): EditorView {
  const el = document.createElement('div');
  document.body.append(el);
  const doc = schema.nodes['doc']!.createChecked(null, [schema.nodes['paragraph']!.create()]);
  return new EditorView(el, { state: EditorState.create({ doc }) });
}

describe('api.doc.list (doc.read)', () => {
  it('lists this window first, then other windows, marking focus, speech and here', async () => {
    const h = makeHarness(
      { d1: mount(), d2: mount() },
      {
        speechDocUid: () => 'far',
        listAllDocs: async () => [
          { uid: 'd1', title: 'd1.cmir', here: true, speech: false },
          { uid: 'far', title: 'Speech.cmir', here: false, speech: true },
          { uid: 'blank', title: null, here: false, speech: false },
        ],
      },
    );
    h.register('lister', ['doc.read']);
    expect(await h.api('lister').doc!.list!()).toEqual([
      { docUid: 'd1', docId: 'id-d1', title: 'd1.cmir', focused: true, speech: false, here: true },
      { docUid: 'd2', docId: 'id-d2', title: 'd2.cmir', focused: false, speech: false, here: true },
      { docUid: 'far', docId: null, title: 'Speech.cmir', focused: false, speech: true, here: false },
      { docUid: 'blank', docId: null, title: 'Untitled', focused: false, speech: false, here: false },
    ]);
  });

  it('without a host (tests, the web edition) lists only this window', async () => {
    const h = makeHarness({ d1: mount() }, { openDocUids: () => ['d1', 'gone', 'd1'] });
    h.register('lister', ['doc.read']);
    expect((await h.api('lister').doc!.list!()).map((d) => d.docUid)).toEqual(['d1']);
  });

  it('needs doc.read', () => {
    const h = makeHarness({ d1: mount() });
    h.register('writer', ['doc.edit']);
    expect(h.api('writer').doc!.list).toBeUndefined();
  });
});

describe('insert and jumpTo reach docs in other windows', () => {
  it('insert into another window goes through the relay, without docUid in the payload', async () => {
    const relayDocOp = vi.fn(async () => ({ relayed: true as const, result: { ok: true } }));
    const h = makeHarness({ d1: mount() }, { relayDocOp });
    h.register('sender', ['doc.edit']);
    const r = await h.api('sender').doc!.insert!({ text: 'Tag', role: 'tag', at: 'end', docUid: 'far' });
    expect(r).toEqual({ ok: true });
    expect(relayDocOp).toHaveBeenCalledWith('insert', 'sender', 'far', { text: 'Tag', role: 'tag', at: 'end' });
  });

  it('relayed results are checked; a doc no window has is no-doc', async () => {
    const h = makeHarness(
      { d1: mount() },
      {
        relayDocOp: async (_op, _p, uid) =>
          uid === 'odd'
            ? { relayed: true as const, result: { ok: false, error: 'something-invented' } }
            : { relayed: false as const, reason: 'not-open' },
      },
    );
    h.register('sender', ['doc.edit']);
    const doc = h.api('sender').doc!;
    expect(await doc.insert!({ text: 'x', docUid: 'odd' })).toEqual({ ok: false, error: 'no-doc' });
    expect(await doc.insert!({ text: 'x', docUid: 'nowhere' })).toEqual({ ok: false, error: 'no-doc' });
  });

  it('jumpTo another window relays after the user-action check', async () => {
    const relayDocOp = vi.fn(async () => ({ relayed: true as const, result: { ok: true } }));
    const h = makeHarness({ d1: mount() }, { relayDocOp });
    h.register('jumper', ['doc.read']);
    const doc = h.api('jumper').doc!;
    expect(await doc.jumpTo!({ headingId: 'h1', docUid: 'far' })).toEqual({ ok: false, error: 'needs-user-action' });
    expect(relayDocOp).not.toHaveBeenCalled();
    notePluginActivation('jumper', 'user');
    expect(await doc.jumpTo!({ headingId: 'h1', docUid: 'far', part: 'cite' })).toEqual({ ok: true });
    expect(relayDocOp).toHaveBeenCalledWith('jumpTo', 'jumper', 'far', { headingId: 'h1', part: 'cite' });
  });
});

describe('the owning window (runRelayedDocOp)', () => {
  const view = {} as EditorView;
  const deps = (over: Partial<PluginDocRelayDeps> = {}): PluginDocRelayDeps => ({
    hasPermission: () => true,
    viewForUid: (uid) => (uid === 'here' ? view : null),
    insert: vi.fn(async () => ({ ok: true as const })),
    jump: vi.fn(() => true),
    ...over,
  });

  it('runs an insert against its own view', async () => {
    const d = deps();
    expect(await runRelayedDocOp(d, { op: 'insert', pluginId: 'p', uid: 'here', payload: { text: 'x' } })).toEqual({
      ok: true,
    });
    expect(d.insert).toHaveBeenCalledWith(view, 'here', { text: 'x' }, 'p');
  });

  it('re-checks the permission and the doc', async () => {
    expect(
      await runRelayedDocOp(deps({ hasPermission: () => false }), {
        op: 'insert',
        pluginId: 'p',
        uid: 'here',
        payload: {},
      }),
    ).toEqual({ ok: false, error: 'no-doc' });
    expect(await runRelayedDocOp(deps(), { op: 'jumpTo', pluginId: 'p', uid: 'gone', payload: { headingId: 'h' } })).toEqual({
      ok: false,
      error: 'doc-not-open',
    });
    expect(await runRelayedDocOp(deps(), { op: 'delete', pluginId: 'p', uid: 'here', payload: {} })).toEqual({
      ok: false,
      error: 'bad-request',
    });
  });

  it('jumps, or reports a missing heading', async () => {
    const d = deps({ jump: vi.fn(() => false) });
    expect(await runRelayedDocOp(d, { op: 'jumpTo', pluginId: 'p', uid: 'here', payload: { headingId: 'h' } })).toEqual({
      ok: false,
      error: 'not-found',
    });
    expect(d.jump).toHaveBeenCalledWith(view, 'here', 'h', 'heading');
  });
});
