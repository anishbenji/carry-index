// @vitest-environment node
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { escapeControls, inCi } from "../../../packages/checks/src/ci-log.ts";
import { readerText } from "../../../packages/deploy/src/copy-voice.ts";
import { staticSite } from "../build/static-site.ts";

/*
 * The owner's ruling of 30 Nov 2026 (docs/writing.md, S-10): readers never see "build" or "builds" as a noun. A maker's variants of one model
 * are "versions", the bags themselves are "packs" or "backpacks", and how a fabric is made is its "construction".
 * The verb stays; the phrases below are the only uses allowed, each matched whole and ignoring case.
 */
const VERB_PHRASES: readonly RegExp[] = [
  /\bbuilds up\b/gi, // /fabrics/polyester: "Builds up a charge"
];
const NOUN = /\bbuilds?\b/i;

const app = fileURLToPath(new URL("../", import.meta.url));
const repo = fileURLToPath(new URL("../../../", import.meta.url));

/**
 * Each use of the noun left once the allowed verb phrases are taken out, in brackets with a little text either side.
 * `text` is `readerText`'s: one line per block and per attribute value, so a verb phrase is never read across two of
 * them ("Two builds" then "Up to 30 L" is the noun), and quoted citation titles (`data-cite`) are already left out.
 */
function nounUses(text: string): string[] {
  return text.split("\n").flatMap((line) => {
    const rest = VERB_PHRASES.reduce((t, phrase) => t.replace(phrase, " "), line);
    return [...rest.matchAll(new RegExp(NOUN.source, "gi"))].map((m) => {
      const after = m.index + m[0].length;
      return `${rest.slice(Math.max(0, m.index - 50), m.index)}[${m[0]}]${rest.slice(after, after + 50)}`.trim();
    });
  });
}

/**
 * The failure message. Unit tests run before the privacy-wall scan and a CI log in a public repository is public, so
 * in CI it gives counts only (`inCi`, as `copy-check` does); a local run names each page and quotes the text around
 * each use, control characters escaped. A page `readerText` cannot read to its end is unread and fails too.
 */
function wordingReport(uses: readonly { file: string; use: string }[], unread: readonly string[], ci: boolean): string {
  const pages = new Set(uses.map((u) => u.file)).size;
  const counts = `${uses.length} use(s) of the noun on ${pages} page(s), ${unread.length} page(s) unread`;
  if (ci) return `${counts}; page names and text are not printed in CI, run the test locally`;
  const lines = [...uses.map((u) => `${u.file}: ${u.use}`), ...unread.map((file) => `${file}: unread`)];
  return escapeControls([counts, ...lines].join("\n"));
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

describe("readerText and nounUses on citations and blocks", () => {
  const uses = (html: string) => nounUses(readerText(html));

  it("leave a quoted citation title marked data-cite as published, and read its attributes", () => {
    expect(uses('<a data-cite href="https://example.com/review">The Lighter Build</a>')).toEqual([]);
    expect(uses("<p>The Lighter Build</p>")).toHaveLength(1);
    expect(uses('<a data-cite href="https://example.com/review" title="The Lighter Build">Title</a>')).toHaveLength(1);
  });

  it("allow the verb phrase only within one block or attribute value", () => {
    expect(uses("<p>Moisture builds up inside</p>")).toEqual([]);
    expect(uses("<p>Two builds</p><p>Up to 30 L</p>")).toHaveLength(1);
    expect(uses('<img alt="Two builds" title="up to 30 L">')).toHaveLength(1);
  });
});

describe("wordingReport", () => {
  const uses = [{ file: "bags/private-page.html", use: "Two [builds] of the secret pack" }];

  it("prints counts only in CI, never a page's path or text", () => {
    const report = wordingReport(uses, ["drafts/unread.html"], true);
    expect(report).toContain("1 use");
    expect(report).toContain("1 page");
    for (const leak of ["private-page", "secret", "builds", "unread.html"]) expect(report).not.toContain(leak);
  });

  it("names each page and the text around each use in a local run", () => {
    const report = wordingReport(uses, ["drafts/unread.html"], false);
    expect(report).toContain("bags/private-page.html: Two [builds] of the secret pack");
    expect(report).toContain("drafts/unread.html");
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
    const texts = [...pages].map(([file, html]) => ({ file, text: readerText(html) }));
    const unread = texts.filter((page) => page.text === "").map((page) => page.file);
    const uses = texts.flatMap(({ file, text }) => nounUses(text).map((use) => ({ file, use })));
    expect(uses.length + unread.length, wordingReport(uses, unread, inCi(process.env))).toBe(0);
  });
});
