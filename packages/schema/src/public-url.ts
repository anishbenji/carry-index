/*
 * The one rule for every URL the public site publishes (35 r9, P1): `https://` only, a host with no credentials and
 * no port, no fragment, and no query unless the host's parameter is on `PUBLIC_QUERY_PARAMS` with a value of the
 * listed form. `publicUrl` brings a URL from `data/` into that form (dropping anything else in the query, and the
 * fragment), and the schema's URL check (`PUBLIC_URL_PATTERN`) refuses whatever does not follow it, so a signed
 * preview link can never ship its grant. Not exported from the package index: the deploy gate's surface check
 * allows only schemas there; the pipeline imports this file directly.
 */

/**
 * The query parameters a published URL may keep, per host, with the form each value must have (a regular-expression
 * source). Started empty and filled only with what the sources on file need (29 Nov 2026): YouTube's video id, and
 * the WordPress post id four sites' links use.
 */
export const PUBLIC_QUERY_PARAMS: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  "www.youtube.com": { v: "[A-Za-z0-9_-]{11}" },
  "www.stokedfortravel.com": { p: "[0-9]{1,12}" },
  "brooksreview.net": { p: "[0-9]{1,12}" },
  "www.ula-equipment.com": { p: "[0-9]{1,12}" },
  "nomadsnation.com": { p: "[0-9]{1,12}" },
};

const escapeRegex = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const HOST = "[^\\s/?#@:\\\\]+";
const PATH = "(?:/[^\\s?#\\\\]*)?";
const allowed = Object.entries(PUBLIC_QUERY_PARAMS).flatMap(([host, params]) =>
  Object.entries(params).map(([name, value]) => `${escapeRegex(host)}${PATH}\\?${escapeRegex(name)}=${value}`),
);

/** A published URL: `https://`, a host (no credentials, no port), a path, and only an allow-listed query. */
export const PUBLIC_URL_PATTERN = new RegExp(`^https://(?:${HOST}${PATH}|${allowed.join("|")})$`);

/**
 * `raw` in the published form: the fragment dropped, and from the query only the host's allow-listed parameter (the
 * first with a value of the listed form). A URL that already follows the rule comes back unchanged, byte for byte.
 * Credentials (`user@` or `user:password@`) throw instead of being dropped, since the source entry is wrong. Anything
 * that is not `https://` is returned as it is, for the schema to refuse.
 */
export function publicUrl(raw: string): string {
  if (!raw.startsWith("https://")) return raw;
  const authority = raw.slice("https://".length).split(/[/?#]/, 1)[0] ?? "";
  if (authority.includes("@")) throw new Error("a published URL may not carry credentials");
  const hash = raw.indexOf("#");
  const noFragment = hash === -1 ? raw : raw.slice(0, hash);
  const mark = noFragment.indexOf("?");
  if (mark === -1) return noFragment;
  const base = noFragment.slice(0, mark);
  const params = PUBLIC_QUERY_PARAMS[authority] ?? {};
  for (const pair of noFragment.slice(mark + 1).split("&")) {
    const eq = pair.indexOf("=");
    const name = eq === -1 ? pair : pair.slice(0, eq);
    const form = Object.hasOwn(params, name) ? params[name] : undefined;
    if (form !== undefined && new RegExp(`^${form}$`).test(pair.slice(eq + 1)) && eq !== -1) return `${base}?${pair}`;
  }
  return base;
}
