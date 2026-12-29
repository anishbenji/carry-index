import { render } from "@solidjs/web";
import { expect, it } from "vitest";
import { articleFromMarkdown, keepSourceIds, noteFromMarkdown } from "../build/notes.ts";
import { NYLON_SOURCE_IDS } from "../build/nylon-source-ids.ts";
import { POLYESTER_SOURCE_IDS } from "../build/polyester-source-ids.ts";
import { ContentPageView } from "../src/notes.tsx";

const NEW = "https://example.com/new";

it.each([
  ["nylon", NYLON_SOURCE_IDS],
  ["polyester", POLYESTER_SOURCE_IDS],
])(
  "keeps the id of each %s source on file, and never gives one of those ids to another source or a repeat",
  (id, ids) => {
    const SHEET = { id, path: `/fabrics/${id}`, label: id };
    const kept = [ids[50] ?? "", ids[3] ?? ""];
    const note = noteFromMarkdown(
      SHEET.path,
      [
        `Page: \`/fabrics/${id}\` · written 1 Jan 2000.`,
        "## Sources",
        [NEW, ...kept, kept[0]].map((url, i) => `${i + 1}. [Source](${url})`).join("\n"),
      ].join("\n\n"),
      false,
    );
    const text = [
      "# Example",
      "A subtitle",
      "The lede.",
      "- **Fibre:** Nylon [^1]",
      "## Part {#part}",
      "Text [^1][^2][^3][^4].",
    ];
    const [article] = keepSourceIds([articleFromMarkdown(SHEET, text.join("\n\n"), note)]);
    if (!article) throw new Error("no article");
    const root = document.createElement("div");
    const dispose = render(() => <ContentPageView page={{ kind: "article", article, sheets: [SHEET] }} />, root);
    const opened = [...root.querySelectorAll("p sup a")].map((cite) => {
      const id = cite.getAttribute("href")?.slice(1) ?? "";
      return [cite.textContent, id, root.querySelector(`[id="${id}"] a`)?.getAttribute("href")];
    });
    dispose();
    expect(opened).toEqual([
      ["1", `src-${ids.length + 1}`, NEW],
      ["2", "src-51", kept[0]],
      ["3", "src-4", kept[1]],
      ["4", `src-${ids.length + 4}`, kept[0]],
    ]);
  },
);
