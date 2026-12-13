import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { brotliCompressSync, constants, gzipSync } from "node:zlib";
import { expect, test } from "@playwright/test";
import { loadDrawings } from "../apps/web/build/drawings.ts";
import { sitePages } from "../apps/web/build/site.ts";
import { loadRenderer } from "../apps/web/build/static-site.ts";
import { photoRules } from "../apps/web/src/photos.ts";
import { PHOTO } from "../apps/web/test/photo-fixture.ts";
import type { PublicCatalogue } from "../packages/schema/src/public.ts";

const root = fileURLToPath(new URL("../", import.meta.url));

test("all bag pages stay below 14000 bytes with 24 synthetic photos each and distinct trims", {
  tag: "@once",
}, async ({ request }) => {
  const dir = mkdtempSync(join(tmpdir(), "cj-gallery-size-"));
  try {
    const output = join(dir, "catalogue.json");
    const exported = spawnSync("bun", [`${root}packages/pipeline/src/cli/export.ts`, output], { cwd: root });
    expect(exported.status).toBe(0);
    const catalogue = JSON.parse(readFileSync(output, "utf8")) as PublicCatalogue;
    expect(catalogue.models.length).toBeGreaterThan(0);
    const models = catalogue.models.map((model, m) => ({
      ...model,
      photos: Array.from({ length: 24 }, (_, n) => {
        const i = m * 24 + n;
        const hashes = Object.fromEntries(
          Object.keys(PHOTO.sha256).map((format) => [
            format,
            createHash("sha256").update(`synthetic-${i}-${format}`).digest("hex"),
          ]),
        ) as typeof PHOTO.sha256;
        const files = Object.fromEntries(
          Object.entries(PHOTO.paths).map(([format, path]) => {
            const hash = hashes[format as keyof typeof hashes].slice(0, 8);
            return [format, path.replace("sample-ba7816bf", `synthetic-${i}-${hash}`)];
          }),
        ) as typeof PHOTO.paths;
        return {
          ...PHOTO,
          paths: files,
          sha256: hashes,
          trim: { left: i, right: (i * 97) % Math.min(451, 700 - i) },
          alt: `Synthetic pack, view ${n + 1}`,
          viewer_caption: `Synthetic view ${n + 1}`,
          versions: model.builds.map((b) => ({ slug: b.slug, name: b.shortName ?? b.name })),
          tile_label: [
            model.builds.length > 1 ? model.builds.map((b) => b.shortName ?? b.name).join(" / ") : "",
            "36L shown",
          ]
            .filter(Boolean)
            .join(" · "),
          credit_text: `Synthetic source ${n + 1}`,
          credit_url: `https://example.org/review/${n + 1}`,
        };
      }),
    }));
    const photos = models.flatMap((model) => model.photos);
    expect(photos).toHaveLength(24 * models.length);
    expect(new Set(photos.map((photo) => `${photo.trim.left}-${photo.trim.right}`)).size).toBe(photos.length);
    const real = photoRules(catalogue.models);
    if (catalogue.models.some((model) => model.photos?.length)) expect(real).not.toBe("");
    const styles = photoRules(models);
    const drawings = loadDrawings(root, models).sets;
    const { render } = await loadRenderer(`${root}apps/web/`);
    const pages = sitePages({ ...catalogue, models }, drawings).filter((page) => page.page.kind === "bag");
    expect(pages.map((p) => p.file).sort((a, b) => a.localeCompare(b))).toEqual(
      models.map((m) => `bags/${m.slug}.html`).sort((a, b) => a.localeCompare(b)),
    );
    for (const page of pages) {
      const response = await request.get(`/${page.file.replace(/\.html$/, "")}`);
      expect(response.ok()).toBe(true);
      const built = await response.text();
      const css = /<style>([\s\S]*?)<\/style>/.exec(built)?.[1];
      if (!css) throw Error("Missing built CSS");
      if (!css.endsWith(real)) throw Error(`Missing generated photo rules in ${page.file}`);
      const html = built
        .replace(css, () => css.slice(0, css.length - real.length) + styles)
        .replace(/<body>[\s\S]*<\/body>/, () => `<body>${render(page.page)}</body>`);
      const bytes = Math.max(
        ...[8, 9].map((level) => gzipSync(html, { level }).length),
        ...[4, 11].map(
          (quality) => brotliCompressSync(html, { params: { [constants.BROTLI_PARAM_QUALITY]: quality } }).length,
        ),
      );
      test.info().annotations.push({ type: "synthetic gallery bytes", description: `${page.file}: ${bytes}` });
      expect(bytes, page.file).toBeLessThan(14000);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
