// The comparison table's best and weakest figures: a visible mark, not colour alone (WCAG 1.4.1), and colours that
// read on the table in both themes without passing for a link.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { render } from "@solidjs/web";
import { describe, expect, it } from "vitest";
import { ListingPage } from "../src/pages.tsx";
import { CATALOGUE } from "./fixtures.ts";

const APP = resolve(import.meta.dirname, "..");
const listingCss = readFileSync(resolve(APP, "src/listing.css"), "utf8");
// The listing's sheet imports this one, which gives the marks their colours.
const bagCss = readFileSync(resolve(APP, "src/card.css"), "utf8");
const sharedCss = readFileSync(resolve(APP, "src/styles.css"), "utf8");

function withListing(check: (root: HTMLElement) => void): void {
  const root = document.createElement("div");
  document.body.append(root);
  const dispose = render(
    () => (
      <ListingPage
        models={CATALOGUE.models}
        section={CATALOGUE.section}
        references={CATALOGUE.references}
        drawings={{}}
      />
    ),
    root,
  );
  try {
    check(root);
  } finally {
    dispose();
    root.remove();
  }
}

/** Every value a custom property is given in a sheet, in source order: light, system dark, chosen dark. */
const tokens = (css: string, name: string) =>
  [...css.matchAll(new RegExp(`${name}:\\s*(#[0-9a-f]{6});`, "g"))].map((m) => m[1] ?? "");

const channels = (hex: string) => [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16) / 255);

/** WCAG 2.2 contrast ratio. */
function contrast(a: string, b: string): number {
  const luminance = (hex: string) => {
    const [r = 0, g = 0, blue = 0] = channels(hex).map((c) =>
      c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4,
    );
    return 0.2126 * r + 0.7152 * g + 0.0722 * blue;
  };
  const [high = 0, low = 0] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (high + 0.05) / (low + 0.05);
}

/** Hue in degrees. */
function hue(hex: string): number {
  const [r = 0, g = 0, b = 0] = channels(hex);
  const max = Math.max(r, g, b);
  const span = max - Math.min(r, g, b);
  const sixth = max === r ? (g - b) / span : max === g ? (b - r) / span + 2 : (r - g) / span + 4;
  return (sixth * 60 + 360) % 360;
}

describe("the comparison table's best and weakest marks", () => {
  it("uses glyphs that carry no direction and that no sort indicator in the table uses", () => {
    // The headers' sort indicators draw a glyph with `content`; a best/weakest mark must never look like one.
    const sortGlyphs = [...listingCss.matchAll(/\.sort-ind::after\s*\{[^}]*content:\s*"([^"]+)"/g)].map((m) => m[1]);
    expect(sortGlyphs.length).toBeGreaterThan(0);
    withListing((root) => {
      const marks = [...root.querySelectorAll("#table td .mk")].map((m) => m.textContent ?? "");
      expect(marks.length).toBeGreaterThan(0);
      for (const mark of marks) {
        expect(sortGlyphs).not.toContain(mark);
        expect(mark).not.toMatch(/[▲▼△▽↑↓⬆⬇]/u);
      }
    });
  });

  it("shows a glyph beside every marked figure, keeps the words for screen readers, and marks no other cell", () => {
    withListing((root) => {
      for (const [kind, glyph] of [
        ["best", "●"],
        ["worst", "○"],
      ] as const) {
        const cells = [...root.querySelectorAll(`#table td .figure.${kind}`)];
        expect(cells).toHaveLength(kind === "best" ? 5 : 4);
        for (const cell of cells) {
          const mark = cell.firstElementChild;
          expect(mark?.className).toBe("mk");
          expect(mark?.textContent).toBe(glyph);
          // The hidden words say it to screen readers, so the glyph is not read as well.
          expect(mark?.getAttribute("aria-hidden")).toBe("true");
          expect(cell.querySelector(".vh")?.textContent).toBe(kind === "best" ? " (best)" : " (weakest)");
        }
      }
      expect(root.querySelectorAll("#table td .figure:not(.best, .worst) .mk")).toHaveLength(0);
    });
  });

  it("explains the glyphs above the table without relying on colour", () => {
    withListing((root) => {
      const ledeEl = root.querySelector("#table .lede");
      const lede = ledeEl?.textContent ?? "";
      // The legend names the columns as their headings do (g/L in metric, L/lb in imperial: one shows at a time), and
      // Price only when prices share a currency, which is when Price is marked.
      expect(lede).toContain("In the Weight, g/LL/lb and Price columns, ● marks the best figure and ○ the weakest.");
      expect([ledeEl?.querySelector(".u-m")?.textContent, ledeEl?.querySelector(".u-i")?.textContent]).toEqual([
        "g/L",
        "L/lb",
      ]);
      expect(lede).not.toMatch(/green|red/i);
    });
  });

  it("leaves the mark visible", () => {
    expect(listingCss).not.toMatch(/\.mk\b[^{]*\{[^}]*(?:display: none|visibility: hidden|clip-path)/);
  });

  const good = tokens(bagCss, "--good");
  const bad = tokens(bagCss, "--bad");
  const link = tokens(sharedCss, "--signal-text");
  const grounds = [tokens(sharedCss, "--sheet"), tokens(sharedCss, "--paper")];

  it.each([
    ["light", 0],
    ["system dark", 1],
    ["chosen dark", 2],
  ])("in %s, reads at 4.5:1 on both row bands, with weakest well apart in hue from the link colour", (_, theme) => {
    for (const colour of [good[theme], bad[theme]]) {
      for (const ground of grounds) {
        expect(contrast(colour ?? "", ground[theme] ?? "")).toBeGreaterThanOrEqual(4.5);
      }
    }
    const apart = Math.abs(hue(bad[theme] ?? "") - hue(link[theme] ?? ""));
    expect(Math.min(apart, 360 - apart)).toBeGreaterThanOrEqual(25);
  });
});
