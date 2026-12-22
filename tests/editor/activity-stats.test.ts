import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  MAX_CLOCK_RUN_MS,
  ACTIVITY_STATS_KEY,
  addClockTime,
  bumpStat,
  bumpStatSince,
  clearActivityStats,
  dayOfYear,
  markActiveDay,
  readActivityStats,
  setActivityStatsGate,
  setActivityStatsStorageForTests,
  tallyFileOpened,
  activityStatsYears,
} from '../../src/editor/activity-stats.js';
import { getTimerState, pauseTimer, resetTimer, selectMode, startTimer } from '../../src/editor/timer-state.js';

const d = (y: number, m: number, day: number, h = 12): Date => new Date(y, m - 1, day, h);
const MIN = 60 * 1000;

function memoryStorage(): Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => void data.set(k, v),
    removeItem: (k) => void data.delete(k),
  };
}

let store: ReturnType<typeof memoryStorage>;
let on = true;

beforeEach(() => {
  store = memoryStorage();
  on = true;
  setActivityStatsStorageForTests(store);
  setActivityStatsGate(() => on);
});

afterEach(() => {
  setActivityStatsStorageForTests(undefined);
  vi.useRealTimers();
});

describe('activity stats', () => {
  it('bumps and reads counters per year', () => {
    bumpStat('saves', 1, d(2027, 3, 1));
    bumpStat('saves', 2, d(2027, 3, 2));
    bumpStat('autosaves', 1, d(2027, 3, 2));
    expect(readActivityStats(2027).counters).toEqual({ saves: 3, autosaves: 1 });
  });

  it('rolls over to a new year at local midnight on Jan 1', () => {
    bumpStat('saves', 1, d(2027, 12, 31, 23));
    bumpStat('saves', 1, d(2028, 1, 1, 0));
    expect(readActivityStats(2027).counters['saves']).toBe(1);
    expect(readActivityStats(2028).counters['saves']).toBe(1);
    expect(activityStatsYears()).toEqual([2027, 2028]);
  });

  it('dedupes active days and numbers them from Jan 1', () => {
    expect(dayOfYear(d(2027, 1, 1))).toBe(1);
    expect(dayOfYear(d(2028, 12, 31))).toBe(366); // leap year
    expect(dayOfYear(d(2027, 3, 14, 3))).toBe(73); // across the spring DST change
    markActiveDay(d(2027, 2, 1, 9));
    markActiveDay(d(2027, 2, 1, 22));
    markActiveDay(d(2027, 1, 5));
    expect(readActivityStats(2027).activeDays).toEqual([5, 32]);
  });

  it('counts nothing while the setting is off, but still reads and clears', () => {
    bumpStat('saves', 1, d(2027, 1, 1));
    on = false;
    bumpStat('saves', 5, d(2027, 1, 1));
    markActiveDay(d(2027, 1, 2));
    expect(readActivityStats(2027)).toEqual({ counters: { saves: 1 }, activeDays: [] });
    clearActivityStats();
    expect(store.data.has(ACTIVITY_STATS_KEY)).toBe(false);
    expect(activityStatsYears()).toEqual([]);
  });

  it('counts nothing before a gate is installed', () => {
    setActivityStatsGate(() => {
      throw new Error('settings not ready');
    });
    bumpStat('saves');
    expect(store.data.size).toBe(0);
  });

  it('survives corrupt or foreign data and keeps unknown counters', () => {
    store.data.set(ACTIVITY_STATS_KEY, '{not json');
    expect(() => bumpStat('saves', 1, d(2027, 1, 1))).not.toThrow();
    expect(readActivityStats(2027).counters).toEqual({ saves: 1 });
    store.data.set(
      ACTIVITY_STATS_KEY,
      JSON.stringify({ v: 1, years: { '2027': { counters: { futureThing: 4, saves: -3 }, activeDays: [0, 3, 'x', 3] }, bad: {} } }),
    );
    bumpStat('saves', 1, d(2027, 1, 1));
    expect(readActivityStats(2027)).toEqual({ counters: { futureThing: 4, saves: 1 }, activeDays: [3] });
  });

  it('counts a .docx open as an import too', () => {
    tallyFileOpened('docx');
    tallyFileOpened('cmir');
    const c = readActivityStats().counters;
    expect(c['docsOpened']).toBe(2);
    expect(c['docxImported']).toBe(1);
  });

  it('caps a single clock run', () => {
    addClockTime('speechMs', 10 * 60 * 60 * 1000, d(2027, 1, 1));
    expect(readActivityStats(2027).counters['speechMs']).toBe(MAX_CLOCK_RUN_MS);
  });

  it('counts shared-list items once, and not the ones already there', () => {
    const now = d(2027, 5, 1).getTime();
    bumpStatSince('cardsReceived', [now - 1000, now - 500], new Date(now));
    expect(readActivityStats(2027).counters['cardsReceived']).toBeUndefined();
    const later = [now - 1000, now - 500, now + 100, now + 200];
    bumpStatSince('cardsReceived', later, new Date(now + 300));
    bumpStatSince('cardsReceived', later, new Date(now + 300)); // a second window, same inbox
    expect(readActivityStats(2027).counters['cardsReceived']).toBe(2);
  });
});

describe('timer clock tally', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(d(2027, 4, 10));
    resetTimer(10 * MIN);
  });

  const counters = (): Partial<Record<string, number>> => readActivityStats(2027).counters;

  it('adds prep time run when the clock pauses', () => {
    selectMode('affPrep');
    startTimer();
    vi.advanceTimersByTime(90 * 1000);
    pauseTimer();
    expect(counters()['affPrepMs']).toBe(90 * 1000);
    expect(counters()['timerStarts']).toBe(1);
  });

  it('splits a run at a mode switch', () => {
    selectMode('negPrep');
    startTimer();
    vi.advanceTimersByTime(30 * 1000);
    selectMode('affPrep');
    startTimer();
    vi.advanceTimersByTime(20 * 1000);
    pauseTimer();
    expect(counters()['negPrepMs']).toBe(30 * 1000);
    expect(counters()['affPrepMs']).toBe(20 * 1000);
  });

  it('never counts more prep than was on the clock', () => {
    resetTimer(1 * MIN);
    selectMode('affPrep');
    startTimer();
    vi.advanceTimersByTime(5 * MIN); // ran out long ago, still "running"
    pauseTimer();
    expect(counters()['affPrepMs']).toBe(1 * MIN);
  });

  it('counts the speech stopwatch', () => {
    startTimer(); // speech at 0:00 counts up
    vi.advanceTimersByTime(4 * MIN);
    pauseTimer();
    expect(counters()['speechMs']).toBe(4 * MIN);
  });

  it("does not count another window's changes", async () => {
    vi.useRealTimers();
    selectMode('affPrep');
    startTimer();
    const before = { ...counters() };
    const other = new BroadcastChannel('cardmirror-timer-v1');
    // Another window paused the clock: this window applies it silently.
    other.postMessage({ mode: 'affPrep', running: false, runningSince: null, affPrepBaseRemainingMs: 1000 });
    await new Promise((r) => setTimeout(r, 30));
    other.close();
    expect(getTimerState().running).toBe(false); // the message did arrive
    expect(counters()).toEqual(before);
  });
});
