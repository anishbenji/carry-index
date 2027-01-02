/**
 * The mean drawn heights of a list's cards, in px, by the list's path: at 320, 360, 700 and 900 px, then at
 * 1,100 px in metric and in imperial units. A card keeps this room until it is drawn, so one far off its list's mean
 * moves what is on screen. How they are measured is in docs/public-site.md. A list not here uses the backpacks'.
 */
const MEANS: Readonly<Record<string, readonly [number, number, number, number, number, number]>> = {
  "/backpacks/nylon": [2104, 1949, 1697, 1451, 1203, 1183],
  "/slings": [1730, 1580, 1417, 1189, 1032, 1022],
  "/pouches": [1328, 1264, 1070, 877, 767, 771],
  "/totes": [1795, 1695, 1523, 1237, 1006, 1004],
  "/duffels": [1762, 1615, 1455, 1212, 1034, 1028],
  "/messengers": [1709, 1590, 1458, 1211, 1005, 1011],
};
const NAMES = ["320", "360", "700", "900", "1100", "imperial"];

/** The rule for one list's cards. It names the list, as fabric lists share a sheet. */
export function cardHeightsCss(path: string): string {
  const means = MEANS[path];
  return means ? `#packs[data-list="${path}"]{${means.map((px, i) => `--card-${NAMES[i]}:${px}px`).join(";")}}` : "";
}
