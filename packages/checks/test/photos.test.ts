import { createHash } from "node:crypto";
import type { RequestListener } from "node:http";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import type { Photo } from "../../pipeline/src/photos.ts";
import type { LiveClock } from "../src/live-size.ts";
import { LIVE_FRESH_WINDOW_MS, rawFetch } from "../src/live-size.ts";
import { PHOTO_DEADLINE_MS, photoProblems } from "../src/photos.ts";

// Synthetic bytes standing for an image: nothing here decodes one.
const BODY = Buffer.from("synthetic image bytes");
const photo = (changes: Partial<Photo> = {}): Photo => ({
  bag: "pack",
  path: "/photos/example-maker/pack-front-a1b2c3d4.avif",
  type: "image/avif",
  sha256: createHash("sha256").update(BODY).digest("hex"),
  maxBytes: 100,
  ...changes,
});

let close: (() => void) | undefined;
afterEach(() => close?.());
async function serve(handler: RequestListener): Promise<string> {
  const server = createServer(handler);
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  close = () => server.close();
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}
const image =
  (body = BODY, type = "image/avif", status = 200): RequestListener =>
  (_req, res) => {
    res.writeHead(status, { "content-type": type });
    res.end(body);
  };
/** A clock that only sleeping moves, and how long it slept. */
function fakeClock(): LiveClock & { slept: number } {
  const clock = {
    slept: 0,
    now: () => clock.slept,
    sleep: async (ms: number) => {
      clock.slept += ms;
    },
  };
  return clock;
}
const get = (url: string, maxBytes: number) => rawFetch(5000, undefined, maxBytes)(url, "br");
const check = (origin: string, photos: readonly Photo[] = [photo()], clock = fakeClock()) =>
  photoProblems(photos, origin, get, clock);
const fails = (why: string) => [expect.stringMatching(new RegExp(`^photo check: FAIL ${photo().path}: .*${why}`))];

describe("photoProblems", () => {
  it("asks for nothing and passes when no photo is listed", async () => {
    let asked = 0;
    const origin = await serve(() => {
      asked += 1;
    });
    expect(await check(origin, [])).toEqual([]);
    expect(asked).toBe(0);
  });

  it("passes a photo served with its type and exact bytes, up to its size cap", async () => {
    const origin = await serve(image());
    expect(await check(origin, [photo({ maxBytes: BODY.length })])).toEqual([]);
  });

  it("fails other bytes of the same length", async () => {
    const other = Buffer.from(BODY);
    other[0] = 0;
    expect(await check(await serve(image(other)))).toEqual(fails("do not match the hash"));
  });

  it("fails a photo over its size cap, though its bytes match the hash", async () => {
    expect(await check(await serve(image()), [photo({ maxBytes: BODY.length - 1 })])).toEqual(fails("over 20"));
  });

  it("fails a redirect without following it, though it leads to the photo", async () => {
    const seen: string[] = [];
    const origin = await serve((req, res) => {
      seen.push(req.url ?? "");
      if (req.url === "/moved") image()(req, res);
      else res.writeHead(302, { location: "/moved" }).end();
    });
    expect(await check(origin)).toEqual(fails("HTTP 302"));
    expect(seen).not.toContain("/moved");
  });

  it.each([404, 500])("fails HTTP %i", async (status) => {
    expect(await check(await serve(image(BODY, "image/avif", status)))).toEqual(fails(`HTTP ${status}`));
  });

  it.each(["text/html", "image/webp"])("fails a photo served as %s", async (type) => {
    expect(await check(await serve(image(BODY, type)))).toEqual(fails("not served as image/avif"));
  });

  it("fails photos that cannot be fetched, naming each", async () => {
    const origin = await serve((req) => req.socket.destroy());
    const problems = await check(origin, [photo(), photo({ path: "/photos/example-maker/pack-back-a1b2c3d4.avif" })]);
    expect(problems).toHaveLength(2);
    expect(problems[0]).toContain("could not be fetched");
    expect(problems[1]).toContain("pack-back");
  });

  it("asks again for a photo that is not live yet", async () => {
    let asked = 0;
    const origin = await serve((req, res) => {
      asked += 1;
      image(BODY, "image/avif", asked === 1 ? 404 : 200)(req, res);
    });
    expect(await check(origin)).toEqual([]);
    expect(asked).toBe(2);
  });

  it("stops asking within the retry window, which the overall deadline outlasts", async () => {
    const clock = fakeClock();
    await check(await serve(image(BODY, "image/avif", 404)), [photo()], clock);
    expect(clock.slept).toBeGreaterThan(LIVE_FRESH_WINDOW_MS / 2);
    expect(clock.slept).toBeLessThanOrEqual(LIVE_FRESH_WINDOW_MS);
    expect(PHOTO_DEADLINE_MS).toBeGreaterThan(LIVE_FRESH_WINDOW_MS);
  });
});

it("refuses conflicting full hashes before requesting a shared path", async () => {
  const origin = await serve(image());
  expect(
    (
      await check(origin, [
        photo({ sha256: "12345678" + "a".repeat(56) }),
        photo({ sha256: "12345678" + "b".repeat(56) }),
      ])
    ).join(),
  ).toContain("conflicting");
});
it("runs CI photo checks when either implementation dependency changes", async () => {
  const { readFileSync } = await import("node:fs");
  const ci = readFileSync(new URL("../../../.github/workflows/ci.yml", import.meta.url), "utf8");
  const trigger = ci.slice(ci.indexOf("git diff --quiet"), ci.indexOf("|| status=$?"));
  for (const path of ["packages/pipeline/src/catalogue.ts", "packages/checks/src/live-size.ts"])
    expect(trigger).toContain(path);
});
