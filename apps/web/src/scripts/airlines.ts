type Test = [number, number, string | number, string | number];
type Pair = [string, string];
type Piece = [Test[] | 0 | 4 | 5, string, number | "inf", number, Pair | 0, Pair | 0];
type Row = [string, string, string | null, string[], Piece, Piece];
type Bag = [number[], number, string, string];
type Rules = { rows: Row[]; bags: Record<string, (Bag | null)[]>; help: string };
type PackedPiece = [Piece[0], string, Piece[2], number, Pair | 0];
/** The download as `pack` (build/fit.ts) writes it: each piece without its size pair, which follows from its limits,
 * and each bag version as one date when both checks share it, or as the index of an earlier identical version. */
export type Packed = Omit<Rules, "rows" | "bags"> & {
  rows: [string, string, string | null, string[], PackedPiece, PackedPiece][];
  bags: Record<string, ([number[], number, string] | Bag | number | null)[]>;
};
const join = (...words: string[]) => words.filter(Boolean).join(" · ");
/** A piece's printed size in centimetres and inches, from its limits. */
export function sizes(rule: Piece[0], strict: number): Pair | 0 {
  if (!Array.isArray(rule)) return 0;
  const total = rule.find((t) => t[0] === 3);
  return [2, 3].map((col) => {
    const unit = col === 2 ? " cm" : " in";
    const sides = rule.filter((t) => t[0] !== 3).map((t) => t[col]);
    return join(
      sides.length ? sides.join(" × ") + unit : "",
      total ? `${(strict ? "< " : "≤ ") + total[col] + unit} total` : "",
    );
  }) as Pair;
}
export function unpack({ rows, bags, ...rest }: Packed): Rules {
  const piece = ([rule, words, w, strict, weights]: PackedPiece): Piece => [
    rule,
    words,
    w,
    strict,
    sizes(rule, strict),
    weights,
  ];
  return {
    ...rest,
    rows: rows.map(([n, url, date, regions, a, b]) => [n, url, date, regions, piece(a), piece(b)]),
    bags: Object.fromEntries(
      Object.entries(bags).map(([slug, versions]) => {
        const out: (Bag | null)[] = [];
        for (const v of versions)
          out.push(typeof v === "number" ? (out[v] as Bag | null) : v && (v.length === 3 ? [...v, v[2]] : v));
        return [slug, out];
      }),
    ),
  };
}
export function compare(rule: Piece[0], cm: number[]) {
  let rank = 3,
    gap = -Infinity,
    side = 0,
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
        side = i;
        pair = test;
      }
    }
  } else if (!rule) rank = 0;
  return { rank, gap, side, pair };
}
export default function airlines(
  panel: HTMLElement,
  { rows, bags, help }: Rules,
  slug: string,
  version: () => number,
  add: typeof import("./fit.ts").add,
  draw: (counts: number[][]) => void,
  checkedDate: (date: string) => string,
) {
  let bag: Bag;
  let matches: [
      string,
      string,
      string | null,
      string[],
      (row: HTMLTableRowElement) => void,
      (row: HTMLTableRowElement) => void,
    ][],
    index = 0;
  const choices = new Set<string>(),
    regions = new Set([...new Set(rows.flatMap((r) => r[3]))].sort((a, b) => a.localeCompare(b)));
  let checked = false;
  const fold = (s: string) => s.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replaceAll("ø", "o");
  panel.replaceChildren();
  const nav = add(panel, "div"),
    q = add(panel, "input"),
    results = add(panel, "div"),
    chips = add(panel, "div");
  function pick(n: string) {
    choices.has(n) ? choices.delete(n) : choices.add(n);
    q.value = "";
    results.replaceChildren();
    reset();
  }
  for (const n of [...regions, "Checked only"]) {
    add(nav, "button", n).onclick = () => {
      if (regions.has(n)) return pick(n);
      checked = !checked;
      reset();
    };
  }
  q.type = "search";
  q.ariaLabel = q.placeholder = "Find an airline";
  const empty = "No airlines match.";
  results.ariaLive = "polite";
  q.oninput = () => {
    results.replaceChildren();
    if (q.value) {
      const needle = fold(q.value);
      for (const [n] of rows.filter(([n]) => !choices.has(n) && fold(n).includes(needle)).slice(0, 8))
        add(results, "button", n).onclick = () => {
          pick(n);
          q.focus();
        };
      if (!results.firstChild) results.textContent = empty;
    }
  };
  q.onkeydown = (e) => {
    if (e.key === "Enter") (results.firstElementChild as HTMLElement | null)?.click();
    if (e.key === "Escape") results.replaceChildren();
  };
  add(panel, "p", help);
  const status = add(panel, "output"),
    table = add(panel, "table"),
    head = table.createTHead().insertRow(),
    list = table.createTBody(),
    more = add(panel, "button", "Show 10 more");
  for (const n of ["Airline", "Carry-on", "Personal item"]) add(head, "th", n).scope = "col";
  status.ariaLive = "polite";
  const old = (date: string, days: number) => Date.now() - Date.parse(date) >= days * 86400000;
  function reset() {
    for (const b of nav.children) {
      const label = b.textContent ?? "";
      (b as HTMLElement).ariaPressed = String(regions.has(label) ? choices.has(label) : checked);
    }
    chips.replaceChildren();
    for (const n of choices)
      if (!regions.has(n)) {
        const button = add(chips, "button", `${n} ×`);
        button.ariaLabel = `Remove ${n}`;
        button.onclick = () => {
          pick(n);
          q.focus();
        };
      }
    if (choices.size || checked)
      add(chips, "button", "Clear").onclick = () => {
        checked = false;
        choices.clear();
        reset();
        q.focus();
      };

    bag = bags[slug]?.[version()] as Bag;
    const [sides, g] = bag;
    const cm = [...sides, sides.reduce((a, b) => a + b)];
    const j = document.documentElement.dataset.units ? 1 : 0,
      suffix = j ? " in" : " cm",
      counts = [0, 1, 2, 3].map(() => [0, 0, 0, 0]);
    function result([rule, words, w, strict, limits, weights]: Piece, k: number) {
      const { rank, gap, side, pair } = compare(rule, cm);
      const label =
        rank === 3 ? ["No published size", "No personal item"][Number(rule) - 4] : ["Fits", "Close", "No"][rank];
      const pct = typeof w === "number" && w ? g / (10 * w) : 0,
        h = !w ? 3 : pct < 15 ? 0 : pct <= 25 ? 1 : 2;
      (counts[k] as number[])[rank] = ((counts[k] as number[])[rank] as number) + 1;
      (counts[k + 1] as number[])[h] = ((counts[k + 1] as number[])[h] as number) + 1;
      return (row: HTMLTableRowElement) => {
        const box = row.insertCell();
        add(box, "b", label, `c${rank}`);
        if (pair) {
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
    }
    matches = rows
      .filter(
        ([n, , date, rs]) => (!checked || date) && (!choices.size || choices.has(n) || rs.some((r) => choices.has(r))),
      )
      .map(([n, url, date, rs, a, b]) => [n, url, date, rs, result(a, 0), result(b, 2)]);
    draw(counts);
    list.replaceChildren();
    index = 0;
    append();
  }
  function append() {
    for (const [n, url, date, rs, a, b] of matches.slice(index, index + 10)) {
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
      ? `${old(bag[2], 180) || old(bag[3], 180) ? "Old bag check · " : ""}${index} of ${matches.length} airlines`
      : empty;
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
