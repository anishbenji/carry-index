import type { ComparisonInputs } from "../comparison-marks.ts";
import { comparisonExtrema, markGlyph, markLabel, marksFor, primaryMark } from "../comparison-marks.ts";

type MarkColumn = "weight" | "rate" | "price";

/** Only the marks and their dependent notes change. The server renders every measurement. */
export function updateComparisonMarks(table: HTMLTableElement): void {
  const rows = [...table.querySelectorAll<HTMLTableRowElement>("tbody tr[data-compare]:not([hidden])")];
  const extrema = comparisonExtrema(rows.map((row) => JSON.parse(row.dataset.compare as string) as ComparisonInputs));
  const doc = table.ownerDocument;
  const key = doc.querySelector("[data-mark-price-key]");
  if (key) {
    (key.firstChild as Node).textContent = extrema.price ? ", " : " and ";
    (key.lastChild as Node).textContent = extrema.price ? " and Price" : "";
  }

  for (const row of rows) {
    for (const cell of row.querySelectorAll<HTMLElement>("[data-mark-column]")) {
      const range = extrema[cell.dataset.markColumn as MarkColumn];
      for (const figure of cell.querySelectorAll<HTMLElement>("[data-mark-values]")) {
        const marks = marksFor((figure.dataset.markValues as string).split(",").map(Number), range);
        const primary = primaryMark(marks);
        figure.className = primary ? `figure ${primary}` : "figure";
        for (const node of figure.querySelectorAll(".mk, .vh")) node.remove();
        const before = figure.firstChild;
        for (const mark of marks) {
          const glyph = doc.createElement("span");
          glyph.className = primary === mark ? "mk" : `mk ${mark}`;
          glyph.ariaHidden = "true";
          glyph.textContent = markGlyph(mark);
          figure.insertBefore(glyph, before);
          const label = doc.createElement("span");
          label.className = "vh";
          label.textContent = markLabel(mark);
          figure.append(label);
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
}
