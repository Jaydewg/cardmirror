// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { EditorState, TextSelection } from 'prosemirror-state';
import { schema } from '../../src/schema/index.js';
import { bracketForEvidence, evidenceKey, hasBracket, stripInvisible } from '../../src/editor/plugin-caps/evidence.js';
import { buildPluginDocNode, buildPluginInsert } from '../../src/editor/plugin-caps/doc-edit.js';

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

  it('treats a cite entry without cite text as body (bracketed in evidence)', () => {
    const types = (d: unknown): [string, string][] => {
      const out: [string, string][] = [];
      (d as EditorState['doc']).descendants((n) => {
        if (n.type.name === 'card_body' || n.type.name === 'cite_paragraph') out.push([n.type.name, n.textContent]);
      });
      return out;
    };
    // No cite span: a body paragraph, so it gets brackets in an existing card.
    expect(types(run(at('Tag'), { paragraphs: [{ role: 'cite', text: 'Doe 25' }] }))).toContainEqual([
      'card_body',
      '[Doe 25]',
    ]);
    // Cite fully under emphasis (emphasis wins): still no cite text.
    const under = run(at('Tag'), {
      paragraphs: [
        {
          role: 'cite',
          text: 'Doe 25',
          formatting: [
            { from: 0, to: 6, style: 'cite' },
            { from: 0, to: 6, style: 'emphasis' },
          ],
        },
      ],
    });
    expect(types(under)).toContainEqual(['card_body', '[Doe 25]']);
    // With a cite span it is a cite paragraph, never bracketed.
    const cited = run(at('Tag'), {
      paragraphs: [{ role: 'cite', text: 'Doe 25, prof', formatting: [{ from: 0, to: 6, style: 'cite' }] }],
    });
    expect(types(cited)).toContainEqual(['cite_paragraph', 'Doe 25, prof']);
  });

  it("at: 'paragraphEnd' adds after the paragraph instead of splitting it", () => {
    const s0 = EditorState.create({ doc: doc() });
    let pos = -1;
    s0.doc.descendants((n, p) => {
      if (pos < 0 && n.isTextblock && n.textContent === 'quoted words') pos = p + 1 + 'quoted'.length;
    });
    const mid = s0.apply(s0.tr.setSelection(TextSelection.create(s0.doc, pos)));
    // At the cursor: split, and the tail joins the new paragraph.
    expect(bodies(run(mid, { text: 'note' }))).toEqual(['quoted', '[note] words', 'my words']);
    // At the paragraph's end: the paragraph stays whole.
    expect(bodies(run(mid, { text: 'note', at: 'paragraphEnd' }))).toEqual(['quoted words', '[note]', 'my words']);
    expect(bodies(run(mid, { paragraphs: [{ role: 'body', text: 'more' }], at: 'paragraphEnd' }))).toEqual([
      'quoted words',
      '[more]',
      'my words',
    ]);
    // Inline text appends to the paragraph, still bracketed.
    expect(bodies(run(mid, { text: ' extra', newParagraph: false, at: 'paragraphEnd' }))[0]).toBe('quoted words[ extra]');
    // A selection: the paragraph its end is in.
    const sel = s0.apply(s0.tr.setSelection(TextSelection.create(s0.doc, pos - 3, pos)));
    expect(bodies(run(sel, { text: 'note', at: 'paragraphEnd' }))).toEqual(['quoted words', '[note]', 'my words']);
  });

  it('builds the same cite paragraphs in doc.create', () => {
    const built = buildPluginDocNode(schema, [
      { role: 'tag', text: 'T' },
      { role: 'cite', text: 'Plain 24' },
      { role: 'cite', text: 'Roe 23, poet', formatting: [{ from: 0, to: 6, style: 'cite' }] },
    ]);
    const names: string[] = [];
    built!.doc.descendants((n) => {
      if (n.isTextblock) names.push(`${n.type.name}:${n.textContent}`);
    });
    expect(names).toContain('card_body:Plain 24');
    expect(names).toContain('cite_paragraph:Roe 23, poet');
  });
});
