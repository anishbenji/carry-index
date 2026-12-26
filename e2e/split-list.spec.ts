import { expect, test } from "@playwright/test";
import { ONE_PAGE_LIST } from "./one-page.ts";
import { paged } from "./ready.ts";

const LISTING = "/backpacks/uhmwpe";

test("while the published UHMWPE list fits on one page, the one-page sample is the same page", {
  tag: "@once",
}, async ({ request }) => {
  test.skip(await paged(request, LISTING), "the published list is split, so its own pages have checks of their own");
  const published = await request.get(LISTING);
  const sample = await request.get(ONE_PAGE_LIST);
  expect(published.status()).toBe(200);
  expect(await sample.text()).toBe(await published.text());
  const kept = (response: typeof sample) => {
    // The local server gives two copies of the same bytes different tags.
    const { date: _date, etag: _etag, ...headers } = response.headers();
    return headers;
  };
  expect(kept(sample)).toEqual(kept(published));
});
