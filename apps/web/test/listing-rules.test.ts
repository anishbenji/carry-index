import { describe, expect, it } from "vitest";
import { compare, format, parse, passes, plan, SORT, VOLUME_BANDS, volumeLabel } from "../src/scripts/listing-rules.ts";

const NONE = { g: [], v: [], o: "" };
const volume = (value: string) => parse(`?volume=${value}`)?.v;
const bandsOf = (vol: string) => VOLUME_BANDS.filter((band) => passes({ ...NONE, v: volume(band) ?? [] }, "", vol));

describe("parse and format", () => {
  it("read a bare, malformed or unknown query as no state", () => {
    for (const search of ["", "?", "?utm=x", "?fabric=", "?fabric=<b>", "?sort=constructor", "?volume=x-y"]) {
      expect(parse(search), search).toBeUndefined();
    }
    expect(parse(`?style=daypack&x=${"a".repeat(1000)}`)).toBeUndefined();
  });

  it("drop a malformed volume and keep the other keys", () => {
    for (const bad of ["20", "24-20", "-5", "x-y", "1000-", "20-24-30", "2.5-9"]) {
      expect(parse(`?volume=${bad}&style=daypack`), bad).toEqual({ g: [["sdaypack"]], v: [], o: "" });
      expect(volume(`${bad},20-24`), bad).toEqual([[20, 25]]);
    }
    expect(parse("?style=daypack,%3Cb%3E,travel-pack")?.g).toEqual([["sdaypack", "stravel-pack"]]);
  });

  it("round trip every key, every band, a range that is no band, and a sort alone", () => {
    const queries = [
      "?maker=able-carry,mission-workshop,ula-equipment&build=structured,packable&volume=20-34&sort=fabric-asc",
      ...VOLUME_BANDS.map((band) => `?volume=${band}`),
      ...Object.keys(SORT).map((key) => `?sort=${key}`),
      "?fabric=uhmwpe,x-pac&style=daypack&carry=backpack_straps,hand&volume=0-0,16-23,20-24,50-&sort=weight-desc",
    ];
    for (const query of queries) {
      const state = parse(query);
      if (!state) throw new Error(query);
      expect(format(state)).toBe(query);
      expect(parse(format(state))).toEqual(state);
    }
    expect(format(NONE)).toBe("");
  });

  it("read an encoded comma as a comma", () => {
    expect(parse("?volume=20-24%2C25-29")?.v).toEqual([
      [20, 25],
      [25, 30],
    ]);
  });
});

describe("passes", () => {
  it("puts every fixed volume in exactly one band, decimals unrounded", () => {
    const expected: Record<string, string> = {
      "9.9": "0-9",
      "10": "10-19",
      "19": "10-19",
      "20": "20-24",
      "24": "20-24",
      "24.5": "20-24",
      "25": "25-29",
      "35": "35-45",
      "45.9": "35-45",
      "46": "46-",
      "49": "46-",
      "50": "46-",
      "999": "46-",
    };
    for (const [vol, band] of Object.entries(expected)) expect(bandsOf(vol), vol).toEqual([band]);
  });

  it("matches any part of an expanding range and any one of several sizes", () => {
    expect(bandsOf("33-42")).toEqual(["30-34", "35-45"]);
    expect(bandsOf("31,46.5,62")).toEqual(["30-34", "46-"]);
  });

  it("matches any value of a key and needs every key, whole tokens only", () => {
    const state = parse("?fabric=uhmwpe,x-pac&carry=hand");
    if (!state) throw new Error("no state");
    expect(passes(state, "chand fx-pac", "")).toBe(true);
    expect(passes(state, "fx-pac", "")).toBe(false);
    expect(passes(state, "chand fnylon", "")).toBe(false);
    expect(passes(state, "chandle fuhmwpe", "")).toBe(false);
  });
});

describe("plan", () => {
  it("hides an entry with no passing version, and a failing version beside a passing one", () => {
    expect(plan([{ m: [true, false] }, { m: [false, false] }, { m: [true] }], NONE)).toEqual({
      order: [0, 1, 2],
      hide: [false, true, false],
      vhide: [[false, true], [false, false], [false]],
      shown: 2,
    });
  });

  it("sorts stably, blanks last either way", () => {
    const entries = [{ o: "900" }, {}, { o: "1000" }, { o: "900" }].map((entry) => ({ m: [true], ...entry }));
    expect(plan(entries, { ...NONE, o: "weight-asc" }).order).toEqual([0, 3, 2, 1]);
    expect(plan(entries, { ...NONE, o: "weight-desc" }).order).toEqual([2, 0, 3, 1]);
    expect(compare("ULA", "aer")).toBeGreaterThan(0);
  });

  it("puts the lightest first among entries with one sort value, either way, then keeps the page's order", () => {
    const entries = [
      ["200", "1000"],
      ["200", "900"],
      ["100", "950"],
      ["200", "900"],
    ].map(([o, w]) => ({ m: [true], o, w }));
    expect(plan(entries, { ...NONE, o: "price-asc" }).order).toEqual([2, 1, 3, 0]);
    expect(plan(entries, { ...NONE, o: "weight-desc" }).order).toEqual([1, 3, 0, 2]);
    expect(plan(entries, NONE).order).toEqual([0, 1, 2, 3]);
  });
});

it("labels bands and other ranges", () => {
  expect(["0-9", "20-24", "46-", "50-", "16-16"].map(volumeLabel)).toEqual([
    "Under 10 L",
    "20–24 L",
    "Above 45 L",
    "50 L and over",
    "16 L",
  ]);
});

it("puts a live Type first, giving the exact fragment precedence", () => {
  const types = ["sling", "crossbody"];
  const query = "?style=sacoche&type=sling&sort=weight-desc";
  for (const [fragment, type] of [
    ["#type=crossbody", "crossbody"],
    ["#type=crossbody-more", "sling"],
    ["#map", "sling"],
  ] as const) {
    const state = parse(query, types, fragment);
    expect(state && format(state)).toBe(`?type=${type}&style=sacoche&sort=weight-desc`);
    expect(state && passes(state, `t${type} ssacoche`, "3")).toBe(true);
  }
  expect(parse("?type=crossbody", ["sling"])).toBeUndefined();
  expect(parse("?type=sling")).toBeUndefined();
});
