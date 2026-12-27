import type { PublicModel } from "@cj/schema";
import { render } from "@solidjs/web";
import { afterEach, describe, expect, it } from "vitest";
import { BackpacksPage } from "../src/BackpacksPage.tsx";
import type { Drawing, DrawingSet } from "../src/drawings.ts";
import { FABRIC_PAGES } from "../src/routes.ts";
import { CATALOGUE } from "./fixtures.ts";

const base = CATALOGUE.models[0] as PublicModel;
const model = (slug: string, height: number, width: number): PublicModel => ({
  ...base,
  slug,
  builds: base.builds.map((build, i) => ({
    ...build,
    slug: `${slug}-${i}`,
    dimensionsMm: { height, width, depth: 150 },
  })),
});
const view = (width: number): Drawing => ({ src: "/drawings/x/sketch/x-sketch-front.svg", width, height: 100 });
const [tall, wide] = [model("tall", 500, 300), model("wide", 250, 550)];
// The wide bag's body is 1.6 times as wide as tall, and its ¾ 2.5 times as tall as wide.
const wideSet: DrawingSet = { limit: 600, front: { ...view(160), aspect: 1.6 }, iso: view(40) };
const sets: Record<string, DrawingSet> = {
  tall: { limit: 600, front: view(70), side: view(50), back: view(70), iso: view(90) },
  wide: wideSet,
};

const roots: (() => void)[] = [];
afterEach(() => {
  for (const dispose of roots.splice(0)) dispose();
});

describe.each([
  { list: "/backpacks", extra: {} },
  { list: "a fabric page", extra: { fabric: FABRIC_PAGES[0], references: CATALOGUE.references } },
])("a list's drawings on $list", ({ extra }) => {
  const page = (drawings = sets) => {
    const root = document.createElement("div");
    roots.push(render(() => <BackpacksPage {...extra} models={[tall, wide]} drawings={drawings} />, root));
    return root;
  };
  const sizes = (root: HTMLElement, slug: string) => {
    const card = root.querySelector(`[data-model="${slug}"]`);
    const px = (selector: string, of = "height") => Number(card?.querySelector(selector)?.getAttribute(of));
    return {
      front: px(".view-front img"),
      iso: px(".view-iso img"),
      height: px(".view-front .dh > span > svg"),
      width: px(".view-front .dw svg", "width"),
      strip: card?.querySelector(".view-iso .drawing-space.on-strip")?.getAttribute("height"),
    };
  };

  it("draws a tall bag, its lines and its ¾ at the class's scale", () => {
    // 192 px for 600 mm. The ¾'s longest side is the front's.
    expect(sizes(page(), "tall")).toEqual({ front: 160, iso: 160, height: 160, width: 96, strip: undefined });
  });

  it("draws a wide bag's width at that scale, and its ¾ no taller on a phone's row than 1.75 times the front", () => {
    // 550 mm is 176 px, and the body 1.6 times shorter. The height line keeps the published 250 mm.
    expect(sizes(page(), "wide")).toEqual({ front: 110, iso: 176, height: 80, width: 176, strip: undefined });
    const low = page({ ...sets, wide: { ...wideSet, front: { ...view(220), aspect: 2.2 } } });
    expect(sizes(low, "wide")).toMatchObject({ front: 80, iso: 176, strip: "140" });
  });

  it("says that the drawings share a scale only where they do", () => {
    expect(page().textContent).toContain("share one scale");
    expect(page({ ...sets, wide: { ...wideSet, limit: 800 } }).textContent).not.toContain("share one scale");
  });
});
