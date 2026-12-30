import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Page } from "@playwright/test";
import { loadRenderer } from "../apps/web/build/static-site.ts";
import type { DrawingSet } from "../apps/web/src/drawings.ts";
import { FABRIC_PAGES } from "../apps/web/src/routes.ts";
import { DRAWINGS } from "../apps/web/test/drawing-tables.ts";
import { CATALOGUE } from "../apps/web/test/fixtures.ts";

function pack(slug: string, brand: string, litres: number, grams: number, price: number, pounds?: number) {
  const model = CATALOGUE.models[0];
  const base = model?.builds[0];
  if (!model || !base) throw Error("Missing synthetic pack");
  const identity = { slug, brand, name: slug };
  const build = {
    ...base,
    ...identity,
    shortName: slug,
    capacityLitres: litres,
    weightGrams: grams,
    gramsPerLitre: Math.round((10 * grams) / litres) / 10,
    imperialWeight: { pounds: pounds ?? Number((grams / 453.59237).toFixed(2)), asPrinted: null, converted: false },
    listPrice: { amount: price, currency: "USD" },
    otherBuilds: [],
  };
  return { ...model, ...identity, builds: [build] };
}

export function comparisonModels(): typeof CATALOGUE.models {
  const trail = pack("trail", "Trail", 30, 520, 180, 1.15);
  trail.builds.push(...pack("trail-max", "Trail", 30, 800, 190, 1.76).builds);
  return [
    trail,
    pack("fold", "Fold", 22, 520, 170, 1.13),
    pack("daily", "Daily", 20, 700, 140),
    pack("budget", "Basic", 23, 730, 90),
    pack("city", "Alpha", 16, 960, 120),
    pack("pro", "Alpha", 20, 1020, 200),
    pack("travel", "Alpha", 35, 1440, 310),
  ];
}

// Synthetic short lists include an inline table even when their host has numbered cards and no table.
// They take the short fabric lists' sheet: the page's policy allows only a sheet some page is served.
export function inlineTableSheet(): string {
  return readFileSync(new URL("../apps/web/dist/client.sheets/fabric-list.css", import.meta.url), "utf8");
}

export async function comparisonFixture(
  page: Page,
  path: string,
  models = comparisonModels(),
  drawings: Record<string, DrawingSet> = {},
) {
  const { render } = await loadRenderer(fileURLToPath(new URL("../apps/web/", import.meta.url)));
  const props = { models, drawings, references: CATALOGUE.references };
  const body = render({ kind: "backpacks", ...props, ...(path !== "/backpacks" && { fabric: FABRIC_PAGES[0] }) });
  await page.route(`**${path}*`, async (route) => {
    const response = await route.fetch();
    const html = (await response.text())
      .replace(/<style>[\s\S]*?<\/style>/, () => `<style>${inlineTableSheet()}</style>`)
      .replace(/<body>[\s\S]*?(?=<template>|<\/body>)/, () => `<body>${body}`);
    await route.fulfill({ response, body: html });
  });
}

/** A made-up bag on a built bag page, which lends its styles: `host` names a bag whose page ships the rules tested. */
export async function bagPageFixture(
  page: Page,
  model: (typeof CATALOGUE.models)[number],
  host = Object.keys(DRAWINGS)[0],
) {
  const { render } = await loadRenderer(fileURLToPath(new URL("../apps/web/", import.meta.url)));
  const body = render({ kind: "bag", model, drawing: undefined, references: CATALOGUE.references });
  const shell = `/bags/${host}`;
  await page.route(`**/bags/${model.slug}*`, async (route) => {
    const response = await route.fetch({ url: new URL(shell, route.request().url()).href });
    if (!response.ok()) throw new Error(`no built bag page at ${shell} to hold the made-up bag`);
    const html = (await response.text()).replace(/<body>[\s\S]*?(?=<template>|<\/body>)/, () => `<body>${body}`);
    await route.fulfill({ response, body: html });
  });
}
