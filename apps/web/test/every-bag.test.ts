// @vitest-environment node
import { fileURLToPath } from "node:url";
import type { PublicCatalogue, PublicModel } from "@cj/schema";
import { beforeAll, describe, expect, it } from "vitest";
import { everyBagProblems } from "../build/every-bag.ts";
import { MAKER_BAGS_PER_PAGE, MAKER_PAGES } from "../build/maker-lists.ts";
import { articleFromMarkdown, contentPages, SHEETS, withBags } from "../build/notes.ts";
import { assembleSite, sitePages } from "../build/site.ts";
import { loadRenderer } from "../build/static-site.ts";
import { shortAddressRules, TYPE_SECTIONS } from "../src/directory.ts";
import { FAMILIES } from "../src/listing-view.ts";
import { parseMarkdown } from "../src/markdown.ts";
import { BAGS_PER_PAGE, CARDS_IN_HTML, FABRIC_PAGES, TYPE_GROUPS } from "../src/routes.ts";
import { CATALOGUE } from "./fixtures.ts";
import { PHOTO } from "./photo-fixture.ts";

const app = fileURLToPath(new URL("../", import.meta.url));
const [, BAG] = CATALOGUE.models as [PublicModel, PublicModel];
const [VERSION] = BAG.builds as [PublicModel["builds"][number]];

// Whichever they are: a fabric with both a backpack list and makers' pages, and a list shared by two types.
const FABRIC = FABRIC_PAGES.map(({ id }) => id).find((id) => MAKER_PAGES.includes(id)) as "nylon";
const SHARED = TYPE_GROUPS.find(({ types }) => types.length > 1) as (typeof TYPE_GROUPS)[number];
const [MAIN, SECOND] = SHARED.types as unknown as [PublicModel["category"], PublicModel["category"]];
const LIST = `/${TYPE_SECTIONS[MAIN].id}`;
const LIST_FILE = `${TYPE_SECTIONS[MAIN].id}.html`;

const made = (category: PublicModel["category"], i: number, more: Partial<PublicModel> = {}): PublicModel => {
  const slug = `made-${category}-${String(i).padStart(3, "0")}`;
  return {
    ...BAG,
    category,
    slug,
    name: `Made ${category} ${i}`,
    brand: i % 2 ? "Alder" : "Birch",
    builds: [version(slug, "one", i)],
    ...more,
  };
};
const OTHERS = (CATALOGUE.models[0] as PublicModel).builds.flatMap(({ otherBuilds }) => otherBuilds);
const version = (slug: string, key: string, i: number) => ({
  ...VERSION,
  slug: `${slug}-${key}`,
  name: key,
  shortName: key,
  weightGrams: 500 + i,
  fabric: FABRIC,
  shellFabrics: [{ style: "Plain weave", family: FABRIC }],
});
const many = (category: PublicModel["category"], count: number) =>
  Array.from({ length: count }, (_, i) => made(category, i + 1));

// A full page of a list and one more, and enough bags for a second page of /bags and of the makers' page.
const MODELS: PublicModel[] = [
  ...many("backpack", CARDS_IN_HTML + 1),
  ...many(MAIN, BAGS_PER_PAGE - 10),
  ...many(SECOND, 3),
  // Every fabric with a list has a bag, as its note links to the list.
  ...FABRIC_PAGES.filter(({ id }) => id !== FABRIC).map(({ id }, i) => {
    const slug = `made-backpack-${100 + i}`;
    const build = { ...version(slug, "one", i), fabric: id, shellFabrics: [{ style: "Plain weave", family: id }] };
    return made("backpack", 100 + i, { builds: [build as PublicModel["builds"][number]] });
  }),
  // One made with a second maker and of a volume of its own, and one of two versions.
  made("backpack", 50, {
    collab: "Cedar",
    builds: [{ ...version("made-backpack-050", "one", 50), capacityLitres: 99 }],
  }),
  made("backpack", 51, {
    builds: [version("made-backpack-051", "one", 51), version("made-backpack-051", "two", 52)],
  }),
];

const BACKPACKS = MODELS.filter(({ category }) => category === "backpack").length;

const PHOTO_LINK = `<a href="${PHOTO.paths.webp_large}">`;
const SOURCES = [parseMarkdown("[Source](https://example.com/1)")];
const note = {
  sources: SOURCES.map(([block]) => (block && "content" in block ? block.content : [])),
  written: "1 Jan 2000",
};
/** The sections of a fabric's note that the lists' cards link to. */
const sectionsOf = (path: string) =>
  [...new Set(FAMILIES.flatMap(({ href }) => (href.startsWith(`${path}#`) ? [href.slice(path.length + 1)] : [])))]
    .filter((id) => id !== "fabric-bags")
    .map((id) => `## ${id} {#${id}}\n\nText.`);

let files: ReadonlyMap<string, string>;
beforeAll(async () => {
  const { render } = await loadRenderer(app);
  const catalogue: PublicCatalogue = { ...CATALOGUE, models: MODELS, listing: [] };
  const articles = SHEETS.filter(({ parent }) => parent === undefined).map((sheet) =>
    articleFromMarkdown(
      sheet,
      `# ${sheet.label}\n\nA subtitle\n\nThe lede.\n\n${["## First {#first}\n\nText.", ...sectionsOf(sheet.path)].join("\n\n")}`,
      note,
    ),
  );
  const pages = [
    ...sitePages(catalogue),
    ...contentPages({ articles: withBags(articles, MODELS), files: [], figures: new Map() }, catalogue),
  ];
  ({ files } = assembleSite({
    testWithoutBagSheet: true,
    pages,
    renderBody: render,
    css: "p{}",
    headers: "/*\n  Content-Security-Policy: default-src 'none'\n",
    directorySrc: "/assets/bags-abcdefgh.js",
    numberedBagsSrc: "/assets/numbered-bags-abcdefgh.js",
    largeListSrc: "/assets/large-list-abcdefgh.js",
    largeCombinedSrc: "/assets/large-combined-abcdefgh.js",
    redirects: shortAddressRules(
      MODELS,
      [],
      pages.map(({ file }) => file),
    ),
  }));
}, 60_000);

/** The faults found once `change` has been made to a file of the site, which must have changed it. */
function faults(file: string, change: (html: string) => string, models: readonly PublicModel[] = MODELS): string[] {
  const before = files.get(file);
  if (before === undefined) throw new Error(`the made-up site has no ${file}`);
  const after = change(before);
  expect(after, file).not.toBe(before);
  return everyBagProblems(new Map([...files, [file, after]]), models);
}
/** A change of the first place a pattern matches, or of every one with `g`. */
const swap = (from: RegExp | string, to: string) => (html: string) => html.replace(from, to);
const withLink = (link: string) => swap("</main>", `${link}x</a></main>`);

it("finds nothing wrong with a site that has every bag in its place", () => {
  for (const file of ["bags/page/2.html", `backpacks/${FABRIC}/page/2.html`, `fabrics/${FABRIC}-makers/page/2.html`])
    expect([...files.keys()]).toContain(file);
  expect(everyBagProblems(files, MODELS)).toEqual([]);
});

describe("a bag is once in each list it belongs to", () => {
  const card = /<li class="card"[^>]* data-model="made-backpack-001"/;

  it("on the list's own pages", () => {
    expect(faults("backpacks.html", swap(card, '<li class="card"'))).toContain(
      "/backpacks leaves out /bags/made-backpack-001",
    );
    expect(faults("backpacks.html", swap('data-model="made-backpack-001"', 'data-model="made-backpack-002"'))).toEqual(
      expect.arrayContaining([
        "/backpacks leaves out /bags/made-backpack-001",
        "/backpacks has /bags/made-backpack-002 2 times",
      ]),
    );
    expect(faults("backpacks.html", swap(/made-backpack-001/g, `made-${MAIN}-001`))).toContain(
      `/backpacks has /bags/made-${MAIN}-001, which doesn't belong there`,
    );
  });

  it("when a card is on a page of the list a second time", () => {
    const first = /<li class="card"(?:(?!<li class="card")[\s\S])*/.exec(files.get("backpacks.html") ?? "")?.[0] ?? "";
    const slug = / data-model="([^"]*)"/.exec(first)?.[1];
    const again = faults("backpacks/page/2.html", swap('<li class="card"', `${first}<li class="card"`));
    expect(again).toContain(`/backpacks has /bags/${slug} 2 times`);
  });

  it("in a fabric's list, by the fabric of its versions", () => {
    const others = MODELS.map((model) =>
      model.slug === "made-backpack-001"
        ? { ...model, builds: model.builds.map((build) => ({ ...build, fabric: "x" as "nylon" })) }
        : model,
    );
    expect(everyBagProblems(files, others)).toContain(
      `/backpacks/${FABRIC} has /bags/made-backpack-001, which doesn't belong there`,
    );
  });

  it("with the links to the list's other pages", () => {
    const link = /<li id="bag-made-backpack-051"><a href="[^"]*">/;
    expect(faults("backpacks.html", swap(link, "<li>"))).toEqual([
      "/backpacks with its links to other pages leaves out /bags/made-backpack-051",
    ]);
  });

  it("with the data the list's other cards are made from", () => {
    const index = [...files.keys()].find((file) => file.includes("later-index")) ?? "";
    const found = faults(index, swap(/\["made-[a-z]+-\d+"/, '["made-other"'));
    expect(found).toHaveLength(2);
    for (const fault of found) expect(fault).toMatch(/ with its data file (?:leaves out|has \/bags\/made-other,)/);
    const without = new Map([...files].filter(([file]) => file !== index));
    expect(everyBagProblems(without, MODELS).join("\n")).toMatch(/with its data file leaves out/);
    // The list itself must name the file: the page can name it elsewhere.
    const elsewhere = swap(/(<ol class="cards"[^>]*?)( data-later="[^"]*")([\s\S]*<\/ol>)/, "$1$3<i$2></i>");
    expect(faults("backpacks.html", elsewhere).join("\n")).toMatch(/^\/backpacks with its data file leaves out/);
  });

  it("in the comparison table, on its own page or the list's", () => {
    const row = /<tr(?=[^>]* data-model="made-backpack-001")[^>]*>/;
    expect(faults("backpacks/compare.html", swap(row, "<tr>"))).toEqual([
      "the comparison table on /backpacks/compare leaves out /bags/made-backpack-001",
    ]);
  });

  it("on /bags, under its own type", () => {
    const row = new RegExp(`<li id="bag-made-${SECOND}-001"[^>]*>`);
    const last = [...files.keys()].filter((file) => /^bags(?:\/page\/\d+)?\.html$/.test(file)).at(-1) ?? "";
    expect(faults(last, swap(row, "<li>"))).toContain(`/bags leaves out /bags/made-${SECOND}-001`);
    const moved = swap(`<section id="${TYPE_SECTIONS[SECOND].id}"`, '<section id="elsewhere"');
    expect(faults(last, moved)).toContain(`/${last.slice(0, -5)} has /bags/made-${SECOND}-001 under another type`);
  });

  it("under each of its makers on a fabric's makers' pages", () => {
    const file = `fabrics/${FABRIC}-makers.html`;
    const where = `/fabrics/${FABRIC}-makers, under one of its makers,`;
    const all = [...files].filter(([name]) => name.startsWith(`fabrics/${FABRIC}-makers`));
    // The bag made with a second maker is under both, so a link is missing where either is taken away.
    const links = all.flatMap(([name, html]) => (html.match(/\/bags\/made-backpack-050"/g) ?? []).map(() => name));
    expect(links).toHaveLength(2);
    for (const name of new Set(links))
      expect(faults(name, swap(/\/bags\/made-backpack-050"/, '/bags"'))).toContain(
        `${where} leaves out /bags/made-backpack-050`,
      );
    const list = /<section class="part"><h2[\s\S]*?<\/section>/.exec(files.get(file) ?? "")?.[0] ?? "";
    expect(
      faults(
        `fabrics/${FABRIC}-makers/page/2.html`,
        swap('<section class="part">', `${list}<section class="part">`),
      ).join("\n"),
    ).toContain(`${where} has /bags/made-`);
  });

  it("under each of its makers on the list of makers", () => {
    expect(faults("sources/makers.html", swap(/<li>Cedar:[\s\S]*?<\/a>/, ""))).toEqual([
      "/sources/makers, for each maker, leaves out /bags/made-backpack-050 (Cedar)",
    ]);
  });

  it("under a maker whose name has a tag inside it", () => {
    const named = (name: string) => faults("sources/makers.html", swap("<li>Cedar:", `<li>${name}:`));
    expect(named('<b title="Alder">Ce<i>da</i></b>r')).toEqual([]);
    expect(named("<b>Ce<i>d</i></b>r")).toContain(
      "/sources/makers, for each maker, leaves out /bags/made-backpack-050 (Cedar)",
    );
  });

  it("under a maker with more bags than a makers' page holds, whose note may name one listed on another page", () => {
    const base = `fabrics/${FABRIC}-makers`;
    const found = (count: number) => {
      const links = Array.from({ length: count }, (_, i) => `<a href="/bags/made-tote-${String(i).padStart(3, "0")}">`);
      const last = links.pop();
      const pages = new Map([
        [`fabrics/${FABRIC}.html`, ""],
        [`${base}.html`, `<h2 id="alder">Alder</h2>${last}${links.join("")}`],
        [`${base}/page/2.html`, `<h2 id="alder">Alder</h2>${last}`],
      ]);
      const models = Array.from({ length: count }, (_, i) => made("tote", i, { brand: "Alder" }));
      return everyBagProblems(pages, models).filter((fault) => fault.startsWith(`/${base}, under`));
    };
    expect(found(MAKER_BAGS_PER_PAGE + 1)).toEqual([]);
    expect(found(MAKER_BAGS_PER_PAGE)).toEqual([
      `/${base}, under one of its makers, has /bags/made-tote-${MAKER_BAGS_PER_PAGE - 1} 2 times`,
    ]);
  });

  it("when the list has no page at all", () => {
    const without = new Map([...files].filter(([file]) => file !== LIST_FILE));
    expect(everyBagProblems(without, MODELS)).toContain(`${LIST} has no page`);
  });
});

describe("a count is the number of bags there", () => {
  it("on Home", () => {
    expect(faults("index.html", swap(/(<a href="\/backpacks"><b>)\d+/, "$11"))).toEqual([
      `Home: its count of /backpacks says 1, not ${BACKPACKS}`,
    ]);
  });

  it("beside each list, on every page of it", () => {
    expect(faults(`${LIST.slice(1)}/page/2.html`, swap(/(data-count>)\d+/, "$11"))).toEqual([
      `${LIST}/page/2: its count says 1, not ${BAGS_PER_PAGE - 7}`,
    ]);
    expect(faults("bags.html", swap(/data-count/, "data-gone"))).toEqual([
      `/bags: its count says NaN, not ${MODELS.length}`,
    ]);
  });

  it("on a volume button", () => {
    const button = /(<button [^>]*data-volume="20-24"[^>]*>)([^<]*)\((\d+)\)<\/button>/;
    const says = (shown: string) => [`/backpacks: its 20-24 L button says ${shown}, not ${BACKPACKS - 1}`];
    expect(faults("backpacks.html", swap(button, "$1$2(1)</button>"))).toEqual(says("1"));
    expect(faults("backpacks.html", swap(button, ""))).toEqual(says("NaN"));
    expect(faults("backpacks.html", swap(button, "$1$2<span>($3)</span></button>"))).toEqual(says("NaN"));
    // A list of one volume has no buttons, as they would narrow nothing.
    const other = '<button type="button" data-volume="20-24" aria-pressed="false">20–24 L (3)</button>';
    expect(faults(LIST_FILE, swap("<section ", `${other}<section `))).toEqual([
      `${LIST}: its 20-24 L button says 3, not 0`,
    ]);
  });

  it("of a bag's versions", () => {
    expect(faults("bags/made-backpack-051.html", swap(">2 versions ", ">3 versions "))).toEqual([
      "/bags/made-backpack-051: its count of versions says 3, not 2",
    ]);
    for (const [from, to] of [
      [">2 versions ", ">"],
      ['<p class="lede">2', '<p class="lede"><span>2</span>'],
    ] as const)
      expect(faults("bags/made-backpack-051.html", swap(from, to)), to).toEqual([
        "/bags/made-backpack-051: its count of versions says NaN, not 2",
      ]);
    expect(faults("bags/made-backpack-001.html", swap(">1 version ", ">"))).toEqual([
      "/bags/made-backpack-001: its count of versions says NaN, not 1",
    ]);
  });

  it("of a bag's versions, left out where the one listed is compared with others", () => {
    const compared = MODELS.map((model) =>
      model.slug === "made-backpack-001"
        ? { ...model, builds: model.builds.map((build) => ({ ...build, otherBuilds: OTHERS })) }
        : model,
    );
    expect(faults("bags/made-backpack-001.html", swap(">1 version ", ">"), compared)).toEqual([]);
  });
});

describe("a link reaches what it names", () => {
  const page = "about.html";
  const wrong = (href: string, models?: readonly PublicModel[]) =>
    faults(page, withLink(`<a class="a > b" href="${href}">`), models).map((fault) =>
      fault.replace(/^\/about: a link of \d+ characters /, ""),
    );

  it("a page, a file, or an outside address", () => {
    expect(wrong("/bags/made-backpack-999")).toEqual(["goes to a page or file the site doesn't have"]);
    expect(wrong("/bags/made-backpack-001.html")).toEqual(["goes to a page or file the site doesn't have"]);
    expect(wrong("https://carryjournal.com/nowhere")).toEqual(["goes to a page or file the site doesn't have"]);
    expect(wrong("/drawings/none.svg?v=1")).toEqual(["goes to a page or file the site doesn't have"]);
    for (const bad of ["http://[", "/%zz", "#%zz"]) expect(wrong(bad), bad).toEqual(["can't be read"]);
    for (const right of ["/bags/made-backpack-001", "https://example.com/any", "mailto:reader@example.com"])
      expect(wrong(right), right).toEqual([]);
    const drawn = new Map([...files, [page, `${files.get(page)}<a href="/drawings/one.svg?v=1">x</a>`]]);
    expect(everyBagProblems(drawn, MODELS, new Set(["drawings/one.svg"]))).toEqual([]);
  });

  it("a photo only when a bag's record has it", () => {
    expect(faults(page, withLink(PHOTO_LINK))).toHaveLength(1);
    const pictured = MODELS.map((model, i) => (i === 0 ? { ...model, photos: [PHOTO] } : model));
    expect(faults(page, withLink(PHOTO_LINK), pictured)).toEqual([]);
  });

  it("a place on a page, and on its own", () => {
    expect(wrong("/backpacks#nowhere")).toEqual(["goes to a place /backpacks doesn't have"]);
    expect(wrong("#nowhere")).toEqual(["goes to a place /about doesn't have"]);
    for (const right of ["/backpacks#packs", "#main"]) expect(wrong(right), right).toEqual([]);
  });

  it("a version only when it is one of that bag's", () => {
    const none = (slug: string) => [`names a version /bags/${slug} doesn't have`];
    expect(wrong("/bags/made-backpack-051#v-made-backpack-051-two")).toEqual([]);
    expect(wrong("/bags/made-backpack-051#v-made-backpack-051-three")).toEqual(none("made-backpack-051"));
    expect(wrong("/bags/made-backpack-051#v-made-backpack-001-one")).toEqual(none("made-backpack-051"));
    // A bag of one version has no place for it on its page.
    expect(files.get("bags/made-backpack-001.html")).not.toContain("v-made-backpack-001-one");
    expect(wrong("/bags/made-backpack-001#v-made-backpack-001-one")).toEqual([]);
    expect(wrong("/bags/made-backpack-001#v-made-backpack-001-two")).toEqual(none("made-backpack-001"));
  });

  it("a version of several only when its page can open it", () => {
    const gone = faults("bags/made-backpack-051.html", swap(/id="#?v-made-backpack-051-two"/g, 'id="gone"'));
    expect(gone.join("\n")).toMatch(/characters names a version \/bags\/made-backpack-051 doesn't have/);
  });

  it("a filter only when it leaves a bag showing", () => {
    for (const right of [`/bags?fabric=${FABRIC}`, `${LIST}#type=${SECOND}`]) expect(wrong(right), right).toEqual([]);
    expect(wrong("/bags?fabric=none")).toEqual(["filters /bags down to nothing"]);
    expect(wrong("/bags?colour=red")).toEqual(["filters /bags down to nothing"]);
    expect(wrong(`/backpacks#type=${SECOND}`)).toEqual(["filters /backpacks down to nothing"]);
    expect(wrong(`/learn?fabric=${FABRIC}`)).toEqual(["filters /learn down to nothing"]);
  });

  it("the bag of its row, and the page of its number", () => {
    const row = /(<li class="card"[^>]* data-model="made-backpack-001"[\s\S]*?href="\/bags\/made-backpack-)001/;
    expect(faults("backpacks.html", swap(row, "$1002"))).toEqual([
      "/backpacks: the row of /bags/made-backpack-001 opens another page",
    ]);
    expect(faults(`${LIST.slice(1)}/compare.html`, swap(`href="${LIST}/page/2"`, `href="${LIST}/page/3"`))).toEqual([
      `${LIST}/compare: its link to page 2 goes elsewhere`,
    ]);
  });

  it("through a short address, which also goes somewhere", () => {
    const short = TYPE_SECTIONS[SECOND].id;
    expect(wrong(`/${short}`)).toEqual([]);
    expect(faults("_redirects", swap(`/${short} ${LIST}`, `/${short} /nowhere`))).toContain(
      `/${short}: where it forwards to goes to a page or file the site doesn't have`,
    );
    // A type whose last bag has gone still answers, at its list without a filter. A page no longer links to it so.
    const none = `/gone ${LIST}#type=${SECOND} 302`;
    const left = MODELS.filter(({ category }) => category !== SECOND);
    const found = everyBagProblems(new Map([...files, ["_redirects", none]]), left);
    expect(found.filter((fault) => fault.includes("forwards"))).toEqual([]);
    expect(wrong(`${LIST}#type=${SECOND}`, left)).toContain(`filters ${LIST} down to nothing`);
  });

  it("and no page's links go unread", () => {
    expect(faults("404.html", swap(/<a /g, "<b "))).toEqual(["/404 has no links"]);
  });
});
