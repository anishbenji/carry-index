import LINK_SETTINGS from "../../../data/link-settings.json" with { type: "json" };

/*
 * The one rule for every URL the public site publishes (35 r9, P1): `https://` only, a host with no credentials and
 * no port, no fragment, and no query unless it is exactly one known setting (`data/link-settings.json`), its value of
 * the listed form. `publicUrl` brings a URL from `data/` into that form: it drops only the fragment, and stops the
 * export on any other query (35 r10). The schema's URL check (`PUBLIC_URL_PATTERN`) refuses
 * whatever does not follow the rule, so a signed preview link can never ship its grant. Not exported from the package
 * index: the deploy gate's surface check allows only schemas there; the pipeline imports this file directly.
 */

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

const escapeRegex = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** A host name as a pattern that matches it in any case (`w` as `[wW]`), with no `i` flag. */
const anyCase = (host: string) => escapeRegex(host).replace(/[a-z]/g, (letter) => `[${letter}${letter.toUpperCase()}]`);
// A host name in plain ASCII letters, digits, dots and hyphens only, with at least two labels and an alphabetic or
// punycode top label: a browser maps other characters (an ideographic full stop, a soft hyphen, `%2E`) before it looks
// the name up (35 r15 Claude, P3), and single-label or IP-literal hosts never reach the public internet (35 r18 Claude, P3).
const ANY_HOST = "[A-Za-z0-9.-]+";
const HOST = "(?:[A-Za-z0-9-]+\\.)+(?:[A-Za-z]{2,}|[xX][nN]--[A-Za-z0-9-]+)";
const PATH = "(?:/[^\\s?#\\\\]*)?";
/** A host that is a preview or private host or a subdomain of one, in any case, up to where the host ends. */
const BLOCKED_HOST = `(?:${ANY_HOST}\\.)?(?:${[...PREVIEW_HOST_SUFFIXES, ...PRIVATE_HOST_SUFFIXES].map(anyCase).join("|")})\\.?(?:[/?#]|$)`;
// Peak Design's backpack page opens the 20L on a size alone, so a site with a rule of its own takes that and no other.
const OWN_RULE = Object.entries(LINK_SETTINGS.own_rule);
const OWN_RULE_SITE = `(?:${ANY_HOST}\\.)?(?:${OWN_RULE.map(([site]) => anyCase(site)).join("|")})(?:[/?]|$)`;
/**
 * A host, its path and one known setting. The host form is stricter than `HOST`: it is what every reader of a link
 * agrees is a domain name, so the notes, the export and the data schema take a setting on the same sites. No trailing
 * dot, and no internationalised (`xn--`) label: the runtimes disagree on which of those are valid.
 */
const WITH_SETTING = [
  `(?!${OWN_RULE_SITE})${LINK_SETTINGS.host}${PATH}\\?(?:${LINK_SETTINGS.any_site.join("|")})`,
  ...OWN_RULE.map(([, { host, setting }]) => `${anyCase(host)}${PATH}\\?(?:${setting})`),
].join("|");

/**
 * No ASCII control character anywhere (75 security r1, P2): a URL parser drops one at either end and strips tabs and
 * line breaks inside, so `.../https://host/a/..<NUL>` would be read as one page here and open another in a browser.
 * `[\s\S]` rather than `.`, which stops at a line break, so the lookahead reads the same in Python's `re` too.
 */
const NO_CONTROL = "(?![\\s\\S]*[\\x00-\\x1f\\x7f])";

/**
 * A published URL: no control character, `https://`, a host (no credentials, no port, never a preview or private
 * host), a path, and at most one known setting. A host name compares without regard to case, as browsers do; the
 * scheme, the path and the setting's name do not (35 r11: `?V=` is not YouTube's `?v=`). No `i` flag and no inline
 * modifier, so the pattern reads the same in any regular-expression engine.
 */
export const PUBLIC_URL_PATTERN = new RegExp(
  `^${NO_CONTROL}https://(?!${BLOCKED_HOST})(?:${HOST}\\.?${PATH}|${WITH_SETTING})$`,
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

const KNOWN_SETTING = new RegExp(`^https://(?:${WITH_SETTING})$`);

/**
 * `raw` in the published form: the fragment dropped, silently. A query is kept only when it is exactly one known
 * setting, its value of the listed form; anything else throws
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
  if (KNOWN_SETTING.test(noFragment)) return noFragment;
  throw new Error("a published URL's query must follow the link settings rule");
}
