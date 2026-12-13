import { fileURLToPath } from "node:url";
import type { Page } from "@playwright/test";
import { loadRenderer } from "../apps/web/build/static-site.ts";
import { CATALOGUE } from "../apps/web/test/fixtures.ts";

// The lightest pair tie in grams but differ in printed pounds. Filtering by maker or capacity changes every extreme.
function pack(
  slug: string,
  brand: string,
  litres: number,
  grams: number,
  price: number,
  pounds = Number((grams / 453.59237).toFixed(2)),
) {
  const model = CATALOGUE.models[0];
  const build = model?.builds[0];
  if (!model || !build) throw Error("Missing synthetic pack");
  return {
    ...model,
    slug,
    brand,
    name: slug,
    builds: [
      {
        ...build,
        slug,
        brand,
        name: slug,
        shortName: slug,
        capacityLitres: litres,
        weightGrams: grams,
        gramsPerLitre: Math.round((10 * grams) / litres) / 10,
        imperialWeight: { pounds, asPrinted: null, converted: false },
        listPrice: { amount: price, currency: "USD" },
        otherBuilds: [],
      },
    ],
  };
}

export async function comparisonFixture(page: Page, path: string) {
  const trail = pack("trail", "Trail", 30, 520, 180, 1.15);
  trail.builds.push(...pack("trail-max", "Trail", 30, 800, 190, 1.76).builds);
  const models = [
    trail,
    pack("fold", "Fold", 22, 520, 170, 1.13),
    pack("daily", "Daily", 20, 700, 140),
    pack("budget", "Basic", 23, 730, 90),
    pack("city", "Alpha", 16, 960, 120),
    pack("pro", "Alpha", 20, 1020, 200),
    pack("travel", "Alpha", 35, 1440, 310),
  ];
  const { render } = await loadRenderer(fileURLToPath(new URL("../apps/web/", import.meta.url)));
  const props = { models, drawings: {}, references: CATALOGUE.references };
  const body = render(
    path === "/backpacks" ? { kind: "backpacks", ...props } : { kind: "listing", ...props, section: CATALOGUE.section },
  );
  await page.route(`**${path}*`, async (route) => {
    const response = await route.fetch();
    // The trailing template loads the real backpack filters.
    const html = (await response.text()).replace(/<body>[\s\S]*?(?=<template>|<\/body>)/, () => `<body>${body}`);
    await route.fulfill({ response, body: html });
  });
}
