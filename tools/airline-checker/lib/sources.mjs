/* Which pages count as an airline's own page, and loading that stays on the airline's site.

   A page counts as a source only when it is served over https: on a named host (no IP address,
   no localhost, no port, no login) that is the recorded source's own hostname or a subdomain of
   it, ignoring one leading "www." on either side. Nothing is inferred from domain names: a
   sibling subdomain or the parent domain of the recorded host does not count, so a source on
   help.airline.com does not vouch for www.airline.com, nor one tenant of a shared help-desk host
   for another. Those pages go to pending for the owner.
   Every route to a page is held to this: the recorded URL and its redirects, the sitemap and the
   search fallback. A page that fails it is never verified: it becomes a pending result for review
   with apply.mjs. A candidate URL that fails it (sitemap entry, search hit) is never requested,
   and neither is a redirect target in the static load mode. In the browser modes a server
   redirect is followed by the browser itself, so a target off the site is requested once; the
   checker watches every main-frame navigation through the load and, once one leaves the site,
   discards the page unread (nothing more is clicked, read or saved) and sends it to pending.

   The fetch function is injectable so the tests can feed canned responses (no network). */
import { extract, compare } from './extract.mjs';

export const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36';
const MAX_REDIRECTS = 10;
const noWww = h => h.toLowerCase().replace(/^www\./, '');

export function ownPage(url, source) {
  let u;
  try { u = new URL(url); } catch { return false; }
  if (u.protocol !== 'https:' || u.port || u.username || u.password) return false;
  const h = u.hostname;
  if (!h.includes('.') || h.endsWith('.') || h.startsWith('[') || /^[\d.]+$/.test(h) || /(^|\.)localhost$/.test(h)) return false;
  let src;
  try { src = noWww(new URL(source).hostname); } catch { return false; }
  const host = noWww(h);
  return !!src && (host === src || host.endsWith('.' + src));
}

/* The page wording apply.mjs may reuse from a pending entry: only from an entry whose own page is
   on the airline's own https site (entries written before off-site pages were marked included).
   null: the entry gives no quote, and no units are read from it. */
export function pendingQuote(entry, air) {
  if (!entry || entry.offSite || !entry.url || !ownPage(entry.url, air.src)) return null;
  return entry.context || '';
}

/* Search candidates for the repair search: always scoped to the airline's recorded source, never
   to a remembered page; pages already tried are left out. search(name, scope) is searchPages. */
export async function searchCandidates(a, tried, search) {
  return (await search(a.n, a.src, u => ownPage(u, a.src))).filter(u => !tried.includes(u)).map(url => ({ url, modes: ['static', 'browser-open'], via: 'search' }));
}

/* The source apply.mjs records when the owner accepts a pending entry. A page found off the
   airline's site is never used: it needs an explicit src=. Whatever is recorded must pass
   ownPage against the airline's source, unless the owner forces it. */
export function acceptSource({ entry, air, src, force = false }) {
  // an entry is classified by its own URL, marked or not (older entries carry no offSite mark)
  const entryOff = !!entry && (entry.offSite || !entry.url || !ownPage(entry.url, air.src));
  if (entryOff && !src) throw new Error(`the page found for ${air.n} is not on its own https site (${entry.url}): give src=<the airline's own page you checked>`);
  const source = src || (entry && !entryOff && entry.url) || air.src;   // --force below can only override an explicit src for such an entry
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
  snap.title = title; snap.text = html.replace(/<script\b[\s\S]*?<\/script\b[^>]*>|<style\b[\s\S]*?<\/style\b[^>]*>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').slice(0, 800);
  if (!r.ok) throw new Error(`HTTP ${r.status}` + (blocked(title, snap.text) ? ', ' + blocked(title, snap.text) : ''));
  const text = html.replace(/<script\b[\s\S]*?<\/script\b[^>]*>|<style\b[\s\S]*?<\/style\b[^>]*>/gi, ' ').replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;|&#160;/g, ' ').replace(/&times;|&#215;/g, '×').replace(/&amp;/g, '&').replace(/\s+/g, ' ');
  const b = blocked(title, text); if (b) throw new Error(b);
  return { text, finalUrl: got.url, status: r.status, title };
}

/* The browser load modes. Every main-frame navigation is watched for the whole load: the route
   handler aborts one it sees going off the site, and the request and frame events catch server
   redirects, which the browser follows without asking the route handler. Once the main frame is
   on, or heading to, a page off the site, the load stops at the next step and returns that page
   as off-site, before anything more is clicked, read or saved. browser: a Playwright browser. */
const OFF = u => ({ text: '', finalUrl: u, status: 0, title: '', offSite: true });
export async function loadBrowser(url, mode, source, { getBrowser, onSnap = () => {} }) {
  if (!ownPage(url, source)) return OFF(url);
  const b = await getBrowser();
  const ctx = await b.newContext(mode === 'mobile'
    ? { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1', viewport: { width: 390, height: 844 }, locale: 'en-GB' }
    : { userAgent: UA, viewport: { width: 1366, height: 900 }, locale: 'en-GB' });
  const page = await ctx.newPage();
  let away = null;   // the first main-frame destination off the airline's site
  // every main-frame destination must pass ownPage (blob:, data:, http:, file: and the rest count as
  // having left). about:blank and the browser's own error page are not destinations: they hold nothing
  // from off the site, and Chromium commits about:blank when a host does not resolve, so a failed
  // load keeps its own error
  const watch = u => { if (away || u === 'about:blank' || /^chrome-error:/.test(u)) return; if (!ownPage(u, source)) away = u; };
  const isMain = req => { try { return req.isNavigationRequest() && req.frame() === page.mainFrame(); } catch { return false; } };
  await page.route('**/*', route => {
    const req = route.request();
    if (isMain(req) && !ownPage(req.url(), source)) { watch(req.url()); return route.abort('blockedbyclient'); }
    return route.continue();
  });
  page.on('request', req => { if (isMain(req)) watch(req.url()); });
  page.on('framenavigated', f => { if (f === page.mainFrame()) watch(f.url()); });
  const snap = { mode, url, title: '', text: '', shot: null };
  onSnap(snap);
  const left = () => { if (!away) return null; snap.title = ''; snap.text = ''; snap.shot = null; onSnap(null); return OFF(away); };
  // the snapshot stops as soon as the page has left the site: nothing is read after that
  const capture = async () => { try {
    watch(page.url()); if (away) return; snap.url = page.url();
    const title = await page.title(); if (away) return; snap.title = title;
    const text = await page.evaluate(() => document.body ? document.body.innerText : ''); if (away) return;
    snap.text = text.replace(/\s+/g, ' ').slice(0, 800);
    const shot = await page.screenshot({ type: 'jpeg', quality: 55 }); if (away) return; snap.shot = shot;
  } catch {} };
  try {
    let resp;
    try { resp = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 }); }
    catch (e) {
      if (left()) return left();
      if (/Download is starting/.test(e.message)) throw new Error("source is a PDF or download; the checker can't read PDFs yet");
      if (/ERR_HTTP2_PROTOCOL_ERROR|ERR_CONNECTION_RESET|ERR_EMPTY_RESPONSE/.test(e.message)) throw new Error(`site refused the connection (${e.message.match(/ERR_\w+/)[0]}), usually a block on automated visits`);
      if (/ERR_NAME_NOT_RESOLVED/.test(e.message)) throw new Error('domain does not resolve (site gone or moved)');
      throw e;
    }
    for (let r = resp && resp.request(); r; r = r.redirectedFrom()) watch(r.url());
    watch(page.url());
    if (left()) return left();
    await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
    if (left()) return left();
    // cookie banners: take the privacy-preserving choice, never "accept all"
    for (const re of [/reject all|decline|only (strictly )?necessary|necessary only|essential only|refuse/i, /^(close|dismiss)$/i]) {
      const btn = page.getByRole('button', { name: re }).first();
      if (await btn.isVisible().catch(() => false)) { await btn.click({ timeout: 3000 }).catch(() => {}); break; }
    }
    if (left()) return left();
    if (mode !== 'browser') {   // open accordions / tabs that hide the numbers
      const toggles = page.locator('[aria-expanded="false"]');
      const n = Math.min(await toggles.count(), 40);
      for (let i = 0; i < n; i++) { await toggles.nth(i).click({ timeout: 1500 }).catch(() => {}); if (left()) return left(); }
      for (let y = 0; y < 6; y++) { await page.mouse.wheel(0, 1500); await page.waitForTimeout(300); if (left()) return left(); }
    }
    await page.waitForTimeout(1500);
    watch(page.url());
    if (left()) return left();
    const text = (await page.evaluate(() => document.body.innerText)).replace(/\s+/g, ' ');
    if (left()) return left();
    await capture();
    if (left()) return left();
    const b = blocked(snap.title, text); if (b) throw new Error(b);
    if (resp && resp.status() >= 400) throw new Error(`HTTP ${resp.status()}`);
    return { text, finalUrl: page.url(), status: resp ? resp.status() : 0, title: snap.title };
  } catch (e) {
    if (left()) return left();
    if (!snap.shot) await capture();
    if (left()) return left();
    throw e;
  }
  finally { await ctx.close(); }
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
  const left = new Set();   // candidate URLs that led off the site: not tried again in another mode
  for (const g of groups) {
    for (const c of typeof g === 'function' ? await g() : g) {
      if (left.has(c.url)) continue;
      const r = await tryOne(c.url, c.modes);
      if (r?.offSite) { left.add(c.url); held ||= r; continue; }
      if (r) { if (c.via) r.via = c.via; return { res: r, held }; }
    }
  }
  return { res: null, held };
}
