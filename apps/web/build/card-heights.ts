/**
 * The mean drawn heights of a combined list's cards, in px, by the list's path: at 320, 360, 700 and 900 px, then at
 * 1,100 px in metric and in imperial units. A card keeps this room until it is drawn, so one far off its list's mean
 * moves what is on screen. How they are measured is in docs/public-site.md. A list not here uses the backpacks'.
 */
const MEANS: Readonly<Record<string, readonly [number, number, number, number, number, number]>> = {
  "/slings": [1789, 1628, 1586, 1214, 1078, 1070],
  "/pouches": [1472, 1384, 1295, 1009, 940, 949],
  "/totes": [1871, 1770, 1913, 1332, 1279, 1279],
  "/duffels": [1775, 1617, 1560, 1218, 1056, 1054],
};
const NAMES = ["320", "360", "700", "900", "1100", "imperial"];

/** The rule for one list's own pages: only they need it, and a numbered list's sheet leaves out other lists' rules. */
export function cardHeightsCss(path: string): string {
  const means = MEANS[path];
  return means ? `#packs[data-list]{${means.map((px, i) => `--card-${NAMES[i]}:${px}px`).join(";")}}` : "";
}
