/**
 * Evidence protection for plugin edits.
 *
 * A card's body is quoted source text. A plugin that could change its
 * words could make a card say something its source doesn't, and the
 * most dangerous place to do that is the shrunk, unhighlighted text no
 * one reads aloud: the change survives saves and co-editing, and only
 * surfaces when an opponent reads the whole card, as an evidence-ethics
 * problem for the user. So `doc.modify` (`replace`) and `doc.delete`
 * (`remove` of a text range) may only make EVIDENCE-PRESERVING changes
 * to a card body: the paragraph's evidence key (`evidenceKey`) must not
 * change. Formatting, spacing, quote style, ligatures and line-break
 * hyphens can; words and numbers can't (`body-text`). Removing a whole
 * card by its heading id stays allowed (`doc.delete`). Analytic units are
 * the user's own words, so the rule applies to cards only.
 *
 * Text inside balanced square brackets doesn't count: brackets are how
 * debate marks words that aren't the source's (`[sic]`, `[the
 * government]`). So `insert` may add words to a card body only inside
 * brackets, which it adds itself (`bracketForEvidence`), and refuses text
 * carrying its own square brackets or lookalikes (`hasBracket`), so a
 * plugin can't close the bracket early and leave words looking quoted.
 *
 * Separately, text a plugin adds anywhere loses its invisible and
 * direction-override characters (`stripInvisible`), so it can't hide
 * text in plain sight or make a paragraph display differently from what
 * it says.
 */
import type { Node as PMNode } from 'prosemirror-model';

/** Zero-width characters, direction marks and overrides, invisible
 *  operators and the BOM. */
const INVISIBLE_RE = /[​-‏‪-‮⁠-⁤⁦-⁩﻿]/;

/** Remove invisible characters from `text`, moving `spans` (character
 *  offsets into `text`) to match. A span left empty is dropped. */
export function stripInvisible<S extends { from: number; to: number }>(
  text: string,
  spans: readonly S[] = [],
): { text: string; spans: S[] } {
  if (!INVISIBLE_RE.test(text)) return { text, spans: [...spans] };
  // kept[i] = how many characters before offset i survive.
  const kept = new Array<number>(text.length + 1);
  let out = '';
  for (let i = 0; i < text.length; i++) {
    kept[i] = out.length;
    const c = text[i]!;
    if (!INVISIBLE_RE.test(c)) out += c;
  }
  kept[text.length] = out.length;
  const moved: S[] = [];
  for (const s of spans) {
    const from = kept[s.from]!;
    const to = kept[s.to]!;
    if (to > from) moved.push({ ...s, from, to });
  }
  return { text: out, spans: moved };
}

const WORD_CHAR = /[\p{L}\p{N}\p{M}]/u;
const DIGIT = /\p{N}/u;
const SPACE = /\s/u;
const HYPHEN = /[-‐‑­]/;

/**
 * What a card body paragraph SAYS, ignoring how it looks: its letters
 * and digits in order (after NFKC, so `ﬁ` reads as `fi`), a single break
 * wherever whitespace separates them (so "not able" ≠ "notable"), and
 * any punctuation touching a digit (so "90.5%" ≠ "905%" and "-5" ≠ "5").
 * Other punctuation, quote style, spacing amounts, invisible characters
 * and a hyphen at a line break ("eco- nomic") don't count.
 */
export function evidenceKey(text: string): string {
  const chars = withoutBracketed([...text.normalize('NFKC')].filter((c) => !INVISIBLE_RE.test(c)));
  let out = '';
  let pendingBreak = false;
  const emit = (c: string): void => {
    if (pendingBreak && out) out += ' ';
    pendingBreak = false;
    out += c;
  };
  for (let i = 0; i < chars.length; i++) {
    const c = chars[i]!;
    if (WORD_CHAR.test(c)) {
      emit(c);
    } else if (SPACE.test(c)) {
      pendingBreak = true;
    } else if (DIGIT.test(chars[i - 1] ?? '') || DIGIT.test(chars[i + 1] ?? '')) {
      emit(c);
    } else if (HYPHEN.test(c) && WORD_CHAR.test(chars[i - 1] ?? '') && SPACE.test(chars[i + 1] ?? '')) {
      // A line-break hyphen: "eco- nomic" reads as "economic".
      while (SPACE.test(chars[i + 1] ?? '')) i++;
    }
  }
  return out;
}

/** `chars` minus every balanced `[…]` (brackets included; nested pairs
 *  go with their outermost one). Unbalanced brackets stay, so removing
 *  a `]` to swallow quoted words still changes the key. */
function withoutBracketed(chars: string[]): string[] {
  const drop = new Array<boolean>(chars.length).fill(false);
  const open: number[] = [];
  for (let i = 0; i < chars.length; i++) {
    if (chars[i] === '[') open.push(i);
    else if (chars[i] === ']' && open.length) {
      const start = open.pop()!;
      if (open.length === 0) for (let j = start; j <= i; j++) drop[j] = true;
    }
  }
  return chars.filter((_, i) => !drop[i]);
}

/** Square brackets and characters that look like them (after NFKC, so
 *  full-width forms count too). */
const BRACKET_RE = /[[\]⁅⁆⟦⟧〚〛【】〔〕〖〗〘〙⦋-⦐❲❳⸢-⸥]/u;

/** Whether `text` carries a square bracket or a lookalike. */
export function hasBracket(text: string): boolean {
  return BRACKET_RE.test(text.normalize('NFKC'));
}

/** `text` as words added to a card body: each non-empty line wrapped in
 *  `[ ]`. Null when it carries its own brackets (see `hasBracket`). */
export function bracketForEvidence(text: string): string | null {
  if (hasBracket(text)) return null;
  return text
    .split(/(\r\n|\r|\n)/)
    .map((part, i) => (i % 2 === 1 || !part.trim() ? part : `[${part}]`))
    .join('');
}

/** Whether the textblock at `blockPos` is a card's body paragraph. */
export function isCardBody(doc: PMNode, blockPos: number): boolean {
  const block = doc.nodeAt(blockPos);
  if (!block || block.type.name !== 'card_body') return false;
  return doc.resolve(blockPos).parent.type.name === 'card';
}

/** One planned change inside a paragraph: text offsets, new text. */
export interface ParagraphEdit {
  from: number;
  to: number;
  text: string;
  item: number;
}

/** The first edit (by item) whose paragraph would no longer say the same
 *  thing, or null when every paragraph's evidence key is unchanged.
 *  Overlapping edits are skipped here (the caller refuses them). */
export function firstEvidenceChange(paragraphText: string, edits: readonly ParagraphEdit[]): number | null {
  const sorted = [...edits].sort((a, b) => a.from - b.from);
  for (let i = 1; i < sorted.length; i++) if (sorted[i]!.from < sorted[i - 1]!.to) return null;
  let after = paragraphText;
  for (let i = sorted.length - 1; i >= 0; i--) {
    const e = sorted[i]!;
    after = after.slice(0, e.from) + e.text + after.slice(e.to);
  }
  if (evidenceKey(after) === evidenceKey(paragraphText)) return null;
  return Math.min(...edits.map((e) => e.item));
}
