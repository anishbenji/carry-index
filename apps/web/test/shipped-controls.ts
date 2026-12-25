import { onTestFinished, vi } from "vitest";
import type { initListing } from "../src/scripts/listing-dom.ts";

const LISTING_SCRIPT = "../src/scripts/listing.ts";

/** Answers the page's request for the listing script (`import("./listing.ts")`) with `answer` until the test ends. */
export function stubListingScript(answer: () => Promise<{ initListing: typeof initListing }>) {
  const requested = vi.fn(answer);
  vi.doMock(LISTING_SCRIPT, requested);
  onTestFinished(() => {
    vi.doUnmock(LISTING_SCRIPT);
  });
  return requested;
}

/** Blocks a browser storage as a privacy setting does, where reading the global itself throws, until the test ends. */
export function blockStorage(...names: ("localStorage" | "sessionStorage")[]): void {
  for (const name of names) {
    const spy = vi.spyOn(globalThis, name, "get").mockImplementation(() => {
      throw new DOMException("The operation is insecure.", "SecurityError");
    });
    onTestFinished(() => {
      spy.mockRestore();
    });
  }
}
