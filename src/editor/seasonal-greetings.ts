/**
 * CardReflex: winter-break easter egg for the home screen.
 *
 * From Dec 20 to Jan 2 (local time) the line under the app's name comes
 * from a deadpan holiday pool instead of HOME_GREETINGS (home-greetings.ts,
 * upstream), and the first home screen of the season shows one toast.
 * Dec 25, Dec 31 and Jan 1 get their own pools. Outside the window
 * nothing changes.
 *
 * Kept out of home-screen.ts so that upstream file only gains a hook.
 */

/** No debate happens over winter break. Famously. */
export const WINTER_GREETINGS: readonly string[] = [
  'As everyone knows, no tournaments or practices happen over winter break.',
  'There are famously no debate tournaments in December. Or early January.',
  'Your coach has definitely not scheduled a practice for the 27th.',
  "It's a time for family, not for cards.",
  'Your relatives would like to hear your 1AC. They would not.',
  'Close the backfile. Pass the potatoes.',
  "Your New Year's resolution probably shouldn't be this app.",
  "The topic isn't the only resolution that matters this time of year.",
];

/** Dec 25 only. */
export const CHRISTMAS_GREETINGS: readonly string[] = [
  'Happy Christmas! (Why are you here? Go celebrate.)',
  'Happy Christmas! (Why are you here? Put the prep down.)',
  'Happy Christmas! (Nobody is cutting cards today. Go celebrate.)',
  "Happy Christmas! (Take a day off from arguing. Your family doesn't count.)",
  'Happy Christmas! (There are zero tournaments today. Go outside.)',
];

/** Dec 31 only. */
export const NEW_YEARS_EVE_GREETINGS: readonly string[] = [
  "Happy New Year's Eve! (Why are you prepping on the last night of the year?)",
  "Happy New Year's Eve! (Close this app before midnight.)",
  "Happy New Year's Eve! (There are zero rounds tonight. Go celebrate.)",
  "Happy New Year's Eve! (Leave the prep in this year.)",
];

/** Jan 1 only. */
export const NEW_YEAR_GREETINGS: readonly string[] = [
  'Happy New Year! (Still no tournaments. Go celebrate.)',
  'Happy New Year! (Resolve to close this app until tomorrow.)',
  'Happy New Year! (January prep can wait until tomorrow.)',
  'Happy New Year! (No ballots today. Fix your sleep schedule.)',
  "Happy New Year! (Your first resolution shouldn't be checking this app.)",
  "The topic isn't the only resolution that matters this time of year.",
];

export const WINTER_TOAST = 'Reminder: no debate happens over winter break. Famously.';

const TOAST_KEY_PREFIX = 'cm-seasonal-greeting-';

/** The winter break this date falls in, named by its December's year,
 *  or null outside Dec 20 – Jan 2. */
export function winterBreakSeason(now: Date = new Date()): number | null {
  const month = now.getMonth() + 1;
  const day = now.getDate();
  if (month === 12 && day >= 20) return now.getFullYear();
  if (month === 1 && day <= 2) return now.getFullYear() - 1;
  return null;
}

/** The greeting pool for today, or null to use the normal greetings. */
export function seasonalGreetings(now: Date = new Date()): readonly string[] | null {
  if (winterBreakSeason(now) === null) return null;
  const month = now.getMonth() + 1;
  const day = now.getDate();
  if (month === 12 && day === 25) return CHRISTMAS_GREETINGS;
  if (month === 12 && day === 31) return NEW_YEARS_EVE_GREETINGS;
  if (month === 1 && day === 1) return NEW_YEAR_GREETINGS;
  return WINTER_GREETINGS;
}

type ToastStorage = Pick<Storage, 'getItem' | 'setItem'>;

function defaultStorage(): ToastStorage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

/** Show the season's toast once: the first call in each winter break
 *  shows it, later calls (and later launches) don't. Returns whether it
 *  showed. Without storage it stays quiet rather than repeat. */
export function maybeShowSeasonalToast(
  show: (message: string) => void,
  now: Date = new Date(),
  storage: ToastStorage | null = defaultStorage(),
): boolean {
  const season = winterBreakSeason(now);
  if (season === null || !storage) return false;
  const key = `${TOAST_KEY_PREFIX}${season}`;
  try {
    if (storage.getItem(key)) return false;
    storage.setItem(key, '1');
  } catch {
    return false;
  }
  show(WINTER_TOAST);
  return true;
}
