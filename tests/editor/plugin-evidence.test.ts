// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { EditorState, TextSelection } from 'prosemirror-state';
import { schema } from '../../src/schema/index.js';
import { bracketForEvidence, evidenceKey, hasBracket, stripInvisible } from '../../src/editor/plugin-caps/evidence.js';
import { buildPluginInsert } from '../../src/editor/plugin-caps/doc-edit.js';

const { nodes } = schema;

describe('evidenceKey', () => {
  it('keeps what text says, drops how it looks', () => {
    expect(evidenceKey('  Cuts  do\tnot raise, “revenue.”')).toBe(evidenceKey('Cuts do not raise "revenue"'));
    expect(evidenceKey('ﬁscal')).toBe(evidenceKey('fiscal'));
    expect(evidenceKey('eco- nomic')).toBe(evidenceKey('economic'));
    expect(evidenceKey('n​ot')).toBe(evidenceKey('not'));
  });

  it('tells apart words, breaks and numbers', () => {
    expect(evidenceKey('do not')).not.toBe(evidenceKey('do'));
    expect(evidenceKey('not able')).not.toBe(evidenceKey('notable'));
    expect(evidenceKey('90.5%')).not.toBe(evidenceKey('905%'));
    expect(evidenceKey('-5 degrees')).not.toBe(evidenceKey('5 degrees'));
    expect(evidenceKey('1,000')).not.toBe(evidenceKey('1000'));
  });

  it('ignores balanced [brackets], not unbalanced ones', () => {
    expect(evidenceKey('the [federal] government [sic] acts')).toBe(evidenceKey('the government acts'));
    expect(evidenceKey('a [b [c] d] e')).toBe(evidenceKey('a e'));
    expect(evidenceKey('［added］ text')).toBe(evidenceKey('text')); // full-width
    // Dropping a `]` so the bracket swallows quoted words is a change.
    expect(evidenceKey('[added] real words')).not.toBe(evidenceKey('[added real words'));
    expect(evidenceKey('real')).not.toBe(evidenceKey('[real]'));
  });
});

describe('brackets for added evidence', () => {
  it('wraps each non-empty line and refuses brackets and lookalikes', () => {
    expect(bracketForEvidence('one\n\ntwo')).toBe('[one]\n\n[two]');
    for (const t of ['a] b [c', '［x', 'x⟧', '【x】']) {
      expect(hasBracket(t)).toBe(true);
      expect(bracketForEvidence(t)).toBeNull();
    }
    expect(hasBracket('(parens) and {braces}')).toBe(false);
  });
});

describe('stripInvisible', () => {
  it('removes invisible characters and moves spans', () => {
    const r = stripInvisible('a‮b﻿c', [{ from: 2, to: 5 }]);
    expect(r.text).toBe('abc');
    expect(r.spans).toEqual([{ from: 1, to: 3 }]);
    expect(stripInvisible('​', [{ from: 0, to: 1 }]).spans).toEqual([]);
  });

  it('applies to plugin inserts', () => {
    const doc = nodes['doc']!.createChecked(null, [
      nodes['card']!.create(null, [
        nodes['tag']!.create({ id: 't' }, schema.text('Tag')),
        nodes['card_body']!.create(null, [schema.text('x')]),
      ]),
    ]);
    let s = EditorState.create({ doc });
    s = s.apply(s.tr.setSelection(TextSelection.atEnd(s.doc)));
    const built = buildPluginInsert(s, { paragraphs: [{ role: 'body', text: 'hid​den' }] }, 'p');
    if ('error' in built) throw new Error(built.error);
    expect(s.apply(built.tr).doc.textContent).not.toMatch(/​/);
    expect(s.apply(built.tr).doc.textContent).toContain('hidden');
  });
});

describe('insert into a card body', () => {
  const doc = () =>
    nodes['doc']!.createChecked(null, [
      nodes['card']!.create(null, [
        nodes['tag']!.create({ id: 't' }, schema.text('Tag')),
        nodes['card_body']!.create(null, [schema.text('quoted words')]),
      ]),
      nodes['analytic_unit']!.create(null, [
        nodes['analytic']!.create({ id: 'a' }, schema.text('Mine')),
        nodes['card_body']!.create(null, [schema.text('my words')]),
      ]),
    ]);
  /** State with the cursor at the end of the first textblock whose text is `text`. */
  const at = (text: string): EditorState => {
    const s = EditorState.create({ doc: doc() });
    let pos = -1;
    s.doc.descendants((n, p) => {
      if (pos < 0 && n.isTextblock && n.textContent === text) pos = p + 1 + text.length;
    });
    return s.apply(s.tr.setSelection(TextSelection.create(s.doc, pos)));
  };
  const run = (s: EditorState, req: Parameters<typeof buildPluginInsert>[1]) => {
    const built = buildPluginInsert(s, req, 'p');
    return 'error' in built ? built.error : s.apply(built.tr).doc;
  };
  const bodies = (d: unknown): string[] => {
    const out: string[] = [];
    (d as typeof d & { descendants: EditorState['doc']['descendants'] }).descendants((n) => {
      if (n.type.name === 'card_body') out.push(n.textContent);
    });
    return out;
  };

  it('brackets inline text in evidence', () => {
    expect(bodies(run(at('quoted words'), { text: ' extra', newParagraph: false }))[0]).toBe('quoted words[ extra]');
  });

  it('brackets new body paragraphs in a card, in text and paragraphs mode', () => {
    expect(bodies(run(at('quoted words'), { text: 'new line' }))).toContain('[new line]');
    expect(bodies(run(at('Tag'), { paragraphs: [{ role: 'body', text: 'more' }] }))).toContain('[more]');
  });

  it('refuses text bringing its own brackets into evidence', () => {
    expect(run(at('quoted words'), { text: 'a] fake [b', newParagraph: false })).toBe('body-text');
    expect(run(at('quoted words'), { paragraphs: [{ role: 'body', text: '⟦x⟧' }] })).toBe('body-text');
  });

  it('leaves tags, new cards and analytic units alone', () => {
    const tag = run(at('Tag'), { text: ' more', newParagraph: false }) as EditorState['doc'];
    expect(tag.textContent).toContain('Tag more');
    expect(bodies(run(at('my words'), { text: ' mine', newParagraph: false }))[1]).toBe('my words mine');
    const fresh = run(at('quoted words'), {
      paragraphs: [
        { role: 'tag', text: 'New' },
        { role: 'body', text: 'new evidence' },
      ],
    });
    expect(bodies(fresh)).toContain('new evidence');
  });
});
