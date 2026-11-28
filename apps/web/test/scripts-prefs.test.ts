import { describe, expect, it } from "vitest";
import type { StorageLike } from "../src/scripts/prefs.ts";
import {
  parseTheme,
  parseUnits,
  readTheme,
  readUnits,
  saveTheme,
  saveUnits,
  THEME_KEY,
  UNITS_KEY,
} from "../src/scripts/prefs.ts";

function memoryStorage(initial: Record<string, string> = {}): StorageLike & { data: Map<string, string> } {
  const data = new Map<string, string>(Object.entries(initial));
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value);
    },
    removeItem: (key) => {
      data.delete(key);
    },
  };
}

function throwingStorage(): StorageLike {
  const fail = (): never => {
    throw new Error("storage blocked");
  };
  return { getItem: fail, setItem: fail, removeItem: fail };
}

describe("parseTheme", () => {
  it("accepts only exact lowercase light and dark, defaulting everything else to system", () => {
    expect(parseTheme("light")).toBe("light");
    expect(parseTheme("dark")).toBe("dark");
    expect(parseTheme("system")).toBe("system");
    for (const bad of [null, undefined, "", " ", "LIGHT", "Dark", "auto", "high-contrast", 1, {}, []]) {
      expect(parseTheme(bad), JSON.stringify(bad)).toBe("system");
    }
  });
});

describe("parseUnits", () => {
  it("accepts only exact lowercase imperial, defaulting everything else to metric", () => {
    expect(parseUnits("imperial")).toBe("imperial");
    expect(parseUnits("metric")).toBe("metric");
    for (const bad of [null, undefined, "", " ", "IMPERIAL", "Imperial", "us", "si", 0, {}, []]) {
      expect(parseUnits(bad), JSON.stringify(bad)).toBe("metric");
    }
  });
});

describe("storage preference helpers", () => {
  it("reads saved choices and falls back to static defaults when absent, malformed, or blocked", () => {
    expect(readTheme(memoryStorage())).toBe("system");
    expect(readTheme(memoryStorage({ [THEME_KEY]: "dark" }))).toBe("dark");
    expect(readTheme(memoryStorage({ [THEME_KEY]: "invalid" }))).toBe("system");
    expect(readTheme(throwingStorage())).toBe("system");
    expect(readTheme(null)).toBe("system");

    expect(readUnits(memoryStorage())).toBe("metric");
    expect(readUnits(memoryStorage({ [UNITS_KEY]: "imperial" }))).toBe("imperial");
    expect(readUnits(memoryStorage({ [UNITS_KEY]: "ounces" }))).toBe("metric");
    expect(readUnits(throwingStorage())).toBe("metric");
    expect(readUnits(null)).toBe("metric");
  });

  it("writes non-default choices and removes the key when returning to the static default", () => {
    const store = memoryStorage();
    expect(saveTheme(store, "dark")).toBe(true);
    expect(store.data.get(THEME_KEY)).toBe("dark");
    expect(saveTheme(store, "light")).toBe(true);
    expect(store.data.get(THEME_KEY)).toBe("light");
    expect(saveTheme(store, "system")).toBe(true);
    expect(store.data.has(THEME_KEY)).toBe(false);

    expect(saveUnits(store, "imperial")).toBe(true);
    expect(store.data.get(UNITS_KEY)).toBe("imperial");
    expect(saveUnits(store, "metric")).toBe(true);
    expect(store.data.has(UNITS_KEY)).toBe(false);
  });

  it("returns false without throwing when storage writes are blocked", () => {
    expect(saveTheme(throwingStorage(), "dark")).toBe(false);
    expect(saveTheme(throwingStorage(), "system")).toBe(false);
    expect(saveUnits(throwingStorage(), "imperial")).toBe(false);
    expect(saveUnits(throwingStorage(), "metric")).toBe(false);
    expect(saveTheme(null, "light")).toBe(false);
    expect(saveUnits(null, "imperial")).toBe(false);
  });
});
