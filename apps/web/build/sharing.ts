import { createHash } from "node:crypto";
import { existsSync, lstatSync, readFileSync, realpathSync } from "node:fs";
import { basename, join } from "node:path";
import type { PublicModel } from "@cj/schema";
import type { Page } from "@playwright/test";
import { inputReader } from "../../../packages/deploy/src/repo-read.ts";
import { readWalkedEntry, walkTree } from "../../../packages/deploy/src/walk.ts";
import { pagePath } from "../src/content-routes.ts";
import { formatCapacity, formatGrams, formatRange, markEstimate } from "../src/format.ts";
import { makerLine } from "../src/listing-view.ts";
import { bagPath, fabricTitle } from "../src/routes.ts";
import { isEstimated, modelSummary, poundsOf, volumeRange } from "../src/view.ts";
import { blockInlines, inlines } from "./notes.ts";
import type { PageSpec, SharingImage } from "./site.ts";
import { escapeHtml } from "./site.ts";

type Lines = readonly [top: string, name: string, line: string];
const PAGES: Readonly<Record<string, Lines>> = {
  "/": ["", "Carry Journal", "Bags & kit for EDC and travel"],
  "/bags": ["", "Bags", "Bags by type and maker, with the volume of each"],
  "/backpacks": ["Bags", "Backpacks", "Weights, volumes, fabrics and drawings"],
  "/learn": ["", "Learn", "Fabric notes, a fabric comparison and a glossary"],
  "/fabrics": ["", "Fabric notes", "Fibre, yarn, weave, coating, laminate, and the tests behind the numbers"],
  "/fabrics/compare": ["Fabric notes", "Side by side", "Every class in one table, grouped by test method"],
  "/glossary": ["", "Glossary", "The terms these pages use, in plain words"],
  "/journal": ["", "Journal", "Notes on the bags and kit I use every day and when I travel"],
  "/about": ["", "About Carry Journal", ""],
  "/sources": ["", "Sources and thanks", ""],
  "/sources/makers": ["", "Bags by maker", ""],
};

function lines({ file, page }: PageSpec): Lines {
  if (page.kind === "bag") {
    const { current, weight, pounds } = modelSummary(page.model);
    const range = volumeRange(current);
    const volume = range && formatRange(formatCapacity(range[0]), formatCapacity(range[1]));
    const litres = volume && `${markEstimate(volume, isEstimated(page.model))}\n`;
    const grams = formatRange(formatGrams(weight[0].value), formatGrams(weight[1].value));
    return [makerLine(page.model), page.model.name, `${litres ?? ""}${grams} · ${formatRange(...poundsOf(pounds))}`];
  }
  const list = page.kind === "backpacks" && (page.group?.title ?? (page.fabric && fabricTitle(page.fabric)));
  if (list) return ["Bags", list, "Weights, volumes, fabrics and drawings"];
  const fixed = PAGES[pagePath(file)];
  if (fixed) return fixed;
  if (page.kind === "content") {
    const content = page.content;
    if (content.kind === "article") return ["Fabric notes", content.article.title, content.article.subtitle];
    if (content.kind === "post") return ["Journal", content.post.title, ""];
  }
  throw new Error(`${file} has no sharing text`);
}

/**
 * A list's own drawing by its first type, and the drawing's size in px. Any other list has the site's backpack, at 630:
 * these are wider bags, so each is set smaller, to look as large as the backpack and stay clear of the picture's edge.
 */
const LIST_DRAWINGS: Partial<Record<PublicModel["category"], readonly [file: string, size: number]>> = {
  sling: ["bag-sling-paper.svg", 504],
  pouch: ["bag-pouch-paper.svg", 550],
  tote: ["bag-tote-paper.svg", 590],
  duffel: ["bag-duffel-paper.svg", 550],
  messenger: ["bag-messenger-paper.svg", 550],
};
const LINKED = "width:490px;height:540px;right:56px;top:45px";
/** Centred where the backpack is. */
const centred = (size: number) => `width:${size}px;height:${size}px;right:${275 - size / 2}px;top:${315 - size / 2}px`;

function cardHtml([top, name, line]: Lines, bag: boolean, font: string, svg: string, place?: string) {
  const size = bag && name.length > 32 ? 64 : name.length > (bag ? 16 : 12) ? 80 : 96;
  const picture = Buffer.from(svg).toString("base64");
  return `<style>@font-face{font-family:A;src:url(data:font/woff2;base64,${font});font-weight:100 900;font-stretch:62% 125%}
*{box-sizing:border-box;margin:0}body{width:1200px;height:630px;background:#f3f5f4;color:#182739;font-family:A;position:relative;overflow:hidden}
.t{position:absolute;left:72px;top:72px;bottom:64px;width:620px;display:flex;flex-direction:column}
.m{font-size:34px;color:#41536b;font-weight:500}.mid{margin:auto 0}h1{font-size:${size}px;line-height:1.04;font-weight:750;letter-spacing:-.02em;margin:10px 0 22px;text-wrap:balance}
.l{font-size:${bag ? 44 : 34}px;line-height:1.3;color:${bag ? "#182739" : "#41536b"};font-weight:${bag ? 600 : 450};text-wrap:pretty}
.s{font-size:30px;font-weight:700;border-left:6px solid #e8501a;padding-left:16px;line-height:1}
img{position:absolute;right:56px;top:45px;width:420px;height:540px;object-fit:contain}.page .t{width:560px;z-index:1}.page img{width:630px;height:630px;right:-40px;top:0}${place ? `.page img{${place}}` : ""}</style>
<body class="${bag ? "bag" : "page"}"><div class=t><div class=mid>${top ? `<p class=m>${escapeHtml(top)}</p>` : ""}<h1>${escapeHtml(name)}</h1>${line ? `<p class=l>${escapeHtml(line).replaceAll("\n", "<br>")}</p>` : ""}</div><p class=s>${name === "Carry Journal" ? "carryjournal.com" : "Carry Journal"}</p></div><img src="data:image/svg+xml;base64,${picture}">`;
}

const hash = (input: string | Uint8Array) => createHash("sha256").update(input).digest("hex").slice(0, 12);
const redo = "run bun apps/web/build/make-sharing.ts";

interface Card {
  page: string;
  name: string;
  html: string;
  alt: string;
}

/** The sharing drawing of the first bag a post links to; none when it links to no bag. */
function linkedBag(page: PageSpec["page"], pictureOf: ReadonlyMap<string, string | undefined>): string | undefined {
  if (page.kind !== "content" || page.content.kind !== "post") return;
  for (const content of page.content.post.blocks.flatMap(blockInlines))
    for (const inline of inlines(content)) {
      const svg = inline.kind === "link" && pictureOf.get(inline.href.replace(/#.*/, ""));
      if (svg) return svg;
    }
}

export function sharingCards(app: string, pages: readonly PageSpec[], pictures: ReadonlyMap<string, string>) {
  const fontPath = "src/fonts/archivo-latin.woff2";
  const abs = join(app, fontPath);
  const read = readWalkedEntry({ abs, stat: lstatSync(abs), real: join(realpathSync(app), fontPath) }, 63_000);
  if (!read.ok) throw new Error("Cannot read the sharing font");
  const font = Buffer.from(read.bytes).toString("base64");
  const reader = inputReader(app, "build");
  const profile = reader.read("bag-site-paper.svg");
  const cards: Card[] = [];
  const pictureOf = new Map(
    pages.flatMap(({ page }) => {
      if (page.kind !== "bag") return [];
      const drawing = page.drawing?.iso ?? page.drawing?.front;
      return [[bagPath(page.model.slug), pictures.get(drawing?.src ?? "")] as const];
    }),
  );
  for (const spec of pages) {
    const { file, page } = spec;
    if (
      page.kind === "notFound" ||
      (page.kind === "backpacks" && page.fallback) ||
      (page.kind === "bags" && page.number) ||
      spec.sharing !== undefined
    )
      continue;
    const linked = linkedBag(page, pictureOf);
    const own = page.kind === "backpacks" && page.group && LIST_DRAWINGS[page.group.types[0]];
    const generic = own ? reader.read(own[0]) : profile;
    const picture = page.kind === "bag" ? pictureOf.get(bagPath(page.model.slug)) : (linked ?? generic);
    if (!picture) throw new Error(`${file} needs an approved three-quarter or front drawing`);
    const copy = lines(spec);
    const place = own ? centred(own[1]) : linked && LINKED;
    const html = cardHtml(copy, page.kind === "bag", font, picture, place);
    const name = `${file.slice(0, -5).replaceAll("/", "-")}-${hash(html)}.png`;
    const alt = copy.filter(Boolean).join(" · ").replaceAll("\n", " · ");
    cards.push({ page: file, name, html, alt });
  }
  return { cards, sources: [abs, ...reader.files] };
}

/**
 * Draws a card in a 1200 × 630 page. A title whose text does not fit takes the next smaller size, and one that fits at
 * none stops the drawing with its page's name.
 */
export async function drawCard(page: Page, card: Card): Promise<Uint8Array> {
  await page.setContent(card.html);
  const issue = await page.evaluate(async () => {
    const image = document.querySelector("img");
    const column = document.querySelector(".t");
    if (!image || !column) return "incomplete card";
    await image.decode();
    await document.fonts.load("750 96px A");
    await document.fonts.ready;
    if (![...document.fonts].some((face) => face.family === "A" && face.status === "loaded"))
      return "font failed to load";
    const bounds = column.getBoundingClientRect();
    // The profile SVG includes blank paper behind the right edge of the text column.
    const right =
      document.body.className === "page" ? bounds.right : Math.min(bounds.right, image.getBoundingClientRect().left);
    const misfit = () => {
      let bottom = bounds.top;
      for (const element of column.querySelectorAll("p,h1")) {
        const box = element.getBoundingClientRect();
        if (box.top < bottom) return `overlap at ${element.tagName} (${box.top} < ${bottom})`;
        if (box.right > right || element.scrollWidth > element.clientWidth)
          return `horizontal overflow at ${element.tagName} (${box.right} / ${right}, ${element.scrollWidth} / ${element.clientWidth})`;
        bottom = box.bottom;
      }
      return bottom > bounds.bottom ? `vertical overflow (${bottom} > ${bounds.bottom})` : undefined;
    };
    const title = column.querySelector("h1");
    let issue = misfit();
    for (const size of [80, 64]) {
      if (!issue || !title) break;
      if (size >= Number.parseFloat(getComputedStyle(title).fontSize)) continue;
      title.style.fontSize = `${size}px`;
      issue = misfit();
    }
    return issue;
  });
  if (issue) throw new Error(`${card.page}: ${issue}`);
  return page.screenshot();
}

const PICTURE = /^[a-z0-9-]+-[0-9a-f]{12}\.png$/;
/** A card's name, and the name of the picture drawn for it from the raw drawing, before the repository held prepared ones. */
type EarlierPictures = Readonly<Record<string, string>>;
export const earlierList = (folder: string) => `${folder}-from-raw.json`;

/** The pictures still named after raw drawings. An import adds none, so the list only gets shorter; empty, it goes. */
export function earlierPictures(folder: string): EarlierPictures {
  const file = earlierList(folder);
  if (!existsSync(file)) return {};
  const read: unknown = JSON.parse(readFileSync(file, "utf8"));
  const rows = read && typeof read === "object" && !Array.isArray(read) ? Object.entries(read) : [];
  if (!rows.length || !rows.flat().every((name) => typeof name === "string" && PICTURE.test(name)))
    throw new Error(`${basename(file)} is not a list of picture names`);
  return Object.fromEntries(rows);
}

/** What drawing these cards again changes among the `present` pictures, and the list of earlier ones it leaves. */
export function planPictures(present: readonly string[], cards: readonly Card[], earlier: EarlierPictures) {
  const kept = Object.fromEntries(
    cards.flatMap(({ name }) => {
      const picture = earlier[name];
      return picture && present.includes(picture) ? [[name, picture] as const] : [];
    }),
  );
  const used = new Set(cards.map(({ name }) => kept[name] ?? name));
  return {
    missing: cards.filter(({ name }) => !kept[name] && !present.includes(name)),
    obsolete: present.filter((name) => !used.has(name)),
    earlier: kept,
  };
}

export function sharingImages(folder: string, cards: readonly Card[]) {
  const entries = existsSync(folder) ? walkTree(folder, {}, { maxEntries: 10_000 }) : [];
  const remaining = new Map(entries.map((entry) => [entry.path, entry]));
  const images = new Map<string, SharingImage>();
  const assets = new Map<string, Uint8Array>();
  const earlier = earlierPictures(folder);
  const sources: string[] = Object.keys(earlier).length ? [earlierList(folder)] : [];
  const stale = Object.keys(earlier).find((name) => !cards.some((card) => card.name === name));
  if (stale) throw new Error(`${basename(earlierList(folder))} lists ${stale}, which is no page's card, ${redo}`);
  for (const card of cards) {
    const name = earlier[card.name] ?? card.name;
    const entry = remaining.get(name);
    if (entry?.kind !== "file") throw new Error(`missing ${name}, ${redo}`);
    const read = readWalkedEntry(entry, 2 * 1024 * 1024);
    if (!read.ok) throw new Error(`cannot read ${name}, ${redo}`);
    const file = `assets/og-${hash(read.bytes)}.png`;
    const existing = assets.get(file);
    if (existing && Buffer.compare(existing, read.bytes) !== 0)
      throw new Error(`sharing image hash collision at ${file}`);
    assets.set(file, read.bytes);
    images.set(card.page, { file, alt: card.alt });
    sources.push(entry.abs);
    remaining.delete(name);
  }
  if (remaining.size) throw new Error(`unexpected file sharing/${[...remaining.keys()][0]}, ${redo}`);
  return { images, assets, sources };
}
