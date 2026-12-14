import type { Server } from "node:http";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { expect, test } from "@playwright/test";
import { drawingAddress } from "../apps/web/build/drawings.ts";
import { drawingViews } from "../apps/web/src/drawing-scale.ts";
import { exportedDrawingSets } from "./drawing-catalogue.ts";

const BAG = "ula-cicada-22l";
const SETS = exportedDrawingSets();
const [[, front] = ["", { src: "" }]] = drawingViews(SETS[BAG]);
const address = front.src;
const [file = ""] = address.split("?");
const OLD =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 7 7" width="7" height="7"><path d="M0 0H7V7Z"/></svg>';
const oldAddress = drawingAddress(file.slice(1), OLD);

// The built site behind a server of the test's own, which can serve an earlier build of it: Playwright's `route` turns
// the browser's cache off, and the suite's server has one build.
let server: Server;
let origin = "";
let redrawn = false;
const drawingRequests: string[] = [];

test.beforeAll(async ({ baseURL }) => {
  server = createServer(async (request, response) => {
    const reply = await fetch(`${baseURL}${request.url}`);
    let body = Buffer.from(await reply.arrayBuffer());
    if (request.url?.startsWith(file)) {
      drawingRequests.push(request.url);
      if (!redrawn) body = Buffer.from(OLD);
    } else if (!redrawn && request.url === `/bags/${BAG}`) {
      body = Buffer.from(body.toString("utf8").replaceAll(address, oldAddress));
    }
    for (const name of ["content-type", "cache-control"]) {
      const value = reply.headers.get(name);
      if (value) response.setHeader(name, value);
    }
    response.writeHead(reply.status).end(body);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

test.afterAll(() => {
  server.closeAllConnections();
  server.close();
});

test("a reader with the old drawing in cache sees the new one on the next visit after a redraw", async ({ page }) => {
  const shown = () =>
    page
      .locator(".v-fs img")
      .first()
      .evaluate(async (image: HTMLImageElement) => {
        await image.decode();
        return { src: image.getAttribute("src"), width: image.naturalWidth };
      });
  await page.goto(`${origin}/bags/${BAG}`);
  expect(await shown()).toEqual({ src: oldAddress, width: 7 });

  redrawn = true;
  await page.goto(`${origin}/bags/${BAG}`);
  const now = await shown();
  expect(now.src).toBe(address);
  expect(now.width).toBeGreaterThan(7);
  // The old drawing is still in this reader's cache: asking for it again gets it without a request.
  expect(await page.evaluate(async (src) => (await fetch(src)).text(), oldAddress)).toBe(OLD);
  expect(drawingRequests).toEqual([oldAddress, address]);
});
