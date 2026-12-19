/**
 * Saved visitor preferences for theme and measurement units.
 *
 * All parsing rejects malformed values and falls back to the defaults: the `system` theme, and metric units, or
 * imperial when the browser's time zone is in the United States (docs/units.md, rule 7).
 * Every `localStorage` call is wrapped in `try/catch` so restricted storage (private mode, disabled storage, quota
 * errors) leaves the static default untouched without throwing.
 */

export const THEME_KEY = "cj-theme";
export const UNITS_KEY = "cj-units";

export type ThemeChoice = "system" | "light" | "dark";
export type UnitsChoice = "metric" | "imperial";

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/**
 * The IANA time zones of the United States (the `US` rows of the tz database's `zone.tab`), with the older names some
 * browsers still report (`America/Indianapolis`, `America/Louisville`, `US/Eastern`). Territories with their own
 * country code, such as Puerto Rico or Guam, are not in it. The boot snippet carries the same pattern, inside its
 * 1 KB budget, so it lists only names a browser reports, a `.` stands for each `/`, and a prefix no other zone shares
 * stands for a long name (`Ind` for `Indianapolis` and `Indiana/…`).
 */
export const US_TIME_ZONE =
  /^(America.(New_York$|Det|Chic|Den|Boi|Jun|Sit|Nom|Ada|Ph|Los|Anc|Met|Yak|Meno|Ind|Lou|Ken|Nort)|Pacific.Hono|US..)/;

/** The units a reader sees before choosing (rule 7): imperial in a United States time zone, metric anywhere else. */
export function defaultUnits(timeZone: string | undefined): UnitsChoice {
  return timeZone !== undefined && US_TIME_ZONE.test(timeZone) ? "imperial" : "metric";
}

/** The part of the global `Temporal` read here; the `es2023` lib does not declare it. */
interface TemporalNow {
  Now: { timeZoneId(): string };
}

/**
 * The browser's time zone, or undefined when it cannot be read. `Temporal.Now.timeZoneId()` where the browser has it:
 * it reads the host's zone without building a date formatter. The first `Intl.DateTimeFormat()` in a page loads the
 * locale's formatting data first, 5 to 9 ms in Chromium on an M-series Mac (3 Dec 2026), which on a page whose boot
 * snippet has not paid it already (a fabric note) made the controls' task a long one at Lighthouse's 4x CPU (#52).
 * Both name the same zone.
 */
export function browserTimeZone(): string | undefined {
  try {
    const temporal = (globalThis as { Temporal?: TemporalNow }).Temporal;
    if (temporal !== undefined) return temporal.Now.timeZoneId();
  } catch {
    // A partial or broken Temporal: Intl still knows the zone.
  }
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone;
  } catch {
    return undefined;
  }
}

/** Parses a stored or attribute theme value; anything other than exact `"light"` or `"dark"` yields `"system"`. */
export function parseTheme(raw: unknown): ThemeChoice {
  return raw === "light" || raw === "dark" ? raw : "system";
}

/** Parses a stored or attribute units value; anything other than exact `"imperial"` yields `"metric"`. */
export function parseUnits(raw: unknown): UnitsChoice {
  return raw === "imperial" ? "imperial" : "metric";
}

/** Reads `key` from `storage`, returning `null` if unavailable or throwing. */
export function readStorage(storage: StorageLike | null | undefined, key: string): string | null {
  if (!storage) return null;
  try {
    return storage.getItem(key);
  } catch {
    return null;
  }
}

/** Writes `value` to `key` in `storage`, returning `false` if unavailable or throwing. */
export function writeStorage(storage: StorageLike | null | undefined, key: string, value: string): boolean {
  if (!storage) return false;
  try {
    storage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

/** Removes `key` from `storage`, returning `false` if unavailable or throwing. */
export function removeStorage(storage: StorageLike | null | undefined, key: string): boolean {
  if (!storage) return false;
  try {
    storage.removeItem(key);
    return true;
  } catch {
    return false;
  }
}

/** Reads the saved theme choice, falling back to `"system"`. */
export function readTheme(storage: StorageLike | null | undefined): ThemeChoice {
  return parseTheme(readStorage(storage, THEME_KEY));
}

/** Saves the theme choice; `"system"` removes the stored override so the system setting wins. */
export function saveTheme(storage: StorageLike | null | undefined, choice: ThemeChoice): boolean {
  return choice === "system" ? removeStorage(storage, THEME_KEY) : writeStorage(storage, THEME_KEY, choice);
}

/** Reads only the saved units choice from storage, or undefined when none (or malformed) is stored. */
export function readSavedUnits(storage: StorageLike | null | undefined): UnitsChoice | undefined {
  const saved = readStorage(storage, UNITS_KEY);
  return saved === "metric" || saved === "imperial" ? saved : undefined;
}

/** Reads the saved units choice; with none (or a malformed one), the default for `timeZone` (rule 7). */
export function readUnits(storage: StorageLike | null | undefined, timeZone?: string): UnitsChoice {
  return readSavedUnits(storage) ?? defaultUnits(timeZone);
}

/** Saves the units choice, metric included: the reader's own choice wins over the time zone's default (rule 7). */
export function saveUnits(storage: StorageLike | null | undefined, choice: UnitsChoice): boolean {
  return writeStorage(storage, UNITS_KEY, choice);
}

/** Returns `window.localStorage` when accessible, or `null` when blocked by browser security policy. */
export function safeLocalStorage(): StorageLike | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}
