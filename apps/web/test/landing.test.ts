import { readdirSync, readFileSync } from "node:fs";
import type { PublicModel } from "@cj/schema";
import { describe, expect, it } from "vitest";
import { landingLineup } from "../src/landing.ts";
import { CATALOGUE } from "./fixtures.ts";
import { PHOTO } from "./photo-fixture.ts";

const sample = CATALOGUE.models[0];

function backpack(slug: string, brand: string, weightGrams: number, capacityLitres: number): PublicModel {
  if (!sample) throw new Error("missing fixture model");
  const [build] = sample.builds;
  if (!build) throw new Error("missing fixture build");
  return {
    ...sample,
    slug,
    brand,
    category: "backpack",
    builds: [{ ...build, slug: `${slug}-version`, weightGrams, capacityLitres }],
  };
}

const slugs = (lineup: ReturnType<typeof landingLineup>) =>
  lineup.groups.map(({ shown }) => shown.map(({ model }) => model.slug));

describe("home line-up", () => {
  it("ranks each maker once by its lightest version, gives the larger bag a tie and groups at 25 and 30 L", () => {
    const small = backpack("small", "Maker A", 400, 24);
    const middle = backpack("middle", "Maker A", 900, 25);
    const large = backpack("large", "Maker A", 700, 30);
    const tied = backpack("tied", "Maker B", 700, 31);
    const lighter = backpack("lighter", "Maker C", 650, 36);
    const sameMaker = backpack("same-maker", "Maker C", 660, 35);
    const fourth = backpack("fourth", "Maker D", 900, 40);
    const nonBackpack = { ...backpack("sling", "Maker E", 100, 10), category: "sling" } as const;
    const heavy = backpack("heavy", "Maker B", 650, 22);
    const other = backpack("other", "Maker B", 350, 24);
    const multi = { ...heavy, builds: [...heavy.builds, ...other.builds] };
    const result = landingLineup(
      [small, middle, large, tied, lighter, sameMaker, fourth, nonBackpack, multi],
      () => true,
    );

    expect(result.heading).toBe("The lightest backpacks by size, one per maker");
    expect(slugs(result)).toEqual([["heavy", "small"], ["middle"], ["lighter", "tied", "large"]]);
    expect(result.groups[0]?.shown[0]?.build.weightGrams).toBe(350);
  });

  it("keeps a previous pick when a lighter bag lacks an approved drawing", () => {
    const previous = backpack("previous", "Maker A", 550, 20);
    const next = backpack("replacement", "Maker A", 500, 20);
    const models = [previous, next];
    const pending = landingLineup(models, ({ model }) => model.slug !== next.slug);
    expect(pending.heading).toBe("Light backpacks by size, one per maker");
    expect(slugs(pending)).toEqual([["previous"]]);

    const approved = landingLineup(models, () => true);
    expect(approved.heading).toBe("The lightest backpacks by size, one per maker");
    expect(slugs(approved)).toEqual([["replacement"]]);
  });

  it("shows the version with photos, and drops the lightest claim when the bag has a lighter one", () => {
    const [light, pictured] = [backpack("light", "Maker A", 600, 20), backpack("pictured", "Maker A", 800, 20)];
    const versions = [{ slug: "pictured-version", name: "Pictured" }];
    const bag = { ...light, builds: [...light.builds, ...pictured.builds], photos: [{ ...PHOTO, versions }] };
    const result = landingLineup([bag, backpack("other", "Maker B", 750, 20)], () => true);
    expect(result.groups[0]?.shown.map(({ build }) => build.weightGrams)).toEqual([750, 800]);
    expect(result.heading).toBe("Light backpacks by size, one per maker");
  });

  it("separates every drawing's viewBox numbers, or Firefox ignores the size", () => {
    const folder = `${import.meta.dirname}/../src/landing-drawings`;
    const boxes = readdirSync(folder).map((file) => [
      file,
      /viewBox="([^"]*)"/.exec(readFileSync(`${folder}/${file}`, "utf8"))?.[1],
    ]);
    expect(boxes).not.toEqual([]);
    expect(boxes.filter(([, box]) => !/^-?[\d.]+( -?[\d.]+){3}$/.test(box ?? ""))).toEqual([]);
  });
});
