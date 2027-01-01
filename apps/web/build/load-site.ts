import { spawnSync } from "node:child_process";
import { readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import type { DrawingInputs, PublicCatalogue } from "@cj/schema";
import { pagePath } from "../src/content-routes.ts";
import { drawingTables } from "./drawing-tables.ts";
import { loadDrawings } from "./drawings.ts";
import { journalPages, loadJournal } from "./journal.ts";
import {
  checkLinks,
  contentPages,
  followBlocks,
  followMoved,
  keepSourceIds,
  loadContent,
  makerSections,
  movedSections,
  withBags,
} from "./notes.ts";
import { sitePages } from "./site.ts";
import type { StaticSiteOptions } from "./static-site.ts";

export function siteInputs(repo: string) {
  return {
    repo,
    exporter: join(repo, "packages/pipeline/src/cli/export.ts"),
    notes: join(repo, "content/materials"),
    journal: join(repo, "packages/pipeline/src/cli/journal.ts"),
  };
}

/** The site and its sharing images use the same catalogue, approved drawings and page list, including aliases. */
export function loadSite(
  options: Pick<StaticSiteOptions, "repo" | "exporter" | "notes" | "journal">,
  exportPath: string,
) {
  // A fresh export for every build, beside this build's output folder (N4), read once and removed, so a page can
  // never be made from a stale, shared or hand-edited file.
  // The exporter also writes the data files it read, so the build graph's private-path check sees them (35 r9).
  const inputsPath = `${exportPath}.inputs.json`;
  // And the drawings the bags' records declare, with what was measured in each, for this build only.
  const drawingsPath = `${exportPath}.drawings.json`;
  const exported = spawnSync("bun", [options.exporter, exportPath, inputsPath, drawingsPath], { stdio: "inherit" });
  if (exported.status !== 0) throw new Error("cj-static-site: the catalogue export failed (see above)");
  let catalogue: PublicCatalogue;
  let dataFiles: unknown;
  let measured: DrawingInputs;
  try {
    catalogue = JSON.parse(readFileSync(exportPath, "utf8")) as PublicCatalogue;
    dataFiles = JSON.parse(readFileSync(inputsPath, "utf8"));
    measured = JSON.parse(readFileSync(drawingsPath, "utf8")) as DrawingInputs;
  } catch {
    // Its own output, but never print a parser's message or excerpt (35 r9).
    throw new Error("cj-static-site: the catalogue export's output is not valid JSON");
  } finally {
    rmSync(exportPath, { force: true });
    rmSync(inputsPath, { force: true });
    rmSync(drawingsPath, { force: true });
  }
  if (!Array.isArray(dataFiles) || !dataFiles.every((file) => typeof file === "string")) {
    throw new Error("cj-static-site: the catalogue export's list of data files is malformed");
  }
  // Only the drawings the validated catalogue approves are read, emitted and shown (35 r8).
  const drawings = options.repo
    ? loadDrawings(options.repo, catalogue.models, drawingTables(measured))
    : { sets: {}, states: {}, files: new Map<string, string>(), sources: [], pictures: new Map<string, string>() };
  // The notes are read through the guarded reader from the repository root down (35 r9).
  const loaded = options.notes === undefined ? undefined : loadContent(options.notes, options.repo ?? options.notes);
  const written = keepSourceIds(loaded?.articles ?? []);
  // A made-up catalogue (tests) comes from an exporter of its own. It may have pages the site has never published, and
  // none of the bags the written notes are about.
  const real = options.repo !== undefined && options.exporter === siteInputs(options.repo).exporter;
  const listed = withBags(written, catalogue.models, real);
  const moved = movedSections(listed);
  const notes = loaded && { ...loaded, articles: listed.map((article) => followMoved(article, moved)) };
  const journal =
    options.journal !== undefined && options.repo !== undefined
      ? loadJournal(options.journal, options.repo)
      : { posts: [], files: [] };
  const posts = journal.posts.map((post) => ({ ...post, blocks: followBlocks(post.blocks, post.path, moved) }));
  const base = sitePages(catalogue, drawings.sets, drawings.states, makerSections(listed, catalogue.models));
  // Only the written links: the build's own can open a version on a bag's page, and this check knows no sections there.
  if (notes)
    checkLinks(
      written.map((article) => followMoved(article, moved)),
      base.map((page) => pagePath(page.file)),
      posts,
      listed,
    );
  const pages = [...base, ...(notes ? contentPages(notes, catalogue) : []), ...journalPages(posts)];
  const files = [...(notes?.files ?? []), ...journal.files, ...drawings.sources, ...measured.files, ...dataFiles];
  return { catalogue, drawings, journal: { ...journal, posts }, notes, pages, files, real };
}
