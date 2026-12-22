// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../src/editor/toast.js', () => ({ showToast: vi.fn() }));

import type { Node as PMNode } from 'prosemirror-model';
import { EditorState, TextSelection } from 'prosemirror-state';
import { EditorView } from 'prosemirror-view';
import { history, undo } from 'prosemirror-history';
import { schema, newHeadingId } from '../../src/schema/index.js';
import { readDocStructure } from '../../src/editor/plugin-caps/doc-read.js';
import { buildPluginInsert, PLUGIN_EDIT_META } from '../../src/editor/plugin-caps/doc-edit.js';
import { REPEAT_IGNORE_META } from '../../src/editor/repeat-last-action.js';
import {
  notePluginActivation,
  REQUEST_WINDOW_MS,
  resetPluginPermissionRequestsForTests,
} from '../../src/editor/plugin-permission-requests.js';
import { cleanTitle } from '../../src/editor/plugin-caps/doc.js';
import { makeHarness } from './_plugin-harness.js';
import {
  registerCollabPluginSource,
  unregisterCollabPluginSource,
} from '../../src/editor/collab/collab-hooks.js';

const { nodes, marks } = schema;
const TAG_ID = 'tag-1';
const BLOCK_ID = 'block-1';

function sampleDoc(): PMNode {
  return nodes['doc']!.createChecked(null, [
    nodes['pocket']!.create({ id: newHeadingId() }, schema.text('1AC')),
    nodes['block']!.create({ id: BLOCK_ID }, schema.text('Advantage')),
    nodes['card']!.create(null, [
      nodes['tag']!.create({ id: TAG_ID }, schema.text('Warming is real')),
      nodes['cite_paragraph']!.create(null, [
        schema.text('Smith 24', [marks['cite_mark']!.create()]),
        schema.text(', professor'),
      ]),
      nodes['card_body']!.create(null, [
        schema.text('Read this ', [marks['highlight']!.create({ color: 'yellow' })]),
        schema.text('not this.'),
      ]),
    ]),
    nodes['analytic_unit']!.create(null, [
      nodes['analytic']!.create({ id: 'an-1' }, schema.text('Extend Smith')),
    ]),
  ]);
}

describe('doc.read engine', () => {
  it('returns the outline, cards and stats as plain JSON', () => {
    const s = readDocStructure(sampleDoc());
    expect(s.outline.map((o) => [o.type, o.level, o.text])).toEqual([
      ['pocket', 1, '1AC'],
      ['block', 3, 'Advantage'],
      ['tag', 4, 'Warming is real'],
      ['analytic', 4, 'Extend Smith'],
    ]);
    expect(s.cards).toEqual([
      {
        headingId: TAG_ID,
        kind: 'card',
        heading: 'Warming is real',
        cite: 'Smith 24',
        citeParagraphs: ['Smith 24, professor'],
        body: ['Read this not this.'],
        bodyRead: [[[0, 10]]],
        undertags: [],
      },
      {
        headingId: 'an-1',
        kind: 'analytic',
        heading: 'Extend Smith',
        cite: '',
        citeParagraphs: [],
        body: [],
        bodyRead: [],
        undertags: [],
      },
    ]);
    expect(s.stats.cards).toBe(1);
    expect(s.stats.readAloudWords.body).toBe(2); // "Read this" (highlighted)
    expect(JSON.parse(JSON.stringify(s))).toEqual(s);
  });
});

describe('doc.read bodyRead', () => {
  const hl = (color = 'yellow') => marks['highlight']!.create({ color });
  const card = (...paras: PMNode[]): PMNode =>
    nodes['doc']!.createChecked(null, [
      nodes['card']!.create(null, [nodes['tag']!.create({ id: 't' }, schema.text('Tag')), ...paras]),
    ]);
  const body = (...runs: PMNode[]): PMNode => nodes['card_body']!.create(null, runs);

  it('gives read ranges per body paragraph, parallel to body', () => {
    const doc = card(
      body(schema.text('The plan does '), schema.text('not', []), schema.text(' solve warming', [hl()])),
      body(schema.text('Nothing read here.')),
    );
    const [c] = readDocStructure(doc).cards;
    expect(c!.body).toEqual(['The plan does not solve warming', 'Nothing read here.']);
    expect(c!.bodyRead).toEqual([[[17, 31]], []]);
  });

  it('merges adjacent highlighted runs and leaves shaded text out', () => {
    const doc = card(
      body(
        schema.text('ab', [hl('yellow')]),
        schema.text('cd', [hl('green')]), // color change mid-word: one range
        schema.text('ef', [hl(), marks['shading']!.create()]),
        schema.text('gh', [hl()]),
      ),
    );
    expect(readDocStructure(doc).cards[0]!.bodyRead).toEqual([[[0, 4], [6, 8]]]);
  });

  it('offsets match textContent across inline atoms', () => {
    const doc = card(body(schema.text('one'), nodes['image']!.create(), schema.text('two', [hl()])));
    const c = readDocStructure(doc).cards[0]!;
    const [from, to] = c.bodyRead![0]![0]!;
    expect(c.body[0]!.slice(from, to)).toBe('two');
  });
});

describe('doc.read formatting', () => {
  const m = (name: string, attrs?: Record<string, unknown>) => marks[name]!.create(attrs ?? null);
  const card = (...paras: PMNode[]): PMNode =>
    nodes['doc']!.createChecked(null, [
      nodes['hat']!.create({ id: 'h' }, [schema.text('Hat '), schema.text('one', [m('italic')])]),
      nodes['card']!.create(null, [
        nodes['tag']!.create({ id: 't' }, [schema.text('Tag '), schema.text('X', [m('highlight', { color: 'cyan' })])]),
        ...paras,
      ]),
    ]);

  it('is absent unless asked for', () => {
    const r = readDocStructure(card(nodes['card_body']!.create(null, schema.text('x'))));
    expect(r.cards[0]!.formatting).toBeUndefined();
    expect(r.outline[0]!.formatting).toBeUndefined();
  });

  it('reports spans per part, parallel to the text fields', () => {
    const doc = card(
      nodes['cite_paragraph']!.create(null, [
        schema.text('Smith 24', [m('cite_mark')]),
        schema.text(' (prof)'),
      ]),
      nodes['card_body']!.create(null, [
        schema.text('ab', [m('underline_mark'), m('highlight', { color: 'yellow' })]),
        schema.text('cd', [m('underline_mark'), m('highlight', { color: 'green' })]),
        schema.text('ef', [m('emphasis_mark'), m('highlight', { color: 'green' })]),
        schema.text('gh', [m('highlight', { color: 'none' }), m('shading', { color: 'A0B1C2' })]),
        schema.text('ij', [m('bold')]),
      ]),
      nodes['undertag']!.create(null, schema.text('u')),
    );
    const r = readDocStructure(doc, { formatting: true });
    expect(r.outline.map((o) => o.formatting)).toEqual([
      [{ from: 4, to: 7, style: 'italic' }],
      [{ from: 4, to: 5, style: 'highlight', color: 'cyan' }],
    ]);
    const f = r.cards[0]!.formatting!;
    expect(f.heading).toEqual([{ from: 4, to: 5, style: 'highlight', color: 'cyan' }]);
    expect(f.citeParagraphs).toEqual([[{ from: 0, to: 8, style: 'cite' }]]);
    expect(f.undertags).toEqual([[]]);
    expect(f.body).toHaveLength(1);
    expect(f.body[0]).toEqual([
      { from: 0, to: 4, style: 'underline' }, // merged across the color change
      { from: 0, to: 2, style: 'highlight', color: 'yellow' },
      { from: 2, to: 6, style: 'highlight', color: 'green' }, // same color merged
      { from: 4, to: 6, style: 'emphasis' },
      { from: 6, to: 8, style: 'shading', color: '#a0b1c2' }, // 'none' highlight dropped
      { from: 8, to: 10, style: 'bold' },
    ]);
  });

  it('counts underline_direct (structural paragraphs) as underline', () => {
    const doc = nodes['doc']!.createChecked(null, [
      nodes['card']!.create(null, [
        nodes['tag']!.create({ id: 't' }, schema.text('Tag', [m('underline_direct')])),
      ]),
    ]);
    expect(readDocStructure(doc, { formatting: true }).cards[0]!.formatting!.heading).toEqual([
      { from: 0, to: 3, style: 'underline' },
    ]);
  });

  it('offsets match textContent across inline atoms', () => {
    const doc = card(
      nodes['card_body']!.create(null, [
        schema.text('one'),
        nodes['image']!.create(),
        schema.text('two', [m('italic')]),
      ]),
    );
    const c = readDocStructure(doc, { formatting: true }).cards[0]!;
    const [span] = c.formatting!.body[0]!;
    expect(c.body[0]!.slice(span!.from, span!.to)).toBe('two');
  });
});

describe('doc.edit engine', () => {
  const state = (): EditorState => EditorState.create({ doc: sampleDoc(), plugins: [history()] });

  it('inserts after a heading section, as one undo step, tagged with the plugin', () => {
    const st = state();
    const built = buildPluginInsert(st, { text: 'New tag', role: 'tag', at: { after: TAG_ID } }, 'demo');
    expect('tr' in built).toBe(true);
    if (!('tr' in built)) return;
    expect(built.tr.getMeta(PLUGIN_EDIT_META)).toBe('demo');
    expect(built.tr.getMeta(REPEAT_IGNORE_META)).toBe(true);
    const next = st.apply(built.tr);
    const tags = readDocStructure(next.doc).outline.filter((o) => o.type === 'tag').map((o) => o.text);
    expect(tags).toEqual(['Warming is real', 'New tag']);
    let undone = next;
    undo(next, (tr) => (undone = next.apply(tr)));
    expect(undone.doc.eq(st.doc)).toBe(true);
  });

  it('never overwrites a selection: it inserts after it', () => {
    const st0 = state();
    let bodyPos = -1;
    st0.doc.descendants((n, pos) => {
      if (n.type.name === 'card_body') bodyPos = pos;
    });
    // Select the body paragraph's whole text.
    const sel = TextSelection.create(st0.doc, bodyPos + 1, bodyPos + 1 + 'Read this not this.'.length);
    const st = st0.apply(st0.tr.setSelection(sel));
    for (const req of [
      { text: 'ADDED', newParagraph: false },
      { text: 'ADDED' },
      { paragraphs: [{ role: 'body' as const, text: 'ADDED' }] },
    ]) {
      const built = buildPluginInsert(st, req, 'demo');
      if (!('tr' in built)) throw new Error(built.error);
      const text = st.apply(built.tr).doc.textContent;
      expect(text).toContain('Read this not this.');
      expect(text).toContain('ADDED');
    }
  });

  it('inserts at the end of the doc', () => {
    const st = state();
    const built = buildPluginInsert(st, { text: 'Closing block', role: 'block', at: 'end' }, 'demo');
    if (!('tr' in built)) throw new Error(built.error);
    const outline = readDocStructure(st.apply(built.tr).doc).outline;
    expect(outline[outline.length - 1]).toMatchObject({ type: 'block', text: 'Closing block' });
  });

  it('refuses unknown headings and bad requests', () => {
    expect(buildPluginInsert(state(), { text: 'x', at: { after: 'nope' } }, 'demo')).toEqual({ error: 'not-found' });
    expect(buildPluginInsert(state(), { text: 'x', role: 'table' as never }, 'demo')).toEqual({ error: 'bad-request' });
    expect(buildPluginInsert(state(), { text: 7 as never }, 'demo')).toEqual({ error: 'bad-request' });
    expect(buildPluginInsert(state(), { text: 'x'.repeat(100_001) }, 'demo')).toEqual({ error: 'bad-request' });
  });
});

describe('doc.edit engine: paragraphs', () => {
  const state = (): EditorState => EditorState.create({ doc: sampleDoc(), plugins: [history()] });
  const insert = (req: Parameters<typeof buildPluginInsert>[1], st = state()) => {
    const built = buildPluginInsert(st, req, 'demo');
    if (!('tr' in built)) throw new Error(built.error);
    return { st, built, next: st.apply(built.tr) };
  };

  it('builds cards from tag + cite + body, with formatting, as one undo step', () => {
    const { st, built, next } = insert({
      at: 'end',
      paragraphs: [
        { role: 'block', text: 'New block' },
        { role: 'tag', text: 'Tag two', formatting: [{ from: 0, to: 3, style: 'underline' }] },
        { role: 'cite', text: 'Jones 25, prof', formatting: [{ from: 0, to: 8, style: 'cite' }] },
        {
          role: 'body',
          text: 'Read me, skip me.',
          formatting: [
            { from: 0, to: 7, style: 'highlight', color: 'cyan' },
            { from: 0, to: 4, style: 'underline' },
          ],
        },
        { role: 'undertag', text: 'An undertag' },
        { role: 'analytic', text: 'Analytic two' },
        { role: 'body', text: 'Its body' },
      ],
    });
    expect(built.ignoredStyles).toBeUndefined();
    const s = readDocStructure(next.doc, { formatting: true });
    expect(s.outline.slice(-3).map((o) => [o.type, o.text])).toEqual([
      ['block', 'New block'],
      ['tag', 'Tag two'],
      ['analytic', 'Analytic two'],
    ]);
    const [card, unit] = s.cards.slice(-2);
    expect(card).toMatchObject({
      kind: 'card',
      heading: 'Tag two',
      cite: 'Jones 25',
      body: ['Read me, skip me.'],
      bodyRead: [[[0, 7]]],
      undertags: ['An undertag'],
    });
    expect(card!.headingId).toMatch(/.+/);
    expect(card!.formatting).toEqual({
      heading: [{ from: 0, to: 3, style: 'underline' }],
      citeParagraphs: [[{ from: 0, to: 8, style: 'cite' }]],
      body: [[
        { from: 0, to: 4, style: 'underline' },
        { from: 0, to: 7, style: 'highlight', color: 'cyan' },
      ]],
      undertags: [[]],
    });
    expect(unit).toMatchObject({ kind: 'analytic', heading: 'Analytic two', body: ['Its body'] });
    // Structural vs body underline (the named-style normalizer's rule).
    let direct = 0;
    let named = 0;
    next.doc.descendants((n) => {
      if (n.marks.some((m) => m.type.name === 'underline_direct')) direct++;
      if (n.marks.some((m) => m.type.name === 'underline_mark')) named++;
    });
    expect([direct, named]).toEqual([1, 1]);
    let undone = next;
    undo(next, (tr) => (undone = next.apply(tr)));
    expect(undone.doc.eq(st.doc)).toBe(true);
  });

  it('round-trips a card read with formatting', () => {
    const st = state();
    const src = readDocStructure(st.doc, { formatting: true }).cards[0]!;
    const f = src.formatting!;
    const { next } = insert(
      {
        at: 'end',
        paragraphs: [
          { role: 'tag', text: src.heading, formatting: f.heading },
          ...src.citeParagraphs.map((text, i) => ({ role: 'cite' as const, text, formatting: f.citeParagraphs[i] })),
          ...src.body.map((text, i) => ({ role: 'body' as const, text, formatting: f.body[i] })),
        ],
      },
      st,
    );
    const copy = readDocStructure(next.doc, { formatting: true }).cards.at(-1)!;
    expect({ ...copy, headingId: null }).toEqual({ ...src, headingId: null });
  });

  it('leading body paragraphs join the card at the target, bracketed (added evidence)', () => {
    const { next } = insert({ at: { after: TAG_ID }, paragraphs: [{ role: 'body', text: 'More evidence' }] });
    expect(readDocStructure(next.doc).cards[0]!.body).toEqual(['Read this not this.', '[More evidence]']);
  });

  it('skips and reports unknown styles; normalizes highlight colors and shading', () => {
    const { built, next } = insert({
      at: 'end',
      paragraphs: [
        {
          role: 'tag',
          text: 'Tag',
        },
        {
          role: 'body',
          text: 'abcdef',
          formatting: [
            { from: 0, to: 2, style: 'sparkle' as never },
            { from: 0, to: 2, style: 'highlight', color: 'plaid' },
            { from: 2, to: 4, style: 'shading', color: '#FFFF00' },
          ],
        },
      ],
    });
    expect(built.ignoredStyles).toEqual(['sparkle']);
    expect(readDocStructure(next.doc, { formatting: true }).cards.at(-1)!.formatting!.body[0]).toEqual([
      { from: 0, to: 2, style: 'highlight', color: 'yellow' },
      { from: 2, to: 4, style: 'shading', color: '#ffff00' },
    ]);
  });

  it('refuses malformed requests', () => {
    const bad = (req: unknown) => expect(buildPluginInsert(state(), req as never, 'demo')).toEqual({ error: 'bad-request' });
    bad({});
    bad({ text: 'x', paragraphs: [{ role: 'body', text: 'y' }] });
    bad({ paragraphs: [] });
    bad({ paragraphs: 'x' });
    bad({ paragraphs: [{ role: 'card', text: 'x' }] });
    bad({ paragraphs: [{ text: 'x' }] });
    bad({ paragraphs: [{ role: 'body', text: 'two\nlines' }] });
    bad({ paragraphs: [{ role: 'body', text: 'abc', formatting: [{ from: 2, to: 4, style: 'bold' }] }] });
    bad({ paragraphs: [{ role: 'body', text: 'abc', formatting: [{ from: 1, to: 1, style: 'bold' }] }] });
    bad({ paragraphs: [{ role: 'body', text: 'abc', formatting: [{ from: 0, to: 1, style: 'shading', color: 'red' }] }] });
    bad({ paragraphs: [{ role: 'body', text: 'abc', formatting: {} }] });
    bad({ paragraphs: Array.from({ length: 2_001 }, () => ({ role: 'body', text: 'x' })) });
    bad({ paragraphs: [{ role: 'body', text: 'x'.repeat(60_000) }, { role: 'body', text: 'x'.repeat(40_001) }] });
  });
});

describe('api.doc', () => {
  let view: EditorView | null = null;
  afterEach(() => {
    view?.destroy();
    view = null;
  });
  function mount(editable = true): EditorView {
    const el = document.createElement('div');
    document.body.append(el);
    view = new EditorView(el, {
      state: EditorState.create({ doc: sampleDoc(), plugins: [history()] }),
      editable: () => editable,
    });
    return view;
  }

  it('methods exist per permission', () => {
    const h = makeHarness({ d1: mount() });
    h.register('demo', ['doc.read']);
    expect(Object.keys(h.api().doc!)).toEqual(['read', 'jumpTo', 'list', 'selection']);
    h.register('editor', ['doc.edit']);
    expect(Object.keys(h.api('editor').doc!)).toEqual(['insert']);
    h.register('maker', ['doc.create']);
    expect(Object.keys(h.api('maker').doc!)).toEqual(['create']);
    h.register('fixer', ['doc.modify']);
    expect(Object.keys(h.api('fixer').doc!)).toEqual(['replace']);
    h.register('cutter', ['doc.delete']);
    expect(Object.keys(h.api('cutter').doc!)).toEqual(['remove']);
    h.register('none', ['doc.read'], []);
    expect(h.api('none').doc).toBeUndefined();
  });

  it('read targets the focused doc or a named one, null when not open', () => {
    const h = makeHarness({ d1: mount() });
    h.register('demo', ['doc.read']);
    const snap = h.api().doc!.read!()!;
    expect(snap).toMatchObject({ docUid: 'd1', docId: 'id-d1', title: 'd1.cmir' });
    expect(snap.cards).toHaveLength(2);
    expect(h.api().doc!.read!('missing')).toBeNull();
  });

  it('read passes { formatting: true } through and ignores junk options', () => {
    const h = makeHarness({ d1: mount() });
    h.register('demo', ['doc.read']);
    expect(h.api().doc!.read!(undefined, { formatting: true })!.cards[0]!.formatting).toBeDefined();
    expect(h.api().doc!.read!()!.cards[0]!.formatting).toBeUndefined();
    expect(h.api().doc!.read!(undefined, { formatting: 'yes' } as never)!.cards[0]!.formatting).toBeUndefined();
    expect(h.api().doc!.read!(undefined, 'formatting' as never)!.cards[0]!.formatting).toBeUndefined();
  });

  it('insert dispatches (deferred) and reports read mode instead of dropping silently', async () => {
    const v = mount();
    const h = makeHarness({ d1: v });
    h.register('demo', ['doc.edit']);
    expect(await h.api().doc!.insert!({ text: 'Plugin block', role: 'block', at: 'end' })).toEqual({ ok: true });
    expect(v.state.doc.lastChild!.textContent).toBe('Plugin block');
    expect(await h.api().doc!.insert!({ text: 'x', docUid: 'missing' })).toEqual({ ok: false, error: 'no-doc' });

    const ro = makeHarness({ d2: mount(false) });
    ro.register('demo', ['doc.edit']);
    expect(await ro.api().doc!.insert!({ text: 'x' })).toEqual({ ok: false, error: 'read-only' });
  });

  it('in a co-edited doc, asks the session for an undo step of its own', async () => {
    const isolateNextStep = vi.fn();
    registerCollabPluginSource({
      ownerUid: 'd1',
      plugins: () => [],
      ownsUndo: () => false,
      undo: () => false,
      redo: () => false,
      canRedo: () => false,
      isolateNextStep,
    });
    try {
      const h = makeHarness({ d1: mount() });
      h.register('demo', ['doc.edit']);
      expect(await h.api().doc!.insert!({ text: 'x', role: 'block', at: 'end' })).toEqual({ ok: true });
      expect(isolateNextStep).toHaveBeenCalledTimes(1);
    } finally {
      unregisterCollabPluginSource('d1');
    }
  });
});

describe('api.doc.jumpTo', () => {
  let view: EditorView | null = null;
  afterEach(() => {
    view?.destroy();
    view = null;
  });
  function mount(): EditorView {
    const el = document.createElement('div');
    document.body.append(el);
    view = new EditorView(el, { state: EditorState.create({ doc: sampleDoc() }) });
    return view;
  }

  it('needs a trigger within the request window (it moves the cursor)', async () => {
    vi.useFakeTimers();
    try {
      const h = makeHarness({ d1: mount() });
      h.register('demo', ['doc.read']);
      const doc = h.api('demo').doc!;
      resetPluginPermissionRequestsForTests();
      expect(await doc.jumpTo!({ headingId: TAG_ID })).toEqual({ ok: false, error: 'needs-user-action' });
      notePluginActivation('demo', 'event'); // events count, like permission prompts
      expect(await doc.jumpTo!({ headingId: TAG_ID })).toEqual({ ok: true });
      vi.advanceTimersByTime(REQUEST_WINDOW_MS + 1);
      expect(await doc.jumpTo!({ headingId: TAG_ID })).toEqual({ ok: false, error: 'needs-user-action' });
      // Another plugin's trigger doesn't count.
      notePluginActivation('other', 'user');
      expect(await doc.jumpTo!({ headingId: TAG_ID })).toEqual({ ok: false, error: 'needs-user-action' });
    } finally {
      vi.useRealTimers();
    }
  });

  it('selects the heading, or the start of its first cite paragraph', async () => {
    const v = mount();
    const h = makeHarness({ d1: v });
    h.register('demo', ['doc.read']);
    notePluginActivation('demo', 'user');
    const doc = h.api('demo').doc!;
    expect(await doc.jumpTo!({ headingId: TAG_ID })).toEqual({ ok: true });
    expect(v.state.selection.$from.parent.type.name).toBe('tag');
    expect(await doc.jumpTo!({ headingId: TAG_ID, part: 'cite' })).toEqual({ ok: true });
    expect(v.state.selection.$from.parent.type.name).toBe('cite_paragraph');
    expect(v.state.selection.$from.parentOffset).toBe(0);
    // An analytic unit with no cite falls back to its heading.
    expect(await doc.jumpTo!({ headingId: 'an-1', part: 'cite' })).toEqual({ ok: true });
    expect(v.state.selection.$from.parent.type.name).toBe('analytic');
    // Any heading id works (a block here).
    expect(await doc.jumpTo!({ headingId: BLOCK_ID })).toEqual({ ok: true });
    expect(v.state.selection.$from.parent.type.name).toBe('block');
  });

  it('raises a background tab before moving the cursor', async () => {
    const raised: string[] = [];
    const h = makeHarness({ d1: mount() }, { raiseDoc: (uid) => void raised.push(uid) });
    h.register('demo', ['doc.read']);
    notePluginActivation('demo', 'user');
    expect(await h.api('demo').doc!.jumpTo!({ headingId: TAG_ID, docUid: 'd1' })).toEqual({ ok: true });
    expect(raised).toEqual(['d1']);
  });

  it('reports not-found, doc-not-open and bad-request', async () => {
    const h = makeHarness({ d1: mount() });
    h.register('demo', ['doc.read']);
    notePluginActivation('demo', 'user');
    const doc = h.api('demo').doc!;
    expect(await doc.jumpTo!({ headingId: 'gone' })).toEqual({ ok: false, error: 'not-found' });
    expect(await doc.jumpTo!({ headingId: TAG_ID, docUid: 'nope' })).toEqual({ ok: false, error: 'doc-not-open' });
    expect(await doc.jumpTo!({} as never)).toEqual({ ok: false, error: 'bad-request' });
  });
});

describe('api.doc.create', () => {
  const opened: { title: string; doc: PMNode }[] = [];
  const host = { createDoc: async (title: string, doc: PMNode) => (opened.push({ title, doc }), { docUid: `new-${opened.length}` }) };
  afterEach(() => {
    opened.length = 0;
    resetPluginPermissionRequestsForTests();
  });

  it('opens a new doc built from paragraphs, after a trigger', async () => {
    const h = makeHarness({}, host);
    h.register('demo', ['doc.create']);
    notePluginActivation('demo', 'user');
    const r = await h.api().doc!.create!({
      title: 'Imported',
      paragraphs: [
        { role: 'tag', text: 'Tag', formatting: [{ from: 0, to: 3, style: 'glitter' as never }] },
        { role: 'body', text: 'Body text', formatting: [{ from: 0, to: 4, style: 'highlight', color: 'green' }] },
      ],
    });
    expect(r).toEqual({ ok: true, docUid: 'new-1', ignoredStyles: ['glitter'] });
    expect(opened[0]!.title).toBe('Imported');
    const s = readDocStructure(opened[0]!.doc, { formatting: true });
    expect(s.cards[0]).toMatchObject({ heading: 'Tag', body: ['Body text'] });
    expect(s.cards[0]!.formatting!.body[0]).toEqual([{ from: 0, to: 4, style: 'highlight', color: 'green' }]);
    // A trailing empty paragraph for the cursor.
    expect(opened[0]!.doc.lastChild!.type.name).toBe('paragraph');
  });

  it('a blank doc by default; needs-user-action, unavailable and bad-request', async () => {
    const h = makeHarness({}, host);
    h.register('demo', ['doc.create']);
    expect(await h.api().doc!.create!()).toEqual({ ok: false, error: 'needs-user-action' });
    expect(opened).toHaveLength(0);
    notePluginActivation('demo', 'user');
    expect(await h.api().doc!.create!()).toEqual({ ok: true, docUid: 'new-1' });
    expect(opened[0]!.title).toBe('Untitled');
    expect(opened[0]!.doc.childCount).toBe(1);
    expect(await h.api().doc!.create!({ paragraphs: [] })).toEqual({ ok: false, error: 'bad-request' });
    expect(await h.api().doc!.create!({ title: 5 as never })).toEqual({ ok: false, error: 'bad-request' });
    expect(await h.api().doc!.create!('x' as never)).toEqual({ ok: false, error: 'bad-request' });

    const noHost = makeHarness({}, { createDoc: async () => null });
    noHost.register('demo', ['doc.create']);
    notePluginActivation('demo', 'user');
    expect(await noHost.api().doc!.create!()).toEqual({ ok: false, error: 'unavailable' });
    const legacy = makeHarness();
    legacy.register('demo', ['doc.create']);
    expect(await legacy.api().doc!.create!()).toEqual({ ok: false, error: 'unavailable' });
  });

  it('cleans titles', () => {
    expect(cleanTitle('  a/b\\c:d\u0007  ')).toBe('a b c d');
    expect(cleanTitle('')).toBe('Untitled');
    expect(cleanTitle(undefined)).toBe('Untitled');
    expect(cleanTitle('x'.repeat(200))).toHaveLength(120);
  });
});
