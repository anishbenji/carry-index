import { afterEach, describe, expect, it, vi } from "vitest";
import type { StorageLike } from "../src/scripts/prefs.ts";
import {
  browserTimeZone,
  defaultUnits,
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

describe("the default units (units rule 7)", () => {
  it("is imperial in a United States time zone and metric anywhere else", () => {
    for (const zone of [
      "America/New_York",
      "America/Chicago",
      "America/Denver",
      "America/Phoenix",
      "America/Los_Angeles",
      "America/Anchorage",
      "America/Adak",
      "Pacific/Honolulu",
      "America/Detroit",
      "America/Boise",
      "America/Indiana/Indianapolis",
      "America/Indianapolis",
      "America/Kentucky/Louisville",
      "America/North_Dakota/Center",
      "US/Eastern",
    ]) {
      expect(defaultUnits(zone), zone).toBe("imperial");
    }
    for (const zone of [
      "Europe/London",
      "America/Toronto",
      "America/Vancouver",
      "America/Mexico_City",
      "America/Sao_Paulo",
      "America/New_York_City",
      "Asia/Kolkata",
      "UTC",
      "",
      undefined,
    ]) {
      expect(defaultUnits(zone), String(zone)).toBe("metric");
    }
  });

  it("takes the United States zones and no other zone the browser knows", () => {
    // The `US` rows of zone.tab.
    const cities =
      "New_York Detroit Kentucky/Louisville Kentucky/Monticello Indiana/Indianapolis Indiana/Vincennes Indiana/Winamac Indiana/Marengo Indiana/Petersburg Indiana/Vevay Chicago Indiana/Tell_City Indiana/Knox Menominee North_Dakota/Center North_Dakota/New_Salem North_Dakota/Beulah Denver Boise Phoenix Los_Angeles Anchorage Juneau Sitka Metlakatla Yakutat Nome Adak";
    const us = new Set([
      ...[...cities.split(" "), "Indianapolis", "Louisville"].map((city) => `America/${city}`),
      "Pacific/Honolulu",
    ]);
    for (const zone of us) expect(defaultUnits(zone), zone).toBe("imperial");
    const known = Intl.supportedValuesOf("timeZone");
    expect(known.length).toBeGreaterThan(400);
    for (const zone of known) expect(defaultUnits(zone), zone).toBe(us.has(zone) ? "imperial" : "metric");
  });

  it("reads a saved choice first, then the time zone's default", () => {
    expect(readUnits(memoryStorage(), "America/Chicago")).toBe("imperial");
    expect(readUnits(memoryStorage({ [UNITS_KEY]: "metric" }), "America/Chicago")).toBe("metric");
    expect(readUnits(memoryStorage({ [UNITS_KEY]: "imperial" }), "Europe/London")).toBe("imperial");
    expect(readUnits(memoryStorage({ [UNITS_KEY]: "ounces" }), "America/Chicago")).toBe("imperial");
    expect(readUnits(throwingStorage(), "America/Chicago")).toBe("imperial");
    expect(readUnits(null, "Europe/London")).toBe("metric");
  });
});

describe("the browser's time zone", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("reads Temporal's zone where the browser has it, building no date formatter", () => {
    vi.stubGlobal("Temporal", { Now: { timeZoneId: () => "America/Chicago" } });
    const formatter = vi.spyOn(Intl, "DateTimeFormat");
    expect(browserTimeZone()).toBe("America/Chicago");
    expect(formatter).not.toHaveBeenCalled();
  });

  it("falls back to Intl without Temporal, or with one that throws, and gives undefined when neither works", () => {
    const intlZone = new Intl.DateTimeFormat().resolvedOptions().timeZone;
    vi.stubGlobal("Temporal", undefined);
    expect(browserTimeZone()).toBe(intlZone);
    vi.stubGlobal("Temporal", {
      Now: {
        timeZoneId: () => {
          throw new Error("no zone");
        },
      },
    });
    expect(browserTimeZone()).toBe(intlZone);
    vi.spyOn(Intl, "DateTimeFormat").mockImplementation(() => {
      throw new Error("no Intl");
    });
    expect(browserTimeZone()).toBeUndefined();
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

  it("writes non-default theme choices and every units choice, and removes the theme key for system", () => {
    const store = memoryStorage();
    expect(saveTheme(store, "dark")).toBe(true);
    expect(store.data.get(THEME_KEY)).toBe("dark");
    expect(saveTheme(store, "light")).toBe(true);
    expect(store.data.get(THEME_KEY)).toBe("light");
    expect(saveTheme(store, "system")).toBe(true);
    expect(store.data.has(THEME_KEY)).toBe(false);

    expect(saveUnits(store, "imperial")).toBe(true);
    expect(store.data.get(UNITS_KEY)).toBe("imperial");
    // Units rule 7: the reader's own choice is saved and wins, metric included, so a reader in a United States
    // time zone who picks metric keeps it.
    expect(saveUnits(store, "metric")).toBe(true);
    expect(store.data.get(UNITS_KEY)).toBe("metric");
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
