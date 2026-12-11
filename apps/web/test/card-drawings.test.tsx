import type { PublicModel } from "@cj/schema";
import { render } from "@solidjs/web";
import { expect, it } from "vitest";
import { Card } from "../src/Card.tsx";
import type { DrawingSet } from "../src/drawings.ts";
import { CATALOGUE } from "./fixtures.ts";

const base = CATALOGUE.models[0] as PublicModel;
const model: PublicModel = {
  ...base,
  builds: base.builds.map((build) => ({ ...build, dimensionsMm: { height: 500, width: 300, depth: 200 } })),
};
const drawing = {
  front: { src: "/drawings/synthetic/sketch/front.svg", width: 70, height: 100, scale: 1.1 },
  side: { src: "/drawings/synthetic/sketch/side.svg", width: 50, height: 100 },
  back: { src: "/drawings/synthetic/sketch/back.svg", width: 75, height: 100, scale: 1.05 },
  iso: { src: "/drawings/synthetic/sketch/iso.svg", width: 90, height: 100 },
} satisfies DrawingSet;

it.each([undefined, "slim", "without-glance", "compact"] as const)(
  "renders every available view, ordered and reserved, in %s listing cards",
  (treatment) => {
    const root = document.createElement("div");
    const dispose = render(
      () => <Card model={model} drawing={drawing} pxPerMm={0.4} {...(treatment ? { treatment } : {})} />,
      root,
    );
    const images = [...root.querySelectorAll<HTMLImageElement>(".draw img")];
    expect(images.map((img) => img.getAttribute("src"))).toEqual([
      "/drawings/synthetic/sketch/front.svg",
      "/drawings/synthetic/sketch/side.svg",
      "/drawings/synthetic/sketch/back.svg",
      "/drawings/synthetic/sketch/iso.svg",
    ]);
    expect(images.map((img) => img.height)).toEqual([220, 200, 210, 200]);
    for (const image of images) expect(image.width).toBeGreaterThan(0);
    for (const image of images.slice(2)) expect(image.loading).toBe("lazy");
    expect([...root.querySelectorAll(".vlab")].map((el) => el.textContent)).toEqual(["Front", "Side", "Back", "¾"]);
    expect(root.querySelector(".vsw")).toBeNull();
    expect(root.querySelector(".draw")?.textContent?.toLowerCase()).toContain("not to scale");
    dispose();
  },
);

it("renders a lone back view without requiring a three-quarter partner", () => {
  const root = document.createElement("div");
  const { iso: _iso, ...three } = drawing;
  const dispose = render(() => <Card model={model} drawing={three} pxPerMm={0.4} treatment="compact" />, root);
  expect(root.querySelectorAll(".draw img")).toHaveLength(3);
  expect([...root.querySelectorAll(".vlab")].map((el) => el.textContent)).toEqual(["Front", "Side", "Back"]);
  dispose();
});

it("orders known views first and places a fifth view after them regardless of input order", () => {
  const root = document.createElement("div");
  const five = {
    "with-frame": { ...drawing.front, src: "/drawings/synthetic/sketch/with-frame.svg" },
    iso: drawing.iso,
    back: drawing.back,
    side: drawing.side,
    front: drawing.front,
  };
  const dispose = render(() => <Card model={model} drawing={five} pxPerMm={0.4} treatment="compact" />, root);
  expect([...root.querySelectorAll(".vlab")].map((el) => el.textContent)).toEqual([
    "Front",
    "Side",
    "Back",
    "¾",
    "with frame",
  ]);
  dispose();
});
