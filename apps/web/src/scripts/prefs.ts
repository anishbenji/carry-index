/**
 * Saved visitor preferences for theme and measurement units.
 *
 * All parsing rejects malformed values and falls back to the static HTML defaults (`system` theme, `metric` units).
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

/** Reads the saved units choice, falling back to `"metric"`. */
export function readUnits(storage: StorageLike | null | undefined): UnitsChoice {
  return parseUnits(readStorage(storage, UNITS_KEY));
}

/** Saves the units choice; `"metric"` removes the stored override so the static metric default wins. */
export function saveUnits(storage: StorageLike | null | undefined, choice: UnitsChoice): boolean {
  return choice === "metric" ? removeStorage(storage, UNITS_KEY) : writeStorage(storage, UNITS_KEY, choice);
}

/** Returns `window.localStorage` when accessible, or `null` when blocked by browser security policy. */
export function safeLocalStorage(): StorageLike | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}
