type Test = [number, number, string | number, string | number];
type Pair = [string, string];
type Piece = [Test[] | 0 | 4 | 5 | 6, string, number | "inf", number, Pair | 0, Pair | 0, Pair | 0];
type Row = [string, string, string | null, string[], Piece, Piece];
type Bag = [number[], number, string, string];
export function compare(rule: Piece[0], cm: number[]) {
  let rank = rule ? 3 : 0;
  let gap = -Infinity;
  let side = 0;
  let pair: Test | undefined;
  if (Array.isArray(rule)) {
    rank = -1;
    for (const test of rule) {
      const [i, l] = test;
      const s = i === 3;
      const d = (cm[i] as number) - l;
      const t = Math.max(s ? 30000 : 15000, l * (s ? 3 : 5));
      const r = d * 100 <= -t ? 0 : d * 100 <= t ? 1 : 2;
      if (r > rank || (r === rank && d > gap)) {
        rank = r;
        gap = d;
        side = i;
        pair = test;
      }
    }
  }
  return { rank, gap, side, pair };
}
export default function airlines(
  panel: HTMLElement,
  { rows, bags, help }: { rows: Row[]; bags: Record<string, Bag[]>; help: string },
  slug: string,
  version: () => number,
  add: typeof import("./fit.ts").add,
  draw: (counts: number[][]) => void,
  checkedDate: (date: string) => string,
) {
  let bag: Bag;
  let cm: number[];
  let j = 0;
  let matches: Row[];
  let index = 0;
  let checked = false;
  const choices = new Set<string>();
  const regions = new Set([...new Set(rows.flatMap((r) => r[3]))].sort((a, b) => a.localeCompare(b)));
  const fold = (s: string) => s.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replaceAll("ø", "o");
  const folded = rows.map((r) => fold(r[0]));
  const empty = "No airlines match.";
  panel.replaceChildren();
  const nav = add(panel, "div");
  const q = add(panel, "input");
  const results = add(panel, "div");
  const chips = add(panel, "div");
  const pick = (n: string) => {
    choices.delete(n) || choices.add(n);
    q.value = "";
    results.replaceChildren();
    reset();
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
  results.ariaLive = "polite";
  q.oninput = () => {
    results.replaceChildren();
    if (!q.value) return;
    const needle = fold(q.value);
    for (let k = 0, found = 0; k < rows.length && found < 8; k++) {
      const n = (rows[k] as Row)[0];
      if (!choices.has(n) && (folded[k] as string).includes(needle)) {
        found++;
        add(results, "button", n).onclick = () => {
          pick(n);
          q.focus();
        };
      }
    }
    if (!results.firstChild) results.textContent = empty;
  };
  q.onkeydown = (e) => {
    if (e.key === "Enter") (results.firstElementChild as HTMLElement | null)?.click();
    if (e.key === "Escape") results.replaceChildren();
  };
  add(panel, "p", help);
  const status = add(panel, "output");
  const table = add(panel, "table");
  const head = table.createTHead().insertRow();
  const list = table.createTBody();
  const more = add(panel, "button", "Show 10 more");
  for (const n of ["Airline", "Carry-on", "Personal item"]) add(head, "th", n).scope = "col";
  status.ariaLive = "polite";
  const old = (date: string, days: number) => Date.now() - Date.parse(date) >= days * 864e5;
  const piece = (
    [rule, words, w, strict, prior, limits, weights]: Piece,
    row?: HTMLTableRowElement,
    c?: number[][],
    k = 0,
  ) => {
    const { rank, gap, side, pair } = compare(rule, cm);
    const pct = typeof w === "number" && w ? bag[1] / (10 * w) : 0;
    const h = !w ? 3 : pct < 15 ? 0 : pct <= 25 ? 1 : 2;
    if (c) {
      ((c[k] as number[])[rank] as number)++;
      ((c[k + 1] as number[])[h] as number)++;
      return;
    }
    const box = (row as HTMLTableRowElement).insertCell();
    add(
      box,
      "b",
      rank === 3
        ? ["No published size", "No personal item", "Being checked"][Number(rule) - 4]
        : ["Fits", "Close", "No"][rank],
      `c${rank}`,
    );
    if (pair) {
      const d = (Math.abs(gap) / (j ? 254 : 100)).toFixed(1);
      const v = cm[side] as number;
      add(
        box,
        "span",
        `${side < 3 ? `${["Long", "Middle", "Short"][side]} side` : "Total"} · ${
          gap
            ? `${+d ? d : "<0.1"}${j ? " in" : " cm"} ${gap > 0 ? "over" : "under"}`
            : strict
              ? "must be below the limit"
              : "at limit"
        }`,
      );
      if (words) add(box, "strong", words);
      add(box, "span", (limits as Pair)[j]);
      if (j) add(box, "span", `≈${(v / 254).toFixed(1)} vs ${pair[3]} in · ${v / 100} vs ${pair[2]} cm`);
    } else if (words) add(box, "strong", words);
    if (rule !== 5 && rule !== 6)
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
    if (prior) add(box, "div", prior[j], "prior");
  };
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
    const sides = bag[0];
    cm = [...sides, sides.reduce((a, b) => a + b)];
    j = document.documentElement.dataset.units ? 1 : 0;
    const counts = [0, 1, 2, 3].map(() => [0, 0, 0, 0]);
    matches = rows.filter(
      ([n, , date, rs]) => (!checked || date) && (!choices.size || choices.has(n) || rs.some((r) => choices.has(r))),
    );
    for (const r of matches) {
      piece(r[4], undefined, counts, 0);
      piece(r[5], undefined, counts, 2);
    }
    draw(counts);
    list.replaceChildren();
    index = 0;
    append();
  }
  function append() {
    for (const [n, url, date, rs, a, b] of matches.slice(index, index + 10)) {
      const row = list.insertRow();
      const cell = add(row, "th");
      const link = add(cell, "a", n);
      cell.scope = "row";
      link.href = url;
      link.rel = "noopener";
      add(cell, "span", rs.join(" · "));
      add(cell, "span", date ? checkedDate(date) + (old(date, 60) ? " · Old check" : "") : "Undated");
      piece(a, row);
      piece(b, row);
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
