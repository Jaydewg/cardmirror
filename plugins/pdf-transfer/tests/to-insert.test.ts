import { describe, expect, it } from 'vitest';
import { chunkParagraphs, paraToInsert, parasToInsert } from '../src/to-insert.js';
import { snapshotToParas } from '../src/snapshot.js';
import { SNAP } from './fixtures.js';

describe('paraToInsert', () => {
  it('turns runs into merged spans, per style and color', () => {
    expect(
      paraToInsert({
        role: 'body',
        runs: [
          { text: 'ab', underline: true },
          { text: 'cd', underline: true, highlight: 'yellow' },
          { text: 'ef', highlight: 'cyan', bold: true },
          { text: 'g\nh', shading: '#d2d2d2' },
        ],
      }),
    ).toEqual({
      role: 'body',
      text: 'abcdefg h',
      formatting: [
        { from: 0, to: 4, style: 'underline' },
        { from: 2, to: 4, style: 'highlight', color: 'yellow' },
        { from: 4, to: 6, style: 'highlight', color: 'cyan' },
        { from: 4, to: 6, style: 'bold' },
        { from: 6, to: 9, style: 'shading', color: '#d2d2d2' },
      ],
    });
  });

  it('maps text outside cards to body, and drops empty paragraphs', () => {
    expect(
      parasToInsert([
        { role: 'paragraph', runs: [{ text: 'loose' }] },
        { role: 'body', runs: [{ text: '   ' }] },
      ]),
    ).toEqual([{ role: 'body', text: 'loose' }]);
  });

  it('round-trips a snapshot card', () => {
    const body = parasToInsert(snapshotToParas(SNAP))[4]!;
    expect(body.text).toBe(SNAP.cards[0]!.body[0]);
    expect(body.formatting).toEqual(
      expect.arrayContaining([
        { from: 4, to: 10, style: 'highlight', color: 'cyan' },
        { from: 11, to: 13, style: 'emphasis' },
      ]),
    );
  });
});

describe('chunkParagraphs', () => {
  it('splits by count and by characters', () => {
    const p = (n: number) => ({ role: 'body' as const, text: 'x'.repeat(n) });
    expect(chunkParagraphs([p(1), p(1), p(1)], 2, 100).map((c) => c.length)).toEqual([2, 1]);
    expect(chunkParagraphs([p(60), p(60), p(10)], 10, 100).map((c) => c.length)).toEqual([1, 2]);
    expect(chunkParagraphs([], 2, 100)).toEqual([]);
  });
});
