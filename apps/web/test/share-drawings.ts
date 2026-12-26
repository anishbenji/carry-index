import { vi } from "vitest";
import * as drawings from "../build/drawings.ts";

/**
 * Serving every drawing is the slowest step of a build, and its result depends only on the bags' approved drawings
 * and their builds, whose sizes can tilt a drawing.
 * Until the spy is restored, builds of the same bags share one result; each gets a copy, so none can change another's.
 * `serve` is `loadDrawings`' own.
 */
export function shareDrawings(serve?: (cleaned: string) => string) {
  const load = drawings.loadDrawings;
  const loaded = new Map<string, ReturnType<typeof load>>();
  return vi.spyOn(drawings, "loadDrawings").mockImplementation((repo, models, ...tables) => {
    if (tables.length > 0) return load(repo, models, ...tables);
    const key = JSON.stringify([repo, models.map((model) => [model.slug, model.drawings, model.builds])]);
    const result = loaded.get(key) ?? load(repo, models, undefined, undefined, undefined, undefined, undefined, serve);
    loaded.set(key, result);
    return structuredClone(result);
  });
}
