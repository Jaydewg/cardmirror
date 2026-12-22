// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  CHRISTMAS_GREETINGS,
  NEW_YEAR_GREETINGS,
  NEW_YEARS_EVE_GREETINGS,
  WINTER_GREETINGS,
  WINTER_TOAST,
  __resetSeasonalToastForTests,
  maybeShowSeasonalToast,
  scheduleSeasonalToast,
  seasonalGreetings,
  winterBreakSeason,
} from '../../src/editor/seasonal-greetings.js';

const d = (y: number, m: number, day: number): Date => new Date(y, m - 1, day, 12);

function memoryStorage(): Pick<Storage, 'getItem' | 'setItem'> & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => void data.set(k, v),
  };
}

describe('seasonal greetings', () => {
  it('covers Dec 20 to Jan 2 and names the season by its December', () => {
    expect(winterBreakSeason(d(2026, 12, 19))).toBeNull();
    expect(winterBreakSeason(d(2026, 12, 20))).toBe(2026);
    expect(winterBreakSeason(d(2026, 12, 31))).toBe(2026);
    expect(winterBreakSeason(d(2027, 1, 2))).toBe(2026);
    expect(winterBreakSeason(d(2027, 1, 3))).toBeNull();
    expect(winterBreakSeason(d(2026, 7, 4))).toBeNull();
  });

  it('uses the normal greetings outside the window', () => {
    expect(seasonalGreetings(d(2026, 12, 19))).toBeNull();
    expect(seasonalGreetings(d(2027, 1, 3))).toBeNull();
  });

  it('has day pools for Christmas, New Year’s Eve and New Year’s Day', () => {
    expect(seasonalGreetings(d(2026, 12, 24))).toBe(WINTER_GREETINGS);
    expect(seasonalGreetings(d(2026, 12, 25))).toBe(CHRISTMAS_GREETINGS);
    expect(seasonalGreetings(d(2026, 12, 31))).toBe(NEW_YEARS_EVE_GREETINGS);
    expect(seasonalGreetings(d(2027, 1, 1))).toBe(NEW_YEAR_GREETINGS);
    expect(seasonalGreetings(d(2027, 1, 2))).toBe(WINTER_GREETINGS);
  });

  it('has no duplicates or blanks in any pool', () => {
    for (const pool of [WINTER_GREETINGS, CHRISTMAS_GREETINGS, NEW_YEARS_EVE_GREETINGS, NEW_YEAR_GREETINGS]) {
      expect(new Set(pool).size).toBe(pool.length);
      for (const g of pool) expect(g.trim()).toBe(g);
      expect(pool.length).toBeGreaterThan(1);
    }
  });

  it('toasts once per season, across launches', () => {
    const storage = memoryStorage();
    const shown: string[] = [];
    const show = (m: string): void => void shown.push(m);
    expect(maybeShowSeasonalToast(show, d(2026, 12, 21), storage)).toBe(true);
    expect(maybeShowSeasonalToast(show, d(2026, 12, 28), storage)).toBe(false);
    expect(maybeShowSeasonalToast(show, d(2027, 1, 2), storage)).toBe(false);
    expect(shown).toEqual([WINTER_TOAST]);
    // Next winter shows it again.
    expect(maybeShowSeasonalToast(show, d(2027, 12, 20), storage)).toBe(true);
    expect(shown).toHaveLength(2);
  });

  it('never toasts outside the window or without storage', () => {
    const shown: string[] = [];
    const show = (m: string): void => void shown.push(m);
    expect(maybeShowSeasonalToast(show, d(2026, 12, 19), memoryStorage())).toBe(false);
    expect(maybeShowSeasonalToast(show, d(2026, 12, 21), null)).toBe(false);
    const broken = {
      getItem: () => {
        throw new Error('denied');
      },
      setItem: () => {},
    };
    expect(maybeShowSeasonalToast(show, d(2026, 12, 21), broken)).toBe(false);
    expect(shown).toEqual([]);
  });
});

describe('the seasonal toast waits for a calm moment', () => {
  afterEach(() => {
    vi.useRealTimers();
    __resetSeasonalToastForTests();
    localStorage.clear();
  });

  it('holds off while something is in the way, then shows once', async () => {
    vi.useFakeTimers();
    let calm = false;
    const shown: string[] = [];
    const deps = { calm: () => calm, now: () => d(2026, 12, 21) };
    scheduleSeasonalToast((m) => shown.push(m), deps);
    scheduleSeasonalToast((m) => shown.push(m), deps); // a second home visit: no second schedule
    await vi.advanceTimersByTimeAsync(5000);
    expect(shown).toEqual([]);
    calm = true;
    await vi.advanceTimersByTimeAsync(600);
    expect(shown).toEqual([WINTER_TOAST]);
    await vi.advanceTimersByTimeAsync(5000);
    expect(shown).toHaveLength(1);
  });

  it('gives up after two minutes without marking the season', async () => {
    vi.useFakeTimers();
    const shown: string[] = [];
    scheduleSeasonalToast((m) => shown.push(m), { calm: () => false, now: () => d(2026, 12, 21) });
    await vi.advanceTimersByTimeAsync(130_000);
    expect(shown).toEqual([]);
    expect(localStorage.getItem('cm-seasonal-greeting-2026')).toBeNull();
  });

  it('does nothing outside the window', async () => {
    vi.useFakeTimers();
    const calm = vi.fn(() => true);
    scheduleSeasonalToast(() => {}, { calm, now: () => d(2026, 11, 30) });
    await vi.advanceTimersByTimeAsync(5000);
    expect(calm).not.toHaveBeenCalled();
  });
});
