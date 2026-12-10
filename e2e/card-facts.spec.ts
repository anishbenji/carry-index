import { expect, test } from "@playwright/test";

test("sourced checklist facts are static and their matching versions have bag-page credits", async ({
  browser,
  baseURL,
}) => {
  const context = await browser.newContext({ javaScriptEnabled: false, ...(baseURL ? { baseURL } : {}) });
  try {
    const page = await context.newPage();
    await page.goto("/uhmwpe-backpacks");
    const checklists = await page.locator("ol.cards > .card").evaluateAll((cards) =>
      cards.map((card) => ({
        href: card.querySelector(".card-link")?.getAttribute("href") ?? "",
        panes: [...card.querySelectorAll(".bp")].map((pane) => ({
          version: pane.getAttribute("data-bp"),
          rows: [...pane.querySelectorAll(".card-checklist > div")].map((row) => ({
            label: row.querySelector("dt")?.textContent,
            value: row.querySelector("dd")?.firstChild?.textContent?.trim(),
            links: row.querySelectorAll("a").length,
          })),
        })),
      })),
    );
    expect(checklists.flatMap(({ panes }) => panes.flatMap(({ rows }) => rows))).toHaveLength(73);
    for (const { href, panes } of checklists) {
      if (panes.every(({ rows }) => rows.length === 0)) continue;
      await page.goto(href);
      const bag = await page.locator(".spec-sheet .bp").evaluateAll((nodes) =>
        nodes.map((pane) => ({
          version: pane.getAttribute("data-bp"),
          rows: [...pane.querySelectorAll(".card-checklist > div")].map((row) => ({
            label: row.querySelector("dt")?.textContent,
            value: row.querySelector("dd")?.firstChild?.textContent?.trim(),
            credits: [...row.querySelectorAll(".sub a")].map((link) => link.getAttribute("href")),
          })),
        })),
      );
      for (const pane of panes) {
        const bagRows = bag.find(({ version }) => version === pane.version)?.rows;
        for (const row of pane.rows) {
          expect(row.links, href).toBe(0);
          const equivalent = bagRows?.find(({ label, value }) => label === row.label && value === row.value);
          expect(equivalent?.credits[0] ?? "", `${href}, ${pane.version}, ${row.label}`).toMatch(/^https:\/\//);
        }
      }
    }
  } finally {
    await context.close();
  }
});
