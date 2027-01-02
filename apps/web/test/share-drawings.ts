import { vi } from "vitest";
import * as drawings from "../build/drawings.ts";

/**
 * Checking every drawing is a slow step of a build, and its result depends only on the bags' approved drawings, what was
 * measured in them and their builds' sizes: a build that only moves bags to another fabric
 * draws the same. Until the spy is restored, builds of the same bags share one result; each gets a copy, so none can
 * change another's.
 */
export function shareDrawings() {
  const load = drawings.loadDrawings;
  const loaded = new Map<string, ReturnType<typeof load>>();
  return vi.spyOn(drawings, "loadDrawings").mockImplementation((repo, models, tables, ...decisions) => {
    if (decisions.length > 0) return load(repo, models, tables, ...decisions);
    // Drawn from the very fields in the key, so two builds that share a result cannot differ in anything it used.
    const drawn = models.map(({ slug, brand, drawings, builds = [] }) => ({
      slug,
      ...(brand && { brand }),
      drawings,
      builds: builds.map(({ slug, dimensionsMm, capacityLitres = null, compressesTo, expandsTo }) => ({
        ...(slug && { slug }),
        dimensionsMm,
        capacityLitres,
        compressesTo,
        expandsTo,
      })),
    }));
    const key = JSON.stringify([repo, drawn, tables]);
    const result = loaded.get(key) ?? load(repo, drawn, tables);
    loaded.set(key, result);
    return structuredClone(result);
  });
}
