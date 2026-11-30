import { describe, expect, it } from "vitest";
import { findProcessVoice, readerText, scanSiteVoice } from "../../deploy/src/copy-voice.ts";
import { makeTree } from "./helpers.ts";

/** A synthetic built page: the body as given, inside the shell every page has. */
const page = (body: string): string =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Example</title></head><body><main>${body}</main></body></html>`;

const phrases = (html: string): string[] => findProcessVoice(html).map((f) => f.phrase);

describe("findProcessVoice: research and selection narration in body text fails", () => {
  it.each([
    ["Left out: Example Absent Pack.", "Left out"],
    ["We are leaving them out for now.", "leaving them out"],
    ["I couldn't find a care page.", "I couldn't find"],
    ["I could not confirm the year.", "I could not confirm"],
    ["I didn't see it at that shop.", "I didn't see"],
    ["I haven't confirmed it on the maker's site.", "I haven't confirmed"],
    ["I cannot locate the patent.", "I cannot locate"],
    ["I found no owner reports.", "I found no"],
    ["I found nothing on noise.", "I found nothing"],
    ["Most were sold out when I checked.", "when I checked"],
    ["My search wasn't exhaustive.", "My search"],
    ["The list is not exhaustive.", "not exhaustive"],
    ['So treat that as "not found".', 'treat that as "not found'],
    ["Which fabrics count is my call.", "my call"],
    ["As I get to review bags myself, more follow.", "As I get to"],
    ["I'll add my own reviews.", "I'll add"],
    ["There is no sign that a new build exists.", "no sign that"],
    ["We looked everywhere for it.", "We looked everywhere"],
    ["I searched for a data sheet.", "I searched for"],
    ["Four reviewers and owners agree.", "Four reviewers and owners agree"],
    ["three reviews agree", "three reviews agree"],
    ["12 sources agree on this.", "12 sources agree"],
    ["Challenge's page is the better bet, but I can't be sure from an undated page.", "I can't be sure"],
    ["That may be an earlier or custom build. I can't tell.", "I can't tell"],
    ["I cant tell which is newer.", "I cant tell"],
    ["I cannot be sure of the year.", "I cannot be sure"],
    ["I haven't found a care page.", "I haven't found"],
    ["I have not found one.", "I have not found"],
    ["We couldn't find it.", "We couldn't find"],
    ["Hyosung's own pages that I could reach don't say.", "that I could reach"],
  ])("%j fails on %j", (sentence, phrase) => {
    expect(phrases(page(`<p>${sentence}</p>`))).toEqual([phrase]);
  });

  it("reports the matched phrase and the sentence it sits in, not the whole paragraph", () => {
    const html = page("<p>Spot clean only. Most were sold out when I checked, at $26 a yard. Prices change.</p>");
    expect(findProcessVoice(html)).toEqual([
      { phrase: "when I checked", sentence: "Most were sold out when I checked, at $26 a yard." },
    ]);
  });

  it("folds typographic apostrophes and quotes, written or as character references, before matching", () => {
    expect(phrases(page("<p>I couldn’t find it.</p>"))).toEqual(["I couldn't find"]);
    expect(phrases(page("<p>I couldn&#8217;t find it.</p>"))).toEqual(["I couldn't find"]);
    expect(phrases(page("<p>I couldn&#x2019;t find it.</p>"))).toEqual(["I couldn't find"]);
    expect(phrases(page("<p>I couldn&rsquo;t find it.</p>"))).toEqual(["I couldn't find"]);
    expect(phrases(page("<p>I&#39;ll add more.</p>"))).toEqual(["I'll add"]);
    expect(phrases(page("<p>Treat this as “not found”.</p>"))).toEqual(['Treat this as "not found']);
  });

  it("reads a phrase split by inline markup or line breaks as the reader does", () => {
    expect(phrases(page("<p>I <em>found</em>\n  no data.</p>"))).toEqual(["I found no"]);
    expect(phrases(page('<p><b>Left</b> out: <a href="/fabrics">a pack</a>.</p>'))).toEqual(["Left out"]);
  });

  it("does not join text across blocks into a phrase", () => {
    expect(phrases(page("<h2>Left</h2><p>out in the rain, the bag stays dry.</p>"))).toEqual([]);
  });

  it.each([
    ["label", "<label>Sort</label><span>my call</span>"],
    ["button", "<button>Sort</button><span>my call</span>"],
    ["legend", "<fieldset><legend>Sort</legend><span>my call</span></fieldset>"],
    ["option", "<select><option>Sort</option><option>my call</option></select>"],
    ["SVG text", "<svg><text>Sort</text><text>my call</text></svg>"],
    ["SVG desc", "<svg><desc>Sort</desc><text>my call</text></svg>"],
  ])("does not glue %s text to the text beside it, so a phrase starting an element is read", (_, body) => {
    expect(phrases(page(body))).toEqual(["my call"]);
  });

  it("keeps control and SVG text on lines of their own in the reader text", () => {
    expect(readerText(page("<label>Sort</label><span>my call</span>"))).toBe("Example\nSort\nmy call");
  });

  it("reads a phrase in an internal link: only outbound citation links are exempt", () => {
    expect(phrases(page('<p><a href="/about">I found no sign</a> of it.</p>'))).toEqual(["I found no"]);
  });

  it("ignores scripts, styles and comments", () => {
    const html = page(
      '<script>var s = "I found no";</script><style>.x::after{content:"left out"}</style><!-- my call --><p>Clean.</p>',
    );
    expect(findProcessVoice(html)).toEqual([]);
  });

  it("reads what a script inside a <!-- does not hide: the rest of the page after the script", () => {
    expect(phrases(page('<p>ok</p><script>var a = "<!--";</script><p>I found no data.</p>'))).toEqual(["I found no"]);
    expect(phrases(page("<p>ok</p><style>/* <!-- */ .x{}</style><p>I found no data.</p>"))).toEqual(["I found no"]);
    expect(phrases(page('<script>var a = "<p>";</SCRIPT ><p>I found no data.</p>'))).toEqual(["I found no"]);
  });

  it("reads noscript text, which readers without scripts see", () => {
    expect(phrases(page("<noscript><p>I found no data.</p></noscript>"))).toEqual(["I found no"]);
  });

  it("checks the page title too", () => {
    expect(phrases("<!doctype html><title>Left out bags</title><p>Clean.</p>")).toEqual(["Left out"]);
  });

  it("leaves plain statements of fact alone", () => {
    const html = page(
      "<p>Challenge's FAQ gives no care guidance. Most colours were sold out on 23 October 2026. Owner reviews agree " +
        "the strap is short. The cleft outline shows. My calculation, not the maker's.</p>",
    );
    expect(findProcessVoice(html)).toEqual([]);
  });
});

it("leaves telling and certainty that are not the writer's doubt alone", () => {
  const html = page("<p>You can tell the builds apart by the seams. Owners say they can be sure of the fit.</p>");
  expect(findProcessVoice(html)).toEqual([]);
});

describe("findProcessVoice: other people's words in citations pass", () => {
  it("exempts the same phrase inside an outbound citation link", () => {
    const html = page(
      '<p>Light for its size.<span class="sup"><a class="ext" href="https://reviews.example.com/a">' +
        "Four reviewers agree: I couldn't find a lighter bag</a></span></p>",
    );
    expect(findProcessVoice(html)).toEqual([]);
  });

  it("exempts the links in a reference list and a numbered source list, but reads the site's text beside them", () => {
    const html = page(
      '<ul class="refs"><li><a href="https://video.example.com/1">Video</a>: When I checked the lightest bag</li></ul>' +
        '<ol class="srclist"><li id="src-1"><a href="https://example.org/x">I found no better pack</a> — undated</li>' +
        "<li><ol><li>nested, still my call</li></ol> and after the nested list, left out</li></ol>",
    );
    // The linked titles are other people's words; the notes around them are the site's own and are checked.
    expect(phrases(html)).toEqual(["When I checked", "my call", "left out"]);
  });

  it("reads the text after an exempt element again", () => {
    const html = page(
      '<ol class="srclist"><li>Fine</li></ol><p>I found no data.</p><p><a href="https://example.net/">t</a> left out</p>',
    );
    expect(phrases(html)).toEqual(["I found no", "left out"]);
  });
});

describe("readerText", () => {
  it("decodes references, keeps blocks on their own lines and drops exempt elements", () => {
    expect(readerText(page('<h1>A &amp; B</h1><p>One<br>two <a href="https://example.com/">cited</a> three</p>'))).toBe(
      "Example\nA & B\nOne\ntwo three",
    );
  });
});

describe("scanSiteVoice", () => {
  it("reports each built page's findings by its path, and counts the pages it read", () => {
    const tree = makeTree({
      "index.html": page("<p>Clean.</p>"),
      "fabrics/ultra.html": page("<p>I found no care guidance.</p>"),
      "assets/notes.txt": "I found no care guidance.",
      "fabrics/figures/a.svg": "<svg><text>my call</text></svg>",
    });
    try {
      expect(scanSiteVoice(tree.root)).toEqual({
        pages: 2,
        findings: [{ file: "fabrics/ultra.html", phrase: "I found no", sentence: "I found no care guidance." }],
        unread: [],
      });
    } finally {
      tree.cleanup();
    }
  });

  it("reads no page in a folder with none, so a caller can refuse an empty build", () => {
    const tree = makeTree({ "a.txt": "x" });
    try {
      expect(scanSiteVoice(tree.root)).toEqual({ pages: 0, findings: [], unread: [] });
    } finally {
      tree.cleanup();
    }
  });
});

describe("scanSiteVoice and pages it cannot read", () => {
  it.each([
    ["an outbound link that never closes", '<p><a href="https://example.com/x">Review<p>I found no data.</p>'],
    ["a script that never closes", "<p>ok</p><script>var a = 1;<p>I found no data.</p>"],
    ["a comment that never closes", "<p>ok</p><!-- note <p>I found no data.</p>"],
  ])("lists a page with %s as unread, so the check fails instead of passing the rest unread", (_, body) => {
    const tree = makeTree({ "index.html": page("<p>Clean.</p>"), "broken.html": page(body) });
    try {
      expect(scanSiteVoice(tree.root)).toEqual({ pages: 2, findings: [], unread: ["broken.html"] });
    } finally {
      tree.cleanup();
    }
  });

  it("lists a built page it cannot read (a link), so the check fails instead of passing it unread", async () => {
    const { symlinkSync } = await import("node:fs");
    const { join } = await import("node:path");
    const tree = makeTree({ "index.html": page("<p>Clean.</p>"), "real.txt": "I found no data." });
    try {
      symlinkSync(join(tree.root, "real.txt"), join(tree.root, "linked.html"));
      expect(scanSiteVoice(tree.root)).toEqual({ pages: 1, findings: [], unread: ["linked.html"] });
    } finally {
      tree.cleanup();
    }
  });
});

describe("findProcessVoice: text readers meet in attributes and the page description", () => {
  it("reads aria-label, title and alt values and the meta description", () => {
    const html =
      '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Example</title>' +
      '<meta name="description" content="Bags in one list. Which fabrics count is my call."></head><body><main>' +
      '<section aria-label="Chart, left out of print"><img alt="When I checked the front" src="/a.svg">' +
      '<span title="I found no figure">x</span></section></main></body></html>';
    expect(phrases(html)).toEqual(["my call", "left out", "When I checked", "I found no"]);
  });

  it("reads placeholder values and the og:description", () => {
    const html =
      '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Example</title>' +
      '<meta property="og:description" content="Bags in one list. Which fabrics count is my call."></head><body>' +
      '<main><input type="search" placeholder="Left out bags"></main></body></html>';
    expect(phrases(html)).toEqual(["my call", "Left out"]);
  });

  it("leaves the attributes of an outbound citation link alone", () => {
    const html = page('<p>Light.<a href="https://reviews.example.com/a" title="When I checked it">Review</a></p>');
    expect(findProcessVoice(html)).toEqual([]);
  });
});
