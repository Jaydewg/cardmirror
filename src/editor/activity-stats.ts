/**
 * CardReflex: a private tally of the user's own activity, kept on this
 * device and grouped by year, for possible future features (such as a
 * summary of the user's own use). Numbers only: no content, filenames or
 * names, and it is never sent anywhere.
 *
 * LIGHTWEIGHT BY RULE. A counter moves only on a discrete event (a file
 * opened, a send, a timer start, a flashcard graded) or when a running
 * clock stops. Nothing here runs per keystroke or per transaction, and
 * nothing scans a document. Words typed and the like are out on purpose.
 *
 * Stored in localStorage (shared by every window of a profile) as one
 * small blob. Each bump reads, changes and writes it in one synchronous
 * step; two windows bumping in the same instant can lose a count, which
 * is fine for a tally.
 *
 * Counting is off until a gate is installed (settings.ts installs one
 * that reads the `activityStats` setting). This module imports nothing, so
 * leaf modules such as timer-state.ts can call it without import cycles.
 *
 * THE COUNTER NAMES ARE A STORED FORMAT: rename one and last year's
 * numbers under the old name are lost to any summary. Add new names
 * freely; never reuse one for a different meaning.
 */

export const ACTIVITY_STATS_KEY = 'cm-activity-stats';

export const ACTIVITY_STAT_NAMES = [
  // Documents
  'docsCreated', // explicit New Document requests (ribbon / shortcut / home)
  'speechDocsCreated', // New Speech Document, once a speech name is given (any entry point)
  'docsOpened', // files opened from disk (recovered drafts excluded)
  'docxImported', // the subset of docsOpened that were .docx
  'saves', // saves the user asked for
  'autosaves', // autosave writes that reached the file
  // Speech docs and sharing
  'sentToSpeech', // send-to-speech actions
  'speechDocsSent', // send / read / marked / custom copies written
  'cardsReceived', // items arriving in the card-sharing inbox
  // Clock (milliseconds of clock actually run)
  'timerStarts',
  'speechMs',
  'affPrepMs',
  'negPrepMs',
  // Study and the rest
  'learnSessions', // flashcard sessions with at least one card graded
  'flashcardsReviewed',
  'quickCardsAdded',
  'coEditSessions', // co-editing sessions started or joined (not resumes)
  'rounds', // Round Mode rounds started
] as const;

export type ActivityStatName = (typeof ACTIVITY_STAT_NAMES)[number];

export interface YearRecord {
  counters: Partial<Record<string, number>>;
  /** Days of the year (1–366, local time) the app was used, ascending. */
  activeDays: number[];
}

interface Blob {
  v: 1;
  years: Record<string, YearRecord>;
  /** High-water marks for counters fed from shared lists (e.g. the
   *  newest inbox item already counted), so every window that sees the
   *  same list counts each item once. Not per year. */
  marks: Partial<Record<string, number>>;
}

type StatsStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/** A single clock run longer than this is not counted in full: a
 *  stopwatch left running overnight is not twelve hours of speeches. */
export const MAX_CLOCK_RUN_MS = 3 * 60 * 60 * 1000;

let gate: () => boolean = () => false;
let storageOverride: StatsStorage | null | undefined;

/** Install the on/off check (settings.ts does, at load). */
export function setActivityStatsGate(fn: () => boolean): void {
  gate = fn;
}

/** Tests: use this storage instead of localStorage (undefined restores). */
export function setActivityStatsStorageForTests(s: StatsStorage | null | undefined): void {
  storageOverride = s;
}

function storage(): StatsStorage | null {
  if (storageOverride !== undefined) return storageOverride;
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

function enabled(): boolean {
  try {
    return gate();
  } catch {
    return false;
  }
}

function emptyBlob(): Blob {
  return { v: 1, years: {}, marks: {} };
}

function finiteNonNeg(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v) && v >= 0;
}

function sanitizeYear(raw: unknown): YearRecord {
  const out: YearRecord = { counters: {}, activeDays: [] };
  if (!raw || typeof raw !== 'object') return out;
  const r = raw as { counters?: unknown; activeDays?: unknown };
  if (r.counters && typeof r.counters === 'object') {
    // Unknown names are kept: a newer build may have written them.
    for (const [k, v] of Object.entries(r.counters as Record<string, unknown>)) {
      if (finiteNonNeg(v)) out.counters[k] = v;
    }
  }
  if (Array.isArray(r.activeDays)) {
    const days = new Set<number>();
    for (const d of r.activeDays) if (Number.isInteger(d) && d >= 1 && d <= 366) days.add(d);
    out.activeDays = [...days].sort((a, b) => a - b);
  }
  return out;
}

function readBlob(s: StatsStorage): Blob {
  let parsed: unknown;
  try {
    parsed = JSON.parse(s.getItem(ACTIVITY_STATS_KEY) ?? 'null');
  } catch {
    return emptyBlob();
  }
  if (!parsed || typeof parsed !== 'object') return emptyBlob();
  const p = parsed as { years?: unknown; marks?: unknown };
  const blob = emptyBlob();
  if (p.years && typeof p.years === 'object') {
    for (const [y, rec] of Object.entries(p.years as Record<string, unknown>)) {
      if (/^\d{4}$/.test(y)) blob.years[y] = sanitizeYear(rec);
    }
  }
  if (p.marks && typeof p.marks === 'object') {
    for (const [k, v] of Object.entries(p.marks as Record<string, unknown>)) {
      if (finiteNonNeg(v)) blob.marks[k] = v;
    }
  }
  return blob;
}

/** Read, change and write the blob in one step. Never throws. */
function mutate(apply: (blob: Blob) => boolean): void {
  if (!enabled()) return;
  const s = storage();
  if (!s) return;
  try {
    const blob = readBlob(s);
    if (apply(blob)) s.setItem(ACTIVITY_STATS_KEY, JSON.stringify(blob));
  } catch {
    // Storage full or unavailable: a tally is not worth an error.
  }
}

function yearOf(blob: Blob, now: Date): YearRecord {
  const key = String(now.getFullYear());
  return (blob.years[key] ??= { counters: {}, activeDays: [] });
}

/** Day of the year, 1-based, in local time. */
export function dayOfYear(now: Date): number {
  // UTC midnights of the local calendar dates, so DST never shifts a day.
  const start = Date.UTC(now.getFullYear(), 0, 1);
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  return (today - start) / 86_400_000 + 1;
}

/** Add `n` to a counter for the current year. */
export function bumpStat(name: ActivityStatName, n = 1, now: Date = new Date()): void {
  if (!finiteNonNeg(n) || n === 0) return;
  mutate((blob) => {
    const rec = yearOf(blob, now);
    rec.counters[name] = (rec.counters[name] ?? 0) + Math.round(n);
    return true;
  });
}

/** Add a clock run's length (capped at MAX_CLOCK_RUN_MS) to a counter. */
export function addClockTime(name: 'speechMs' | 'affPrepMs' | 'negPrepMs', ms: number, now: Date = new Date()): void {
  if (!Number.isFinite(ms) || ms <= 0) return;
  bumpStat(name, Math.min(ms, MAX_CLOCK_RUN_MS), now);
}

/** Record today as a day the app was used. */
export function markActiveDay(now: Date = new Date()): void {
  mutate((blob) => {
    const rec = yearOf(blob, now);
    const d = dayOfYear(now);
    if (rec.activeDays.includes(d)) return false;
    rec.activeDays.push(d);
    rec.activeDays.sort((a, b) => a - b);
    return true;
  });
}

/**
 * Count items from a list every window sees (e.g. the inbox) once:
 * items stamped after the stored mark are counted and the mark moves to
 * the newest. The first call ever only sets the mark, so items already
 * there when counting began are not counted.
 */
export function bumpStatSince(
  name: ActivityStatName,
  stamps: readonly number[],
  now: Date = new Date(),
): void {
  mutate((blob) => {
    const newest = stamps.reduce((m, t) => (finiteNonNeg(t) && t > m ? t : m), 0);
    const mark = blob.marks[name];
    if (mark === undefined) {
      blob.marks[name] = Math.max(newest, now.getTime());
      return true;
    }
    const fresh = stamps.filter((t) => finiteNonNeg(t) && t > mark).length;
    if (fresh === 0) return false;
    blob.marks[name] = newest;
    const rec = yearOf(blob, now);
    rec.counters[name] = (rec.counters[name] ?? 0) + fresh;
    return true;
  });
}

/** One year's tally (empty when nothing was counted). Reads even while
 *  counting is off. */
export function readActivityStats(year: number = new Date().getFullYear()): YearRecord {
  const s = storage();
  if (!s) return { counters: {}, activeDays: [] };
  return readBlob(s).years[String(year)] ?? { counters: {}, activeDays: [] };
}

/** Years that have a tally, ascending. */
export function activityStatsYears(): number[] {
  const s = storage();
  if (!s) return [];
  return Object.keys(readBlob(s).years).map(Number).sort((a, b) => a - b);
}

/** Erase every year's tally. Works even while counting is off. */
export function clearActivityStats(): void {
  try {
    storage()?.removeItem(ACTIVITY_STATS_KEY);
  } catch {
    // Nothing to do.
  }
}

/** A file was opened from disk: counts it, and a .docx as an import. */
export function tallyFileOpened(format: string | null | undefined): void {
  bumpStat('docsOpened');
  if (format === 'docx') bumpStat('docxImported');
}
