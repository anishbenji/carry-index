import { createHash } from "node:crypto";
import { fitSchema } from "@cj/schema";
import { z } from "zod";
import { packedChartSchema } from "../../schema/src/weight-chart.ts";
import { checkCard } from "./card-tree.ts";
import { BACKPACK_FALLBACK_FILE, FABRIC_FILE } from "./fabric-pages.ts";
import { isPlainIco, isPlainPng } from "./icons.ts";
import { hasUnknownNamedReference } from "./named-refs.ts";
import type { Rule } from "./problems.ts";
import { redirectsValid } from "./redirects.ts";

/**
 * The allow-list the seal copies by (privacy-wall design v2, section 2). A file that matches no row fails the gate;
 * nothing is skipped quietly. Upper case is allowed only in the eight-character hash of a hashed asset. Adding a
 * row is a never-auto-merge change.
 *
 * Sharing images must be plain RGB PNGs. Ancillary chunks such as zTXt or iTXt could carry private text past
 * the canary scan. The hydrated build's data files stay disabled. Photos are served by another Worker.
 */

export interface AllowListRow {
  kind: string;
  /** Matched against the whole path relative to the site folder, forward slashes. */
  path: RegExp;
  /** The content check; a file it refuses fails with `bad-content`. */
  accepts: (bytes: Uint8Array) => boolean;
  /** A stricter check run once `accepts` passes, with its own rule. */
  validate?: { rule: Rule; accepts: (bytes: Uint8Array) => boolean };
  /** The bytes the seal copies instead of the source's, once every check has passed. */
  canonical?: (bytes: Uint8Array) => Uint8Array;
}

/** The text, if `bytes` is valid UTF-8; undefined otherwise. Decoding errors are not passed on (they could quote input). */
function utf8(bytes: Uint8Array): string | undefined {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return undefined;
  }
}

const isUtf8 = (bytes: Uint8Array): boolean => utf8(bytes) !== undefined;

/**
 * A page: UTF-8 starting with a doctype, holding no named reference the bundle scan cannot decode (sol security r3,
 * S5-7: fail closed rather than ship text the scan cannot read).
 */
function isPage(bytes: Uint8Array): boolean {
  const text = utf8(bytes);
  return text?.slice(0, 14).toLowerCase() === "<!doctype html" && !hasUnknownNamedReference(text);
}

/**
 * An SVG (a drawing, a figure or the favicon): UTF-8 starting with `<svg` or `<?xml`, holding no document type or
 * entity declaration and no named reference the bundle scan cannot decode (35 r18, P2): the scan does not expand a
 * DTD's entities, so text they hold would ship unread.
 */
function isDrawing(bytes: Uint8Array): boolean {
  const text = utf8(bytes);
  return (
    text !== undefined &&
    (text.startsWith("<svg") || text.startsWith("<?xml")) &&
    !/<!(?:doctype|entity)\b/i.test(text) &&
    !hasUnknownNamedReference(text)
  );
}

/** The parsed JSON, or undefined when `bytes` are not UTF-8 JSON. */
function json(bytes: Uint8Array): { value: unknown } | undefined {
  const text = utf8(bytes);
  if (text === undefined) return undefined;
  try {
    return { value: JSON.parse(text) as unknown };
  } catch {
    return undefined;
  }
}

const isJson = (bytes: Uint8Array): boolean => json(bytes) !== undefined;

/**
 * SHA-256 of the one reviewed font file, `apps/web/src/fonts/archivo-latin.woff2` (ADR-0050). A WOFF2 body is
 * Brotli-compressed, so the canary and email scans cannot read it; the gate accepts only these exact bytes, and a
 * new font needs this line changed, which never auto-merges.
 */
export const REVIEWED_FONT_SHA256 = "c3127ed8e028824aaaad39066ec78fd87b3776e72ce42af5b6e7fbe69dfa0a68";

/** The reviewed WOFF2 font: the `wOF2` signature (W3C WOFF2, section 3) and the reviewed file's exact bytes. */
function isReviewedFont(bytes: Uint8Array): boolean {
  const signed = bytes.length > 4 && bytes[0] === 0x77 && bytes[1] === 0x4f && bytes[2] === 0x46 && bytes[3] === 0x32;
  return signed && createHash("sha256").update(bytes).digest("hex") === REVIEWED_FONT_SHA256;
}

/**
 * SHA-256 of the two reviewed raster icons, `apps/web/public/favicon.ico` and `apps/web/public/apple-touch-icon.png`.
 * A PNG's pixel data is zlib-compressed, so the canary and email scans cannot read it; the gate checks the image
 * structure (`icons.ts`) and accepts only these exact bytes, so changing either icon needs this line updated, which
 * never auto-merges.
 */
export const REVIEWED_FAVICON_ICO_SHA256 = "3a942706a436442193d1b9f65056ab7433f2f13372084bd12c6e6ae2daedc5da";
export const REVIEWED_APPLE_TOUCH_ICON_SHA256 = "f5023cb3cb08c1a2511ee105d525832810ebd7e37e3b78a8f7ca62ba7a82f9d4";

function isReviewedFaviconIco(bytes: Uint8Array): boolean {
  return (
    isPlainIco(bytes, [16, 32]) && createHash("sha256").update(bytes).digest("hex") === REVIEWED_FAVICON_ICO_SHA256
  );
}

function isReviewedAppleTouchIcon(bytes: Uint8Array): boolean {
  return (
    isPlainPng(bytes, { width: 180, height: 180, alpha: false }) &&
    createHash("sha256").update(bytes).digest("hex") === REVIEWED_APPLE_TOUCH_ICON_SHA256
  );
}

/**
 * Whether valid JSON `text` names a member twice in one object, at any depth. `JSON.parse` keeps the last, so an
 * earlier member would ship unvalidated in the original bytes (sol security r3, S5-1). Keys compare decoded, so
 * `"slug"` and `"\u0073lug"` are the same key.
 */
export function hasDuplicateKeys(text: string): boolean {
  const objects: Array<Set<string> | undefined> = [];
  let expectKey = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') {
      let j = i + 1;
      while (j < text.length && text[j] !== '"') j += text[j] === "\\" ? 2 : 1;
      const top = objects[objects.length - 1];
      if (top && expectKey) {
        const key = JSON.parse(text.slice(i, j + 1)) as string;
        if (top.has(key)) return true;
        top.add(key);
        expectKey = false;
      }
      i = j;
    } else if (c === "{") {
      objects.push(new Set());
      expectKey = true;
    } else if (c === "[") objects.push(undefined);
    else if (c === "}" || c === "]") objects.pop();
    else if (c === ",") expectKey = objects[objects.length - 1] !== undefined;
  }
  return false;
}

/**
 * A fit file must match the closed public `fitSchema` (security-sol r2, S2-3) and name no key twice in one object
 * (S5-1).
 */
function isFitData(bytes: Uint8Array): boolean {
  const parsed = json(bytes);
  const text = utf8(bytes);
  return (
    parsed !== undefined && text !== undefined && !hasDuplicateKeys(text) && fitSchema.safeParse(parsed.value).success
  );
}

const build = z.string().regex(/^[0-9a-f]{8}$/);
const text = z.string();
/**
 * The two data files of a list too long for its page's HTML (ADR-0056 amendment; `apps/web/build/later-cards.ts`), each
 * closed, so no other JSON ships at their paths: what the filters read of each bag, and the cards, which may hold only
 * what `card-tree.ts` lists.
 */
const LATER_INDEX = z.strictObject({
  build,
  rows: z.array(z.tuple([text, text, z.array(z.tuple([text, text, text]))])),
});
const LATER_DATA = z.strictObject({
  build,
  cards: z.array(
    z.unknown().refine((card) => {
      try {
        checkCard(card);
        return true;
      } catch {
        return false;
      }
    }),
  ),
});

/** A numbered list's index (`apps/web/build/list-index.ts`): columns of plain words and numbers, each of one length. */
const count = z.int().nonnegative();
const PAGE_CARDS = 20;
const LIST_INDEX = z
  .strictObject({
    build,
    o: text,
    a: z.array(text),
    m: z.array(z.string().regex(/^m[a-z0-9-]+(?: m[a-z0-9-]+)*$/)),
    k: z.array(z.string().regex(/^[a-z0-9 _-]*$/)),
    f: z.array(z.string().regex(/^[a-z0-9 _-]*$/)),
    g: z.array(text),
    s: z.array(z.string().regex(/^[a-z0-9-]+$/)),
    c: z.array(z.string().regex(/^[0-9a-z]{7}$/)),
    n: z.array(z.int().positive().max(20)),
    M: z.array(count),
    K: z.array(count),
    r: z.array(count),
    F: z.array(count),
    G: z.array(count),
    w: z.array(z.int().positive()),
    l: z.array(z.number().positive()),
    p: z.array(z.number().nonnegative()),
    x: z.record(z.string().regex(/^\d+$/), z.record(z.string().regex(/^[a-zA-Z]+$/), text)),
    d: z.record(z.string().regex(/^\d+$/), text),
    P: z.array(z.string().regex(/^[0-9a-z]{7}$/)),
  })
  .refine(({ s, c, n, M, K, r, F, G, w, l, p, P }) => {
    const versions = n.reduce((sum, each) => sum + each, 0);
    return (
      [c, n, M, K].every((column) => column.length === s.length) &&
      [0, s.length].includes(r.length) &&
      P.length === Math.ceil(s.length / PAGE_CARDS) &&
      [F, G, w, l, p].every((column) => column.length === versions)
    );
  });
/** One card, which may hold only what `card-tree.ts` lists. */
const isCard = (bytes: Uint8Array): boolean => {
  try {
    checkCard(json(bytes)?.value);
    return !hasDuplicateKeys(utf8(bytes) ?? "");
  } catch {
    return false;
  }
};
/** The cards of one page of the list. */
const areCards = (bytes: Uint8Array): boolean => {
  try {
    const cards = json(bytes)?.value;
    if (!Array.isArray(cards) || cards.length < 1 || cards.length > PAGE_CARDS) return false;
    for (const card of cards) checkCard(card);
    return !hasDuplicateKeys(utf8(bytes) ?? "");
  } catch {
    return false;
  }
};

const pair = z.union([z.literal(0), z.tuple([text, text])]);
const printed = z.union([text, z.number()]);
const piece = z.tuple([
  z.union([
    z.literal([0, 4, 5]),
    z.array(z.tuple([z.int().min(0).max(3), z.int().positive(), printed, printed])).max(4),
  ]),
  text,
  z.union([z.literal("inf"), z.number().nonnegative()]),
  z.literal([0, 1]),
  pair,
]);
const rules = z.strictObject({
  css: text,
  help: text,
  rows: z.array(z.tuple([text, z.url({ protocol: /^https?$/ }), z.iso.date().nullable(), z.array(text), piece, piece])),
});
const summary = z.strictObject({
  css: text,
  words: z.array(text).length(15),
  rules: z.strictObject({
    url: text.regex(/^\/assets\/rules-[a-f0-9]{64}\.json$/),
    integrity: text.regex(/^sha256-[A-Za-z0-9+/]{43}=$/),
  }),
});

const isLater =
  (schema: z.ZodType) =>
  (bytes: Uint8Array): boolean =>
    schema.safeParse(json(bytes)?.value).success && !hasDuplicateKeys(utf8(bytes) ?? "");

/** The canonical bytes of a data file: `JSON.stringify` of the value that was validated (S5-1). */
function canonicalJson(bytes: Uint8Array): Uint8Array {
  return new TextEncoder().encode(JSON.stringify(json(bytes)?.value));
}

export const ALLOW_LIST: readonly AllowListRow[] = [
  { kind: "page", path: /^(?:(?:bags|fabrics)\/)?[a-z0-9-]+\.html$/, accepts: isPage },
  { kind: "page", path: FABRIC_FILE, accepts: isPage },
  { kind: "page", path: BACKPACK_FALLBACK_FILE, accepts: isPage },
  { kind: "page", path: /^journal\/[a-z0-9-]+\.html$/, accepts: isPage },
  { kind: "hashed asset", path: /^assets\/[a-z0-9_-]+-[A-Za-z0-9_-]{8}\.(?:js|css)$/, accepts: isUtf8 },
  // The site's one self-hosted font (ADR-0050): a hashed WOFF2 file, binary, pinned to the reviewed file's bytes.
  { kind: "hashed font", path: /^assets\/[a-z0-9_-]+-[A-Za-z0-9_-]{8}\.woff2$/, accepts: isReviewedFont },
  {
    kind: "sharing image",
    path: /^assets\/og-[0-9a-f]{12}\.png$/,
    accepts: (bytes) => isPlainPng(bytes, { width: 1200, height: 630, alpha: false }),
  },
  { kind: "drawing", path: /^drawings\/[a-z0-9-]+\/sketch\/[a-z0-9-]+\.svg$/, accepts: isDrawing },
  // The fabric notes' diagrams (content/materials/figures, cleaned by the build as the drawings are).
  { kind: "figure", path: /^fabrics\/figures\/[a-z0-9-]+\.svg$/, accepts: isDrawing },
  {
    kind: "airline summary",
    path: /^assets\/summary-[0-9a-f]{64}\.json$/,
    accepts: isLater(summary),
    canonical: canonicalJson,
  },
  {
    kind: "airline rules",
    path: /^assets\/rules-[0-9a-f]{64}\.json$/,
    accepts: isLater(rules),
    canonical: canonicalJson,
  },
  {
    kind: "fit data",
    path: /^data\/fit\/[a-z0-9-]+\.json$/,
    accepts: isJson,
    validate: { rule: "fit-data-invalid", accepts: isFitData },
    canonical: canonicalJson,
  },
  {
    kind: "list index",
    path: /^assets\/list-[0-9a-f]{8}\.json$/,
    accepts: isLater(LIST_INDEX),
    canonical: canonicalJson,
  },
  { kind: "card", path: /^assets\/card-[0-9a-z]{7}\.json$/, accepts: isCard, canonical: canonicalJson },
  { kind: "cards", path: /^assets\/cards-[0-9a-z]{7}\.json$/, accepts: areCards, canonical: canonicalJson },
  {
    kind: "later cards' index",
    path: /^assets\/later-index-[0-9a-f]{8}\.json$/,
    accepts: isLater(LATER_INDEX),
    canonical: canonicalJson,
  },
  {
    kind: "later cards' data",
    path: /^assets\/later-data-[0-9a-f]{8}\.json$/,
    accepts: isLater(LATER_DATA),
    canonical: canonicalJson,
  },
  { kind: "fixed file", path: /^_headers$/, accepts: isUtf8 },
  {
    kind: "weight chart",
    path: /^assets\/weight-chart-[a-f0-9]{8}\.json$/,
    accepts: isLater(packedChartSchema),
    canonical: canonicalJson,
  },
  { kind: "weight chart picture", path: /^assets\/weight-still-[a-f0-9]{8}\.svg$/, accepts: isDrawing },
  { kind: "favicon", path: /^favicon\.svg$/, accepts: isDrawing },
  // The raster icons, binary: checked structurally (icons.ts) and pinned to the reviewed files' exact bytes. An ICO
  // with a 16 px and a 32 px PNG frame for /favicon.ico; a 180 px opaque PNG for iOS home screens.
  { kind: "favicon", path: /^favicon\.ico$/, accepts: isReviewedFaviconIco },
  { kind: "touch icon", path: /^apple-touch-icon\.png$/, accepts: isReviewedAppleTouchIcon },
  {
    kind: "redirects",
    path: /^_redirects$/,
    accepts: isUtf8,
    validate: { rule: "redirects-invalid", accepts: (bytes) => redirectsValid(utf8(bytes) ?? "") },
  },
  {
    kind: "planned fixed file",
    path: /^(?:robots\.txt|sitemap\.xml|\.well-known\/security\.txt)$/,
    accepts: isUtf8,
  },
];

/** The row `path` falls under, or undefined when it matches none. */
export function allowListRow(path: string): AllowListRow | undefined {
  return ALLOW_LIST.find((row) => row.path.test(path));
}
