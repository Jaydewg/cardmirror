import { describe, expect, it } from 'vitest';
import {
  CHRISTMAS_GREETINGS,
  NEW_YEAR_GREETINGS,
  NEW_YEARS_EVE_GREETINGS,
  WINTER_GREETINGS,
  WINTER_TOAST,
  maybeShowSeasonalToast,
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
