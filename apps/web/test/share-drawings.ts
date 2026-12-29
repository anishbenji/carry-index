import { vi } from "vitest";
import * as drawings from "../build/drawings.ts";

/**
 * Serving every drawing is the slowest step of a build, and its result depends only on the bags' approved drawings
 * and their builds' sizes, which can tilt a drawing: a build that only moves bags to another fabric draws the same.
 * Until the spy is restored, builds of the same bags share one result; each gets a copy, so none can change another's.
 * `serve` is `loadDrawings`' own.
 */
export function shareDrawings(serve?: (cleaned: string) => string) {
  const load = drawings.loadDrawings;
  const loaded = new Map<string, ReturnType<typeof load>>();
  return vi.spyOn(drawings, "loadDrawings").mockImplementation((repo, models, ...tables) => {
    if (tables.length > 0) return load(repo, models, ...tables);
    // Drawn from the very fields in the key, so two builds that share a result cannot differ in anything it used.
    const drawn = models.map(({ slug, drawings, builds = [] }) => ({
      slug,
      drawings,
      builds: builds.map(({ slug, dimensionsMm, expandsTo }) => ({ ...(slug && { slug }), dimensionsMm, expandsTo })),
    }));
    const key = JSON.stringify([repo, drawn]);
    const result = loaded.get(key) ?? load(repo, drawn, undefined, undefined, serve);
    loaded.set(key, result);
    return structuredClone(result);
  });
}
