import type { PublicBuild, PublicModel } from "@cj/schema";
import { render } from "@solidjs/web";
import { afterEach, describe, expect, it } from "vitest";
import { trimBackpackCards } from "../build/backpack-size.ts";
import { BackpacksPage } from "../src/BackpacksPage.tsx";
import { initDirectory } from "../src/scripts/directory-dom.ts";
import { CATALOGUE } from "./fixtures.ts";

const base = CATALOGUE.models[0] as PublicModel;
const build = base.builds[0] as PublicBuild;
const models = [
  {
    ...base,
    slug: "mixed",
    builds: [
      { ...build, slug: "light", shortName: "Light", capacityLitres: 14, weightGrams: 400, fabric: "uhmwpe" },
      { ...build, slug: "roomy", shortName: "Roomy", capacityLitres: 24.5, weightGrams: 700, fabric: "nylon" },
    ],
  },
  { ...base, slug: "other", builds: [{ ...build, slug: "other-version", capacityLitres: 24, weightGrams: 600 }] },
] satisfies PublicModel[];

const front = { src: "/drawings/fixture/sketch/fixture-front.svg", width: 70, height: 100 };
const side = { ...front, src: "/drawings/fixture/sketch/fixture-side.svg", width: 50 };

afterEach(() => {
  document.body.replaceChildren();
  history.replaceState(null, "", "/");
});

describe("backpack listing", () => {
  it.each(["slim", "compact"] as const)(
    "matches a shared filter against the same version in %s cards and table",
    (treatment) => {
      history.replaceState(null, "", "/backpacks?fabric=nylon&volume=20-24&sort=weight-desc#bag-other");
      const dispose = render(
        () => <BackpacksPage models={models} drawings={{ mixed: { front, side } }} treatment={treatment} />,
        document.body,
      );
      initDirectory(document);
      expect([...document.querySelectorAll(".card")].map(({ id }) => id)).toEqual(["bag-mixed", "bag-other"]);
      expect(document.querySelectorAll("#bag-mixed .dviews img[loading=lazy]")).toHaveLength(2);
      expect(document.querySelectorAll("tbody tr:not([hidden])")).toHaveLength(3);
      document.querySelector<HTMLButtonElement>("[data-facets-apply]")?.click();
      expect(document.querySelector("[data-count]")?.textContent).toContain("1 of 2 backpacks");
      expect([...document.querySelectorAll(".card:not([hidden])")].map(({ id }) => id)).toEqual(["bag-mixed"]);
      expect(
        [...document.querySelectorAll("tbody tr:not([hidden])")].map((el) => el.getAttribute("data-version")),
      ).toEqual(["roomy"]);
      expect(document.querySelector("#bag-mixed [data-version=light]")?.hasAttribute("hidden")).toBe(true);
      expect(document.querySelector("#bag-mixed [data-version=roomy]")?.hasAttribute("hidden")).toBe(false);
      expect(
        [...document.querySelectorAll<HTMLAnchorElement>(".dir-count a:not([hidden])")].map((a) => a.pathname),
      ).toContain("/bags/other");
      expect(document.activeElement?.hasAttribute("data-facets-open")).toBe(true);
      if (treatment === "slim")
        expect(document.querySelector("#bag-mixed input:checked")?.getAttribute("value")).toBe("2");
      dispose();
    },
  );

  it.each([20, 21])("keeps the card anchors at %i models and limits the hero jumps", (count) => {
    const many = Array.from({ length: count }, (_, i) => ({ ...(models[1] as PublicModel), slug: `pack-${i}` }));
    const dispose = render(() => <BackpacksPage models={many} drawings={{}} treatment="compact" />, document.body);
    expect(document.querySelectorAll(".jump a")).toHaveLength(2 + (count === 20 ? count : 0));
    expect(document.querySelectorAll(".cards [id^=bag-]")).toHaveLength(count);
    dispose();
  });
});

describe("backpack treatment trigger", () => {
  it("uses the tighter encoding at the byte and forecast boundaries", () => {
    expect(trimBackpackCards([29_999, 29_999], [2_000, 2_000])).toBe(false);
    expect(trimBackpackCards([29_999, 30_000], [2_000, 2_000])).toBe(true);
    expect(trimBackpackCards([29_999, 29_999], [2_000, 2_001])).toBe(true);
    expect(trimBackpackCards([29_999, 29_999], [2_000, 0])).toBe(true);
  });
});
