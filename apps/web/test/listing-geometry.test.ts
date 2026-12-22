import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { ListingGeometry } from "../src/listing-geometry.ts";
import { geometryCodeCss, geometryCodes } from "../src/listing-geometry.ts";
import { readGeometry } from "./geometry-css.ts";

const plain: ListingGeometry = { ht: 179, foot: 1.2, lead: 0, fs: 0, bs: 0, hang: 0, fh: 0, frontHangs: false };

describe("a listing card's data-geo", () => {
  const bags: ListingGeometry[] = [
    plain,
    { ...plain, ht: 192, foot: 10.1, fs: -8.95, bs: -0.7, backFoot: 9.3 },
    { ...plain, ht: 183, lead: 0.6, fs: 2.13, bs: 10.21, hang: 21, fh: 8 },
    { ...plain, ht: 189, foot: 4.9, lead: 0.2, fs: -0.77, bs: -0.15, isoHeight: 179 },
    { ...plain, ht: 371, foot: 0, bs: 26.78, hang: 47, frontHangs: true },
  ];
  const css = geometryCodeCss(bags);

  it("gives every figure back exactly, a shift of a hundredth of a percent included", () => {
    for (const bag of [...bags, { ...plain, fs: 0.01, bs: -0.03 }]) {
      const found = readGeometry(geometryCodeCss([...bags, bag]), geometryCodes(bag).card);
      for (const name of ["ht", "foot", "fs", "bs", "hang", "fh"] as const)
        expect(found[`--${name}`] ?? 0, `${name} of ${JSON.stringify(bag)}`).toBeCloseTo(bag[name] ?? 0, 8);
      expect(found["--lead"]).toBe(bag.lead ? `${String(bag.lead).slice(1)}rem` : undefined);
    }
  });

  it("names no letter's property as a stylesheet names its own", () => {
    const src = `${import.meta.dirname}/../src/`;
    const sheets = readdirSync(src, { recursive: true, encoding: "utf8" }).filter((file) => file.endsWith(".css"));
    const own = new Set(sheets.flatMap((file) => readFileSync(src + file, "utf8").match(/--[\w-]+/g) ?? []));
    expect(own).toContain("--r");
    const letters = [...css.matchAll(/\[data-geo\*=\w\]\{(--\w+):1\}/g)].map(([, name = ""]) => name);
    expect(letters.length).toBeGreaterThan(30);
    expect(letters.filter((name) => own.has(name))).toEqual([]);
  });

  it("gives a view its own figure, not one added to its card's", () => {
    const [, back, , fitted, sideless] = bags.map(geometryCodes);
    expect(readGeometry(css, back?.card ?? "", { name: "back", geo: back?.back ?? "" })).toMatchObject({
      "--foot": 9.3,
      "--bs": -0.7,
    });
    expect(readGeometry(css, fitted?.card ?? "", { name: "iso", geo: fitted?.iso ?? "" })["--ht"]).toBe(179);
    expect(css).toContain(".view-iso[data-geo] .im>:is(img,.drawing-space){height:var(--ht)}");
    expect(sideless?.front).toBe("");
    expect(css).toContain(".view-front[data-geo] .im{margin-bottom:var(--drop)}");
  });

  it("stops growing: 100 bags or 1,000 take the same rules, and never more than one for each letter and mark", () => {
    const list = (count: number) =>
      Array.from(
        { length: count },
        (_, i): ListingGeometry => ({
          ...plain,
          ht: 122 + ((i * 37) % 90),
          foot: ((i * 53) % 110) / 10,
          lead: (i % 7) / 10,
          fs: (((i * 719) % 1900) - 950) / 100,
          bs: (((i * 1237) % 3400) - 700) / 100,
          hang: (i * 11) % 48,
          fh: (i * 5) % 40,
        }),
      );
    expect(geometryCodeCss(list(1000))).toBe(geometryCodeCss(list(100)));
    expect(geometryCodeCss(list(1000)).match(/\{/g)?.length).toBeLessThanOrEqual(52 + 8 + 5);
  });

  it("stops the build on a figure its letters can't hold", () => {
    const { frontHangs, ...figures } = plain;
    for (const [name, value] of Object.entries({
      ht: 512,
      foot: 25.6,
      fs: 20.48,
      bs: -40.96,
      hang: 64,
      fh: 64,
      lead: 0.7,
    }))
      expect(() => geometryCodes({ ...figures, frontHangs, [name]: value }), name).toThrow(
        `a listing drawing's ${name} of ${value}`,
      );
    expect(() => geometryCodes({ ...plain, hang: -1 })).toThrow("a listing drawing's hang of -1");
  });
});
