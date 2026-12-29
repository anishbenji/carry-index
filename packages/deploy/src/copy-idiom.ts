/**
 * The AI idiom rule group of `copy-check` (site audit F-6, `docs/writing.md` "Tells to avoid"), and the claim-tag
 * allow-list. Both read the lines `copy-voice.ts` makes from a built page, with sourced text already left out by element:
 * quotations (`blockquote`, `q`, anything marked `data-quoted`), "Maker says" lines (`.maker-says`), reference and source
 * lists (`.refs`, `.srclist`) and quoted citation titles (`data-cite`). Text inside double quotation marks within a line
 * is quoted too, and is masked before matching (`maskQuoted`).
 *
 * Every pattern is matched after typographic apostrophes are folded to plain ones (curly double quotation marks keep
 * their direction for `maskQuoted`; no pattern reads one), case-insensitively unless its rule says otherwise. Each is
 * linear in the line: a fixed phrase or a single `\s+` run; none nests a repeat inside a repeat or backtracks over the line: none uses `*`, another `+`, an open-ended `{n,}`,
 * a quantifier other than `?` on a group, or two `{m,n}` ranges on one branch (a test holds every pattern, and the
 * process voice patterns, to that shape).
 *
 * Where sourced text sat inside a line (an inline quotation or citation title), the line holds `GAP` instead: a word
 * boundary that keeps the sentence on one line but never lets the words either side of it read as adjacent. Doubled
 * words, the em dash and "not just … but" are found by a forward scan, not a pattern. An id is fixed once given: a report names the rule by it, never by the page's words.
 */
export const IDIOM_RULES: readonly { id: string; pattern: RegExp }[] = [
  {
    id: "idiom-heavy-lifting",
    pattern: /\b(?:does|do|doing) the (?:heavy lifting|real work)\b|\bheavy lifting\b|\bdoes real work\b/i,
  },
  {
    id: "idiom-whole-story",
    pattern: /\btells? (?:a|the) (?:similar|same|different|whole) story\b|\bthe (?:whole|full) (?:story|picture)\b/i,
  },
  {
    id: "idiom-heres-the-thing",
    pattern:
      /\bhere'?s the thing\b|\bthe catch\b|\bthat'?s a big if\b|\bthat'?s a good reminder\b|\ba reminder that\b/i,
  },
  { id: "idiom-worth-noting", pattern: /\b(?:it'?s |is )?worth (?:noting|knowing|mentioning|remembering|reading)\b/i },
  { id: "idiom-intensifier", pattern: /\b(?:notably|crucially|essentially|genuinely|truly)\b/i },
  {
    id: "idiom-chatbot-word",
    pattern:
      /\b(?:seamless(?:ly)?|robust|elevat(?:e[sd]?|ing)|unlock(?:s|ed|ing)?|delv(?:e[sd]?|ing)|tapestr(?:y|ies)|myriad|landscapes?|boast(?:s|ed|ing)?)\b/i,
  },
  {
    id: "idiom-testament",
    pattern: /\btestament to\b|\bspeaks to\b|\ba nod to\b|\bin a class of its own\b|\bstacks? up (?:against|to)\b/i,
  },
  {
    id: "idiom-sweet-spot",
    pattern:
      /\bsweet spot\b|\bpunch(?:es|ing)? above\b|\bbest of both worlds\b|\b(?:strikes?|striking|struck) a balance\b|\b(?:stands?|standing|stood) out\b/i,
  },
  {
    id: "idiom-signpost",
    pattern: /\b(?:in short|ultimately)\b|\bat the end of the day\b|\bwhen it comes to\b|\bwhether you(?:'?re| are)\b/i,
  },
  // "not just … but" with any clause between is `notJustBut`, a scan (73 gate r2, P3).
  { id: "idiom-not-just", pattern: /\bisn'?t just\b|\bis not just\b/i },
  {
    id: "idiom-lets-look",
    pattern: /\blet'?s (?:look|dive|take)\b|\bin this section\b|\bThis page (?:covers|sorts out|explains|looks at)\b/i,
  },
  {
    id: "idiom-deep-dive",
    pattern:
      /\bdeep[- ]dive\b|\bharder than it looks\b|\bmost of what you need to know\b|\bone thing (?:makes|does|is)\b/i,
  },
  {
    id: "idiom-short-version",
    pattern: /\bThe short version:|\bTwo things follow\b|\bthe whole reason\b|\bbears? (?:that|this|it) out\b/i,
  },
  { id: "idiom-not-the-same", pattern: /\b(?:similar|different), not the same\b|\bso it belongs here\b/i },
  {
    id: "idiom-stock-praise",
    pattern: /\ba big plus\b|\ba strong point\b|\bjust the right amount\b|\ban excellent pick\b|^Good to know$/i,
  },
  { id: "idiom-answered-question", pattern: /\?\s+(?:Yes|No)[,.]/i },
  { id: "idiom-ish", pattern: /-ish\b/i },
  // Case-sensitive: ULTRA style names are upper case in prose ("ULTRA 200X"); "Ultra200X" is Challenge's own spelling,
  // shown only in its own spec-table column, which is marked `data-quoted`.
  { id: "idiom-ultra-run-together", pattern: /\bUltra\d{3}/ },
  // Case-sensitive: "70D" is the house form (S-1). Only a "70d" inside a sentence fails, so a layer list or spec cell can
  // keep the maker's form.
  {
    id: "idiom-denier-lower-case",
    pattern: /\b(?:[Aa]n?|[Tt]he|[Ii]ts|[Tt]heir|or|[Ww]ith|is) \d{2,4}d\b/,
  },
  { id: "idiom-maker-inches", pattern: /\bmaker'?s (?:inches|pounds) per\b/i },
  { id: "idiom-other-builds", pattern: /\bAgainst its other builds\b/i },
  // 73@voice-sol r1: a misconception set up only to be knocked down; state the fact.
  { id: "idiom-correction-frame", pattern: /\byou'll (?:sometimes|often) read that\b/i },
  // 73@voice-sol r3: a teaser that delays the result.
  { id: "idiom-teaser", pattern: /\bthe loudest number comes from\b|\binstead there are claims:/i },
];

/** The rule ids of the two checks that are scans rather than patterns, and of the claim-tag allow-list. */
export const DOUBLED_WORD_RULE = "idiom-doubled-word";
export const NOT_JUST_RULE = "idiom-not-just";
export const EM_DASH_RULE = "idiom-em-dash";
export const CLAIM_TAG_RULE = "claim-tag";

/**
 * The six claim tags the fabric hub defines (`/fabrics#labels`, `content/materials/articles/index.md`; listed again in
 * `docs/writing.md` "Claim tags"). An italic parenthetical anywhere in a page's site-written text must be one of them,
 * exactly as written.
 */
export const CLAIM_TAGS: readonly string[] = [
  "(maker claim)",
  "(retailer)",
  "(reviewer)",
  "(owner report)",
  "(my calculation)",
  "(my view)",
];

export interface IdiomHit {
  /** Where the phrase starts in the line. */
  at: number;
  rule: string;
  /** The matched words, as the line shows them. */
  phrase: string;
}

/**
 * The work a scan has done so far, as a count rather than a time, so a test can bound it on a busy machine: each
 * character a search or a pass over a line examined (`VoiceSteps` in `copy-voice.ts`). A scan given none counts into a
 * meter nobody reads.
 */
export interface Meter {
  steps: number;
}

/** The index of `needle` at or after `at` in `text`, or -1; the characters searched are added to `meter`. */
export function find(text: string, needle: string, at: number, meter: Meter): number {
  const found = text.indexOf(needle, at);
  meter.steps += (found === -1 ? text.length : found) - at + 1;
  return found;
}

/** Stands in for each character of quoted text, so a masked line keeps its length and its indexes. */
const MASK = "\u0001";

/**
 * Stands where `copy-voice.ts` dropped an inline sourced span (a `q`, an inline `data-quoted` element or a `data-cite`
 * title) from the AI idiom group's text: not white space, a letter, a digit, `-`, `_` or a dash, so it breaks a doubled
 * word ("in <cite> in") without splitting the sentence ("not just <q>…</q> but"). Never shown: `readable` replaces it.
 */
export const GAP = "\u001f";

/**
 * `text` as a reader would quote it in a finding: each `GAP` read as a space, curly double quotation marks folded to
 * plain ones (the idiom text keeps their direction for `maskQuoted`), and white space collapsed.
 */
export function readable(text: string): string {
  return text.replaceAll(GAP, " ").replaceAll("“", '"').replaceAll("”", '"').replace(/\s+/g, " ").trim();
}

/** A letter or a digit: a double quotation mark straight after one closes a quotation or is an inch mark (`5"`). */
const WORD_CHAR = /[\p{L}\p{N}]/u;
const SPACE = /\s/u;

/**
 * `line` with the words inside each pair of double quotation marks masked; the marks stay. Same length as `line`.
 * Curly marks keep their direction here (`copy-voice.ts` folds them only in the reader text), so one forward scan pairs
 * them: a `“` opens a quotation that only a `”` closes, so an inch mark inside it (`“A 16" sleeve”`) stays quoted
 * (73 gate r3, P2). A straight mark, which has no direction, is paired by what touches it: it opens when no letter or
 * digit comes before it and no white space after, and the next straight mark with no white space before it closes.
 * A quotation of any length is masked (docs/writing.md "Quoted words"), and so is each of two quotations joined by
 * punctuation, as in `"robust"/"seamless"` (73 gate r2, P2). An inch mark after a figure (`5"`, `5" x 10"`) opens
 * nothing, and a double prime (`16″`) is no quotation mark at all (73 gate r1, P2). A mark that never closes masks
 * nothing. Each character is looked at once, so the scan is linear in the line.
 */
export function maskQuoted(line: string, meter: Meter = { steps: 0 }): string {
  meter.steps += line.length + 1;
  const parts: string[] = [];
  let copied = 0;
  let open: { at: number; curly: boolean } | null = null;
  for (let at = 0; at < line.length; at++) {
    const mark = line.charAt(at);
    if (mark !== '"' && mark !== "“" && mark !== "”") continue;
    const before = line.charAt(at - 1);
    const after = line.charAt(at + 1);
    const closes = open?.curly ? mark === "”" : open !== null && mark === '"' && !SPACE.test(before);
    if (open !== null && closes) {
      parts.push(line.slice(copied, open.at + 1), MASK.repeat(at - open.at - 1));
      copied = at;
      open = null;
    } else if (open === null && after !== "" && !SPACE.test(after)) {
      if (mark === "“") open = { at, curly: true };
      else if (mark === '"' && !WORD_CHAR.test(before)) open = { at, curly: false };
    }
  }
  parts.push(line.slice(copied));
  return parts.join("");
}

/** Letters, with apostrophes inside a word ("don't"). */
const WORD = /\p{L}+(?:'\p{L}+)*/gu;

/** A character that joins a run of letters into a longer token: a digit, an underscore or a hyphen. */
const JOINER = /[\p{N}_-]/u;

/** A review site the pages cite, whose name repeats a word; only this exact spelling as a whole name may. */
const DOUBLED_NAME = "Half Half Travel";

/** What may follow `DOUBLED_NAME`, or its possessive: nothing, a space, a `GAP` or closing punctuation. */
const AFTER_NAME = ` ${GAP}.,:;!?)"`;

/** Whether `DOUBLED_NAME` stands at `at` and ends there as a whole name. */
function isDoubledName(line: string, at: number): boolean {
  if (!line.startsWith(DOUBLED_NAME, at)) return false;
  const end = at + DOUBLED_NAME.length;
  return AFTER_NAME.includes(line.charAt(line.startsWith("'s", end) ? end + 2 : end));
}

/**
 * Each word repeated straight after itself with one space between ("not not", "The the"), by one forward scan over the
 * line's words. Only whole words count: a word glued to a digit, underscore or hyphen ("3mm mm", "the 2x x scale",
 * "co-op op") is part of a figure, unit or compound and is skipped, and punctuation between two words breaks the pair
 * ("table, table"), as does a `GAP` ("in <cite> in"). `DOUBLED_NAME` is let through.
 */
export function doubledWords(line: string, meter: Meter = { steps: 0 }): IdiomHit[] {
  meter.steps += line.length + 1;
  const hits: IdiomHit[] = [];
  let previous: { word: string; at: number; whole: boolean } | null = null;
  for (const match of line.matchAll(WORD)) {
    const word = match[0];
    const at = match.index;
    const end = at + word.length;
    const whole = !JOINER.test(line.charAt(at - 1)) && !JOINER.test(line.charAt(end));
    if (
      previous?.whole &&
      whole &&
      at === previous.at + previous.word.length + 1 &&
      line.charAt(at - 1) === " " &&
      previous.word.toLowerCase() === word.toLowerCase() &&
      !isDoubledName(line, previous.at)
    ) {
      hits.push({ at: previous.at, rule: DOUBLED_WORD_RULE, phrase: line.slice(previous.at, end) });
    }
    previous = { word, at, whole };
  }
  return hits;
}

/**
 * Every em dash on the line, so each sentence that holds one is reported (`sentenceFindings` keeps one per sentence).
 * A table cell's lone placeholder dash never reaches here (`copy-voice.ts` leaves it out of the idiom text, by element),
 * nor do dashes in reference lists (their element is left out).
 */
export function emDash(line: string, meter: Meter = { steps: 0 }): IdiomHit[] {
  const hits: IdiomHit[] = [];
  for (let at = find(line, "—", 0, meter); at !== -1; at = find(line, "—", at + 1, meter))
    hits.push({ at, rule: EM_DASH_RULE, phrase: "—" });
  return hits;
}

/** "not just", "but" and a sentence's end, in one pass over the line. */
const NOT_JUST_PARTS = /\bnot just\b|\bbut\b|[.!?](?=\s|$)/gi;

/** Abbreviations whose full stop ends no sentence, without that stop, in lower case. */
const ABBREVIATIONS: readonly string[] = ["e.g", "i.e", "etc", "vs", "approx"];

/**
 * Whether the `.` at `dot` ends one of `ABBREVIATIONS` written as a whole word ("e.g.", "E.g.", but not "canvas."):
 * a look back no longer than the abbreviations, whose characters go to `meter`.
 */
function endsAbbreviation(line: string, dot: number, meter: Meter): boolean {
  if (line.charAt(dot) !== ".") return false;
  return ABBREVIATIONS.some((abbreviation) => {
    meter.steps += abbreviation.length;
    const start = dot - abbreviation.length;
    return (
      start >= 0 && line.slice(start, dot).toLowerCase() === abbreviation && !WORD_CHAR.test(line.charAt(start - 1))
    );
  });
}

/**
 * Each "not just … but" within one sentence, however long the clause between (docs/writing.md bans the construction
 * with no limit; 73 gate r2, P3): one forward scan, so linear in the line. A sentence's end (`.`, `!` or `?` before
 * white space or the line's end) forgets an open "not just"; a decimal point does not end one, nor does the full stop
 * of an abbreviation such as "e.g." (73 gate r3, P3).
 */
export function notJustBut(line: string, meter: Meter = { steps: 0 }): IdiomHit[] {
  meter.steps += line.length + 1;
  const hits: IdiomHit[] = [];
  let open = -1;
  for (const match of line.matchAll(NOT_JUST_PARTS)) {
    const part = match[0].toLowerCase();
    if (part === "but") {
      if (open !== -1) hits.push({ at: open, rule: NOT_JUST_RULE, phrase: line.slice(open, match.index + 3) });
      open = -1;
    } else if (part === "not just") {
      if (open === -1) open = match.index;
    } else if (!endsAbbreviation(line, match.index, meter)) {
      open = -1;
    }
  }
  return hits;
}

/**
 * Every AI idiom in one line of a page's site-written text, in no particular order. The characters each pass examined
 * (each pattern counts as a pass over the whole line) go to `meter`.
 */
export function idiomHits(line: string, meter: Meter = { steps: 0 }): IdiomHit[] {
  const masked = maskQuoted(line, meter);
  const hits: IdiomHit[] = [];
  for (const { id, pattern } of IDIOM_RULES) {
    meter.steps += masked.length + 1;
    const flags = pattern.flags.includes("i") ? "gi" : "g";
    for (const match of masked.matchAll(new RegExp(pattern.source, flags)))
      hits.push({ at: match.index, rule: id, phrase: line.slice(match.index, match.index + match[0].length) });
  }
  // One push per hit: a long paragraph can hold more hits than a call may take arguments (73 gate r1, P2).
  for (const hit of doubledWords(masked, meter)) hits.push(hit);
  for (const hit of emDash(masked, meter)) hits.push(hit);
  for (const hit of notJustBut(masked, meter)) hits.push(hit);
  return hits;
}

/** Whether a line has any AI idiom: the gate's form, which stops at the first pass that finds one (`meter` as above). */
export function hasIdiom(line: string, meter: Meter = { steps: 0 }): boolean {
  const masked = maskQuoted(line, meter);
  return (
    IDIOM_RULES.some(({ pattern }) => {
      meter.steps += masked.length + 1;
      return pattern.test(masked);
    }) ||
    doubledWords(masked, meter).length > 0 ||
    emDash(masked, meter).length > 0 ||
    notJustBut(masked, meter).length > 0
  );
}

/** Footnote numbers as a `<sup>` holds them: up to ten numbers of up to four digits each, joined by commas. Bounded. */
const FOOTNOTE_NUMBERS = /^\d{1,4}(?:,\s?\d{1,4}){0,9}$/;

/**
 * An italic element's text as the allow-list reads it, from `body`, its text before the first `<sup>` inside it,
 * `footnote`, the text inside that `<sup>` ("" when it holds none), and `after`, the text after that `<sup>` closes.
 * When `footnote` is only footnote numbers, it is left out: `<em>(forum)<sup>3</sup></em>` and
 * `<em>(forum) <sup>3,4</sup></em>` read `(forum)`, so no footnote inside the italics can hide a tag from the
 * allow-list. Anything else is read whole: digits that are not in a `<sup>`, as in `<em>(Revision) 2026</em>`, are part
 * of the text, which is then no tag (73 gate r2, P3), and so is the text after the `<sup>` closes, as in
 * `<em>(Revision)<sup>1</sup>, 26</em>` (73 gate r3, P3).
 */
export function withoutFootnote(body: string, footnote = "", after = ""): string {
  const numbers = readable(footnote);
  return readable(numbers === "" || FOOTNOTE_NUMBERS.test(numbers) ? `${body}${after}` : `${body}${footnote}${after}`);
}

/**
 * `tail` without the numbers straight after its closing bracket, for an italic too long to read whole, whose markup is
 * not kept: a number there may be a footnote, so the element is taken as a candidate and reported, never allowed.
 */
function withoutTrailingNumbers(tail: string): string {
  return tail.replace(/\) ?\d{1,4}(?:,\s?\d{1,4}){0,9}$/, ")");
}

/**
 * Whether an italic element's text is a claim tag: one whole parenthetical, whose opening bracket closes only at the
 * last character. `(front) and (back)` is two parentheticals with words between, not a tag (73 gate r1, P3).
 */
export function isClaimTag(text: string): boolean {
  if (!text.startsWith("(") || !text.endsWith(")")) return false;
  let depth = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text.charAt(i);
    if (c === "(") depth++;
    else if (c === ")") depth--;
    if (depth === 0) return i === text.length - 1;
  }
  return false;
}

/**
 * Whether an italic element too long to read whole (`copy-voice.ts` `MAX_TAG_CHARS`, `MAX_TAG_PARTS`) is a claim
 * candidate, known by its two ends as a reader gets them: `head` starts with an opening bracket and `tail`, less any
 * footnote numbers, ends with a closing one. No tag the hub defines is that long, so such an element is reported, never
 * skipped (73 gate r1, P3).
 */
export function isOversizedClaimTag(head: string, tail: string): boolean {
  return head.startsWith("(") && withoutTrailingNumbers(tail).endsWith(")");
}

/** The phrase a finding reports for an oversized claim tag: its opening words, cut short. Never one of the six. */
export function oversizedClaimTag(head: string): string {
  return `${head.slice(0, 40).trimEnd()}… (too long for a claim tag)`;
}

/** Whether a claim tag is one of the hub's six, exactly as written. */
export function isAllowedClaimTag(tag: string): boolean {
  return CLAIM_TAGS.includes(tag);
}
