/**
 * T9: check 2, the canary (privacy-wall design v2, section 5). `CJ-PUBLIC-` marks what the site renders and must
 * appear in a fixture build; `CJ-CANARY-` marks what must never ship and must not appear in any encoding. The
 * fixture build is generated at test time and is synthetic.
 */
import { afterEach, describe, expect, test } from "vitest";
import { CANARY_MARKER, PUBLIC_CONTACT_ALIAS, PUBLIC_MARKER, scanBundle } from "../src/canary.ts";
import { main } from "../src/cli.ts";
import { checkHeaders } from "../src/headers.ts";
import { expectReportedPrivately, fakeIo } from "./gate-io.ts";
import type { TempDir } from "./helpers.ts";
import { MINIMAL_HEADERS, PR8_EXTERNAL, PR8_INLINE, tempDir, writeTree } from "./helpers.ts";

// Built at run time, so no address literal sits in this file (the CI email scan reads every tracked line).
const at = (local: string, domain: string): string => [local, domain].join("@");

const temps: TempDir[] = [];
afterEach(() => {
  for (const t of temps.splice(0)) t.cleanup();
});

/** A fixture build: the public marker in rendered fields, as the real build on a fixture data root would emit. */
function fixtureBuild(extra: Record<string, string> = {}): TempDir {
  const dir = tempDir("cj-fixture-build-");
  temps.push(dir);
  writeTree(dir.root, {
    "404.html": "<!doctype html><title>Not found</title>",
    _headers: MINIMAL_HEADERS,
    "uhmwpe-backpacks.html": `<!doctype html><title>Listing</title><li data-key="example">${PUBLIC_MARKER}MODEL-LABEL</li>`,
    "bags/example-pack-30.html": `<!doctype html><h1>${PUBLIC_MARKER}MODEL-LABEL</h1><p>${PUBLIC_MARKER}VARIANT-NAME</p>`,
    "data/fit/example-pack-30.json": JSON.stringify({
      slug: "example-pack-30",
      variants: [{ name: `${PUBLIC_MARKER}VARIANT-NAME` }],
    }),
    ...extra,
  });
  return dir;
}

const htmlEntities = (text: string, hex: boolean): string =>
  [...text].map((c) => (hex ? `&#x${c.charCodeAt(0).toString(16)};` : `&#${c.charCodeAt(0)};`)).join("");
const jsonEscaped = (text: string): string =>
  [...text].map((c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`).join("");
const percentEncoded = (text: string): string =>
  [...text].map((c) => `%${c.charCodeAt(0).toString(16).toUpperCase().padStart(2, "0")}`).join("");

describe("T9 check 2: the canary", () => {
  test("T9 a fixture build with the public marker in rendered fields and no canary passes, public marker required", async () => {
    expect([CANARY_MARKER, PUBLIC_MARKER]).toEqual(["CJ-CANARY-", "CJ-PUBLIC-"]);
    expect(await scanBundle(fixtureBuild().root, { requirePublicMarker: true })).toEqual([]);
  });

  test("T9 a fixture build missing the public marker fails, so a build that rendered nothing cannot pass", async () => {
    const dir = tempDir("cj-fixture-build-");
    temps.push(dir);
    writeTree(dir.root, { "404.html": "<!doctype html><title>Not found</title>" });
    expect(await scanBundle(dir.root, { requirePublicMarker: true })).toEqual([
      { path: ".", rule: "public-marker-missing" },
    ]);
  });

  const canary = `${CANARY_MARKER}0001-PRIVATE-NOTE`;
  test.each([
    ["plain", "bags/example-pack-30.html", `<!doctype html><p>${canary}</p>`],
    ["JSON-escaped", "data/fit/example-pack-30.json", `{"note":"${jsonEscaped(canary)}"}`],
    ["URL-encoded", "uhmwpe-backpacks.html", `<!doctype html><a href="/search?q=${percentEncoded(canary)}">x</a>`],
    [
      "URL-encoded, hyphens only",
      "uhmwpe-backpacks.html",
      `<!doctype html><a href="/q?n=${canary.replaceAll("-", "%2D")}">x</a>`,
    ],
    ["HTML decimal entities", "bags/example-pack-30.html", `<!doctype html><p>${htmlEntities(canary, false)}</p>`],
    ["HTML hex entities", "bags/example-pack-30.html", `<!doctype html><p>${htmlEntities(canary, true)}</p>`],
    ["base64, aligned", "404.html", `<!doctype html><img src="data:text/plain;base64,${btoa(canary)}">`],
    ["base64, offset 1", "404.html", `<!doctype html><img src="data:text/plain;base64,${btoa(`x${canary}`)}">`],
    ["base64, offset 2", "404.html", `<!doctype html><img src="data:text/plain;base64,${btoa(`xy${canary}`)}">`],
  ])(
    "T9 a canary planted %s in a fixture build fails with rule canary, naming the file",
    async (_form, path, content) => {
      const build = fixtureBuild({ [path]: content });
      expect(await scanBundle(build.root, { requirePublicMarker: true })).toEqual([{ path, rule: "canary" }]);
    },
  );

  test.each([
    ["inline", PR8_INLINE],
    ["external", PR8_EXTERNAL],
  ])(
    "T9 PR 8's real static output (%s) has no canary, email or local-path hit (no false positives)",
    async (_name, dir) => {
      expect(await scanBundle(dir)).toEqual([]);
    },
  );

  test.each([
    [
      "an email address",
      "bags/example-pack-30.html",
      `<!doctype html><p>write to ${at("someone", "example.com")}</p>`,
      "email",
    ],
    [
      "a macOS home path",
      "data/fit/example-pack-30.json",
      '{"src":"/Users/someone/code/carry-index/data"}',
      "local-path",
    ],
    ["a Linux home or CI path", "404.html", "<!doctype html><!-- /home/runner/work/carry-index -->", "local-path"],
    ["a Windows home path", "404.html", "<!doctype html><p>C:\\Users\\someone\\carry-index</p>", "local-path"],
  ])("T9 %s in a bundle fails the heuristic scan, naming the file", async (_name, path, content, rule) => {
    const build = fixtureBuild({ [path]: content });
    expect(await scanBundle(build.root)).toEqual([{ path, rule }]);
  });

  // The site's one public contact alias (ADR-0033) may ship, written exactly; nothing near it may.
  const alias = at("hello", "carryjournal.com");

  test("T9 the public contact alias is hello at carryjournal.com, lower case", () => {
    expect(PUBLIC_CONTACT_ALIAS).toBe(alias);
  });

  test.each([
    ["on /about", "about.html", `<!doctype html><p>Write to <a href="mailto:${alias}">${alias}</a>.</p>`],
    [
      ".well-known/security.txt",
      ".well-known/security.txt",
      `Contact: mailto:${alias}\nExpires: 2027-11-30T00:00:00Z\n`,
    ],
    ["as HTML entities", "about.html", `<!doctype html><p>${htmlEntities(alias, false)}</p>`],
    ["JSON-escaped", "data/site.json", `{"contact":"${jsonEscaped(alias)}"}`],
  ])("T9 the public contact alias %s passes the heuristic scan", async (_name, path, content) => {
    expect(await scanBundle(fixtureBuild({ [path]: content }).root)).toEqual([]);
  });

  test.each([
    ["another address at the alias's domain", at("owner", "carryjournal.com")],
    ["an address at a subdomain of it", at("hello", "kit.carryjournal.com")],
    ["the alias with a longer local part", at("xhello", "carryjournal.com")],
    ["the alias as a prefix of a longer domain", at("hello", "carryjournal.com.example.net")],
    ["the alias with a longer last label", at("hello", "carryjournal.community")],
    ["an upper-case local part", at("HELLO", "carryjournal.com")],
    ["an upper-case domain", at("hello", "CarryJournal.com")],
    ["an ordinary address", at("someone", "mail-provider.example.net")],
  ])("T9 %s fails the heuristic scan, near the alias or not", async (_name, address) => {
    const path = "about.html";
    const build = fixtureBuild({ [path]: `<!doctype html><p>write to ${address}</p>` });
    expect(await scanBundle(build.root)).toEqual([{ path, rule: "email" }]);
  });

  // The real /about layouts: a label in the element before the alias. The tag-stripped readings join the two
  // (`Contacthello@…`), so the alias passes only because each standalone one is blanked first (site audit 66, P2).
  test.each([
    ["after a heading", `<h2>Contact</h2><p>${alias}</p>`],
    ["after a heading, white space between", `<h2>Contact</h2>\n  <p>${alias}</p>`],
    ["in a description list, linked", `<dl><dt>Email</dt><dd><a href="mailto:${alias}">${alias}</a></dd></dl>`],
    ["after a line break", `<p>Email:<br>${alias}</p>`],
  ])("T9 the public contact alias %s passes the heuristic scan", async (_name, body) => {
    const content = `<!doctype html><title>About</title>${body}`;
    expect(await scanBundle(fixtureBuild({ "about.html": content }).root)).toEqual([]);
  });

  test("T9 the public contact alias as security.txt writes it passes the heuristic scan", async () => {
    const content = `Contact: mailto:${alias}\n`;
    expect(await scanBundle(fixtureBuild({ ".well-known/security.txt": content }).root)).toEqual([]);
  });

  // A character the email standard allows in a local part before it, or a domain that goes on after it, makes a
  // different address that contains the alias: it is allowed only standing alone (site audit 66, security P2).
  const notStandalone = [
    ["an apostrophe before it", `o'${alias}`],
    ["an equals sign before it", `bounce=${alias}`],
    ["an exclamation mark before it", `x!${alias}`],
    ["a label glued to it", `Contact${alias}`],
    ["two more labels after it", `${alias}.a.b`],
    ["a punycode label after it", `${alias}.xn--p1ai`],
  ];

  test.each(notStandalone)("T9 the alias with %s fails the heuristic scan in a page", async (_name, address) => {
    const path = "about.html";
    const build = fixtureBuild({ [path]: `<!doctype html><h2>Contact</h2><p>${address}</p>` });
    expect(await scanBundle(build.root)).toEqual([{ path, rule: "email" }]);
  });

  test.each(notStandalone)("T9 the alias with %s fails the heuristic scan in a text file", async (_name, address) => {
    const path = ".well-known/security.txt";
    const build = fixtureBuild({ [path]: `Contact: mailto:${address}\n` });
    expect(await scanBundle(build.root)).toEqual([{ path, rule: "email" }]);
  });

  // A non-ASCII character before the alias makes an internationalised mailbox (RFC 6531) that ends in it (site audit
  // 66 r3, P3).
  test.each([
    ["in a page", "about.html", `<!doctype html><p>é${alias}</p>`],
    ["in a page, written as an entity", "about.html", `<!doctype html><p>&#233;${alias}</p>`],
    ["in a text file", ".well-known/security.txt", `Contact: mailto:é${alias}\n`],
  ])("T9 the alias after a non-ASCII letter fails the heuristic scan %s", async (_name, path, content) => {
    expect(await scanBundle(fixtureBuild({ [path]: content }).root)).toEqual([{ path, rule: "email" }]);
  });

  // A non-ASCII character straight after the alias goes on with the domain (an internationalised label, `.рф`) or is
  // glued to it, so the alias does not stand alone (owner decision, 1 Dec 2026): copy must not glue non-ASCII
  // punctuation (a curly quote, an em dash, a no-break space) to the address.
  const nonAsciiAfter = [
    ["an internationalised label after it", `${alias}.рф`],
    ["a non-ASCII letter after it", `${alias}é`],
    ["a closing curly quote after it", `${alias}\u201d`],
    ["an em dash after it", `${alias}\u2014`],
    ["a no-break space after it", `${alias}\u00a0`],
  ];

  test.each(nonAsciiAfter)("T9 the alias with %s fails the heuristic scan in a page", async (_name, address) => {
    const path = "about.html";
    const build = fixtureBuild({ [path]: `<!doctype html><h2>Contact</h2><p>${address}</p>` });
    expect(await scanBundle(build.root)).toEqual([{ path, rule: "email" }]);
  });

  test.each(nonAsciiAfter)("T9 the alias with %s fails the heuristic scan in a text file", async (_name, address) => {
    const path = ".well-known/security.txt";
    const build = fixtureBuild({ [path]: `Contact: mailto:${address}\n` });
    expect(await scanBundle(build.root)).toEqual([{ path, rule: "email" }]);
  });

  test.each([
    ["a no-break space entity after it", `${alias}&nbsp;`],
    ["<wbr> and a non-ASCII letter after it", `${alias}<wbr>é`],
    ["a dot, <wbr> and an internationalised label after it", `${alias}.<wbr>рф`],
  ])("T9 the alias with %s fails the heuristic scan in a page", async (_name, body) => {
    const path = "about.html";
    const build = fixtureBuild({ [path]: `<!doctype html><h2>Contact</h2><p>${body}</p>` });
    expect(await scanBundle(build.root)).toEqual([{ path, rule: "email" }]);
  });

  test.each([
    ["a full stop", `<p>Write to ${alias}.</p>`],
    ["a comma", `<p>Write to ${alias}, or not.</p>`],
    ["a closing bracket", `<p>(Write to ${alias})</p>`],
    ["a space before the end tag", `<h2>Contact</h2><p>${alias} </p>`],
    ["a line break", `<h2>Contact</h2><p>${alias}<br>next</p>`],
  ])("T9 the public contact alias followed by %s passes the heuristic scan", async (_name, body) => {
    const content = `<!doctype html><title>About</title>${body}`;
    expect(await scanBundle(fixtureBuild({ "about.html": content }).root)).toEqual([]);
  });

  // Tags a browser may ignore are walked past, failing closed (site audit 66 r5): before the alias only the start tag
  // of a block element or a line break counts, after it only `</p>`, a line break or such a start tag, and no table
  // part does (a stray `<td>` is dropped, and text inside a `<table>` is moved out before it).
  test.each([
    ["a stray end tag before it", `owner.</div>${alias}`],
    ["a stray table cell before it", `x.<td>${alias}`],
    ["a table around it", `owner.<table>${alias}</table>`],
    ["a stray table cell after it", `${alias}<td>.example.org`],
    ["a stray end tag after it", `${alias}</div>.example.org`],
    ["a stray list end tag and letters after it", `${alias}</li>x`],
    // An element whose content a browser does not show joins the text on each side of it (66 r5).
    ["a script before it", `o'<script>x=1;</script>${alias}`],
    ["a style after it", `${alias}<style>p{}</style>.example.org`],
    ["a no-script block after it", `${alias}<noscript>;</noscript>.example.org`],
  ])("T9 the alias with %s fails the heuristic scan in a page", async (_name, body) => {
    const path = "about.html";
    const build = fixtureBuild({ [path]: `<!doctype html><h2>Contact</h2><p>${body}</p>` });
    expect(await scanBundle(build.root)).toEqual([{ path, rule: "email" }]);
  });

  // Table cells side by side are not joined in a browser, but a table part is never a boundary, so the alias next to
  // one fails closed (site audit 66 r5).
  test("T9 the public contact alias in a table cell beside a label fails the heuristic scan, closed", async () => {
    const path = "about.html";
    const body = `<table><tr><th>Email</th><td>${alias}</td><td>next</td></tr></table>`;
    const build = fixtureBuild({ [path]: `<!doctype html><title>About</title>${body}` });
    expect(await scanBundle(build.root)).toEqual([{ path, rule: "email" }]);
  });

  // A character reference straight after the alias may go on with the domain even without its `;` (`&eacute`), and
  // one straight before it may join the local part, so the alias beside one is never allowed (site audit 66 r5).
  const referenceBeside = [
    ["a named reference with no semicolon after it", `${alias}&eacute`],
    ["a no-break space with no semicolon after it", `${alias}&nbsp`],
    ["a numeric reference with no semicolon after it", `${alias}&#46example.org`],
    ["a greater-than reference after it", `&lt;${alias}&gt;`],
    ["an unknown named reference before it", `x&eacute;${alias}`],
  ];

  test.each(referenceBeside)("T9 the alias with %s fails the heuristic scan in a page", async (_name, body) => {
    const path = "about.html";
    const build = fixtureBuild({ [path]: `<!doctype html><h2>Contact</h2><p>${body}</p>` });
    expect(await scanBundle(build.root)).toEqual([{ path, rule: "email" }]);
  });

  test("T9 the alias after an unknown reference and <wbr> fails the heuristic scan in a page", async () => {
    const path = "about.html";
    const build = fixtureBuild({ [path]: `<!doctype html><h2>Contact</h2><p>x&eacute;<wbr>${alias}</p>` });
    expect(await scanBundle(build.root)).toEqual([{ path, rule: "email" }]);
  });

  test.each(referenceBeside)("T9 the alias with %s fails the heuristic scan in a text file", async (_name, text) => {
    const path = ".well-known/security.txt";
    const build = fixtureBuild({ [path]: `Contact: ${text}\n` });
    expect(await scanBundle(build.root)).toEqual([{ path, rule: "email" }]);
  });

  // A quoted local part (`"hello@…"@other`) or a second `@` makes the alias part of another address (site audit 66
  // r5).
  const quotedOrSecondAt = [
    ["in a quoted local part", at(`"${alias}"`, "example.org")],
    ["in a quoted local part after a letter", at(`x"${alias}"`, "example.org")],
    ["followed by another domain", at(alias, "example.org")],
  ];

  test.each(quotedOrSecondAt)("T9 the alias %s fails the heuristic scan in a page", async (_name, address) => {
    const path = "about.html";
    const build = fixtureBuild({ [path]: `<!doctype html><h2>Contact</h2><p>${address}</p>` });
    expect(await scanBundle(build.root)).toEqual([{ path, rule: "email" }]);
  });

  test.each(quotedOrSecondAt)("T9 the alias %s fails the heuristic scan in a text file", async (_name, address) => {
    const path = ".well-known/security.txt";
    const build = fixtureBuild({ [path]: `Contact: ${address}\n` });
    expect(await scanBundle(build.root)).toEqual([{ path, rule: "email" }]);
  });

  // A character reference may stand for the @ of a quoted local part or the start of a label (66 r5, automated
  // security review), so after a quote or a dot it counts as either.
  test.each([
    ["the @ written as a reference after <wbr>", `"${alias}"<wbr>&#64;example.org`],
    ["the @ written as a named reference after <wbr>", `"${alias}"<wbr>&commat;example.org`],
    ["a label written as a reference after a dot and <wbr>", `${alias}.<wbr>&#101;xample.org`],
  ])("T9 the alias with %s fails the heuristic scan in a page", async (_name, body) => {
    const path = "about.html";
    const build = fixtureBuild({ [path]: `<!doctype html><h2>Contact</h2><p>${body}</p>` });
    expect(await scanBundle(build.root)).toEqual([{ path, rule: "email" }]);
  });

  // A quoted local part that holds the alias and more text is another mailbox: the alias is allowed only as the
  // complete mailbox (66 r6).
  const quotedWithMore = [
    ["followed by more text in a quoted local part", at(`"${alias} x"`, "example.org")],
    ["between other text in a quoted local part", at(`"x ${alias} y"`, "example.org")],
  ];

  test.each(quotedWithMore)("T9 the alias %s fails the heuristic scan in a page", async (_name, address) => {
    const path = "about.html";
    const build = fixtureBuild({ [path]: `<!doctype html><h2>Contact</h2><p>${address}</p>` });
    expect(await scanBundle(build.root)).toEqual([{ path, rule: "email" }]);
  });

  test.each(quotedWithMore)("T9 the alias %s fails the heuristic scan in a text file", async (_name, address) => {
    const path = ".well-known/security.txt";
    const build = fixtureBuild({ [path]: `Contact: ${address}\n` });
    expect(await scanBundle(build.root)).toEqual([{ path, rule: "email" }]);
  });

  test.each([
    ["more text and a tag in a quoted local part", `"${alias} <b>x</b>"${at("", "example.org")}`],
    ["more text in a local part quoted with references", `&quot;${alias} x&quot;${at("", "example.org")}`],
    ["more text in a quoted local part, a tag before the @", `"${alias} x"<wbr>${at("", "example.org")}`],
  ])("T9 the alias with %s fails the heuristic scan in a page", async (_name, body) => {
    const path = "about.html";
    const build = fixtureBuild({ [path]: `<!doctype html><h2>Contact</h2><p>${body}</p>` });
    expect(await scanBundle(build.root)).toEqual([{ path, rule: "email" }]);
  });

  test.each([
    ["in quotes, then a sentence", `<p>Write to "${alias}" or "the desk" at any time.</p>`],
    ["in quotes, then a quoted word", `<p>"${alias}" and "x"</p>`],
  ])("T9 the public contact alias %s passes the heuristic scan", async (_name, body) => {
    const content = `<!doctype html><title>About</title><h2>Contact</h2>${body}`;
    expect(await scanBundle(fixtureBuild({ "about.html": content }).root)).toEqual([]);
  });

  // A quote and an @ later on are a quoted local part only as a complete quoted mailbox: a quote before the alias, a
  // quote after it, an @ and a domain (site audit 66 r7, P2). About-page copy that names the alias and then quotes a
  // social handle with no domain is not one.
  const aliasThenHandle = [
    ["then a quoted handle", `Write to ${alias} or find us as "@handle".`],
    ["after quoted text, then a quoted handle", `"Hi": write to ${alias} or find us as "@handle".`],
    ["then a quoted handle with a second @", `Write to ${alias} or "@handle@social".`],
  ];

  test.each(aliasThenHandle)("T9 the public contact alias %s passes in a page", async (_name, copy) => {
    const content = `<!doctype html><title>About</title><h2>Contact</h2><p>${copy}</p>`;
    expect(await scanBundle(fixtureBuild({ "about.html": content }).root)).toEqual([]);
  });

  test.each(aliasThenHandle)("T9 the public contact alias %s passes in a text file", async (_name, copy) => {
    expect(await scanBundle(fixtureBuild({ "notes.txt": `${copy}\n` }).root)).toEqual([]);
  });

  // A quoted local part holds at most 64 characters (RFC 5321), so the quotes are looked for within 40 characters on
  // each side of the alias (64, less the alias and the two quotes), as the CI step does (site audit 66 r7, P3).
  test.each([
    ["40 characters before it", at(`"${"x ".repeat(20)}${alias}"`, "example.org")],
    ["40 characters after it", at(`"${alias}${" x".repeat(20)}"`, "example.org")],
    ["an escaped quote after it", at(`"${alias} \\" x"`, "example.org")],
    ["an IPv4 address literal after it", at(`"${alias} x"`, "[127.0.0.1]")],
    ["an IPv6 address literal after it", at(`"${alias} x"`, "[IPv6:2001:db8::1]")],
  ])("T9 the alias in a quoted local part with %s fails the heuristic scan", async (_name, address) => {
    for (const [path, content] of [
      ["about.html", `<!doctype html><h2>Contact</h2><p>${address}</p>`],
      ["notes.txt", `${address}\n`],
    ] as const) {
      expect(await scanBundle(fixtureBuild({ [path]: content }).root)).toEqual([{ path, rule: "email" }]);
    }
  });

  test("T9 plain-text quoted-mailbox scans stop at line breaks (66 r8, P3)", async () => {
    const content = `Reach our "desk"\n${alias}\nFollow "@site.example.org".\n`;
    expect(await scanBundle(fixtureBuild({ "notes.txt": content }).root)).toEqual([]);
  });

  test.each([
    ["a newline after the alias", `<p>"${alias}\nx"${at("", "example.org")}</p>`],
    ["a newline before the alias", `<p>"x\n${alias}"${at("", "example.org")}</p>`],
  ])("T9 a quoted mailbox in HTML with %s still fails (HTML folds newlines to spaces)", async (_name, body) => {
    const content = `<!doctype html><h2>Contact</h2>${body}`;
    expect(await scanBundle(fixtureBuild({ "about.html": content }).root)).toEqual([
      { path: "about.html", rule: "email" },
    ]);
  });

  test("T9 an alias with an unterminated numeric reference still blanks in markup (66 r8, P3)", async () => {
    for (const encoded of [alias.replace("@", "&#64"), alias.replace("@", "&#x40")]) {
      const content = `<!doctype html><title>About</title><h2>Contact</h2><p>${encoded}</p>`;
      expect(await scanBundle(fixtureBuild({ "about.html": content }).root)).toEqual([]);
    }
  });

  test.each([
    ["a hidden block tag", `<!doctype html>owner.<div hidden></div>${alias}`],
    ["a block tag with inline style", `<!doctype html>owner.<div style="display:inline"></div>${alias}`],
    ["a block tag with a class attribute", `<!doctype html>owner.<p class="inline">${alias}</p>`],
  ])("T9 an attributed block tag (%s) is never treated as a boundary (66 r8, P2)", async (_name, content) => {
    expect(await scanBundle(fixtureBuild({ "about.html": content }).root)).toEqual([
      { path: "about.html", rule: "email" },
    ]);
  });

  test.each([
    ["41 characters before it", `" ${"x ".repeat(20)}${alias} x"`],
    ["41 characters after it", `"${alias}${" x".repeat(20)} "`],
  ])("T9 the alias between quotes with %s, no longer a local part, passes", async (_name, quoted) => {
    for (const [path, content] of [
      ["about.html", `<!doctype html><h2>Contact</h2><p>${at(quoted, "example.org")}</p>`],
      ["notes.txt", `${at(quoted, "example.org")}\n`],
    ] as const) {
      expect(await scanBundle(fixtureBuild({ [path]: content }).root)).toEqual([]);
    }
  });

  // A tag name runs to white space, `/` or `>`: `<svg-icon>` is not `<svg>` and `<p-x>` is not `<p>` (66 r6).
  test("T9 the public contact alias after a custom element named svg-icon passes the heuristic scan", async () => {
    const content = `<!doctype html><svg-icon></svg-icon><h2>Contact</h2><p>${alias}</p>`;
    expect(await scanBundle(fixtureBuild({ "about.html": content }).root)).toEqual([]);
  });

  test.each([
    ["a custom element named p-x before it", `o'<p-x></p-x>${alias}`],
    ["a custom element named br-x before it", `o'<br-x>${alias}`],
    ["a custom element named div-x after it", `${alias}<div-x></div-x>.example.org`],
  ])("T9 the alias with %s fails the heuristic scan in a page", async (_name, body) => {
    const path = "about.html";
    const build = fixtureBuild({ [path]: `<!doctype html><h2>Contact</h2><p>${body}</p>` });
    expect(await scanBundle(build.root)).toEqual([{ path, rule: "email" }]);
  });

  // The alias written with character references is the same alias to a browser: on /about after a heading it passes
  // as the plain one does, and glued to other text it fails as the plain one does (66 r6).
  const encodedAlias = [
    ["plain", alias],
    ["with its @ as a decimal reference", alias.replace("@", "&#64;")],
    ["with its @ and dot as named references", alias.replace("@", "&commat;").replace(".", "&period;")],
    ["entirely as decimal references", htmlEntities(alias, false)],
    ["entirely as hex references", htmlEntities(alias, true)],
  ];

  test.each(encodedAlias)("T9 the public contact alias %s passes on /about after a heading", async (_name, written) => {
    for (const body of [`<p>${written}</p>`, `<p>Write to ${written}.</p>`]) {
      const content = `<!doctype html><title>About</title><h2>Contact</h2>${body}`;
      expect(await scanBundle(fixtureBuild({ "about.html": content }).root)).toEqual([]);
    }
  });

  test.each(encodedAlias)("T9 the public contact alias %s fails glued to a letter by <wbr>", async (_name, written) => {
    const path = "about.html";
    const build = fixtureBuild({ [path]: `<!doctype html><h2>Contact</h2><p>o'<wbr>${written}</p>` });
    expect(await scanBundle(build.root)).toEqual([{ path, rule: "email" }]);
  });

  test("T9 the alias in a quoted local part, <wbr> before the @, fails the heuristic scan in a page", async () => {
    const path = "about.html";
    const build = fixtureBuild({ [path]: `<!doctype html><p>"${alias}"<wbr>${at("", "example.org")}</p>` });
    expect(await scanBundle(build.root)).toEqual([{ path, rule: "email" }]);
  });

  test.each([
    ["in double quotes", `<p>Write to "${alias}".</p>`],
    ["in a description", `<dl><dt>Email</dt><dd>${alias}</dd></dl>`],
    ["in a list item", `<ul><li>${alias}</li></ul>`],
  ])("T9 the public contact alias %s passes the heuristic scan", async (_name, body) => {
    const content = `<!doctype html><title>About</title>${body}`;
    expect(await scanBundle(fixtureBuild({ "about.html": content }).root)).toEqual([]);
  });

  test.each([".", ",", ")", " "])("T9 the public contact alias followed by %j passes in a text file", async (end) => {
    const content = `Contact: mailto:${alias}${end}\n`;
    expect(await scanBundle(fixtureBuild({ ".well-known/security.txt": content }).root)).toEqual([]);
  });

  // An inline tag or comment next to the alias is not a boundary: a browser shows the text on each side joined, so
  // the alias is part of a longer address and the page fails (site audit 66 r3, pre-claude P2 and security P3).
  test.each([
    ["an apostrophe and <wbr> before it", `o'<wbr>${alias}`],
    ["an equals sign and an empty span before it", `bounce=<span></span>${alias}`],
    ["a letter and an empty <b> before it", `x<b></b>${alias}`],
    ["a dot and an empty comment before it", `owner.<!---->${alias}`],
    ["an apostrophe entity and <wbr> before it", `o&#39;<wbr>${alias}`],
    ["a non-ASCII letter and <wbr> before it", `é<wbr>${alias}`],
    ["a letter in a link before it", `<a href="/">x</a>${alias}`],
    ["a quoted > in a span before it", `x<span title=">">${alias}</span>`],
    ["<wbr> and another domain after it", `${alias}<wbr>.example.org`],
    ["<wbr> and a longer domain after it", `${alias}<wbr>.mail.example.net`],
    ["a dot, <wbr> and a label after it", `${alias}.<wbr>example.org`],
    ["an empty comment and more of a label after it", `${alias}<!---->mx`],
    ["<wbr> and a dot entity after it", `${alias}<wbr>&#46;example.org`],
  ])("T9 the alias with %s fails the heuristic scan in a page", async (_name, body) => {
    const path = "about.html";
    const build = fixtureBuild({ [path]: `<!doctype html><h2>Contact</h2><p>${body}</p>` });
    expect(await scanBundle(build.root)).toEqual([{ path, rule: "email" }]);
  });

  // Where an element name does not make a line of its own, it is not a boundary either (site audit 66 r3, automated
  // security review): in SVG, inside inline <svg> or <math>, an element a browser does not show (<title>) or ignores
  // in a body (<body>, <html>, <head>). Beside a CDATA section, whose text SVG shows, the alias is never blanked.
  test.each([
    [
      "an SVG drawing, a <p> between",
      "drawing.svg",
      `<svg xmlns="http://www.w3.org/2000/svg"><text>o'<p/>${alias}</text></svg>`,
    ],
    [
      "an SVG drawing, a CDATA section before",
      "drawing.svg",
      `<svg xmlns="http://www.w3.org/2000/svg"><text><![CDATA[o']]>${alias}</text></svg>`,
    ],
    [
      "an SVG drawing, a CDATA section after",
      "drawing.svg",
      `<svg xmlns="http://www.w3.org/2000/svg"><text>${alias}<![CDATA[.example.org]]></text></svg>`,
    ],
    [
      "a page, a <p> inside inline SVG",
      "about.html",
      `<!doctype html><h2>Contact</h2><svg><text>o'<p></p>${alias}</text></svg>`,
    ],
    [
      "a page, a <br> inside inline MathML",
      "about.html",
      `<!doctype html><h2>Contact</h2><math><mi>o'<br>${alias}</mi></math>`,
    ],
    [
      "a page, an empty <title> between",
      "about.html",
      `<!doctype html><h2>Contact</h2><p>o'<title></title>${alias}</p>`,
    ],
    ["a page, a stray <body> between", "about.html", `<!doctype html><h2>Contact</h2><p>o'<body>${alias}</p>`],
    [
      "a page, a stray </html> after",
      "about.html",
      `<!doctype html><h2>Contact</h2><p>${alias}</html>.example.org</p>`,
    ],
  ])("T9 the alias in %s fails the heuristic scan", async (_name, path, content) => {
    expect(await scanBundle(fixtureBuild({ [path]: content }).root)).toEqual([{ path, rule: "email" }]);
  });

  // Where foreign content ends is not worked out: from the first <svg> or <math> start tag on, no element is a
  // boundary, so `<svg a=/>` (not self-closing in HTML) or a `</svg>` in a script cannot end it early (66 r3).
  test.each([
    ["after an inline SVG drawing", `<svg><text>Mail</text></svg><p>o'<p></p>${alias}</p>`],
    ["after an SVG start tag that looks self-closing", `<svg a=/><p>o'<p></p>${alias}</p>`],
    ["after an SVG end tag in a script", `<svg><script>"</svg>"</script><p>o'<p></p>${alias}</p>`],
    ["after a heading, following an inline SVG drawing", `<svg><text>Mail</text></svg><h2>Contact</h2><p>${alias}</p>`],
  ])("T9 the alias %s fails the heuristic scan, closed", async (_name, body) => {
    const path = "about.html";
    const build = fixtureBuild({ [path]: `<!doctype html><h2>Contact</h2>${body}` });
    expect(await scanBundle(build.root)).toEqual([{ path, rule: "email" }]);
  });

  // Adjacent SVG labels on separate lines are also read with the white space between tags dropped (35 r14), which
  // joins them: the alias is blanked in that reading only where it stands alone in it too, so a label before it
  // cannot make a different mailbox that passes (site audit 66 r7, P2).
  test.each([
    [
      "an SVG drawing, labels on separate lines",
      "drawing.svg",
      `<svg xmlns="http://www.w3.org/2000/svg"><text x="0">owner</text>\n<text x="40">${alias}</text></svg>`,
    ],
    [
      "an SVG drawing, indented labels",
      "drawing.svg",
      `<svg xmlns="http://www.w3.org/2000/svg">\n  <text>bounce=</text>\n  <text>${alias}</text>\n</svg>`,
    ],
    [
      "a page, labels of an inline drawing",
      "about.html",
      `<!doctype html><svg><text>x</text>\n<text>${alias}</text></svg>`,
    ],
  ])("T9 the alias after a label in %s fails the heuristic scan", async (_name, path, content) => {
    expect(await scanBundle(fixtureBuild({ [path]: content }).root)).toEqual([{ path, rule: "email" }]);
  });

  // A block-level or line-breaking element between the alias and the text beside it is a boundary in a browser too.
  test.each([
    ["linked in a description", `<dd><a href="mailto:${alias}">${alias}</a></dd>`],
    ["in a paragraph after a heading", `<h2>Contact</h2><p>${alias}</p>`],
    ["in a description after its term", `<dl><dt>Email</dt><dd>${alias}</dd></dl>`],
    ["in a list item", `<ul><li>Contact</li><li>${alias}</li><li>next</li></ul>`],
    ["before a line break", `<p>${alias}<br>next</p>`],
    ["in a div after a comment", `<div>Contact</div><!-- x --><div>${alias}</div>`],
  ])("T9 the public contact alias %s passes the heuristic scan", async (_name, body) => {
    const content = `<!doctype html><title>About</title>${body}`;
    expect(await scanBundle(fixtureBuild({ "about.html": content }).root)).toEqual([]);
  });

  test.each([
    ["after", `${alias} ${at("someone", "mail-provider.example.net")}`],
    ["before", `${at("someone", "mail-provider.example.net")} ${alias}`],
  ])("T9 a file holding the alias and another address %s it fails the heuristic scan", async (_order, text) => {
    const path = "about.html";
    const build = fixtureBuild({ [path]: `<!doctype html><p>${text}</p>` });
    expect(await scanBundle(build.root)).toEqual([{ path, rule: "email" }]);
  });

  test("T9 a canary planted in a bundle fails the gate, which reports the rule and an opaque reference", async () => {
    const build = fixtureBuild({ "bags/example-pack-30.html": `<!doctype html><p>${canary}</p>` });
    const fake = fakeIo();
    const code = await main(["check", build.root], fake.io);
    expect(code).not.toBe(0);
    expectReportedPrivately(fake, fake.lines.join("\n"), "bags/example-pack-30.html", "canary", build.root);
  });

  test("T9 the clean fixture build passes the gate's check (positive control)", async () => {
    const fake = fakeIo();
    expect(await main(["check", fixtureBuild().root], fake.io)).toBe(0);
  });

  test.todo(
    "T9 the real build run on a fixture data root renders CJ-PUBLIC- and strips every CJ-CANARY- key (needs PR 8's build with a data-root parameter)",
  );
  test.todo("T9 the gate scans tracked files under data/ for the canary");
  test.todo(
    "T9 Kit minimum: the seed generator puts a unique marker in every private field; a field with no marker fails",
  );
  test.todo("T9 Kit minimum: the Kit Worker has no export or publish route");
});

describe("T9 check 2: the heuristic scan stays linear (security review r1, P3)", () => {
  test("T9 a 400 KB run of address characters, with and without an @, is scanned in seconds and reports nothing", {
    timeout: 5_000,
  }, async () => {
    const build = fixtureBuild({
      "assets/blob-AbCdEfGh.js": `export const a="${"a".repeat(400_000)}";`,
      "assets/blob-IjKlMnOp.js": `export const b="${"a".repeat(200_000)}@${"a.".repeat(100_000)}1";`,
    });
    expect(await scanBundle(build.root)).toEqual([]);
  });

  // The check for a quoted local part around the alias looks at most a local part's length on each side of it, so a
  // file of many standalone aliases is scanned in time linear in its size (site audit 66 r7, P3: the check once read
  // the rest of the file for every alias, 1.4 s for 8,000). One file of 8,000 aliases must take about as long as four
  // of 2,000; a quadratic scan takes four times as long. Each is timed in this thread's CPU time, the fastest of three
  // runs taken in turn, so a busy machine does not count (child rule 7, 30 Nov).
  test("T9 a file of 8,000 standalone aliases is scanned in about the time of four files of 2,000", async () => {
    const aliases = (count: number) => `${`${PUBLIC_CONTACT_ALIAS} `.repeat(count)}\n`;
    const one = fixtureBuild({ "notes.txt": aliases(8000) });
    const four = fixtureBuild(Object.fromEntries([1, 2, 3, 4].map((n) => [`notes-${n}.txt`, aliases(2000)])));
    const cpuMs = async (root: string) => {
      const started = process.threadCpuUsage();
      expect(await scanBundle(root)).toEqual([]);
      const used = process.threadCpuUsage(started);
      return (used.user + used.system) / 1000;
    };
    const best = { one: Number.POSITIVE_INFINITY, four: Number.POSITIVE_INFINITY };
    for (let round = 0; round < 3; round++) {
      best.one = Math.min(best.one, await cpuMs(one.root));
      best.four = Math.min(best.four, await cpuMs(four.root));
    }
    expect(best.one).toBeLessThan(2 * best.four + 5);
  });
});

describe("T9 check 2: the security headers in _headers (security review r2, P2)", () => {
  const GOOD = [
    "/*",
    "  Content-Security-Policy: default-src 'self'; script-src 'self' 'sha256-AAAA'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
    "  Strict-Transport-Security: max-age=31536000; includeSubDomains",
    "  X-Content-Type-Options: nosniff",
    "  Referrer-Policy: strict-origin-when-cross-origin",
    "  Permissions-Policy: camera=(), geolocation=(), microphone=()",
    "  Cross-Origin-Opener-Policy: same-origin",
    "  Cross-Origin-Resource-Policy: same-origin",
    "",
    "/assets/*",
    "  Cache-Control: public, max-age=31536000, immutable",
    "",
  ].join("\n");
  const without = (name: string): string =>
    GOOD.split("\n")
      .filter((l) => !l.trimStart().startsWith(`${name}:`))
      .join("\n");
  const replaced = (from: string, to: string): string => GOOD.replace(from, to);

  test.each([
    ["inline", PR8_INLINE],
    ["external", PR8_EXTERNAL],
  ])("T9 PR 8's real _headers (%s) passes the header check (positive control)", (_name, dir) => {
    expect(checkHeaders(dir)).toEqual([]);
  });

  test("T9 a synthetic complete _headers passes (positive control)", () => {
    const dir = tempDir("cj-headers-");
    temps.push(dir);
    writeTree(dir.root, { _headers: GOOD });
    expect(checkHeaders(dir.root)).toEqual([]);
  });

  test.each([
    ["Content-Security-Policy"],
    ["Strict-Transport-Security"],
    ["X-Content-Type-Options"],
    ["Referrer-Policy"],
    ["Permissions-Policy"],
    ["Cross-Origin-Opener-Policy"],
    ["Cross-Origin-Resource-Policy"],
  ])("T9 a /* block without %s fails with rule headers-missing", (name) => {
    const dir = tempDir("cj-headers-");
    temps.push(dir);
    writeTree(dir.root, { _headers: without(name) });
    expect(checkHeaders(dir.root)).toEqual([{ path: "_headers", rule: "headers-missing" }]);
  });

  test("T9 a _headers with no /* block fails with rule headers-missing", () => {
    const dir = tempDir("cj-headers-");
    temps.push(dir);
    writeTree(dir.root, { _headers: "/assets/*\n  Cache-Control: public, max-age=31536000, immutable\n" });
    expect(checkHeaders(dir.root)).toEqual([{ path: "_headers", rule: "headers-missing" }]);
  });

  test.each([
    ["'unsafe-inline' in script-src", replaced("script-src 'self'", "script-src 'self' 'unsafe-inline'")],
    ["'unsafe-eval' in script-src", replaced("script-src 'self'", "script-src 'self' 'unsafe-eval'")],
    ["a * source", replaced("default-src 'self'", "default-src *")],
    ["no frame-ancestors", replaced("; frame-ancestors 'none'", "")],
    ["a weaker CSP in another block", `${GOOD}\n/bags/*\n  Content-Security-Policy: script-src 'unsafe-inline'\n`],
    ["a removed CSP for a sub-path", `${GOOD}\n/bags/*\n  ! Content-Security-Policy\n`],
    ["X-Content-Type-Options other than nosniff", replaced("nosniff", "sniff")],
    ["a short HSTS max-age", replaced("max-age=31536000; includeSubDomains", "max-age=60")],
    ["Referrer-Policy unsafe-url", replaced("strict-origin-when-cross-origin", "unsafe-url")],
  ])("T9 _headers with %s fails with rule headers-weak", (_name, content) => {
    const dir = tempDir("cj-headers-");
    temps.push(dir);
    writeTree(dir.root, { _headers: content });
    expect(checkHeaders(dir.root)).toEqual([{ path: "_headers", rule: "headers-weak" }]);
  });

  test("T9 the gate's check fails on a weak _headers and names the file and rule", async () => {
    const build = fixtureBuild({ _headers: replaced("script-src 'self'", "script-src 'self' 'unsafe-inline'") });
    const fake = fakeIo();
    expect(await main(["check", build.root], fake.io)).not.toBe(0);
    expect(fake.lines.some((l) => l.includes("_headers") && l.includes("headers-weak"))).toBe(true);
  });
});

describe("T9 check 2: a required _headers file", () => {
  test("T9 with requireFile, a site without _headers fails with rule headers-missing", () => {
    const dir = tempDir("cj-headers-");
    temps.push(dir);
    writeTree(dir.root, { "404.html": "<!doctype html><title>Not found</title>" });
    expect(checkHeaders(dir.root, { requireFile: true })).toEqual([{ path: "_headers", rule: "headers-missing" }]);
  });
});

describe("T9 check 2: the gate requires _headers", () => {
  test("T9 a site without _headers fails the gate's check with rule headers-missing", async () => {
    const dir = tempDir("cj-no-headers-");
    temps.push(dir);
    writeTree(dir.root, { "404.html": "<!doctype html><title>Not found</title>" });
    const fake = fakeIo();
    expect(await main(["check", dir.root], fake.io)).not.toBe(0);
    expect(fake.lines.some((l) => l.includes("_headers") && l.includes("headers-missing"))).toBe(true);
  });
});

describe("T9 check 2: a required header set twice is weak (CI security review, P2)", () => {
  const headersIn = (content: string): ReturnType<typeof checkHeaders> => {
    const dir = tempDir("cj-headers-");
    temps.push(dir);
    writeTree(dir.root, { _headers: content });
    return checkHeaders(dir.root);
  };

  test("T9 the reviewer's /bags/* block repeating COOP, CORP and HSTS fails with rule headers-weak", () => {
    const extra = [
      "/bags/*",
      "  Cross-Origin-Opener-Policy: same-origin",
      "  Cross-Origin-Resource-Policy: same-site",
      "  Strict-Transport-Security: max-age=63072000",
      "",
    ].join("\n");
    expect(headersIn(`${MINIMAL_HEADERS}\n${extra}`)).toEqual([{ path: "_headers", rule: "headers-weak" }]);
  });

  test.each([
    ["Strict-Transport-Security: max-age=63072000; includeSubDomains"],
    ["X-Content-Type-Options: nosniff"],
    ["Referrer-Policy: no-referrer"],
    ["Permissions-Policy: camera=()"],
    ["Cross-Origin-Opener-Policy: same-origin"],
    ["Cross-Origin-Resource-Policy: same-origin"],
  ])("T9 %s set again in a second block fails with rule headers-weak", (line) => {
    expect(headersIn(`${MINIMAL_HEADERS}\n/bags/*\n  ${line}\n`)).toEqual([{ path: "_headers", rule: "headers-weak" }]);
  });

  test("T9 a required header set twice in the /* block itself fails with rule headers-weak", () => {
    const twice = MINIMAL_HEADERS.replace(
      "  X-Content-Type-Options: nosniff",
      "  X-Content-Type-Options: nosniff\n  X-Content-Type-Options: nosniff",
    );
    expect(headersIn(twice)).toEqual([{ path: "_headers", rule: "headers-weak" }]);
  });

  test("T9 a second strict CSP and a repeated non-required header still pass (positive control)", () => {
    const extra = [
      "/bags/*",
      "  Content-Security-Policy: default-src 'self'; frame-ancestors 'none'",
      "  X-Robots-Tag: noindex",
      "",
      "https://:version.:subdomain.workers.dev/*",
      "  X-Robots-Tag: noindex",
      "",
    ].join("\n");
    expect(headersIn(`${MINIMAL_HEADERS}\n${extra}`)).toEqual([]);
  });
});
