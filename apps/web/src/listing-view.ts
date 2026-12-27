import type { ClaimSourceRef, Fabric, PublicBuild, PublicCatalogue, PublicModel, SourceRef } from "@cj/schema";
import { fabricPath } from "./content-routes.ts";
import { formatFabric, NNBSP } from "./format.ts";
import type { FabricPage } from "./routes.ts";
import { BAGS_PATH, UHMWPE_PATH } from "./routes.ts";
import { modelSummary, valuesOf } from "./view.ts";

/** A reference-list entry: a cited page with its kind (`data/sources.yaml`). */
export type ReferenceRef = PublicCatalogue["references"]["reviews"][number];

/**
 * The listing's words and figures that are worked out from the public catalogue export (`PublicCatalogue`): prices,
 * dimensions, dates, support lines, link names, the chart's class ranges and the cards' sort and filter keys. Pure,
 * so the page and its tests share them; nothing here reads anything the export does not carry.
 */

export type BuildClass = PublicModel["buildClass"];
export const BUILD_CLASSES: readonly BuildClass[] = ["structured", "ultralight", "packable"];
export const CLASS_NAMES: Readonly<Record<BuildClass, string>> = {
  structured: "Structured",
  ultralight: "Ultralight",
  packable: "Packable",
};

type Price = NonNullable<PublicBuild["listPrice"]>;

/**
 * The price in dollars: exact when the maker lists dollars, else the rounded estimate. Outside a bag's card and page,
 * every price is shown and compared by this figure (owner, 21 Dec 2026).
 */
export function dollarAmount(price: Price) {
  return price.rate ? Math.round(price.amount / price.rate.perUsd / 10) * 10 : price.amount;
}

export function sortPrice(price: Price | null, mixed: boolean) {
  if (!price) return null;
  return mixed ? dollarAmount(price) : price.amount;
}

// Making a formatter is slow, and every card on every list formats its prices.
const priceFormats = new Map<string, Intl.NumberFormat>();

/** A list price as the maker lists it: "$289", "$349.99"; whole amounts drop the cents. */
export function formatPrice(price: Price): string {
  const digits = Number.isInteger(price.amount) ? 0 : 2;
  const key = `${price.currency}${digits}`;
  const format =
    priceFormats.get(key) ??
    new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: price.currency,
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    });
  priceFormats.set(key, format);
  const listed = format.format(price.amount);
  return price.rate ? `${listed} (about ${formatDollars(dollarAmount(price))})` : listed;
}

export const formatDollars = (amount: number): string => formatPrice({ amount, currency: "USD" });

/** A price range in one currency: "$215 – $425", or one price when both ends match. */
export function formatPriceRange(range: { currency: string; min: number; max: number }): string {
  const low = formatPrice({ amount: range.min, currency: range.currency });
  return range.min === range.max ? low : `${low} – ${formatPrice({ amount: range.max, currency: range.currency })}`;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** An ISO date as the page shows it: "2026-11-13" is "13 Nov 2026". Throws on anything else. */
export function formatDate(iso: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  const month = MONTHS[Number(match?.[2]) - 1];
  if (!match || month === undefined) throw new Error(`not an ISO date: ${iso}`);
  return `${Number(match[3])} ${month} ${match[1]}`;
}

/**
 * A shown date back as an ISO date, for `<time datetime>` and the sitemap: "23 Oct 2026" is "2026-10-23". Throws on
 * anything else, a day the month does not have included.
 */
export function isoFromDate(shown: string): string {
  const [, day = "", name = "", year] = /^(\d{1,2}) ([A-Z][a-z]{2}) (\d{4})$/.exec(shown) ?? [];
  const month = String(MONTHS.indexOf(name) + 1).padStart(2, "0");
  const iso = `${year}-${month}-${day.padStart(2, "0")}`;
  if (!isIsoDate(iso)) throw new Error(`not a date: ${shown}`);
  return iso;
}

/** Whether the text is a real day written `YYYY-MM-DD`, in year 1 or later (HTML and sitemaps have no year zero). */
export function isIsoDate(text: string): boolean {
  const time = Date.parse(`${text}T00:00:00Z`);
  return (
    /^\d{4}-\d{2}-\d{2}$/.test(text) &&
    !text.startsWith("0000") &&
    !Number.isNaN(time) &&
    new Date(time).toISOString().startsWith(text)
  );
}

/**
 * Millimetres as centimetres: "49 cm", "48.2 cm". A size converted from the maker's inches is rounded to the whole
 * centimetre, as the about text says.
 */
export function formatCm(mm: number, converted: boolean): string {
  const cm = converted ? Math.round(mm / 10) : Math.round(mm) / 10;
  return `${cm}${NNBSP}cm`;
}

/** A nominal laptop size in inches, marked with a double prime (U+2033): 16 is `16″`, 15.5 is `15.5″`. */
export function formatLaptop(inches: number): string {
  return `${inches}\u2033`;
}

/** A page's host name without a leading "www.": what the page shows for a link to it. */
export function hostOf(url: string): string {
  return new URL(url).hostname.replace(/^www\./, "");
}

/**
 * An outbound link's address, checked where it is written into the page: only `https:` with a host. The export's
 * schema already refuses anything else; this keeps the page from ever writing another scheme if that changes.
 */
export function externalHref(url: string): string {
  const parsed = new URL(url);
  if (parsed.protocol !== "https:" || parsed.hostname === "") throw new Error(`not an https link: ${url}`);
  return parsed.href;
}

/** Grades with a note of their own, distinct from the version's broader fabric family. */
export function fabricNoteId(style: string): string | undefined {
  if (/^ultra\b/i.test(style)) return "ultra";
  if (/\bgraflyte\b/i.test(style)) return "graflyte";
  if (/\b(?:dcf|dyneema composite fabric)\b/i.test(style)) return "dcf";
  return undefined;
}

export function fabricNotePath(style: string): string | undefined {
  const id = fabricNoteId(style);
  return id && fabricPath(id);
}

/**
 * The note a bag page links each fabric family's names to, where the grade has none of its own (`fabricNotePath`). A
 * family not here stays plain text. ALPAKA's own two are a section of the UHMWPE note.
 */
export const FAMILY_NOTES: ReadonlyMap<string, string> = new Map([
  ["X-Pac", fabricPath("x-pac")],
  ["ECOPAK", fabricPath("ecopak")],
  ["nylon", fabricPath("nylon")],
  ["canvas", fabricPath("canvas")],
  ["polyester", fabricPath("polyester")],
  ["Axodyne", `${fabricPath("uhmwpe")}#house`],
  ["Ultradyne", `${fabricPath("uhmwpe")}#house`],
]);

/**
 * The start of the name of each nylon a maker calls its own, and the maker's section on "Nylon by maker". Other nylons,
 * CORDURA and Robic among them, link to the nylon note, which covers them.
 */
export const MAKER_NYLONS: ReadonlyMap<string, string> = new Map([
  ["Axoflux", "alpaka"],
  ["Baida Nylon", "bellroy"],
  ["Element Coated Nylon", "bellroy"],
  ["Coated Baida Ripstop", "bellroy"],
  ["Dura Lite Nylon", "bellroy"],
  ["840D ballistic nylon 6", "evergoods"],
  ["420D high-tenacity nylon", "evergoods"],
  ["210D high-tenacity nylon 6,6", "evergoods"],
  ["CarbonLite", "fyro"],
  ["Urban Ripstop", "moment"],
  ["NEO Shield", "niid"],
  ["Versa Shell", "peak-design"],
  ["Mono Shell", "peak-design"],
  ["Baby Ballistic", "pioneer-carry"],
  ["MANDARIN", "pioneer-carry"],
  ["Everlast Nylon", "scarters"],
]);

function familyNote({ style, family }: PublicBuild["shellFabrics"][number]): string | undefined {
  const [, maker] = (family === "nylon" && [...MAKER_NYLONS].find(([name]) => style.startsWith(name))) || [];
  return maker ? `${fabricPath("nylon-makers")}#${maker}` : FAMILY_NOTES.get(family);
}

/**
 * The note a fabric named on a bag page links to. One name sold in two fabrics is shown with both ("NEO Shield 210D
 * (Polyester / Nylon)"), so it matches no listed style and has no link.
 */
export function bagFabricPath(
  style: string,
  build: Pick<PublicBuild, "shellFabrics" | "secondaryFabrics" | "baseFabric">,
): string | undefined {
  const { shellFabrics, secondaryFabrics = [], baseFabric } = build;
  const named = [...shellFabrics, ...secondaryFabrics, baseFabric].filter((fabric) => fabric?.style === style);
  const [note, ...others] = new Set(named.map((fabric) => fabric && familyNote(fabric)));
  return fabricNotePath(style) ?? (others.length ? undefined : note);
}

/**
 * The tag after one of a claim's sources when it covered another version of the bag (" – first EDX", an en dash
 * the owner chose on 1 Dec 2026), else empty. It follows that source only, so no other source reads as covering
 * another version (voice review, rule 2). The build note stays in the export; the card states the sources, never how
 * many agree (site audit 0.16).
 */
export function sourceVersion(source: Pick<ClaimSourceRef, "version">): string {
  return source.version === null ? "" : ` – ${source.version}`;
}

/** A cited source's link name, which makes sense out of context: "Pack Hacker on the Travel Pack 4 28L". */
export function sourceLinkName(source: Pick<SourceRef, "name">, subject: string): string {
  return `${source.name} on the ${subject}`;
}

/**
 * The card-wide number of each cited page whose publisher has more than one page cited on the card, publisher by
 * publisher in the order first cited. A number stands for one page, so link names that carry it are unambiguous.
 */
export function sourcePageNumbers(sources: readonly Pick<SourceRef, "name" | "url">[]): ReadonlyMap<string, number> {
  const numbers = new Map<string, number>();
  for (const group of groupSources(sources)) {
    if (group.urls.length === 1) continue;
    // A page two publishers both cite keeps the number it got first, so no number stands for two pages.
    for (const url of group.urls) if (!numbers.has(url)) numbers.set(url, numbers.size + 1);
  }
  return numbers;
}

/** Sources by publisher, in the order first cited, each publisher's pages once. */
export function groupSources(sources: readonly Pick<SourceRef, "name" | "url">[]): { name: string; urls: string[] }[] {
  const byName = new Map<string, Set<string>>();
  for (const source of sources) byName.set(source.name, (byName.get(source.name) ?? new Set()).add(source.url));
  return [...byName].map(([name, urls]) => ({ name, urls: [...urls] }));
}

/** The maker link's name: its visible text first ("View on aersf.com"), then the build it is for. */
export function productLinkName(url: string, build: string): string {
  return `View on ${hostOf(url)}: ${build}`;
}

/** The Source row's link name (the price's page): its visible text (the host) first, then what it is. */
export function priceSourceLinkName(url: string, build: string): string {
  return `${hostOf(url)}: price source for the ${build}`;
}

/** A figure's source link name: the publisher first, then which figure of which build, and when it was checked. */
export function sourceCreditName(source: { name: string; checked: string }, what: string, build: string): string {
  return `${source.name}: ${what} source for the ${build}, checked ${formatDate(source.checked)}`;
}

/**
 * The references' groups by source kind, in the order the page lists them; retailer pages are not reviews. A maker's
 * own page (`maker-page`, `maker-other`) that `groupReferences` does not leave out goes under "Other sources".
 */
export const REFERENCE_GROUPS: readonly { title: string; kinds: readonly ReferenceRef["kind"][] }[] = [
  { title: "Reviews", kinds: ["review"] },
  { title: "Video reviews", kinds: ["video"] },
  { title: "Owner posts", kinds: ["forum"] },
  { title: "Owner reviews on retailers' pages", kinds: ["retailer"] },
  { title: "Other sources", kinds: ["launch-coverage", "other", "maker-page", "maker-other"] },
];

/**
 * The cited sources by group, each group's entries in export order; a group with none is left out. A maker's own page
 * is left out only when every link its entry would render (the page and its archived copy) is already rendered on the
 * page, `rendered` (hrefs as `externalHref` writes them): it adds nothing a reader could not reach (owner, 3 Dec 2026).
 */
export function groupReferences(
  refs: readonly ReferenceRef[],
  rendered: ReadonlySet<string>,
): { title: string; items: ReferenceRef[] }[] {
  const redundant = (r: ReferenceRef) =>
    (r.kind === "maker-page" || r.kind === "maker-other") &&
    [r.url, r.archived].every((href) => href === undefined || rendered.has(externalHref(href)));
  const shown = refs.filter((r) => !redundant(r));
  return REFERENCE_GROUPS.map((g) => ({ title: g.title, items: shown.filter((r) => g.kinds.includes(r.kind)) })).filter(
    (g) => g.items.length > 0,
  );
}

/**
 * The references a bag's page lists: the entries of `references` that the model's own lines (For, Against, Notes and
 * Maker says) cite, in export order. A page only its specs link is not one of them.
 */
export function bagReferences(
  model: PublicModel,
  references: Pick<PublicCatalogue["references"], "reviews" | "launchCoverage">,
): { reviews: ReferenceRef[]; launchCoverage: ReferenceRef[] } {
  const lines = [...model.claims.for, ...model.claims.against, ...model.claims.notes, ...model.makerSays];
  const cited = new Set(lines.flatMap((line) => line.sources.map((source) => source.url)));
  return {
    reviews: references.reviews.filter((r) => cited.has(r.url)),
    launchCoverage: references.launchCoverage.filter((r) => cited.has(r.url)),
  };
}

/** The made-in source link's name: its visible text (the publisher) first, then what it states and when it was checked. */
export function madeInLinkName(made: { source: Pick<SourceRef, "name">; checked: string }, build: string): string {
  return `${made.source.name}: where the ${build} is made, checked ${formatDate(made.checked)}`;
}

/** A reference list entry's link name: the publisher and the page title when on file. */
export function referenceName(source: Pick<SourceRef, "name" | "title">): string {
  return source.title === null ? source.name : `${source.name}: ${source.title}`;
}

export type Range = readonly [number, number];

/** Grams per litre, lowest and highest, across each build class's listed builds; a class with no build is absent. */
export function classRanges(models: readonly PublicModel[]): Partial<Record<BuildClass, Range>> {
  const out: Partial<Record<BuildClass, Range>> = {};
  for (const model of models) {
    const current = out[model.buildClass];
    const own = valuesOf(modelSummary(model).gramsPerLitre);
    if (!own) continue;
    const [low, high] = own;
    out[model.buildClass] = current ? [Math.min(current[0], low), Math.max(current[1], high)] : [low, high];
  }
  return out;
}

/**
 * The fabric strip's "Used by" line for a fabric card's models, grouped by maker line (`makerLine`) in listing order
 * ("Aer City Pack Pro 2 24L and Travel Pack 4 28L; Ctactical CT21 Lite"), so a model made with a second maker is listed
 * under both ("Matador × Carryology"), apart from its brand's own models. Models are not followed by their style: the
 * fabric notes give it (owner, 9 Dec 2026). Empty when there are none.
 */
function makerNames(models: readonly PublicModel[]): string {
  return byMakerLine(models)
    .map(([maker, group]) => `${maker} ${joinAnd(group.map((model) => model.name))}`)
    .join("; ");
}

/**
 * The models with a shell grade in `styles` or of a family in `families`, in the order given. Each model counts once even if several builds match.
 */
export function fabricModels<M extends PublicModel>(
  models: readonly M[],
  styles: readonly string[],
  families: readonly string[] = [],
): M[] {
  return models.filter((model) =>
    model.builds.some((build) => build.shellFabrics.some((fabric) => covers({ styles, families }, fabric))),
  );
}

/** Whether a card names the shell grade itself, or its whole family (`data/materials.yaml` `family`). */
export function covers(
  card: { styles: readonly string[]; families?: readonly string[] | undefined },
  fabric: { style: string; family: string },
): boolean {
  return card.styles.includes(fabric.style) || (card.families ?? []).includes(fabric.family);
}

function byMakerLine<M extends PublicModel>(models: readonly M[]): [string, M[]][] {
  const byMaker = new Map<string, M[]>();
  for (const model of models) byMaker.set(makerLine(model), [...(byMaker.get(makerLine(model)) ?? []), model]);
  return [...byMaker];
}

/**
 * The model's maker line: its brand, then the maker it was made with after "×" when it has one ("Matador ×
 * Carryology"). A collaborator named on a model is a maker of it (F-8).
 */
export function makerLine(model: { brand: string; collab?: string | undefined }): string {
  return model.collab === undefined ? model.brand : `${model.brand} × ${model.collab}`;
}

/** "a", "a and b", "a, b and c". */
export function joinAnd(items: readonly string[]): string {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`;
}

/** The build a model's card shows first: its lightest, then by name and slug. */
/** The single currency of the prices compared on the listing, when there is one. */
export function singleCurrency(models: readonly PublicModel[]): string | null {
  const currencies = new Set(models.flatMap((model) => modelSummary(model).prices.map((price) => price.currency)));
  return currencies.size === 1 ? (currencies.values().next().value ?? null) : null;
}

/** Both sort surfaces read the same range ends and text keys. */
export function cardKeys(model: PublicModel, mixed = false) {
  const summary = modelSummary(model);
  const prices = summary.current.flatMap((b) => sortPrice(b.listPrice, mixed) ?? []);
  return {
    weight: valuesOf(summary.weight),
    capacity: valuesOf(summary.capacity),
    maker: model.brand,
    collab: model.collab,
    fabric: formatFabric(summary.versions[0].fabric),
    fabricSort: summary.fabrics.map(({ value }) => value).join(" / "),
    price: prices.length ? ([Math.min(...prices), Math.max(...prices)] as const) : null,
    gramsPerLitre: valuesOf(summary.gramsPerLitre),
    buildClass: model.buildClass,
  };
}

/**
 * `data-figures`, for a bag of several versions: what the scripts sort and pick by, a version after each `;` and its
 * figures between `|`, in `modelSummary` order; one it has no figure for is blank. The litres are left out, as each version's element holds them
 * (`data-vol`). `fabric` is the fabric as the card names it, and `pounds` the pounds as printed, which only `/bags`
 * writes again (`Figures`). A version the bag's ranges leave out does have its litres here, which tells the script to
 * leave it out too.
 */
export function figuresText(
  model: PublicModel,
  fabric: (build: PublicBuild) => string,
  mixed = false,
  pounds?: (build: PublicBuild) => string,
): string {
  const { versions, current } = modelSummary(model);
  return versions
    .map((b) => {
      const text = fabric(b);
      if (/[;|]/.test(text)) throw new Error(`${b.slug}: a figure's text holds ; or |: ${text}`);
      const figures = [b.slug, b.weightGrams, sortPrice(b.listPrice, mixed) ?? "", b.gramsPerLitre ?? "", text];
      if (pounds) figures.push(pounds(b));
      return [...figures, ...(current.includes(b) ? [] : [b.capacityLitres ?? ""])].join("|");
    })
    .join(";");
}

/**
 * Each fabric's paragraph: on its own page, and on its card where a list has several fabrics. UHMWPE has three cards and
 * an introduction of its own (`FabricIntro`). A new row in `FABRIC_PAGES` needs a paragraph here to build.
 */
export const FABRIC_TEXTS: Readonly<Record<Exclude<FabricPage["id"], "uhmwpe">, string>> = {
  nylon:
    "Bags use nylon 6 or nylon 6,6, in weaves such as packcloth, ripstop and ballistic. CORDURA is a brand of yarn found in several of them. Many bag nylons have a coating on the back to keep water out.",
  "x-pac":
    "Standard X-Pac grades from Dimension-Polyant are a woven face, diagonal X-PLY yarns and a waterproof film pressed into one sheet. VX grades add a polyester taffeta backer, which X-Pac says helps hold stitches.",
  canvas:
    "Canvas can be cotton, polyester or a blend. Some canvas has a wax finish that helps rain bead and run off. On cotton, wax darkens the cloth. Pale creases appear as the wax wears away, and fresh wax renews the finish.",
  ecopak:
    "ECOPAK is Challenge Outdoor’s line of laminated pack fabrics. Standard grades have a woven recycled-polyester face, diagonal CrossPly yarns and a film bonded into one sheet. EPX grades add a ripstop backer on the inside, and EPLX grades leave the film bare. Hybrid grades such as EPLX600 MultiCam are not 100% recycled.",
};

const noteLink = (id: string, section = "") => ({ id, href: fabricPath(id) + section });

/**
 * Each listed grade with a fabric note belongs to a card (D-12). The card links to the note that sources its
 * claims, and `styles` names the catalogue grades it covers for the "Used by" line, or `families` whole families of
 * them, so a later grade needs no entry. Cards carry no claim tag: each
 * text names who makes the claim (owner, 16 Dec 2026). `fabric` is the catalogue fabric its grades map to
 * (`data/materials.yaml`), so the UHMWPE pages show only the UHMWPE cards; a static-site test holds it to the builds.
 */
export const FAMILIES: readonly {
  name: string;
  id: string;
  href: string;
  text: string;
  fabric: Fabric;
  styles: readonly string[];
  families?: readonly string[];
}[] = [
  {
    name: "ULTRA X / ULTRA TX",
    ...noteLink("ultra", "#x-tx"),
    text: "200- or 400-denier face. The TX grades add a 70-denier recycled-polyester ripstop backer. On 23 Oct 2026, Challenge said the backer improves durability and helps hold stitches. It listed the same tear and abrasion figures for ULTRA 200X and ULTRA 200TX, and for ULTRA 400X and ULTRA 400TX.",
    fabric: "uhmwpe",
    styles: ["ULTRA 200X", "ULTRA 200TX", "ULTRA 400X", "ULTRA 400TX"],
  },
  {
    name: "ALUULA Graflyte",
    ...noteLink("graflyte", "#numbers"),
    text: "On 13 Nov 2026, Db Journey described ALUULA Graflyte as a 100% polyethylene monomaterial, UV-resistant, water-resistant and ready to recycle. ALUULA’s May 2024 abrasion and tear figures give no test method.",
    fabric: "uhmwpe",
    styles: ["ALUULA Graflyte"],
  },
  {
    name: "ALPAKA Axodyne",
    ...noteLink("uhmwpe", "#house"),
    text: "ALPAKA describes Axodyne as UHMWPE fibres laid at 0° and 90°, a nylon reinforcing mesh and a TPU film.",
    fabric: "uhmwpe",
    styles: ["Axodyne"],
  },
  {
    name: "ALPAKA Ultradyne",
    ...noteLink("uhmwpe", "#house"),
    text: "A woven face over a reinforcing grid and a backing. ALPAKA gives the face as up to 60% UHMWPE with recycled polyester, the grid as recycled nylon and the backing as recycled PET, with no DWR coating. Its figures are 65 and 80 lb tear strength, 3,600 abrasion cycles and over 200 psi water resistance, with no test methods named.",
    fabric: "uhmwpe",
    styles: [],
    families: ["Ultradyne"],
  },
  {
    name: "DCF",
    ...noteLink("dcf", "#build"),
    text: "Dyneema Composite Fabric (DCF) has straight UHMWPE fibres laid at right angles to each other and bonded to polyester film. Hybrid grades add a woven nylon or polyester face on one side.",
    fabric: "uhmwpe",
    styles: ["5.0 oz Dyneema Composite Fabric"],
    families: ["Dyneema Composite"],
  },
  {
    name: "X-Pac",
    ...noteLink("x-pac", "#build"),
    text: FABRIC_TEXTS["x-pac"],
    fabric: "x-pac",
    styles: [],
    families: ["X-Pac"],
  },
  {
    name: "ECOPAK",
    ...noteLink("ecopak", "#build"),
    text: FABRIC_TEXTS.ecopak,
    fabric: "ecopak",
    styles: [],
    families: ["ECOPAK"],
  },
  {
    name: "Nylon",
    ...noteLink("nylon", "#types"),
    text: FABRIC_TEXTS.nylon,
    fabric: "nylon",
    styles: [],
    families: ["nylon"],
  },
  {
    name: "Polyester",
    ...noteLink("polyester", "#types"),
    text: "Bag polyester is PET, the same polymer as drink bottles and the films inside many laminates. In normal air it takes up 0.4–0.8% water, against 4.0–4.5% for nylon 6,6. It stretches 12–18% before breaking, against 15–28% for nylon, and resists UV better. At the same denier, a polyester yarn is about 9% thinner because the fibre is denser. tomtoc describes its 840D fabric as recycled polyester with GRS certification.",
    fabric: "polyester",
    styles: [],
    families: ["polyester"],
  },
  {
    name: "Canvas",
    ...noteLink("canvas", "#cloth"),
    text: FABRIC_TEXTS.canvas,
    fabric: "canvas",
    styles: [],
    families: ["canvas"],
  },
];

/** D332 sends readers to the full list, even when the card links to a section about one grade. */
export function fabricListPath(id: string): string {
  if (id === "graflyte") return `${fabricPath(id)}#fabric-bags`;
  if (id === "uhmwpe") return UHMWPE_PATH;
  return `${BAGS_PATH}?fabric=${id}`;
}

export function fabricCardUsage(
  models: readonly PublicModel[],
  card: (typeof FAMILIES)[number],
  graflyte: readonly PublicModel[] = [],
) {
  const bags = fabricModels(models, card.styles, card.families);
  // The Graflyte card links to its note's list, which can include other bag types.
  const exact =
    card.id === "graflyte" &&
    bags.length === graflyte.length &&
    bags.every((bag) => graflyte.some((listed) => listed.slug === bag.slug));
  const shown = exact && bags.length > 8 ? bags.slice(0, 6) : bags;
  return { used: makerNames(shown), more: bags.length - shown.length, list: fabricListPath(card.id) };
}
