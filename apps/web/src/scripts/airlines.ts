import type { Rules } from "./fit.ts";
export type Test = [number, number, string | number, string | number];
export type Pair = [string, string];
export type Piece = [Test[] | 0 | 4 | 5, string, number | "inf", number, Pair | 0, Pair | 0];
export type Row = [string, string, string | null, string[], Piece, Piece];
/** Sides, grams, the date the size was checked and, when it differs, the date the weight was. */
export type Bag = [number[], number, string, string?];
export function compare(rule: Piece[0], cm: number[]) {
  let rank = 3,
    gap = -Infinity,
    pair: Test | undefined;
  if (Array.isArray(rule)) {
    rank = -1;
    for (const test of rule) {
      const [i, l] = test,
        s = i === 3,
        d = (cm[i] as number) - l,
        t = Math.max(s ? 30000 : 15000, l * (s ? 3 : 5)),
        r = d * 100 <= -t ? 0 : d * 100 <= t ? 1 : 2;
      if (r > rank || (r === rank && d > gap)) {
        rank = r;
        gap = d;
        pair = test;
      }
    }
  } else if (!rule) rank = 0;
  return { rank, gap, pair };
}
export default function airlines(
  panel: HTMLElement,
  { rows, bag: versions, help }: Rules,
  version: () => number,
  add: typeof import("./fit.ts").add,
  draw: (counts: number[][]) => void,
  checkedDate: (date: string) => string,
  speaker: typeof import("./fit.ts").speaker,
  matching: typeof import("./fit.ts").matching,
) {
  let bag: Bag;
  /** A piece's verdict, its weight band and what writes its cell. */
  type Result = [number, number, (row: HTMLTableRowElement) => void];
  type Match = [...Result, ...Result, Row];
  let matches: Match[],
    chosen: Match[],
    view: (from: Row[]) => Match[],
    index = 0,
    // The airlines the text typed matches, "" while the box is empty, and how many rows clearing it shows.
    found: Row[] | "",
    kept: number,
    // The airline just chosen, for a screen reader to hear.
    picked: string;
  const choices = new Set<string>(),
    regions = new Set(rows.flatMap((r) => r[3]).sort());
  let checked = false;
  panel.replaceChildren();
  const nav = add(panel, "div"),
    q = add(panel, "input"),
    results = add(panel, "div"),
    chips = add(panel, "div");
  function pick(n: string) {
    choices.delete(n) || choices.add(n);
    found = q.value = "";
    reset(choices.has(n) && !regions.has(n) ? n : "");
  }
  const choose = (n: string) => () => {
    pick(n);
    q.focus();
  };
  for (const n of [...regions, "Checked only"]) {
    add(nav, "button", n).onclick = () => {
      if (regions.has(n)) return pick(n);
      checked = !checked;
      reset();
    };
  }
  q.type = "search";
  q.ariaLabel = q.placeholder = "Find an airline";
  q.oninput = () => {
    if (!found) kept = index;
    found = matching(rows, q.value);
    picked = "";
    offer();
    // The key and the buttons show first, so typing stays smooth on a slow phone; the rows follow at once.
    setTimeout(show);
  };
  q.onkeydown = (e) => {
    if (e.key === "Enter") results.querySelector("button")?.click();
    if (e.key === "Escape") {
      results.replaceChildren();
      say(picked);
    }
  };
  add(panel, "p", help);
  const status = add(panel, "output"),
    table = add(panel, "table"),
    head = table.createTHead().insertRow(),
    list = table.createTBody(),
    more = add(panel, "button", "Show 10 more"),
    say = speaker(panel, status, results);
  for (const n of ["Airline", "Carry-on", "Personal item"]) add(head, "th", n).scope = "col";
  const old = (date: string, days: number) => Date.now() - Date.parse(date) >= days * 86400000;
  const listed = (r: Row) => !checked || r[2];
  /** A button for each of the first airlines that match and the rows can show. */
  function offer() {
    results.replaceChildren();
    for (const [n] of (found || [])
      .filter(listed)
      .filter(([n]) => !choices.has(n))
      .slice(0, 8))
      add(results, "button", n).onclick = choose(n);
  }
  function reset(chosenNow = "") {
    picked = chosenNow;
    offer();
    for (const b of nav.children) {
      const label = b.textContent ?? "";
      (b as HTMLElement).ariaPressed = String(regions.has(label) ? choices.has(label) : checked);
    }
    chips.replaceChildren();
    for (const n of choices)
      if (!regions.has(n)) {
        const button = add(chips, "button", `${n} ×`);
        button.ariaLabel = `Remove ${n}`;
        button.onclick = choose(n);
      }
    if (choices.size || checked)
      add(chips, "button", "Clear").onclick = () => {
        checked = false;
        choices.clear();
        found = q.value = "";
        reset();
        q.focus();
      };

    bag = versions[version()] as Bag;
    const [sides, g] = bag;
    const cm = [...sides, sides.reduce((a, b) => a + b)];
    const j = document.documentElement.dataset.units ? 1 : 0,
      suffix = j ? " in" : " cm";
    function result([rule, words, w, strict, limits, weights]: Piece): Result {
      const { rank, gap, pair } = compare(rule, cm);
      const label = ["Fits", "Close", "No", "", "No published size", "No personal item"][
        rank < 3 ? rank : Number(rule)
      ];
      const pct = typeof w === "number" && w ? g / (10 * w) : 0,
        h = !w ? 3 : pct < 15 ? 0 : pct <= 25 ? 1 : 2;
      const write = (row: HTMLTableRowElement) => {
        const box = row.insertCell();
        add(box, "b", label, `c${rank}`);
        if (pair) {
          const [side] = pair;
          const d = (Math.abs(gap) / (j ? 254 : 100)).toFixed(1),
            v = cm[side] as number;
          add(
            box,
            "span",
            `${side < 3 ? `${["Long", "Middle", "Short"][side]} side` : "Total"} · ${
              gap
                ? `${+d ? d : "<0.1"}${suffix} ${gap > 0 ? "over" : "under"}`
                : strict
                  ? "must be below the limit"
                  : "at limit"
            }`,
          );
          if (words) add(box, "strong", words);
          add(box, "span", (limits as Pair)[j]);
          if (j) add(box, "span", `≈${(v / 254).toFixed(1)} vs ${pair[3]} in · ${v / 100} vs ${pair[2]} cm`);
        } else if (words) add(box, "strong", words);
        if (rule !== 5)
          add(
            box,
            "b",
            !w
              ? "No published weight"
              : w === "inf"
                ? "No limit"
                : `${["Light", "Medium", "Heavy"][h]} ${Math.round(pct)}%`,
            `c${h}`,
          );
        if (weights) add(box, "span", weights[j]);
      };
      return [rank, h, write];
    }
    view = (from) => from.filter(listed).map((r) => [...result(r[4]), ...result(r[5]), r]);
    chosen = view(rows.filter(([n, , , rs]) => !choices.size || choices.has(n) || rs.some((r) => choices.has(r))));
    draw([0, 1, 3, 4].map((k) => [0, 1, 2, 3].map((v) => chosen.filter((m) => m[k] === v).length)));
    kept = 10;
    show();
  }
  /** The rows for the text typed, or for the airlines chosen when there is none. */
  function show() {
    matches = found ? view(found) : chosen;
    list.replaceChildren();
    index = 0;
    append(found ? 10 : kept);
  }
  function append(count = 10) {
    for (const [, , a, , , b, [n, url, date, rs]] of matches.slice(index, index + count)) {
      const row = list.insertRow(),
        cell = add(row, "th"),
        link = add(cell, "a", n);
      cell.scope = "row";
      link.href = url;
      link.rel = "noopener";
      add(cell, "span", rs.join(" · "));
      add(cell, "span", date ? checkedDate(date) + (old(date, 60) ? " · Old check" : "") : "Undated");
      a(row);
      b(row);
      index++;
    }
    status.textContent = matches.length
      ? `${old(bag[2], 180) || (bag[3] && old(bag[3], 180)) ? "Old bag check · " : ""}${index} of ${matches.length} airlines`
      : "No airlines match.";
    say(picked);
    more.hidden = index === matches.length;
  }
  more.onclick = () => {
    const i = index;
    append();
    list.rows[i]?.querySelector("a")?.focus();
  };
  reset();
  return reset;
}
