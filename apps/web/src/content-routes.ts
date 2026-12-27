import { BACKPACK_FALLBACK_FILE, HOME_FILE, HOME_PATH } from "./routes.ts";

/**
 * Routes of the fabric notes, glossary, journal, about and sources pages (architecture doc, "Page and route architecture";
 * ADR-0023). Served as the bag pages are: `fabrics.html` at `/fabrics`, `fabrics/<id>.html` at `/fabrics/<id>`.
 */
export const FABRICS_PATH = "/fabrics";
export const FABRICS_FILE = "fabrics.html";
export const COMPARE_FABRICS_PATH = "/fabrics/compare";
export const COMPARE_FABRICS_FILE = "fabrics/compare.html";
export const GLOSSARY_PATH = "/glossary";
export const GLOSSARY_FILE = "glossary.html";
export const LEARN_PATH = "/learn";
export const LEARN_FILE = "learn.html";
export const ABOUT_PATH = "/about";
export const ABOUT_FILE = "about.html";
export const JOURNAL_PATH = "/journal";
export const JOURNAL_FILE = "journal.html";
export const SOURCES_PATH = "/sources";
export const SOURCES_FILE = "sources.html";
export const MAKERS_PATH = `${SOURCES_PATH}/makers`;
export const MAKERS_FILE = "sources/makers.html";
/** The anchor of the fabric notes hub's numbered sources on the sources page. */
export const HUB_SOURCES_ID = "hub-sources";

/** The public site's origin, for the absolute URLs `sitemap.xml` and `robots.txt` need. */
export const SITE_ORIGIN = "https://carryjournal.com";

const ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** The id, after checking it is lowercase kebab-case and not `compare`, whose path the comparison page holds. */
function checked(id: string): string {
  if (!ID.test(id) || id === "compare") throw new Error(`fabric note id ${JSON.stringify(id)} is not allowed`);
  return id;
}

export const fabricPath = (id: string): string => `${FABRICS_PATH}/${checked(id)}`;
export const fabricFile = (id: string): string => `fabrics/${checked(id)}.html`;

function checkedPost(slug: string): string {
  if (!ID.test(slug)) throw new Error(`post slug ${JSON.stringify(slug)} is not allowed`);
  return slug;
}

export const postPath = (slug: string): string => `${JOURNAL_PATH}/${checkedPost(slug)}`;
export const postFile = (slug: string): string => `journal/${checkedPost(slug)}.html`;

/** A fabric-note figure's file in the site (`content/materials/figures/<name>.svg`), served at `/<file>`. */
export function figureFile(name: string): string {
  if (!ID.test(name)) throw new Error(`figure name ${JSON.stringify(name)} is not allowed`);
  return `fabrics/figures/${name}.svg`;
}

/** A page file's public path: `fabrics/ultra.html` is served at `/fabrics/ultra`. */
export function pagePath(file: string): string {
  if (file === HOME_FILE) return HOME_PATH;
  if (!/^(?:[a-z0-9-]+\/)?[a-z0-9-]+\.html$/.test(file) && !BACKPACK_FALLBACK_FILE.test(file))
    throw new Error(`not a page file: ${JSON.stringify(file)}`);
  return `/${file.slice(0, -".html".length)}`;
}
