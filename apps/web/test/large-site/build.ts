import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { PublicCatalogue } from "@cj/schema";
import solid from "@solidjs/vite-plugin";
import { build } from "vite";
import { PREPARED_ROWS, readRows, writeRows } from "../../build/prepared-drawings.ts";
import { staticSite } from "../../build/static-site.ts";
import { ISO_SHARES } from "../../src/drawing-decisions.ts";
import viteConfig from "../../vite.config.ts";
import { copied, folderOf, inList, syntheticCode } from "./names.ts";

const [count = "", dir = "", kind = "backpacks"] = process.argv.slice(2);
if (!/^\d{2,3}$/.test(count) || !dir || (kind !== "backpacks" && kind !== "slings")) {
  console.error("usage: build.ts <count> <dir> [backpacks|slings]");
  process.exit(2);
}
const repo = fileURLToPath(new URL("../../../../", import.meta.url));
const app = `${repo}apps/web/`;
const inputs = `${dir}/inputs/`;
mkdirSync(inputs, { recursive: true });
for (const path of ["drawings", "content/materials", "data/published-addresses.json"])
  cpSync(`${repo}${path}`, `${inputs}${path}`, {
    recursive: true,
    filter: (source) => !/raw source images|gemini-inputs|generator/.test(source),
  });

process.env.LARGE_LIST_COUNT = count;
process.env.LARGE_LIST = kind;

const from = `${dir}/catalogue.json`;
const exported = spawnSync("bun", [`${app}test/large-site/export.ts`, from], { stdio: "inherit", env: process.env });
if (exported.status !== 0) process.exit(1);
const catalogue = JSON.parse(readFileSync(from, "utf8")) as PublicCatalogue;
// The notes link to published bags the export leaves out, and the build stops on a link to a page it lacks.
const slugs = new Set(catalogue.models.map(({ slug }) => slug));
const articles = `${inputs}content/materials/articles/`;
for (const file of readdirSync(articles).filter((name) => name.endsWith(".md")))
  writeFileSync(
    articles + file,
    readFileSync(articles + file, "utf8").replace(/\[([^\]]*)\]\(\/bags\/([a-z0-9-]+)\)/g, (link, words, slug) =>
      slugs.has(slug) ? link : words,
    ),
  );
const models = catalogue.models.filter(inList(kind));
const originals = models.filter(({ slug }) => !slug.startsWith("synthetic-pack-"));
const drawn: string[] = [];
for (let n = originals.length + 1; n <= Number(count); n++) {
  const original = copied(originals, n, Number(count));
  const code = original && folderOf(original);
  if (!code) continue;
  const copy = syntheticCode(n);
  const sketches = `${inputs}drawings/${code}/sketch`;
  const prefix = `${code}-sketch-`;
  mkdirSync(`${inputs}drawings/${copy}/sketch`, { recursive: true });
  const rows = readRows(code, readFileSync(`${sketches}/${PREPARED_ROWS}`, "utf8"));
  const copies = Object.entries(rows).map(([file, row]) => {
    const renamed = `${copy}-sketch-${file.slice(prefix.length)}`;
    cpSync(`${sketches}/${file}`, `${inputs}drawings/${copy}/sketch/${renamed}`);
    return [renamed, row] as const;
  });
  writeFileSync(`${inputs}drawings/${copy}/sketch/${PREPARED_ROWS}`, writeRows(Object.fromEntries(copies)));
  drawn.push(copy);
  // `export.ts` hands the build the copy's measures; this one figure of a drawing is a decision, kept in code.
  const share = ISO_SHARES[code];
  if (share) (ISO_SHARES as Record<string, number>)[copy] = share;
}
if (!drawn.length) throw new Error("no synthetic drawings");

await build({
  ...viteConfig,
  root: app,
  configFile: false,
  logLevel: "warn",
  build: { ...viteConfig.build, outDir: `${dir}/client`, emptyOutDir: true },
  // Omit moduleGraph check: synthetic inputs sit in temp dir outside the repo and are never deployed.
  plugins: [
    solid(),
    staticSite({
      testWithoutBagSheet: true,
      root: app,
      exporter: `${app}test/large-site/export.ts`,
      headers: `${app}public/_headers`,
      repo: inputs,
      allowedScripts: ["controls", "listing", "bags"],
      notes: `${inputs}content/materials`,
    }),
  ],
});
