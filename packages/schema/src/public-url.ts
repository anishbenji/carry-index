/*
 * The one rule for every URL the public site publishes (35 r9, P1): `https://` only, a host with no credentials and
 * no port, no fragment, and no query unless the host's parameter is on `PUBLIC_QUERY_PARAMS` with a value of the
 * listed form. `publicUrl` brings a URL from `data/` into that form: it drops only the fragment, and stops the export
 * on any query parameter not listed for its host (35 r10). The schema's URL check (`PUBLIC_URL_PATTERN`) refuses
 * whatever does not follow the rule, so a signed preview link can never ship its grant. Not exported from the package
 * index: the deploy gate's surface check allows only schemas there; the pipeline imports this file directly.
 */

/**
 * The query parameters a published URL may keep, per host, with the form each value must have (a regular-expression
 * source). Started empty and filled only with what the sources on file need (29 Nov 2026): YouTube's video id, the
 * WordPress post id four sites' links use, and the version a shop's page opens on where one page sells several.
 */
export const PUBLIC_QUERY_PARAMS: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  "www.youtube.com": { v: "[A-Za-z0-9_-]{11}" },
  "www.stokedfortravel.com": { p: "[0-9]{1,12}" },
  "brooksreview.net": { p: "[0-9]{1,12}" },
  "www.ula-equipment.com": { p: "[0-9]{1,12}" },
  "nomadsnation.com": { p: "[0-9]{1,12}" },
  "reworkgear.com": { variant: "[0-9]{1,16}" },
  "www.peakdesign.com": { Size: "[0-9]{2}L" },
};

/**
 * Host names that never appear in a published URL, with every subdomain (35 r15, P1): a Shopify visitor-preview link
 * (`https://<token>.shopifypreview.com/...`) carries its preview token in the host name itself.
 */
export const PREVIEW_HOST_SUFFIXES: readonly string[] = ["shopifypreview.com"];

/**
 * Host names that never reach the public internet, with every subdomain (35 r18, P3): the names the site's own link
 * check refuses (`PRIVATE_SUFFIXES` in `apps/web/src/markdown.ts`). `.example`, the fixtures' name, is not one.
 */
export const PRIVATE_HOST_SUFFIXES: readonly string[] = ["localhost", "invalid", "local", "internal", "home.arpa"];

const endsIn = (suffixes: readonly string[], hostname: string): boolean => {
  const host = hostname.toLowerCase().replace(/\.$/, "");
  return suffixes.some((suffix) => host === suffix || host.endsWith(`.${suffix}`));
};

/**
 * Whether `hostname` is a public domain name: at least two non-empty labels, no private/local suffix, and a top label
 * that is an alphabetic TLD or punycode `xn--…` label (refusing single-label intranet names and IPv4/IPv6 literals,
 * matching `publicHost` in `apps/web/src/markdown.ts`, 35 r18 Claude, P3).
 */
function isPublicDomain(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/\.$/, "");
  if (!host || endsIn(PRIVATE_HOST_SUFFIXES, host)) return false;
  const labels = host.split(".");
  if (labels.length < 2 || labels.some((label) => !/^[a-z0-9-]+$/.test(label))) return false;
  const top = labels[labels.length - 1] ?? "";
  return /^[a-z]{2,}$/.test(top) || /^xn--[a-z0-9-]+$/.test(top);
}

/**
 * Whether `hostname` is a preview host or a subdomain of one, compared in lower case and without a trailing dot. A name
 * not in plain ASCII is compared as written; `publicUrl` also compares the name a browser would read.
 */
export function isPreviewHost(hostname: string): boolean {
  return endsIn(PREVIEW_HOST_SUFFIXES, hostname);
}

/** Other names for a listed host, compared in lower case: YouTube's bare and mobile hosts share its entry. */
export const PUBLIC_HOST_ALIASES: Readonly<Record<string, string>> = {
  "youtube.com": "www.youtube.com",
  "m.youtube.com": "www.youtube.com",
};

const escapeRegex = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** A host name as a pattern that matches it in any case (`w` as `[wW]`), with no `i` flag. */
const anyCase = (host: string) => escapeRegex(host).replace(/[a-z]/g, (letter) => `[${letter}${letter.toUpperCase()}]`);
// A host name in plain ASCII letters, digits, dots and hyphens only, with at least two labels and an alphabetic or
// punycode top label: a browser maps other characters (an ideographic full stop, a soft hyphen, `%2E`) before it looks
// the name up (35 r15 Claude, P3), and single-label or IP-literal hosts never reach the public internet (35 r18 Claude, P3).
const ANY_HOST = "[A-Za-z0-9.-]+";
const HOST = "(?:[A-Za-z0-9-]+\\.)+(?:[A-Za-z]{2,}|[xX][nN]--[A-Za-z0-9-]+)\\.?";
const PATH = "(?:/[^\\s?#\\\\]*)?";
const hostsOf = (listed: string) => [
  listed,
  ...Object.entries(PUBLIC_HOST_ALIASES)
    .filter(([, to]) => to === listed)
    .map(([alias]) => alias),
];
/** A host that is a preview or private host or a subdomain of one, in any case, up to where the host ends. */
const BLOCKED_HOST = `(?:${ANY_HOST}\\.)?(?:${[...PREVIEW_HOST_SUFFIXES, ...PRIVATE_HOST_SUFFIXES].map(anyCase).join("|")})\\.?(?:[/?#]|$)`;
const allowed = Object.entries(PUBLIC_QUERY_PARAMS).flatMap(([host, params]) =>
  Object.entries(params).map(
    ([name, value]) => `(?:${hostsOf(host).map(anyCase).join("|")})${PATH}\\?${escapeRegex(name)}=(?:${value})`,
  ),
);

/**
 * No ASCII control character anywhere (75 security r1, P2): a URL parser drops one at either end and strips tabs and
 * line breaks inside, so `.../https://host/a/..<NUL>` would be read as one page here and open another in a browser.
 * `[\s\S]` rather than `.`, which stops at a line break, so the lookahead reads the same in Python's `re` too.
 */
const NO_CONTROL = "(?![\\s\\S]*[\\x00-\\x1f\\x7f])";

/**
 * A published URL: no control character, `https://`, a host (no credentials, no port, never a preview or private
 * host), a path, and only an allow-listed query. A listed
 * host name compares without regard to case, as browsers do; the scheme, the path and the parameter's name do not
 * (35 r11: `?V=` is not YouTube's `?v=`). No `i` flag and no inline modifier, so the pattern reads the same in any
 * regular-expression engine.
 */
export const PUBLIC_URL_PATTERN = new RegExp(
  `^${NO_CONTROL}https://(?!${BLOCKED_HOST})(?:${HOST}${PATH}|${allowed.join("|")})$`,
);

// The WHATWG URL parser, a global in every runtime this package runs in (Bun, Node, Workers, browsers). The package's
// type settings name no runtime, so the one part used here is declared.
declare const URL: new (input: string) => { readonly hostname: string };

/** The host name a browser reads in `raw` (mapped, decoded and in lower case), or "" when `raw` does not parse. */
function hostnameOf(raw: string): string {
  try {
    return new URL(raw).hostname;
  } catch {
    return "";
  }
}

/** The listed parameters for a URL's host: its own entry or an alias's, compared in lower case. */
function paramsFor(authority: string): Readonly<Record<string, string>> {
  const host = authority.toLowerCase();
  return PUBLIC_QUERY_PARAMS[PUBLIC_HOST_ALIASES[host] ?? host] ?? {};
}

/**
 * `raw` in the published form: the fragment dropped, silently. A query is kept only when it is exactly the host's
 * listed parameter with a value of the listed form; any other parameter, or a listed one with another value, throws
 * (35 r10: dropping it silently could send the link to the wrong page), and so does an empty pair (`?&v=…&`, 35 r18);
 * a bare `?` is dropped. Credentials and a preview or private host throw too, the host compared both as written and as
 * a browser reads it, and so does a host not written in plain ASCII (35 r15 Claude, P3). An ASCII control character
 * anywhere throws first, before any URL parser can drop it (75 security r1, P2). A URL that already follows the rule
 * comes back unchanged, byte for byte. Anything else that is not `https://` is returned as it is, for the schema to
 * refuse.
 */
export function publicUrl(raw: string): string {
  // biome-ignore lint/suspicious/noControlCharactersInRegex: it looks for exactly these characters, to refuse them.
  if (/[\x00-\x1f\x7f]/.test(raw)) throw new Error("a published URL may not hold a control character");
  if (!raw.startsWith("https://")) return raw;
  const authority = raw.slice("https://".length).split(/[/?#]/, 1)[0] ?? "";
  if (authority.includes("@")) throw new Error("a published URL may not carry credentials");
  const rawHost = authority.split(":", 1)[0] ?? "";
  const parsedHost = hostnameOf(raw);
  if (isPreviewHost(rawHost) || isPreviewHost(parsedHost))
    throw new Error("a published URL may not point at a preview host");
  if (/[^\x21-\x7E]/.test(authority)) throw new Error("a published URL may name its host in ASCII only");
  if (!isPublicDomain(rawHost) || !isPublicDomain(parsedHost))
    throw new Error("a published URL may not point at a private or local host");
  const hash = raw.indexOf("#");
  const noFragment = hash === -1 ? raw : raw.slice(0, hash);
  const mark = noFragment.indexOf("?");
  if (mark === -1) return noFragment;
  const base = noFragment.slice(0, mark);
  const query = noFragment.slice(mark + 1);
  if (query === "") return base;
  const pairs = query.split("&");
  const params = paramsFor(authority);
  const [pair = ""] = pairs;
  const eq = pair.indexOf("=");
  const form = eq > 0 && Object.hasOwn(params, pair.slice(0, eq)) ? params[pair.slice(0, eq)] : undefined;
  if (pairs.length === 1 && form !== undefined && new RegExp(`^(?:${form})$`).test(pair.slice(eq + 1))) {
    return `${base}?${pair}`;
  }
  throw new Error("a published URL may keep only its host's listed query parameter");
}
