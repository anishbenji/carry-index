/* Which pages count as an airline's own page, and loading that stays on the airline's site.

   A page counts as a source only when it is served over https: from the same registrable site as
   the airline's recorded source (siteOf in lib/search.mjs), on a named host (no IP address,
   no localhost, no port). When the recorded source is on a shared host that serves many
   customers (SHARED_HOSTS, e.g. a help-desk service), only its exact hostname counts.
   Every route to a page is held to this: the recorded URL and its redirects, the sitemap and the
   search fallback. A page that fails it is never verified: it becomes a pending result for review
   with apply.mjs. A candidate URL that fails it (sitemap entry, search hit) is never requested,
   and neither is a redirect target in the static load mode. In the browser modes a server
   redirect is followed by the browser itself, so a target off the site is requested once; the
   checker then discards that page unread (nothing is clicked or extracted) and sends it to pending.

   The fetch function is injectable so the tests can feed canned responses (no network). */
import { extract, compare } from './extract.mjs';
import { siteOf } from './search.mjs';

export const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36';
const MAX_REDIRECTS = 10;
// Hosts whose subdomains belong to different customers: a source on one of these must match exactly.
export const SHARED_HOSTS = ['freshdesk.com', 'zendesk.com', 'helpscoutdocs.com', 'github.io', 'gitbook.io', 'notion.site',
  'atlassian.net', 'intercom.help', 'helpjuice.com', 'document360.io', 'readme.io', 'my.site.com', 'force.com',
  'sharepoint.com', 'blogspot.com', 'wordpress.com', 'wixsite.com', 'webflow.io', 'netlify.app', 'vercel.app',
  'pages.dev', 'herokuapp.com', 'azurewebsites.net', 'cloudfront.net', 'amazonaws.com', 'hubspotpagebuilder.com',
  'custhelp.com', 'zohodesk.com', 'freshservice.com', 'kustomer.help', 'helpshift.com', 'service-now.com', 'myshopify.com',
  'web.app', 'firebaseapp.com', 'appspot.com', 'squarespace.com'];
const bare = h => h.replace(/^www\d?\./, '');
const onShared = h => SHARED_HOSTS.some(s => h === s || h.endsWith('.' + s));

export function ownPage(url, source) {
  let u;
  try { u = new URL(url); } catch { return false; }
  if (u.protocol !== 'https:' || u.port || u.username || u.password) return false;
  const h = u.hostname;
  if (!h.includes('.') || h.endsWith('.') || h.startsWith('[') || /^[\d.]+$/.test(h) || /(^|\.)localhost$/.test(h)) return false;
  try {
    const src = bare(new URL(source).hostname);
    if (onShared(src) || onShared(bare(h))) return bare(h) === src;
    return siteOf(url) === siteOf(source);
  } catch { return false; }
}

/* The source apply.mjs records when the owner accepts a pending entry. A page found off the
   airline's site is never used: it needs an explicit src=. Whatever is recorded must pass
   ownPage against the airline's source, unless the owner forces it. */
export function acceptSource({ entry, air, src, force = false }) {
  if (entry?.offSite && !src) throw new Error(`the page found for ${air.n} is not on its own https site (${entry.url}): give src=<the airline's own page you checked>`);
  const source = src || (entry && !entry.offSite && entry.url) || air.src;
  if (!force && !ownPage(source, air.src)) throw new Error(`${source} is not on the airline's own https site (recorded source ${air.src}); give src=<the airline's own page>, or pass --force to record it anyway`);
  return source;
}

/* fetch() that follows redirects only while they stay on the airline's own site. Returns
   { response, url } for the last page, or { offSite: <target> } without requesting the target. */
export async function fetchOwn(url, source, init = {}, f = fetch) {
  let cur = url;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    if (!ownPage(cur, source)) return { offSite: cur };
    const r = await f(cur, { ...init, redirect: 'manual' });
    const loc = r.status >= 300 && r.status < 400 && r.headers.get('location');
    if (!loc) return { response: r, url: cur };
    await r.body?.cancel().catch(() => {});
    try { cur = new URL(loc, cur).href; } catch { return { offSite: loc }; }
  }
  throw new Error('too many redirects');
}

// Bot-check and error pages, recognised by title or by a short page that says so. These sites don't
// want automated visits: the checker records them as blocked and moves on (they need a manual check).
const BLOCK = /access denied|attention required|just a moment|verify (that )?you are (a )?human|are you a robot|captcha|request unsuccessful|pardon our interruption|unusual traffic|bot (detection|protection)|^forbidden|403 forbidden|error 1020/i;
export function blocked(title, text) {
  if (BLOCK.test(title || '') || (text.length < 2500 && BLOCK.test(text))) return `blocked automated access ("${(title || text.slice(0, 60)).trim().slice(0, 60)}")`;
  return null;
}

/* The plain-fetch load mode. onSnap receives what the site served, for failure snapshots. */
export async function loadStatic(url, source, { fetch: f = fetch, onSnap = () => {} } = {}) {
  const got = await fetchOwn(url, source, { headers: { 'user-agent': UA, 'accept-language': 'en' }, signal: AbortSignal.timeout(30000) }, f);
  if (got.offSite) return { text: '', finalUrl: got.offSite, status: 0, title: '', offSite: true };
  const r = got.response;
  const snap = { mode: 'static', url: got.url, title: '', text: '', shot: null };
  onSnap(snap);
  if (/pdf/i.test(r.headers.get('content-type') || '')) throw new Error("source is a PDF; the checker can't read PDFs yet");
  const html = await r.text();
  const title = ((html.match(/<title[^>]*>([^<]*)/i) || [])[1] || '').trim();
  snap.title = title; snap.text = html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').slice(0, 800);
  if (!r.ok) throw new Error(`HTTP ${r.status}` + (blocked(title, snap.text) ? ', ' + blocked(title, snap.text) : ''));
  const text = html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;|&#160;/g, ' ').replace(/&times;|&#215;/g, '×').replace(/&amp;/g, '&').replace(/\s+/g, ' ');
  const b = blocked(title, text); if (b) throw new Error(b);
  return { text, finalUrl: got.url, status: r.status, title };
}

/* Auto-repair: find the page again in the airline's sitemap. Only sitemaps on the airline's own
   https site are fetched. Matching pages on the site come first; matching entries elsewhere are
   returned after them, so they end as pending results without being requested. */
export async function rediscover(url, source, { fetch: f = fetch } = {}) {
  const origin = [url, source].map(u => { try { const x = new URL(u); x.protocol = 'https:'; return x.origin; } catch { return null; } })
    .find(o => o && ownPage(o + '/', source));
  if (!origin) return [];
  const get = async u => { const g = await fetchOwn(u, source, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(20000) }, f);
    return g.response?.ok ? g.response.text() : null; };
  const locsIn = xml => [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => m[1].trim());
  const found = [];
  for (const sm of ['/sitemap.xml', '/sitemap_index.xml', '/en/sitemap.xml']) {
    try {
      const xml = await get(origin + sm);
      if (xml == null) continue;
      const locs = locsIn(xml);
      for (const l of locs.filter(l => /\.xml$/.test(l) && ownPage(l, source)).slice(0, 15)) {   // nested sitemaps
        try { const x = await get(l); if (x != null) locs.push(...locsIn(x)); } catch {}
      }
      found.push(...locs.filter(l => /(cabin|carry|hand)[-_]?(on|baggage|luggage|bag)|handgepaeck|bagage-cabine|equipaje-de-mano/i.test(l)));
      if (found.some(l => ownPage(l, source))) break;   // an off-site match alone does not end the search
    } catch {}
  }
  const enFirst = ls => [...ls.filter(l => /\/en[-_/]|\/en$|english/i.test(l)), ...ls];
  const own = found.filter(l => ownPage(l, source));
  return [...new Set([...enFirst(own), ...enFirst(found.filter(l => !own.includes(l)))])].slice(0, 5);
}

/* A page off the airline's own https site, kept for review instead of verified. */
export function offSiteResult(a, url, mode, text = '', why = "page is not on the airline's own https site") {
  const found = extract(text || '');
  return {
    verdict: 'CHANGED', url, mode, offSite: true,
    missing: [`${why}; check it by hand before accepting`],
    triples: [...new Map(found.triples.map(t => [t.dims.join('x'), t.dims])).values()],
    kg: [...new Set(found.kg.map(k => k.kg))].filter(k => k <= 25),
    linear: [...new Set(found.linear.map(l => l.cm))],
    quote: text ? compare(a, found).quote : '',
  };
}

/* Reads one candidate page with each load mode in turn and compares it with the figures on file.
   Returns a result, null when no mode worked, or an off-site pending result (offSite: true): a
   candidate off the airline's site is not loaded at all, and a page that ends off the site
   (a redirect) stops the remaining modes, so it is not requested again.
   loadPage(url, mode) -> { text, finalUrl, title, offSite? }; onError(mode, message);
   readUnits(text) -> units for a confirmed page (a problem there never fails the check). */
export async function tryPage(a, url, modes, { loadPage, onError = () => {}, readUnits = () => null }) {
  if (!ownPage(url, a.src)) return offSiteResult(a, url, modes[0]);
  for (const mode of modes) {
    let last;
    try {
      const page = await loadPage(url, mode);
      // the page actually read: an adapter that does not say (no finalUrl) is not taken as the requested URL
      if (!page.finalUrl) return offSiteResult(a, url, mode, page.text, "page is not on the airline's own https site (the loader did not say which page it read)");
      const at = page.finalUrl;
      if (page.offSite || !ownPage(at, a.src)) return offSiteResult(a, at, mode, page.offSite ? '' : page.text);
      const found = extract(page.text);
      if (!found.relevant) { onError(mode, last = `page has no cabin-baggage text (title "${(page.title || '').slice(0, 50)}")`); continue; }
      if (!found.triples.length && !found.linear.length) { onError(mode, last = 'no sizes found on page'); continue; }
      const res = { ...compare(a, found), url: at, mode };
      if (res.verdict === 'CONFIRMED') {
        try { res.units = readUnits(page.text); }
        catch (e) { res.unitsError = e.message.split('\n')[0].slice(0, 140); }
      }
      return res;
    } catch (e) { onError(mode, last = e.message.split('\n')[0].slice(0, 140)); }
    if (/PDF|does not resolve|blocked automated|refused the connection/.test(last || '')) break;   // other modes won't help
  }
  return null;
}

/* The order check.mjs tries an airline's candidate pages in. groups: arrays of { url, modes, via? },
   or async functions returning one, called only when nothing before them worked (sitemap, search).
   tryOne(url, modes) is tryPage for the airline. The first result on the airline's own site wins;
   the first off-site page is returned as held, for pending, only for when nothing on the site works. */
export async function firstOwnResult(groups, tryOne) {
  let held = null;
  for (const g of groups) {
    for (const c of typeof g === 'function' ? await g() : g) {
      const r = await tryOne(c.url, c.modes);
      if (r?.offSite) { held ||= r; continue; }
      if (r) { if (c.via) r.via = c.via; return { res: r, held }; }
    }
  }
  return { res: null, held };
}
