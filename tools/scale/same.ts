/**
 * Checks that two built copies of the same catalogue show a reader the same thing: the built pages' words and links, and,
 * in a browser, the status line, address, order, versions and full markup of every card for a range of choices.
 *
 *   bun tools/scale/same.ts <before> <after>
 */
import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import type { Page } from "@playwright/test";
import { chromium } from "@playwright/test";
import { serve } from "./serve.ts";

const [before = "", after = ""] = process.argv.slice(2).filter((arg) => arg !== "--grown");
/** For copies of more bags than today's: the two known differences below are taken out of both sides. */
const grown = process.argv.includes("--grown");
const sites = [before, after].map((copy) => join(resolve(copy), "apps/web/dist/client"));
let wrong = 0;
const report = (what: string, a: string, b: string) => {
  if (a === b) return;
  wrong++;
  let at = 0;
  while (a[at] === b[at]) at++;
  console.log(`DIFFERENT ${what}\n  before …${a.slice(Math.max(0, at - 60), at + 140)}\n  after  …${b.slice(Math.max(0, at - 60), at + 140)}`);
};

// 1. The pages without scripts: every word and link, in order. Known, listed differences are taken out of both.
const words = (html: string) =>
  html
    .replace(/<script[\s\S]*?<\/script>|<style>[\s\S]*?<\/style>|<template[\s\S]*?<\/template>/g, "")
    // Links to bags on other pages: only today's bags keep theirs, and only where an old address can lead.
    .replace(grown ? /<ul data-other[\s\S]*?<\/ul>/g : /$^/, "")
    // The fabric lines name the page's own bags on a list of over 60.
    .replace(grown ? /<p class="used">[\s\S]*?(?:<\/p>|(?=<\/div>))/g : /$^/, "")
    // The chart files' names.
    .replace(/assets\/(?:weight-(?:still|chart)|summary|rules)-[\w-]+/g, "assets/file")
    .replace(/<a[^>]* href="([^"]*)"[^>]*>/g, "[$1]")
    .replace(/<img[^>]* src="([^"]*)"[^>]*>/g, "[$1]")
    .replace(/<[^>]+>/g, "")
    .replace(/\s+/g, " ");
const pages = (dir: string, at = ""): string[] =>
  readdirSync(join(dir, at), { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? pages(dir, join(at, e.name)) : e.name.endsWith(".html") ? [join(at, e.name)] : [],
  );
const [first = "", second = ""] = sites;
const list = pages(first);
report("the list of pages", pages(first).sort().join(), pages(second).sort().join());
for (const page of list) report(page, words(readFileSync(join(first, page), "utf8")), words(readFileSync(join(second, page), "utf8")));
console.log(`${list.length} pages compared`);

// 2. The filters, with scripts.
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM ?? "/opt/pw-browsers/chromium" });
const open = await Promise.all(sites.map((site) => serve(site)));
const contexts = await Promise.all(open.map(() => browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1280, height: 900 } })));
const state = async (page: Page) => {
  await page.waitForFunction(
    () => {
      const count = document.querySelector("[data-count]")?.textContent ?? "";
      return !/ing…/.test(count) && !document.querySelector(".cards > li:not(:has(.card-body > *))") && document.querySelector<HTMLElement>("[data-facets]")?.dataset.ready === "";
    },
    undefined,
    { timeout: 60_000 },
  );
  return page.evaluate(() => ({
    status: document.querySelector("[data-count]")?.textContent ?? "",
    address: location.pathname + location.search + location.hash,
    title: `${document.title} | ${document.querySelector("h1")?.textContent}`,
    pages: [...document.querySelectorAll<HTMLAnchorElement>("[data-pages] a:not([hidden])")].map((a) => a.pathname + a.search + (a.ariaCurrent ?? "")).join(),
    cards: [...document.querySelectorAll<HTMLElement>(".cards > li:not([hidden])")].map((card) => {
      const copy = card.cloneNode(true) as HTMLElement;
      // Airline results fill in as a card nears the screen, and their figures now travel on the card.
      for (const af of copy.querySelectorAll<HTMLElement>(".af")) { af.replaceChildren(); af.hidden = false; delete af.dataset.counts; }
      const read = (el: Element): string =>
        `<${el.tagName} ${[...el.attributes].map((a) => `${a.name}="${a.value}"`).sort().join(" ")}>${[...el.childNodes].map((n) => (n instanceof Element ? read(n) : n.textContent)).join("")}</>`;
      const chosen = [...card.querySelectorAll<HTMLInputElement>("input:checked")].map((input) => input.value).join();
      return `${chosen}${read(copy)}`;
    }),
  }));
};
const VISITS = [
  "/backpacks?fabric=x-pac", "/backpacks?fabric=uhmwpe,nylon&style=daypack", "/backpacks?volume=20-24&sort=price-asc",
  "/backpacks?sort=weight-desc", "/backpacks?sort=capacity-asc", "/backpacks?sort=capacity-desc", "/backpacks?sort=maker-asc",
  "/backpacks?sort=gpl-asc", "/backpacks?sort=fabric-asc", "/backpacks?maker=aer", "/backpacks?maker=aer,nobody&fabric=ultra",
  "/backpacks?build=packable&carry=hand", "/backpacks/page/2?fabric=x-pac", "/backpacks/page/3", "/backpacks?volume=46-",
  "/backpacks#bag-tortuga-superlite-backpack", "/backpacks/page/2#bag-aer-city-pack-2", "/backpacks?volume=998-999",
  "/slings?type=crossbody", "/slings#type=crossbody", "/slings?volume=0-9&sort=weight-desc", "/slings?fabric=ultra", "/slings/page/2", "/backpacks/uhmwpe?sort=price-asc", "/bags?type=pouch",
];
for (const visit of VISITS) {
  const [a, b] = await Promise.all(open.map(async ({ origin }, i) => {
    const page = await (contexts[i] as (typeof contexts)[number]).newPage();
    page.on("pageerror", (error) => { wrong++; console.log(`ERROR ${visit} ${error.message}`); });
    await page.goto(origin + visit);
    const out = await state(page);
    await page.close();
    return out;
  }));
  if (!a || !b) continue;
  for (const key of ["status", "address", "title", "pages"] as const) report(`${visit}: ${key}`, a[key], b[key]);
  report(`${visit}: number of cards`, String(a.cards.length), String(b.cards.length));
  // With nothing chosen, the data the filters read (never shown) has not been asked for yet.
  const shown = (card = "") =>
    /[?]|#type/.test(visit) ? card : card.replace(/ data-(?:figures|t|vol|weight-g|weight-max|capacity-l|capacity-max|price|gpl|fabric-sort)="(?:[^"]|"(?=[^ >]))*"/g, "");
  a.cards.forEach((card, i) => report(`${visit}: card ${i + 1}`, shown(card), shown(b.cards[i])));
}
console.log(`${VISITS.length} choices compared; ${wrong} difference(s)`);
await browser.close();
process.exit(wrong ? 1 : 0);
