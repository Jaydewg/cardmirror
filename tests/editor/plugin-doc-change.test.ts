// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../src/editor/toast.js', () => ({ showToast: vi.fn() }));

import type { Node as PMNode } from 'prosemirror-model';
import { EditorState, TextSelection } from 'prosemirror-state';
import { EditorView } from 'prosemirror-view';
import { history, undo } from 'prosemirror-history';
import { schema } from '../../src/schema/index.js';
import {
  BUDGET_CHARS,
  BUDGET_EDITS,
  BUDGET_WINDOW_MS,
  NOTICE_CHARS,
  __resetChangeBudgetForTests,
  buildPluginRemove,
  buildPluginReplace,
  withinBudget,
  recordChange,
} from '../../src/editor/plugin-caps/doc-change.js';
import { PLUGIN_EDIT_META } from '../../src/editor/plugin-caps/doc-edit.js';
import { pointAt } from '../../src/editor/plugin-caps/text-range.js';
import {
  notePluginActivation,
  resetPluginPermissionRequestsForTests,
} from '../../src/editor/plugin-permission-requests.js';
import { __resetNoticesForTests, noticeCount } from '../../src/editor/status-notices.js';
import { makeHarness } from './_plugin-harness.js';

const { nodes, marks } = schema;

function sampleDoc(): PMNode {
  return nodes['doc']!.createChecked(null, [
    nodes['pocket']!.create({ id: 'pocket-1' }, schema.text('1AC')),
    nodes['card']!.create(null, [
      nodes['tag']!.create({ id: 'tag-1' }, schema.text('Warming is real')),
      nodes['cite_paragraph']!.create(null, [
        schema.text('Smith 24', [marks['cite_mark']!.create()]),
        schema.text(', professor'),
      ]),
      nodes['card_body']!.create(null, [
        schema.text('Read this ', [marks['highlight']!.create({ color: 'yellow' })]),
        schema.text('not this.'),
      ]),
      nodes['card_body']!.create(null, [schema.text('Second paragraph of evidence that is long enough.')]),
    ]),
    nodes['card']!.create(null, [nodes['tag']!.create({ id: 'tag-2' }, schema.text('Second card'))]),
  ]);
}

const state = (): EditorState => EditorState.create({ doc: sampleDoc(), plugins: [history()] });
const cardTexts = (doc: PMNode, n: number): string[] => {
  const out: string[] = [];
  doc.child(n).forEach((c) => out.push(c.textContent));
  return out;
};

describe('doc.modify: buildPluginReplace', () => {
  it('replaces the matched text, keeps its formatting, one undoable step', () => {
    const s = state();
    const built = buildPluginReplace(
      s,
      { edits: [{ range: { headingId: 'tag-1', part: 'cite', match: 'Smith 24' }, text: 'Smyth 24' }] },
      'fixer',
      false,
    );
    if ('error' in built) throw new Error(built.error);
    const next = s.apply(built.tr);
    expect(cardTexts(next.doc, 1)[1]).toBe('Smyth 24, professor');
    // Inherits the replaced text's marks (cite).
    const citeNode = next.doc.child(1).child(1).firstChild!;
    expect(citeNode.marks.map((m) => m.type.name)).toContain('cite_mark');
    expect(built.tr.getMeta(PLUGIN_EDIT_META)).toBe('fixer');
    let undone = next;
    undo(next, (tr) => (undone = next.apply(tr)));
    expect(undone.doc.eq(s.doc)).toBe(true);
  });

  it('applies several edits at once, all or nothing', () => {
    const s = state();
    const ok = buildPluginReplace(
      s,
      {
        edits: [
          { range: { headingId: 'tag-1', part: 'heading', match: 'Warming' }, text: 'Climate change' },
          { range: { headingId: 'tag-1', part: 'body', index: 1, match: 'Second' }, text: 'Another' },
        ],
      },
      'p',
      false,
    );
    if ('error' in ok) throw new Error(ok.error);
    const next = s.apply(ok.tr);
    expect(cardTexts(next.doc, 1)[0]).toBe('Climate change is real');
    expect(cardTexts(next.doc, 1)[3]).toMatch(/^Another paragraph/);

    const bad = buildPluginReplace(
      s,
      {
        edits: [
          { range: { headingId: 'tag-1', part: 'heading', match: 'Warming' }, text: 'X' },
          { range: { headingId: 'tag-1', part: 'body', match: 'not in the doc' }, text: 'Y' },
        ],
      },
      'p',
      false,
    );
    expect(bad).toEqual({ error: 'changed', editIndex: 1 });
  });

  it('requires match, refuses empty text, unknown headings and overlaps', () => {
    const s = state();
    const run = (edits: unknown[]) => buildPluginReplace(s, { edits } as never, 'p', false);
    expect(run([{ range: { headingId: 'tag-1', part: 'heading' }, text: 'x' }])).toEqual({
      error: 'bad-request',
      editIndex: 0,
    });
    expect(run([{ range: { headingId: 'tag-1', part: 'heading', match: 'Warming' }, text: '' }])).toEqual({
      error: 'bad-request',
      editIndex: 0,
    });
    expect(run([{ range: { headingId: 'nope', part: 'heading', match: 'a' }, text: 'b' }])).toEqual({
      error: 'not-found',
      editIndex: 0,
    });
    expect(
      run([
        { range: { headingId: 'tag-1', part: 'heading', match: 'Warming is' }, text: 'A' },
        { range: { headingId: 'tag-1', part: 'heading', match: 'is real' }, text: 'B' },
      ]),
    ).toMatchObject({ error: 'bad-request' });
    expect(run([])).toEqual({ error: 'bad-request' });
  });

  it('a big shrink is a deletion: needs doc.delete', () => {
    const s = state();
    const match = 'Second paragraph of evidence that is long enough.';
    const req = { edits: [{ range: { headingId: 'tag-1', part: 'body' as const, index: 1, match }, text: 'x' }] };
    expect(buildPluginReplace(s, req, 'p', false)).toEqual({ error: 'needs-delete', editIndex: 0 });
    expect('tr' in buildPluginReplace(s, req, 'p', true)).toBe(true);
    // Small shrinks are fine without it.
    const small = {
      edits: [{ range: { headingId: 'tag-1', part: 'heading' as const, match: 'Warming is real' }, text: 'Warming' }],
    };
    expect('tr' in buildPluginReplace(s, small, 'p', false)).toBe(true);
  });

  it('formatting spans replace the inherited marks', () => {
    const s = state();
    const built = buildPluginReplace(
      s,
      {
        edits: [
          {
            range: { headingId: 'tag-1', part: 'body', match: 'not this.' },
            text: 'now this.',
            formatting: [{ from: 0, to: 3, style: 'highlight' }],
          },
        ],
      },
      'p',
      false,
    );
    if ('error' in built) throw new Error(built.error);
    const body = s.apply(built.tr).doc.child(1).child(2);
    expect(body.textContent).toBe('Read this now this.');
  });
});

describe('doc.delete: buildPluginRemove', () => {
  it('removes a whole card by heading id', () => {
    const s = state();
    const built = buildPluginRemove(s, { targets: [{ headingId: 'tag-2' }] }, 'p');
    if ('error' in built) throw new Error(built.error);
    const next = s.apply(built.tr);
    expect(next.doc.childCount).toBe(s.doc.childCount - 1);
    expect(next.doc.textContent).not.toContain('Second card');
  });

  it('removes matched text; refuses pockets and overlapping targets', () => {
    const s = state();
    const built = buildPluginRemove(s, { targets: [{ headingId: 'tag-1', part: 'body', match: 'not this.' }] }, 'p');
    if ('error' in built) throw new Error(built.error);
    expect(cardTexts(s.apply(built.tr).doc, 1)[2]).toBe('Read this ');
    expect(buildPluginRemove(s, { targets: [{ headingId: 'pocket-1' }] }, 'p')).toEqual({
      error: 'bad-request',
      editIndex: 0,
    });
    expect(
      buildPluginRemove(s, { targets: [{ headingId: 'tag-1' }, { headingId: 'tag-1', part: 'heading', match: 'is' }] }, 'p'),
    ).toMatchObject({ error: 'bad-request' });
    expect(buildPluginRemove(s, { targets: [{ headingId: 'tag-1', part: 'body' }] } as never, 'p')).toEqual({
      error: 'bad-request',
      editIndex: 0,
    });
  });
});

describe('volume budget', () => {
  beforeEach(() => __resetChangeBudgetForTests());

  it('counts the call plus the recent window, per plugin and doc', () => {
    expect(withinBudget('p', 'd', BUDGET_EDITS, 10, 0)).toBe(true);
    expect(withinBudget('p', 'd', BUDGET_EDITS + 1, 10, 0)).toBe(false);
    recordChange('p', 'd', 40, BUDGET_CHARS - 100, 0);
    expect(withinBudget('p', 'd', 20, 10, 1)).toBe(false); // edits
    expect(withinBudget('p', 'd', 1, 200, 1)).toBe(false); // chars
    expect(withinBudget('p', 'other', 20, 10, 1)).toBe(true);
    expect(withinBudget('q', 'd', 20, 10, 1)).toBe(true);
    expect(withinBudget('p', 'd', 20, 10, BUDGET_WINDOW_MS + 1)).toBe(true); // window passed
  });
});

describe('selection points', () => {
  it('maps positions back to text addresses', () => {
    const doc = sampleDoc();
    // Inside "Smith 24" (cite paragraph), offset 3.
    let citePos = -1;
    doc.descendants((n, pos) => {
      if (n.type.name === 'cite_paragraph') citePos = pos;
    });
    expect(pointAt(doc, citePos + 1 + 3)).toEqual({ headingId: 'tag-1', part: 'cite', index: 0, offset: 3 });
    expect(pointAt(doc, 2)).toEqual({ headingId: 'pocket-1', part: 'heading', index: 0, offset: 1 });
  });
});

describe('api.doc.replace / remove / selection through the plugin api', () => {
  let view: EditorView | null = null;
  beforeEach(() => {
    __resetChangeBudgetForTests();
    resetPluginPermissionRequestsForTests();
    __resetNoticesForTests();
  });
  afterEach(() => {
    view?.destroy();
    view = null;
    vi.useRealTimers();
  });
  function mount(): EditorView {
    const el = document.createElement('div');
    document.body.append(el);
    view = new EditorView(el, { state: state() });
    return view;
  }

  it('replace edits the doc; remove needs doc.delete', async () => {
    const h = makeHarness({ d1: mount() });
    h.register('fixer', ['doc.modify']);
    const r = await h.api('fixer').doc!.replace!({
      edits: [{ range: { headingId: 'tag-1', part: 'heading', match: 'Warming' }, text: 'Cooling' }],
    });
    expect(r).toEqual({ ok: true });
    expect(view!.state.doc.textContent).toContain('Cooling is real');
    expect(h.api('fixer').doc!.remove).toBeUndefined();
  });

  it('over budget outside the user-action window: needs-user-action; inside it: runs', async () => {
    const h = makeHarness({ d1: mount() });
    h.register('fixer', ['doc.modify']);
    const edit = { range: { headingId: 'tag-1', part: 'heading' as const, match: 'is' }, text: 'is' };
    const doc = h.api('fixer').doc!;
    recordChange('fixer', 'd1', BUDGET_EDITS, 10); // a burst just happened
    expect(await doc.replace!({ edits: [edit] })).toEqual({ ok: false, error: 'needs-user-action' });
    notePluginActivation('fixer', 'user');
    expect(await doc.replace!({ edits: [edit] })).toEqual({ ok: true });
  });

  it('a large removal posts an Undo notice; a small one does not', async () => {
    const el = document.createElement('div');
    document.body.append(el);
    const doc = nodes['doc']!.createChecked(null, [
      nodes['card']!.create(null, [
        nodes['tag']!.create({ id: 'small' }, schema.text('Small')),
        nodes['card_body']!.create(null, [schema.text('tiny')]),
      ]),
      nodes['card']!.create(null, [
        nodes['tag']!.create({ id: 'big' }, schema.text('Big')),
        nodes['card_body']!.create(null, [schema.text('x'.repeat(NOTICE_CHARS + 100))]),
      ]),
    ]);
    view = new EditorView(el, { state: EditorState.create({ doc, plugins: [history()] }) });
    const h = makeHarness({ d1: view });
    h.register('cutter', ['doc.delete']);
    notePluginActivation('cutter', 'user'); // past the budget too
    const before = noticeCount();
    expect(await h.api('cutter').doc!.remove!({ targets: [{ headingId: 'small' }] })).toEqual({ ok: true });
    expect(noticeCount()).toBe(before);
    expect(await h.api('cutter').doc!.remove!({ targets: [{ headingId: 'big' }] })).toEqual({ ok: true });
    expect(noticeCount()).toBe(before + 1);
    expect(view.state.doc.textContent).toBe('');
  });

  it('selection reports text and addresses', () => {
    const v = mount();
    const h = makeHarness({ d1: v });
    h.register('reader', ['doc.read']);
    let tagPos = -1;
    v.state.doc.descendants((n, pos) => {
      if (n.type.name === 'tag' && n.attrs['id'] === 'tag-1') tagPos = pos;
    });
    v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, tagPos + 1, tagPos + 8)));
    const sel = h.api('reader').doc!.selection!();
    expect(sel).toMatchObject({
      docUid: 'd1',
      empty: false,
      text: 'Warming',
      from: { headingId: 'tag-1', part: 'heading', offset: 0 },
      to: { headingId: 'tag-1', part: 'heading', offset: 7 },
    });
  });
});
