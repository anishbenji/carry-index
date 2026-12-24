import type { ComparisonInputs } from "../comparison-marks.ts";
import { comparisonExtrema, markGlyph, markLabel, marksFor, primaryMark } from "../comparison-marks.ts";

/** Metric numbers in a table cell or figure, ignoring thousand separators. */
export const metricNums = (el: Element): string[] => {
  const unit = el.querySelector<HTMLElement>("[data-i]");
  return (
    ((unit ? (unit.dataset.m ?? unit.textContent) : (el.querySelector(".u-m:not(.cv)") ?? el).textContent) ?? "")
      .replace(/[\u202f,]/g, "")
      .match(/\d+(?:\.\d+)?/g) ?? []
  );
};

/** Only the marks and their dependent notes change. The server renders every measurement. */
export function updateComparisonMarks(table: HTMLTableElement): void {
  // A row with nothing on sale has an empty list, `[]`: it sets no end of a range and takes no mark.
  const rows = [...table.querySelectorAll<HTMLTableRowElement>('tbody tr[data-c^="[["]:not([hidden])')];
  const inputs = rows.map((row) => JSON.parse(row.dataset.c as string) as ComparisonInputs);
  const extrema = comparisonExtrema(inputs);
  const ranges = [extrema.weight, extrema.rate, extrema.price] as const;
  const doc = table.ownerDocument;
  const key = doc.querySelector("[data-mark-price-key]");
  if (key) {
    (key.firstChild as Node).textContent = extrema.price ? ", " : " and ";
    (key.lastChild as Node).textContent = extrema.price ? " and Price" : "";
  }
  const span = (cls: string, text: string) => {
    const el = doc.createElement("span");
    el.className = cls;
    el.textContent = text;
    return el;
  };

  for (const [r, row] of rows.entries()) {
    for (let i = 0; i < 3; i++) {
      const cell = row.children[i + 3];
      if (!cell) continue;
      for (const [j, figure] of cell.querySelectorAll<HTMLElement>(".figure").entries()) {
        // Price figures follow the row order, including after a version swap.
        const price = i === 2 ? inputs[r]?.[2][j] : undefined;
        const values = price
          ? [price[0]]
          : (figure.dataset.markValues ? figure.dataset.markValues.split(",") : metricNums(figure)).map(Number);
        const marks = marksFor(values, ranges[i]);
        const primary = primaryMark(marks);
        figure.className = primary ? `figure ${primary}` : "figure";
        for (const node of figure.querySelectorAll(".mk, .vh")) node.remove();
        const before = figure.firstChild;
        for (const mark of marks) {
          const glyph = span(primary === mark ? "mk" : `mk ${mark}`, markGlyph(mark));
          glyph.ariaHidden = "true";
          figure.insertBefore(glyph, before);
          figure.append(span("vh", markLabel(mark)));
        }
        figure.closest("[data-mark-interior]")?.toggleAttribute("hidden", !primary);

        let deciding = false;
        for (const note of figure.querySelectorAll<HTMLElement>("[data-deciding-grams]")) {
          const show = extrema.tied.has(Number(note.dataset.decidingGrams));
          note.className = show ? "cv deciding-grams" : "";
          note.textContent = show ? (note.dataset.markText as string) : "";
          deciding ||= show;
        }
        const suffix = figure.querySelector<HTMLElement>("[data-mark-suffix]");
        if (suffix) {
          suffix.textContent = deciding ? (suffix.dataset.markSuffix as string) : "";
          const join = figure.nextElementSibling;
          if (join) join.textContent = deciding ? " – " : "–";
        }
      }
    }
  }

  // A star out of sight, in a hidden row or an unmarked middle figure, needs no note.
  const stars = [...table.querySelectorAll(".star")];
  const starless = (other: string) => stars.every((star) => star.closest(`[hidden], ${other}`));
  const note = doc.querySelector("#table > .sub");
  note?.classList.toggle("u-m", starless(".u-m"));
  note?.classList.toggle("u-i", starless(".u-i"));
}
