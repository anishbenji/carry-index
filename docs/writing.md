# Writing for readers

The standard for every word a reader sees on Carry Journal: pages, fabric notes, card lines, and any data field that renders.

## State what is

**Say what is true, plainly.**

- **No account of our own work.** Nothing about how we searched, what we left out and why, how many sources agree, or how a page was
  put together. No "I couldn't find", "when I checked" or "more on this below".
- **No promises** of future work.
- **Nothing a reader can already see.** No notes on how to scroll or open things, and no sentence that repeats what a chart, table or drawing
  shows. Keep a legend that a mark can't be read without, and always keep text alternatives: alt text, labels for screen readers, table captions.
- Write the fact about the source, with a date ("Challenge publishes no care guidance", "added a 40L size on 23 Oct 2026"), or cut it. Reasons and gaps
  belong in data notes, plans and handovers.
- First person is fine for the owner's own voice.

## Voice

- Plain, warm, short, specific and confident, in British spelling.
- Give the number, not "very light" or "far stronger".
- Curly quotes and apostrophes are set by the build, so type straight ones.
- Write "23 Oct 2026", "12 packs" and "zip".

## Names and wording

- The site is **Carry Journal**, never the repository's name.
- **The same fact has the same wording on every page.** A maker's variants of one model are "versions", never "builds"; how a fabric is
  made is its "construction".
- No brand or maker counts.
- **Write product and maker names as the maker writes them,** one form on a page: CORDURA, X-Pac, ULTRA 200X. Fabric names follow the
  names readers and makers use.
- Give a maker's full name first, then the short form it uses itself: "Dimension-Polyant (DP)", then "DP".
- For denier, follow the maker inside a name. In our own words write "210-denier", then "210D", never "210d".
- "Volume" means the maker's stated litres.

## For and Against, and feature lines

- **For and Against lead with verdicts several reviews share.** No prices.
- A point covers every version, unless it is about the fabric or that version really differs.
- A point only a reviewer or shop makes never goes under "Maker says".
- **A description or feature line says what sets the bag apart.** The bag's page credits a description's source by name, after its words. A feature line
  has no numbers, no comparison with a named bag and no source's name; its source is recorded with it in the bag's file.
- Home, About, footer and journal words go to the owner first. Reviews and articles carry the owner's name.
- No affiliate links. If one is ever added, its page says so.
- Say where information comes from. Never protest our independence.

## Claim tags

A claim that isn't a test result carries one of these tags, after the claim and before its footnote: `*(maker claim)* [^8]`. No other tag is
allowed. A listing page's fabric cards carry none: each names who makes the claim.

| Tag | Use it for |
| --- | --- |
| *(maker claim)* | A fabric or bag maker says so, with no test or no method, wherever it speaks. |
| *(retailer)* | A shop's description or advice. |
| *(reviewer)* | An independent published review or test. |
| *(owner report)* | One person's forum post or buyer review about their own use. |
| *(my calculation)* | Arithmetic from published figures. |
| *(my view)* | The owner's opinion. |

## What the check stops

`bun run copy-check` reads every built page as a reader or a screen reader gets it. Continuous integration (CI) and the deploy gate run it too.
The lists are in `packages/deploy/src/copy-voice.ts` and `copy-idiom.ts`:

1. **Process voice:** an account of our own work, or a pointer at the page's layout.
2. **Stock phrases:** chatbot idioms, intensifiers, throat-clearing, review clichés, em dashes in sentences, doubled words.
3. **Claim tags** other than the six.

### How `copy-check` reads a page

- **Names and quotations are skipped, by their marking.** The stock-phrase check leaves out quotations, "Maker says" lines and source lists. The
  process-voice check leaves out only a quoted citation title. A source's name may repeat a word where the page marks it as a name.
- To show a maker's own spelling in a table column, end its heading with ` {quoted}` in the Markdown.
- A page that can't be read to its end fails.
- In CI the check prints counts only, because the logs are public. Run it on your own machine to see the sentences.

## What a reviewer looks for

A check can't judge these. Read for them in every change to reader text, and ask: does any sentence read as AI-written, or tell readers what they
can already see?

- a tidy closing line, a teaser opening, or a colon that holds back a punchline;
- "X, not Y", more than once in a section or where nobody believes Y;
- a question in body text, or a heading answered in one word;
- three-part lists where an item has no source;
- the same lead-in repeated in prose;
- praise or criticism of a maker's manner;
- quotation marks around words no cited source says;
- "again" or "either" with nothing on the page to point to;
- a heading about our process, or a vague one;
- two pages that give the same fact differently.

A new habit found in review goes into the check in the same pull request.
