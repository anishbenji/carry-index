// @vitest-environment node
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { staticSite } from "../build/static-site.ts";

/*
 * The owner's ruling of 30 Nov 2026 (docs/public-site.md, "Words for versions, packs and construction"): readers never see "build" or "builds" as a noun. A maker's variants of one model
 * are "versions", the bags themselves are "packs" or "backpacks", and how a fabric is made is its "construction".
 * The verb stays; the phrases below are the only uses allowed, each matched whole and ignoring case.
 */
const VERB_PHRASES: readonly RegExp[] = [
  /\bthe rest of the set builds to\b/gi, // /fabrics/compare
  /\bthe brands that build with it\b/gi, // /fabrics/graflyte
  /\bbuilds up\b/gi, // /fabrics/polyester: "Builds up a charge", "builds up static"
];
const NOUN = /\bbuilds?\b/i;

const app = fileURLToPath(new URL("../", import.meta.url));
const repo = fileURLToPath(new URL("../../../", import.meta.url));

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
const decode = (text: string) =>
  text.replace(/&(?:#(\d+)|#x([0-9a-f]+)|([a-z]+));/gi, (whole, dec, hex, name) =>
    dec
      ? String.fromCodePoint(Number(dec))
      : hex
        ? String.fromCodePoint(Number.parseInt(hex, 16))
        : (ENTITIES[name] ?? whole),
  );

/**
 * What a reader can meet on a page: its text (screen-reader-only text and SVG titles and descriptions included), the
 * title, the meta description, and the alt, title and aria-label attributes. Scripts, styles and comments are not.
 */
function readerText(html: string): string {
  const attributes = [
    ...html.matchAll(/<meta\s+name="description"\s+content="([^"]*)"/gi),
    ...html.matchAll(/\s(?:alt|title|aria-label)="([^"]*)"/gi),
  ].map((m) => m[1] ?? "");
  const body = html
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, " ")
    .replace(/<[^>]*>/g, " ");
  return decode([body, ...attributes].join(" ")).replace(/\s+/g, " ");
}

/** Each use of the noun left once the allowed verb phrases are taken out, in brackets with a little text either side. */
function nounUses(text: string): string[] {
  const rest = VERB_PHRASES.reduce((t, phrase) => t.replace(phrase, " "), text);
  const found: string[] = [];
  for (const m of rest.matchAll(new RegExp(NOUN.source, "gi"))) {
    const before = rest.slice(Math.max(0, m.index - 50), m.index);
    found.push(`${before}[${m[0]}]${rest.slice(m.index + m[0].length, m.index + m[0].length + 50)}`.trim());
  }
  return found;
}

describe("readerText and nounUses", () => {
  it("find the noun in text, attributes and the meta description, and pass the verb phrases", () => {
    const html =
      '<head><meta name="description" content="Each build&#39;s weight."><style>.builds-sec{}</style></head>' +
      '<p data-build="x" class="builds-sec">Polyester builds up static; <span aria-label="2 builds">2</span></p>' +
      "<!-- the build --><script>builds()</script><svg><desc>Builds of one model</desc></svg>";
    expect(nounUses(readerText(html)).map((u) => u.match(/\[(\w+)\]/)?.[1])).toEqual(["Builds", "build", "builds"]);
  });
});

describe("the built site's wording", () => {
  const pages = new Map<string, string>();
  let out = "";

  beforeAll(async () => {
    out = mkdtempSync(join(tmpdir(), "cj-wording-"));
    const plugin = staticSite({
      root: app,
      exporter: `${repo}packages/pipeline/src/cli/export.ts`,
      headers: `${app}public/_headers`,
      repo,
      notes: `${repo}content/materials`,
    });
    type Hook = (this: unknown, ...args: unknown[]) => unknown;
    const context = {
      addWatchFile() {},
      emitFile(file: { fileName: string; source?: string }) {
        if (file.fileName.endsWith(".html") && typeof file.source === "string") pages.set(file.fileName, file.source);
      },
      error(message: string): never {
        throw new Error(message);
      },
    };
    (plugin.configResolved as Hook).call(context, { root: app, build: { outDir: join(out, "client") } });
    await (plugin.buildStart as Hook).call(context);
    const sheet = { type: "asset", fileName: "assets/styles-AbCdEfGh.css", source: "p{margin:0}" };
    const bundle = { [sheet.fileName]: sheet, "assets/styles-AbCdEfGh.js": { type: "chunk", code: "" } };
    (plugin.generateBundle as Hook).call(context, {}, bundle);
  }, 60_000);

  afterAll(() => {
    if (out) rmSync(out, { recursive: true, force: true });
  });

  it("builds the pages the decision names", () => {
    for (const file of ["uhmwpe-backpacks.html", "bags/aer-travel-pack-4-28l.html", "about.html", "fabrics/ultra.html"])
      expect(pages.has(file)).toBe(true);
  });

  it("shows no page's reader the noun build or builds", () => {
    const uses = [...pages].flatMap(([file, html]) => nounUses(readerText(html)).map((use) => `${file}: ${use}`));
    expect(uses).toEqual([]);
  });
});
