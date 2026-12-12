// @vitest-environment node
import { describe, expect, it } from "vitest";
import { readerText } from "../../../packages/deploy/src/copy-voice.ts";
import { nounUses, wordingReport } from "./noun-uses.ts";

describe("readerText and nounUses", () => {
  it("find the noun in text, attributes and the meta description, and pass the verb phrases", () => {
    const html =
      '<head><meta name="description" content="Each build&#39;s weight."><style>.builds-sec{}</style></head>' +
      '<p data-build="x" class="builds-sec">Polyester builds up static; <span aria-label="2 builds">2</span></p>' +
      "<!-- the build --><script>builds()</script><svg><desc>Builds of one model</desc></svg>";
    expect(nounUses(readerText(html)).map((u) => u.match(/\[(\w+)\]/)?.[1])).toEqual(["Builds", "build", "builds"]);
  });
});

describe("readerText and nounUses on citations and blocks", () => {
  const uses = (html: string) => nounUses(readerText(html));

  it("leave a quoted citation title marked data-cite as published, and read its attributes", () => {
    expect(uses('<a data-cite href="https://example.com/review">The Lighter Build</a>')).toEqual([]);
    expect(uses("<p>The Lighter Build</p>")).toHaveLength(1);
    expect(uses('<a data-cite href="https://example.com/review" title="The Lighter Build">Title</a>')).toHaveLength(1);
  });

  it("allow the verb phrase only within one block or attribute value", () => {
    expect(uses("<p>Moisture builds up inside</p>")).toEqual([]);
    expect(uses("<p>Two builds</p><p>Up to 30 L</p>")).toHaveLength(1);
    expect(uses('<img alt="Two builds" title="up to 30 L">')).toHaveLength(1);
  });
});

describe("wordingReport", () => {
  const uses = [{ file: "bags/private-page.html", use: "Two [builds] of the secret pack" }];

  it("prints counts only in CI, never a page's path or text", () => {
    const report = wordingReport(uses, ["drafts/unread.html"], true);
    expect(report).toContain("1 use");
    expect(report).toContain("1 page");
    for (const leak of ["private-page", "secret", "builds", "unread.html"]) expect(report).not.toContain(leak);
  });

  it("names each page and the text around each use in a local run", () => {
    const report = wordingReport(uses, ["drafts/unread.html"], false);
    expect(report).toContain("bags/private-page.html: Two [builds] of the secret pack");
    expect(report).toContain("drafts/unread.html");
  });
});
