# Writing standard

The standard for reader copy on Carry Journal: every page, fabric note, glossary entry, card line and data field
that renders. The rules come from the owner's rulings of 30 Nov 2026 (F-6) and 9 Dec 2026 and three copy reviews of
the built site. Copy that breaks them reads as AI-written or padded, whatever wrote it.

## Voice

The owner's journal: plain, warm, short, specific and confident. British spelling (fibre, colour, organisation).
First person is fine for the owner's own voice ("my view", "my reading", "my calculation"). Quoted text, review
titles and video titles stay as published.

Prefer the number to the adjective. Where the site has a figure, give it instead of "very light", "far stronger",
"well above" or "a big gap".

## State what is (F-1)

Reader copy says what was selected and what is true. It never narrates the research or the selection:

- no "I couldn't find", "I found no", "when I checked", "my search", "that I could reach";
- no exclusion lists or reasons ("left out", "isn't in the table because"), no selection checklists;
- no promises of future work ("it goes in", "will be added");
- no counts of how many sources agree;
- no account of how a page was assembled: which fabrics "share a table only where" their tests match, that "where
  two sources disagree, both are shown", that "the figures are DP's own, from" a page, that something is "covered
  once, for all" laminates, that "almost everything known comes from" partner brands, what "gave these notes their
  topic outline", why "these pages sort bag fabrics" as they do ("the grouping is mine"), that a fabric's figures
  "can sit in the same column" as another's or not, that "the weights above come from" a source, whose spelling a
  page follows ("and so do I"), what "these pages call" a term or that "where a fabric note covers a term in full" it
  links there, how "the comparison page groups every fabric" (or "sets all the" styles side by side), or that "the
  first three rows are my arithmetic" (tag each row *(my calculation)* instead);
- no pointing at the page's own layout: "the tables give" (or "the table shows"), "the sites below" (or lines, pairing,
  references, names), "are below", "are matched below" (or given, shown), "more on these below", "Below are", "the cited
  makers", "cited under" (or here, above, below). State the fact, or link the thing itself.

Write the fact about the source with a date ("Challenge publishes no care guidance", "added a 40L size on 23 Oct 2026"),
or cut the sentence. Reasons and gaps belong in data notes, plans and handoffs. `AGENTS.md` (Reader copy) holds
the full rule.

## Leave out the obvious

Decided by the owner on 9 Dec 2026. Cut text that tells a reader what is self-evident to them. The site's readers
carry gear and read charts and tables. So no notes on how to scroll, tap or open things, no axis caption when the tick
labels already carry the units, and no visible sentence that restates what a chart, table or drawing plainly shows.
A legend stays when the reader could not read a mark or colour without it. Numbers in the text, *(my calculation)*
rows and text alternatives (alt text, ARIA labels, the `<caption>` that names a table, text versions of charts) are
not covered: they stay.

## Tells to avoid

### Phrases

The `copy-check` CI step fails a built page that contains any of these in site-written text (quotations,
"Maker says" lines, review and video titles and reference lists are exempt; "How `copy-check` reads a page" below has
the exact rules):

- Chatbot idioms: does the heavy lifting, does the real work, tells a similar story, the whole story, the full
  picture, here's the thing, the catch, that's a big if, that's a good reminder, a reminder that, bears that out,
  it's worth noting / knowing / mentioning / remembering / reading.
- Intensifiers: notably, crucially, essentially, genuinely, truly.
- Chatbot vocabulary, in any form (delves, elevated, unlocking, boasted, landscapes, tapestries): seamless, robust,
  elevate, unlock, delve, tapestry, myriad, landscape, boast, testament to, speaks to, a nod to, in a class of its own,
  stacks up against (or up to), sweet spot, punch above, best of both worlds, strike a balance, stand out (stands, standing and
  stood out too).
- Throat-clearing and signposting: in short, ultimately, at the end of the day, when it comes to, whether you're
  (or you are),
  isn't just, not just … but, let's look / dive / take, in this section, This page covers / sorts out / explains /
  looks at, deep dive, harder than it looks, most of what you need to know, one thing makes / does / is, The short
  version:, Two things follow, the whole reason, similar (or different), not the same, so it belongs here.
- Stock review phrases: a big plus, a strong point, just the right amount, an excellent pick, a "Good to know"
  heading.
- Errors: a question answered at once ("? Yes,"), doubled words ("not not"), "-ish", "Ultra200X" for an ULTRA style
  name, "maker's inches per" (or "pounds per"), "Against its other builds", an em dash in prose.
- Correction frames: "you'll sometimes read that" or "you'll often read that". State the fact instead.
- A maker's lower-case denier in our own sentence: "a 70d ripstop", "their 600d siblings". Write "70D" or "70-denier"
  (S-1).
- Teasers that delay the result: "the loudest number comes from", "Instead there are claims:". Start with the claim.

### How `copy-check` reads a page

`bun run copy-check` (`packages/checks/src/cli/copy-check.ts`; `bun run copy-voice` is the old name for the same
command) reads every built page in `apps/web/dist/client` as a reader gets it: the text, plus the `aria-label`,
`title`, `alt` and `placeholder` values and the page description. It runs three rule groups, and CI runs them twice:
as their own step and inside the deploy gate's `check` (check 2), which `deploy-public` runs before every deploy.

1. **Process voice** (F-1): `COPY_VOICE_RULES` in `packages/deploy/src/copy-voice.ts`. It reads everything except the
   title in a quoted citation link (`data-cite`).
2. **AI idiom** (F-6): `IDIOM_RULES` and three scans in `packages/deploy/src/copy-idiom.ts`, the patterns of the list
   above. It reads site-written text only, so it also leaves out, by element: quotations (`<blockquote>`, `<q>`, and any
   element marked `data-quoted`), "Maker says" lines (`.maker-says`), reference lists (`.refs`) and source lists
   (`.srclist`). Words inside a pair of double quotation marks within a sentence (`"essentially equal"`) are quoted too,
   however long the quotation, with or without a footnote number straight after the closing mark
   (`"essentially equal"3`), and each of two quotations joined by punctuation (`“robust”/“seamless”`); an inch mark after a
   figure (`5"`, `5" x 10"`) opens no quotation, and a double prime (`16″`) is never read as a quotation mark, so
   `“A 16″ pocket, robust enough.”` stays one quotation. An inline sourced element (a `<q>` or a citation title) leaves a gap
   in the line: the sentence stays whole, so "not just <q>light</q> but" is caught, but the words either side never
   count as a doubled word. "not just … but" is caught however long the clause between, as long as both sit in one
   sentence. There is no sentence allow-list.
3. **Claim tags**: an italic element (`<em>` or `<i>`) whose whole text is one parenthetical (its opening bracket
   closes only at the end, so `(front) and (back)` is not one) is a claim tag, wherever it sits (in the notes, next to
   a footnote), and must be one of the six tags under "Claim tags" below, exactly as written: `(forum)` and
   `(Maker claim)` fail. One over 200 characters or 400 markup pieces is read only at its two ends; if it opens and
   closes with a bracket it fails as too long for a claim tag. A footnote inside the italics, a `<sup>` after the closing
   bracket that holds only numbers (`<em>(forum)<sup>3</sup></em>`), is read as outside them, and so is a group of them
   (`<sup>3,4</sup>`, up to ten numbers of up to four digits each). Digits outside a `<sup>` are text:
   `<em>(Revision) 2026</em>` is ordinary italics, not a tag. Sourced elements, as in 2, are left out.

A local run keeps the first 500 findings (`MAX_REPORTED_FINDINGS`), each phrase and sentence cut to 500 characters,
and reports how many more it left out; the run still fails.

Details that decide edge cases:

- Apostrophes and quotes are folded to plain ones before matching. Every pattern ignores case except two, "Ultra200X" and the lower-case denier:
  `\bUltra\d{3}` is case-sensitive and matches only that spelling, so both the spaced "ULTRA 200X" and an all-caps
  maker's product name such as Ctactical's "ULTRA200X" pass. The denier pattern matches "70d", never "70D", and only
  straight after a, an, the, its, their, or, with or is, so a layer list or spec cell ("70d ripstop") passes.
- Doubled words are whole words repeated with one space between ("not not", "The the"). A word glued to a digit,
  underscore or hyphen ("3mm mm", "the 2x x scale") and words with punctuation between ("table, table") do not
  count. A source's name from our records may repeat a word ("Half Half Travel"): the page marks it `data-name`, and
  only a doubled word wholly inside a marked name passes, there and where a link's label repeats that name. The build
  refuses the mark on any other text.
- An em dash fails anywhere in prose, headings, list items and table cells with words, once in each sentence that holds
  one. A table cell (`<td>` or `<th>`) whose whole text is the dash (an empty cell's placeholder) passes; a heading,
  paragraph or list item that is only a dash fails. Reference and source lists are left out.
- To show a maker's own spelling in a table, end the column's header cell with ` {quoted}` in the Markdown: its body
  cells get `data-quoted` (the ULTRA note's "Style (as Challenge writes it)" column does this).
- A page the reader cannot read to its end (it ends inside a tag, comment, script or citation link, or a quotation or
  other sourced element never closes) counts as unread, and the check fails.
- A local run prints each finding as an opaque reference and a rule id (`copy-check/<id>`), with the file, phrase and
  sentence in a private `diagnostics.txt` under the system temp folder. With `CI` set it prints counts only, since
  Actions logs are public.

### Patterns

These need a reader's judgement, because each has legitimate uses on a precision site. Check every one in review:

- **Tidy closing lines.** A paragraph that ends "That's …", "It's the …" or a short quip. Most are summary closers;
  cut them or fold the point into the sentence before. ("That's a home test, not a lab one" earns its place.)
- **"X, not Y" contrasts** and "isn't X. It's Y" pairs. Keep the ones that correct a real misconception ("Denier
  is weight per length, not thickness"); at most one per section.
- **Colon reveals.** A short setup clause, then a colon, then the payoff ("What's missing is data:", "The
  differences:"). Fine before a list; a tell before a punchline.
- **Teaser openers.** "The answer is in the backer." "ULTRA is closely tied to one person." Start with the fact.
- **Questions.** Question headings answered in one word, and question marks in body prose.
- **Self-justifying frames.** "so it earns a place", "so its comparison is useful", "which makes it the one to
  learn". (The fixed "so it belongs here" is in the list above.)
- **Repeated lead-ins** in parallel blocks ("In exchange:" five times). Fine in navigation, not in prose.
- **Reflexive triplets** ("tough, easy to sew and reasonably priced"). Keep a triplet only when each item is sourced.
- **Editorial asides about makers** ("to its credit", "clearly think so", "an honest line").
- **Straw quotes.** Quotation marks around a phrase no cited source says.
- **Cross-references** ("Again,", "the same point", "either") must point to something on the same page.
- **Process-flavoured headings** ("Claims, checked", "What the sources say") and vague ones ("What it shows").
- **Cross-page facts** must agree: one fact, one wording, made once and linked from elsewhere.

## House style

Decided by the owner on 30 Nov 2026.

| ID | Topic | Rule |
| --- | --- | --- |
| S-1 | Denier | Follow the maker in a product or style name (DP "210D", Challenge and Dyneema "200d"). In our own prose write "210-denier" on first use, then "210D". Keep one form within a page. |
| S-2 | Brand casing | As the maker writes it, one form per page: CORDURA, ULTRA, X-Pac, ECOPAK. |
| S-3 | Dates | "23 Oct 2026" everywhere. |
| S-4 | Zip or zipper | "zip". |
| S-5 | Quote marks and apostrophes | Curly everywhere, set by the build, not by hand. |
| S-6 | Numbers | Numerals for counts and measurements ("12 packs"). |
| S-7 | Makers in prose | Full name on first use per page, then the short form the maker itself uses: "Dimension-Polyant (DP)", then "DP". |
| S-8 | Volume or Capacity | "Volume", meaning the maker's stated litres. No separate capacity concept until the owner decides (D-11). |
| S-9 | ALUULA fabric names | The family names readers and makers use: Graflyte, Durlyte, Aeris. Partner codes (Durston's "V-98") stay where a partner uses them. The Graflyte note's Names section maps them to ALUULA's numbered grades. |
| S-10 | Build, version or construction | Never "build" or "builds" as a noun. A maker's variants of one model are "versions" ("3 versions", "Compared with the rest of its versions"), the bags themselves are "packs" or "backpacks", and how a fabric is made is its "construction". The verb stays ("builds up a charge", within one block of text). Quoted citation titles marked `data-cite` stay as published. Data keys and code identifiers keep the old word; `apps/web/test/static-site.test.ts` renders every page and fails on the noun, printing counts only in CI. |

In prose, ULTRA style names are written ULTRA 100X, ULTRA 200X, ULTRA 200TX, ULTRA 400X; Challenge's run-together
spelling ("Ultra200X") appears only in its own spec table, labelled as Challenge's. One name per thing across the
site: Volume, the For/Against pair, the hub's four fabric classes (Woven and coated, Laminated, Unwoven composite,
Fused, single polymer), and "family" only for a maker's range (X-Pac, ECOPAK, ULTRA).

## Claim tags

A claim that isn't a test result carries one of the six tags the fabric hub defines (`/fabrics#labels`), after the
claim and before its footnote, such as `*(maker claim)* [^8]`. No other tag is allowed.
The fabric cards on the listing pages carry no tag: each card names who makes the claim (D387).

| Tag | Use it for |
| --- | --- |
| *(maker claim)* | A fabric maker or a pack maker says so, with no test or no method, wherever it speaks: its own pages, its forum posts, a partner brand's claims, praise or criticism. |
| *(retailer)* | A shop's description or advice. |
| *(reviewer)* | A published review or test by someone independent. |
| *(owner report)* | An individual owner's forum post or buyer review about their own use: real experience, but one person's. |
| *(my calculation)* | Arithmetic from published figures. |
| *(my view)* | The owner's opinion. |

## Review

Any change to reader text is read against this file in the cross-model review, next to the F-1 question ("Does any
sentence read as AI-written, or fall short of the house style?") and the question "Does any text tell the reader
what is self-evident to them?" A new tell found in review goes into `copy-check` in the same pull request.
