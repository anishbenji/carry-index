type Test = [number, number, string | number, string | number];
type Pair = [string, string];
type Piece = [Test[] | 0 | 4 | 5 | 6, string, number | "inf", number, Pair | 0, Pair | 0, Pair | 0];
type Row = [string, string, string | null, string[], Piece, Piece];
type Bag = [number[], number, string, string];
export function compare(rule: Piece[0], cm: number[]) {
  let rank = 3,
    gap = -Infinity,
    side = 0,
    pair: Test | undefined;
  if (Array.isArray(rule)) {
    rank = -1;
    for (const test of rule) {
      const [i, l] = test,
        d = (cm[i] as number) - l,
        t = Math.max(i === 3 ? 30000 : 15000, l * (i === 3 ? 3 : 5)),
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
  { rows, bags, help }: { rows: Row[]; bags: Record<string, Bag[]>; help: string },
  slug: string,
  version: () => number,
  add: typeof import("./fit.ts").add,
  draw: (counts: number[][]) => void,
) {
  let sizeDate = "",
    weightDate = "";
  let matches: [
      string,
      string,
      string | null,
      string[],
      (row: HTMLTableRowElement) => void,
      (row: HTMLTableRowElement) => void,
    ][],
    index = 0;
  let choices = new Set<string>(),
    regions = [...new Set(rows.flatMap((r) => r[3]))].sort((a, b) => a.localeCompare(b)),
    names = rows.map((r) => r[0]),
    checked = false;
  function fold(s: string) {
    return s.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replaceAll("ø", "o");
  }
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
  for (const n of regions.concat("Checked only")) {
    const b = add(nav, "button", n);
    b.onclick = () => {
      if (regions.includes(n)) return pick(n);
      checked = !checked;
      reset();
    };
  }
  q.type = "search";
  q.ariaLabel = q.placeholder = "Find an airline";
  q.oninput = () => {
    results.replaceChildren();
    if (q.value)
      for (const n of names.filter((n) => !choices.has(n) && fold(n).includes(fold(q.value))).slice(0, 8))
        add(results, "button", n).onclick = () => {
          pick(n);
          q.focus();
        };
  };
  q.onkeydown = (e) => {
    if (e.key === "Enter") results.querySelector("button")?.click();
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
    for (const b of nav.querySelectorAll("button"))
      b.ariaPressed = String(regions.includes(b.textContent) ? choices.has(b.textContent) : checked);
    chips.replaceChildren();
    for (const n of choices)
      if (names.includes(n)) {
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

    const bag = bags[slug]?.[version()] as Bag;
    const [sides, g] = bag;
    [, , sizeDate, weightDate] = bag;
    const cm = [...sides, sides.reduce((a, b) => a + b)];
    const j = document.documentElement.dataset.units ? 1 : 0,
      suffix = j ? " in" : " cm",
      counts = Array.from({ length: 4 }, () => [0, 0, 0, 0]);
    function result([rule, words, w, strict, prior, limits, weights]: Piece, k: number) {
      const { rank, gap, side, pair } = compare(rule, cm);
      const label =
        rank === 3
          ? ["No published size", "No personal item", "Being checked"][Number(rule) - 4]
          : ["Fits", "Close", "No"][rank];
      const pct = typeof w === "number" && w ? g / (10 * w) : 0,
        h = !w ? 3 : pct < 15 ? 0 : pct <= 25 ? 1 : 2;
      (counts[k] as number[])[rank] = (counts[k]?.[rank] as number) + 1;
      (counts[k + 1] as number[])[h] = (counts[k + 1]?.[h] as number) + 1;
      return (row: HTMLTableRowElement) => {
        const box = row.insertCell();
        add(box, "b", label).className = `c${rank}`;
        if (pair) {
          const d = (Math.abs(gap) / (j ? 254 : 100)).toFixed(1);
          add(
            box,
            "span",
            ["Long side", "Middle side", "Short side", "Total"][side] +
              " · " +
              (gap
                ? (+d ? d : "<0.1") + suffix + (gap > 0 ? " over" : " under")
                : strict
                  ? "must be below the limit"
                  : "at limit"),
          );
        }
        if (words) add(box, "strong", words);
        if (pair) {
          add(box, "span", (limits as Pair)[j]);
          if (j) {
            add(
              box,
              "span",
              "≈" +
                ((cm[side] as number) / 254).toFixed(1) +
                " vs " +
                pair[3] +
                " in · " +
                (cm[side] as number) / 100 +
                " vs " +
                pair[2] +
                " cm",
            );
          }
        }
        if (rule !== 5 && rule !== 6)
          add(
            box,
            "b",
            !w
              ? "No published weight"
              : w === "inf"
                ? "No limit"
                : `${["Light", "Medium", "Heavy"][h]} ${Math.round(pct)}%`,
          ).className = `c${h}`;
        if (weights) add(box, "span", weights[j]);
        if (prior) add(box, "div", prior[j]).className = "prior";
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
      add(cell, "span", date ? date + (old(date, 60) ? " · Old check" : "") : "Undated");
      a(row);
      b(row);
      index++;
    }
    status.textContent = matches.length
      ? (old(sizeDate, 180) || old(weightDate, 180) ? "Old bag check · " : "") +
        index +
        " of " +
        matches.length +
        " airlines"
      : "No airlines in this selection.";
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
