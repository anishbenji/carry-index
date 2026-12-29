import type { Locator } from "@playwright/test";

/** What a card or a row of `/bags` sorts by: each version's grams, litres and price, null where it has none. */
export interface CardFigures {
  grams: number[];
  litres: number[];
  prices: (number | null)[];
}

/** Read as the page's own script reads them: a bag of one version holds its figures, one of several lists each version's. */
export const cardFigures = (cards: Locator): Promise<CardFigures[]> =>
  cards.evaluateAll((all) =>
    all.map((card) => {
      const price = (text: string | null | undefined) => (text ? Number(text) : null);
      const versions = card
        .getAttribute("data-figures")
        ?.split(";")
        .map((version) => version.split("|"));
      const litres = [card, ...card.querySelectorAll("[data-vol]")].flatMap((el) => el.getAttribute("data-vol") ?? []);
      return {
        grams: versions?.map((version) => Number(version[1])) ?? [Number(card.getAttribute("data-weight-g"))],
        // The volume that sorts comes first, before any size the version expands or compresses to.
        litres: litres.map(Number.parseFloat),
        prices: versions?.map((version) => price(version[2])) ?? [price(card.getAttribute("data-price"))],
      };
    }),
  );
