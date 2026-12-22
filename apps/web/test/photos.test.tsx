import type { PublicModel } from "@cj/schema";
import { render } from "@solidjs/web";
import { expect, it, vi } from "vitest";
import { BagCard, Card, cardHrefs } from "../src/Card.tsx";
import { photoClass, photoGroups, photoRules, photoSizes } from "../src/photos.ts";
import { initViewer } from "../src/scripts/viewer.ts";
import { modelSummary } from "../src/view.ts";
import { CATALOGUE } from "./fixtures.ts";
import { PHOTO } from "./photo-fixture.ts";

it("renders bag-only plain photo links with separate short labels, full captions and credit backlinks", () => {
  const model = { ...CATALOGUE.models[0], photos: [PHOTO] } as PublicModel;
  const bag = document.createElement("div");
  const listing = document.createElement("div");
  const dispose = render(() => <BagCard model={model} drawing={undefined} />, bag);
  const disposeListing = render(() => <Card model={model} drawing={undefined} pxPerMm={0.4} />, listing);
  const link = bag.querySelector<HTMLAnchorElement>(".media a[data-viewer]");
  expect(link?.getAttribute("href")).toBe(PHOTO.paths.webp_large);
  expect(link?.dataset.caption).toBe(PHOTO.viewer_caption);
  expect(link?.querySelector("img")?.alt).toBe(PHOTO.alt);
  expect(link?.querySelector("img")?.getAttribute("width")).toBe("640");
  expect(link?.querySelector("img")?.getAttribute("loading"), "photos wait for the text and sketches").toBe("lazy");
  expect(link?.querySelector("source")?.getAttribute("srcset")).toContain("1000w");
  expect(bag.querySelector(".photo-label")?.textContent).toBe(PHOTO.tile_label);
  expect(bag.querySelector("[data-photo-credit] a")?.getAttribute("href")).toBe(PHOTO.credit_url);
  expect(listing.querySelector("picture")).toBeNull();
  expect(cardHrefs(model)).toContain(PHOTO.credit_url);
  expect(bag.querySelector("[style]")).toBeNull();
  expect(photoRules([model])).toContain(".media li{--pw:calc(");
  expect(bag.querySelector(".photos li")?.className).toBe(photoClass(PHOTO.trim));
  dispose();
  disposeListing();
});

it("omits a caption matching the rendered alt text and shows it in the viewer with credit", () => {
  const photo = { ...PHOTO, alt: "Maker's pack", viewer_caption: "Maker’s pack" };
  const model = { ...CATALOGUE.models[0], photos: [photo] } as PublicModel;
  const doc = document.implementation.createHTMLDocument("gallery");
  const dispose = render(() => <BagCard model={model} drawing={undefined} />, doc.body);
  try {
    const link = doc.querySelector<HTMLAnchorElement>(".photos a[data-viewer]");
    expect(link?.hasAttribute("data-caption")).toBe(false);
    expect(link?.querySelector("img")?.alt).toBe("Maker’s pack");
    vi.spyOn(HTMLDialogElement.prototype, "showModal").mockImplementation(() => {});
    vi.spyOn(HTMLElement.prototype, "scrollIntoView").mockImplementation(() => {});
    initViewer(doc);
    link?.click();
    expect(doc.querySelector(".viewer figcaption")?.textContent).toBe(`Maker’s pack · ${PHOTO.credit_text}`);
  } finally {
    vi.restoreAllMocks();
    dispose();
  }
});

it("does not add an empty gallery or all-photos switch", () => {
  const root = document.createElement("div");
  const dispose = render(() => <BagCard model={CATALOGUE.models[0] as PublicModel} drawing={undefined} />, root);
  expect(root.querySelector(".media")).toBeNull();
  expect(root.querySelector(".morep")).toBeNull();
  dispose();
});

it("spaces multiple interiors and expands the photo strip for print", () => {
  const base = CATALOGUE.models[0] as PublicModel;
  const drawings = [
    { view: "open", file: "sample-sketch-open.svg", label: "Front pockets" },
    { view: "open", file: "sample-sketch-open-2.svg", label: "Card slots" },
  ] satisfies PublicModel["drawings"];
  expect(photoRules([{ ...base, drawings, photos: [] }])).toContain(
    ".unscaled-panel>figure+figure .vw{margin:1rem auto}.unscaled-panel>figure+figure{break-inside:avoid}",
  );
  for (const views of [drawings, []])
    expect(photoRules([{ ...base, drawings: views, photos: [PHOTO] }])).toContain(
      "@media print{.media li{break-inside:avoid}.media ul{grid-template-columns:repeat(3,1fr);background:none}.media-col{border:0}.morep{display:none}}",
    );
});

it("reserves trim widths and offsets through fixed digit classes and rejects out-of-range trims", () => {
  const base = CATALOGUE.models[0] as PublicModel;
  const css = photoRules([{ ...base, photos: [PHOTO, PHOTO, { ...PHOTO, trim: { left: 0, right: 0 } }] }]);
  expect(css).toContain(
    ".media li{--pw:calc(1 - (var(--ga,0)*10 + var(--gb,0))/100);--px:calc((var(--xa,0)*10 + var(--xb,0))*1%)}",
  );
  expect(css).toContain(".xa5{--xa:5}");
  expect(css).toContain(".xa10{--xa:10}");
  expect(css).toContain(".xb9{--xb:9}");
  expect(photoClass({ left: 0, right: 0 })).toBe("xa5");
  expect(photoClass({ left: 100, right: 0 })).toBe("ga1 xa10");
  expect(photoClass({ left: 0, right: 100 })).toBe("ga1");
  for (const bad of [
    { left: 1000, right: 0 },
    { left: 500, right: 500 },
    { left: -10, right: 0 },
    { left: Number.NaN, right: 0 },
  ]) {
    expect(() => photoClass(bad), JSON.stringify(bad)).toThrow(/outside the digit classes/);
  }
  expect(photoSizes()).toContain("min(78vw - 2.15rem, 22rem)");
});

it("keeps the EDX photo's validated credit backlink on its page and labels only the version", () => {
  const base = CATALOGUE.models[0] as PublicModel;
  const model = {
    ...base,
    slug: "matador-edx",
    name: "EDX",
    photos: [
      {
        ...PHOTO,
        tile_label: "First EDX",
        credit_text: "Carryology",
        credit_url: "https://example.org/carryology/edx",
      },
    ],
  };
  const root = document.createElement("div");
  const dispose = render(() => <BagCard model={model} drawing={undefined} />, root);
  expect(root.querySelector(".gallery-credit a")?.getAttribute("href")).toBe("https://example.org/carryology/edx");
  expect(root.querySelector(".photo-label")?.textContent).toBe("First EDX");
  expect(root.querySelector("[data-photo-credit]")?.hasAttribute("hidden")).toBe(true);
  dispose();
});

it("adds no caption to a single-version photo without one", () => {
  const root = document.createElement("div");
  const model = { ...CATALOGUE.models[1], photos: [{ ...PHOTO, tile_label: "" }] } as PublicModel;
  const dispose = render(() => <BagCard model={model} drawing={undefined} />, root);
  expect(root.querySelector(".photos li img")).not.toBeNull();
  expect(root.querySelector(".photo-caption")).toBeNull();
  expect(root.querySelector(".photos")?.getAttribute("role")).toBe("list");
  dispose();
});

it("uses house-style quotes in photo descriptions, short labels and credits", () => {
  const root = document.createElement("div");
  const photo = {
    ...PHOTO,
    alt: "Maker's pack",
    tile_label: "Maker's pack · 36L shown",
    viewer_caption: "Maker's pack · 36L shown",
    credit_text: "Maker's photographs",
  };
  const model = { ...CATALOGUE.models[0], photos: [photo] } as PublicModel;
  const dispose = render(() => <BagCard model={model} drawing={undefined} />, root);
  expect(root.querySelector(".photo-label")?.textContent).toBe("Maker’s pack · 36L shown");
  expect(root.querySelector("picture img")?.getAttribute("alt")).toBe("Maker’s pack");
  expect(root.querySelector(".media a[data-viewer]")?.getAttribute("data-caption")).toBe("Maker’s pack · 36L shown");
  expect(root.querySelector(".gallery-credit")?.textContent).toContain("Maker’s photographs");
  dispose();
});

it("caps independent trim palettes and only reveals more of either photo edge", () => {
  const photos = Array.from({ length: 432 }, (_, i) => ({
    ...PHOTO,
    trim: { left: i, right: (i * 97) % Math.min(451, 700 - i) },
  }));
  const models = Array.from({ length: 18 }, (_, i) => ({
    ...CATALOGUE.models[0],
    slug: `synthetic-pack-${i + 1}`,
    photos: photos.slice(i * 24, (i + 1) * 24),
  })) as PublicModel[];
  expect(new Set(photos.map((p) => `${p.trim.left}-${p.trim.right}`)).size).toBe(432);
  const css = photoRules(models);
  expect(css.match(/--x[ab]:/g)).toHaveLength(19);
  for (const model of models) {
    const root = document.createElement("div");
    const dispose = render(() => <BagCard model={model} drawing={undefined} />, root);
    const tiles = root.querySelectorAll(".photos li");
    model.photos?.forEach((photo, i) => {
      const classes = tiles[i]?.className ?? "";
      const digit = (prefix: string) => Number(new RegExp(`\\b${prefix}(\\d+)\\b`).exec(classes)?.[1] ?? 0);
      const width = 100 - (digit("ga") * 10 + digit("gb"));
      const position = digit("xa") * 10 + digit("xb");
      expect(width).toBeGreaterThanOrEqual(31);
      expect(width).toBeLessThanOrEqual(100);
      expect(position).toBeGreaterThanOrEqual(0);
      expect(position).toBeLessThanOrEqual(100);
      expect(((100 - width) * position) / 10_000).toBeLessThanOrEqual(photo.trim.left / 1000 + 1e-12);
      expect(((100 - width) * (100 - position)) / 10_000).toBeLessThanOrEqual(photo.trim.right / 1000 + 1e-12);
    });
    dispose();
  }
});

it("marks shared photos, first-four positions, credits and an empty version for native pane filtering", () => {
  const base = CATALOGUE.models[0] as PublicModel;
  const [first, second] = modelSummary(base).versions;
  if (!first || !second) throw new Error("Missing synthetic versions");
  const model = {
    ...base,
    builds: [...base.builds, { ...second, slug: "example-pack-empty", shortName: "Empty", weightGrams: 1500 }],
    photos: Array.from({ length: 8 }, (_, i) => ({
      ...PHOTO,
      versions: (i === 2 ? [first, second] : [[1, 5].includes(i) ? second : first]).map((b) => ({
        slug: b.slug,
        name: b.shortName ?? b.name,
      })),
      credit_text: `Synthetic source ${i + 1}`,
      credit_url: `https://example.org/review/${i + 1}`,
    })),
  } as PublicModel;
  const root = document.createElement("div");
  const dispose = render(() => <BagCard model={model} drawing={undefined} />, root);
  expect([...root.querySelectorAll(".photos li")].map((el) => el.getAttribute("data-bp"))).toEqual([
    "1",
    "2",
    "1 2",
    "1",
    "1",
    "2",
    "1",
    "1",
  ]);
  expect([...root.querySelectorAll(".photos li")].map((el) => el.getAttribute("data-o"))).toEqual([
    null,
    null,
    null,
    null,
    null,
    null,
    "1",
    "1",
  ]);
  expect(root.querySelector(".media-col")?.getAttribute("data-empty")).toBe("3");
  expect(root.querySelector(".morep")?.getAttribute("data-bp")).toBe("1");
  expect(root.querySelectorAll(".gallery-credit > [data-bp]")).toHaveLength(8);
  expect(root.querySelector(".photo-note")?.textContent).toBe("36L shown");
  expect(root.querySelector('input[value="2"]')?.getAttribute("data-version")).toBe(`v-${second.slug}`);
  dispose();
});

it("keeps a shared fourth photo visible when it is fifth in the other version", () => {
  const base = CATALOGUE.models[0] as PublicModel;
  const [first, second] = modelSummary(base).versions;
  if (!first || !second) throw new Error("Missing synthetic versions");
  const both = [first, second];
  const model = {
    ...base,
    photos: [[first], both, both, both, both].map((versions) => ({
      ...PHOTO,
      versions: versions.map((b) => ({ slug: b.slug, name: b.shortName ?? b.name })),
    })),
  } as PublicModel;
  const shared = photoGroups(model, both).tiles[4];
  expect(shared?.versions).toBe("1 2");
  expect(shared?.overflow).toBe("1");
  const css = photoRules([model]);
  expect(css).toContain(
    '.card:not(:has(.bsw input:not([value="1"]):checked)) .media-col:not(:has(.morep input:checked)) [data-o~="1"]',
  );
  expect(css).toContain(
    '.card:has(.bsw input[value="2"]:checked) .media-col:not(:has(.morep input:checked)) [data-o~="2"]',
  );
  expect(css).not.toContain("[data-o]{display:none}");
});

it("rejects unknown note suffixes instead of hiding them with version labels", () => {
  const base = CATALOGUE.models[0] as PublicModel;
  for (const tile_label of ["Light, Heavy · Unrecognised note", "Light, Heavy · 36L shown · Another note"]) {
    expect(() => photoGroups({ ...base, photos: [{ ...PHOTO, tile_label }] }, base.builds)).toThrow(/photo note/);
  }
});

it("separates copied photo sources with real text", () => {
  const base = CATALOGUE.models[0] as PublicModel;
  const root = document.createElement("div");
  const photos = [1, 3].map((n) => ({
    ...PHOTO,
    credit_text: `Source ${n}`,
    credit_url: `https://example.org/source/${n}`,
  }));
  const dispose = render(() => <BagCard model={{ ...base, photos }} drawing={undefined} />, root);
  expect(root.querySelector(".gallery-credit")?.textContent).toBe("Photos: Source 1; Source 3");
  dispose();
});

it("shows plain credits below the photos and on each active viewer slide", () => {
  const photos = ["Carry Journal", "Carry Journal, edited"].map((credit_text) => ({
    ...PHOTO,
    credit_text,
    credit_url: undefined,
  }));
  const model = { ...CATALOGUE.models[0], photos } as PublicModel;
  const doc = document.implementation.createHTMLDocument("gallery");
  const dispose = render(() => <BagCard model={model} drawing={undefined} />, doc.body);
  try {
    expect(doc.querySelector(".gallery-credit")?.textContent).toBe("Photos: Carry Journal; Carry Journal, edited");
    expect(doc.querySelector(".gallery-credit a")).toBeNull();
    vi.spyOn(HTMLDialogElement.prototype, "showModal").mockImplementation(() => {});
    vi.spyOn(HTMLElement.prototype, "scrollIntoView").mockImplementation(() => {});
    initViewer(doc);
    doc.querySelector<HTMLAnchorElement>(".photos a[data-viewer]")?.click();
    const active = () =>
      [...doc.querySelectorAll<HTMLLIElement>(".viewer li")].find((li) => !li.inert)?.querySelector("figcaption");
    expect(active()?.textContent).toBe(`${PHOTO.viewer_caption} · Carry Journal`);
    doc.querySelector("dialog")?.dispatchEvent(new KeyboardEvent("keydown", { key: "End" }));
    expect(active()?.textContent).toBe(`${PHOTO.viewer_caption} · Carry Journal, edited`);
    expect(doc.querySelector(".viewer figcaption a")).toBeNull();
  } finally {
    vi.restoreAllMocks();
    dispose();
  }
});
