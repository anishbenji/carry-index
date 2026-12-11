import type { Photo } from "../../pipeline/src/photos.ts";
import { printable } from "./lighthouse.ts";
import type { LiveClock, RawFetch } from "./live-size.ts";
import { LIVE_FRESH_WINDOW_MS, LIVE_RETRY_DELAY_MS, liveClock } from "./live-size.ts";

/**
 * How long the photo check may take in all. Retries start only within `LIVE_FRESH_WINDOW_MS`; this also bounds the
 * round under way then, however many photos there are, below the workflow steps' limit (T10 holds that).
 */
export const PHOTO_DEADLINE_MS = 150_000;

/** How many photos are fetched at once. */
const CONCURRENCY = 8;

/** Fetches a URL without following a redirect, reading at most `maxBytes` of its body. */
export type PhotoFetch = (url: string, maxBytes: number) => ReturnType<RawFetch>;

/** Why the live site is not serving `photo`; undefined when it is. */
async function problemWith(photo: Photo, origin: string, fetch: PhotoFetch): Promise<string | undefined> {
  try {
    const reply = await fetch(`${origin}${photo.path}`, photo.maxBytes);
    if (reply.status !== 200) return `HTTP ${reply.status}, not 200`;
    if (reply.contentType?.toLowerCase() !== photo.type) return `not served as ${photo.type}`;
    if (reply.bytes > photo.maxBytes) return `${reply.bytes} bytes, over ${photo.maxBytes}`;
    if (reply.sha256 !== photo.sha256) return "its bytes do not match the hash in its bag's row";
    return undefined;
  } catch (error) {
    return `could not be fetched: ${error instanceof Error ? error.message : String(error)}`;
  }
}

/**
 * Checks that `origin` serves every photo: a 200 with no redirect, its type, within its size cap, with its exact
 * bytes. What fails is asked for again for up to `LIVE_FRESH_WINDOW_MS`. Returns a line per photo still wrong.
 */
export async function photoProblems(
  photos: readonly Photo[],
  origin: string,
  fetch: PhotoFetch,
  clock: LiveClock = liveClock,
): Promise<string[]> {
  // Two bags may show one photo.
  const unique = new Map<string, Photo>();
  for (const photo of photos) {
    const previous = unique.get(photo.path);
    if (
      previous &&
      (previous.sha256 !== photo.sha256 || previous.type !== photo.type || previous.maxBytes !== photo.maxBytes)
    )
      return [printable(`photo check: FAIL ${photo.path}: conflicting expectations`)];
    unique.set(photo.path, photo);
  }
  let pending = [...unique.values()];
  const start = clock.now();
  for (;;) {
    const failed = new Map<Photo, string>();
    const queue = pending.values();
    const worker = async (): Promise<void> => {
      for (const photo of queue) {
        const problem = await problemWith(photo, origin, fetch);
        if (problem !== undefined) failed.set(photo, problem);
      }
    };
    await Promise.all(Array.from({ length: CONCURRENCY }, worker));
    pending = pending.filter((photo) => failed.has(photo));
    if (pending.length === 0) return [];
    if (clock.now() - start + LIVE_RETRY_DELAY_MS >= LIVE_FRESH_WINDOW_MS) {
      return pending.map((photo) => printable(`photo check: FAIL ${photo.path}: ${failed.get(photo)}`));
    }
    await clock.sleep(LIVE_RETRY_DELAY_MS);
  }
}
