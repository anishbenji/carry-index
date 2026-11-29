// node test/sources.test.mjs — only pages on the airline's own https site can confirm (no network:
// every response is canned, and any request the test did not expect fails it)
import assert from 'node:assert/strict';

// the search fallback reads its keys when it loads: give it test keys, so a local search.config.json is never used
process.env.GOOGLE_CSE_KEY = 'test-key';
process.env.GOOGLE_CSE_CX = 'test-cx';
const { ownPage, loadStatic, loadBrowser, rediscover, tryPage, acceptSource, pendingQuote, searchCandidates, firstOwnResult } = await import('../lib/sources.mjs');
const { searchPages } = await import('../lib/search.mjs');

// synthetic airline on a reserved test domain
const SRC = 'https://www.airline.example/baggage/cabin';
const a = { n: 'Example Air', src: SRC, co: { d: [55, 40, 20], l: null, kg: 7 }, pi: { d: [40, 30, 15], l: null, kg: null, us: false, no: false }, ckg: null };
const PAGE = '<html><head><title>Baggage</title></head><body><h1>Cabin baggage</h1><p>Carry-on bag: one bag up to 55 x 40 x 20 cm and 7 kg. Personal item 40 x 30 x 15 cm.</p></body></html>';

// a fetch that answers only the URLs it is given and records every request
function canned(routes) {
  const calls = [];
  const f = async (url, init = {}) => {
    calls.push(url);
    const r = routes[url];
    if (!r) throw new Error(`unexpected request: ${url}`);
    if (r.redirect) return new Response(null, { status: r.status || 302, headers: { location: r.redirect } });
    return new Response(r.body ?? '', { status: r.status || 200, headers: { 'content-type': r.type || 'text/html' } });
  };
  return { f, calls };
}
const staticOnly = f => async (url, mode) => {
  if (mode !== 'static') throw new Error(`browser mode not expected here (${url})`);
  return loadStatic(url, a.src, { fetch: f });
};
const tryStatic = f => (url, modes) => tryPage(a, url, modes, { loadPage: staticOnly(f) });
// one group of candidates through check.mjs's precedence rule (firstOwnResult): the result, else the off-site page held
async function firstResult(candidates, f) {
  const { res, held } = await firstOwnResult([candidates.map(url => ({ url, modes: ['static', 'browser-open'] }))], tryStatic(f));
  return res || held;
}
// a stand-in for the Playwright browser: main-frame navigations, redirects the route handler never
// sees (as in Playwright), and counters for page reads, clicks and screenshots
function fakeBrowser({ text = 'Cabin baggage: carry-on bag up to 55 x 40 x 20 cm and 7 kg. Personal item 40 x 30 x 15 cm.', redirects = {}, toggles = 0, onIdle, onClick, onTitle, gotoThrows = false, gotoFail } = {}) {
  const log = { reads: 0, clicks: 0, shots: 0, closed: false, aborted: [] };
  const on = { request: [], framenavigated: [] };
  let route, cur = 'about:blank', last = null;
  const frame = { url: () => cur };
  const request = (u, from) => ({ url: () => u, isNavigationRequest: () => true, frame: () => frame, redirectedFrom: () => from });
  const arrive = req => { last = req; cur = req.url(); on.framenavigated.forEach(f => f(frame)); };
  // a main-frame navigation to u (through the route handler); a server redirect to `to` is followed without it
  const navigate = async (u, to) => {
    const req = request(u, null); on.request.forEach(f => f(req));
    let aborted = false;
    await route({ request: () => req, abort: async () => { aborted = true; log.aborted.push(u); }, continue: async () => {} });
    if (aborted) return;
    const target = to || redirects[u];
    if (target) { const r2 = request(target, req); on.request.forEach(f => f(r2)); arrive(r2); } else arrive(req);
  };
  // a main-frame document committed without a network request (blob:, data:, about:)
  const commit = u => { cur = u; on.framenavigated.forEach(f => f(frame)); };
  const api = { navigate, commit };
  const page = {
    route: async (_, h) => { route = h; }, on: (ev, f) => on[ev]?.push(f), mainFrame: () => frame, url: () => cur,
    goto: async u => { if (gotoFail) { commit(gotoFail.commit); throw new Error(gotoFail.message); } await navigate(u); if (gotoThrows) throw new Error('net::ERR_ABORTED'); return { status: () => 200, request: () => last }; },
    waitForLoadState: async () => { await onIdle?.(api); },
    getByRole: () => ({ first: () => ({ isVisible: async () => false, click: async () => {} }) }),
    locator: () => ({ count: async () => toggles, nth: i => ({ click: async () => { log.clicks++; await onClick?.(i, api); } }) }),
    mouse: { wheel: async () => {} }, waitForTimeout: async () => {},
    evaluate: async () => { log.reads++; return text; }, title: async () => { await onTitle?.(api); return 'Baggage'; },
    screenshot: async () => { log.shots++; return Buffer.from(''); },
  };
  return { log, newContext: async () => ({ newPage: async () => page, close: async () => { log.closed = true; } }) };
}
const pending = r => { assert.equal(r.verdict, 'CHANGED'); assert.equal(r.offSite, true); assert.match(r.missing[0], /not on the airline's own https site/); };

const tests = {
  async 'static page text drops scripts and styles even with a space before the end tag\'s >'() {
    const html = '<html><head><title>Baggage</title><style >.x{}</style ></head><body><script>var leak = "SCRIPTTEXT"</script >'
      + '<script type="text/javascript">var b = "SCRIPTTWO"</script\n>' + PAGE.replace(/^<html><head><title>Baggage<\/title><\/head>/, '') + '</body></html>';
    const { f } = canned({ [SRC]: { body: html } });
    const page = await loadStatic(SRC, a.src, { fetch: f });
    assert.ok(!/SCRIPTTEXT|SCRIPTTWO/.test(page.text), page.text.slice(0, 200));
    assert.ok(/Cabin baggage/.test(page.text));
  },
  'own page: https on the airline\'s site only'() {
    const withLogin = new URL(SRC); withLogin.username = 'user'; withLogin.password = 'pw';
    assert.equal(ownPage(withLogin.href, SRC), false, 'URL with a login');
    assert.ok(ownPage(SRC, SRC));
    assert.ok(ownPage('https://help.airline.example/hc/en/articles/1', SRC));
    for (const u of ['http://www.airline.example/baggage', 'https://baggage-guide.test/airline', 'https://airline.example.evil.test/x',
      'https://evilairline.example/x', 'https://192.168.1.10/cabin-baggage', 'https://[::1]/x', 'https://localhost/x',
      'https://www.airline.example:8443/x', 'file:///etc/hosts', 'not a url'])
      assert.equal(ownPage(u, SRC), false, u);
  },

  'own page: on a shared help-desk host only the airline\'s own tenant counts'() {
    const LION = 'https://lionairgroupsupport.freshdesk.com/en/support/solutions/articles/70000464473-ketentuan-bagasi-kabin';   // recorded source
    assert.ok(ownPage(LION, LION));
    assert.ok(ownPage('https://lionairgroupsupport.freshdesk.com/en/support/solutions/articles/1-other-article', LION));
    assert.ok(ownPage('https://www.lionairgroupsupport.freshdesk.com/en/support/x', LION), 'a leading www. is ignored');
    assert.ok(ownPage('https://help.lionairgroupsupport.freshdesk.com/x', LION), 'a subdomain of the recorded host');
    for (const u of ['https://another-tenant.freshdesk.com/en/support/solutions/articles/1', 'https://freshdesk.com/en/x'])
      assert.equal(ownPage(u, LION), false, u);
    for (const [src, other] of [['https://airline.zendesk.com/hc/en-us/articles/1', 'https://other.zendesk.com/hc/en-us/articles/1'],
      ['https://airline.helpscoutdocs.com/article/1', 'https://other.helpscoutdocs.com/article/1'],
      ['https://airline.github.io/baggage', 'https://other.github.io/baggage'],
      ['https://airline.custhelp.com/app/answers/1', 'https://other.custhelp.com/app/answers/1'],
      ['https://airline-help.web.app/baggage', 'https://other.web.app/baggage'],
      ['https://airline.myshopify.com/pages/baggage', 'https://other.myshopify.com/pages/baggage']])
      assert.equal(ownPage(other, src), false, `${other} against ${src}`);
  },

  'own page: the recorded host or a subdomain of it, nothing inferred'() {
    const t = (u, src, want) => assert.equal(ownPage(u, src), want, `${u} against ${src}`);
    t('https://airline.ne.jp/baggage', 'https://other.ne.jp/baggage', false);
    t('https://other.ne.jp/baggage', 'https://www.airline.ne.jp/baggage', false);
    t('https://x.co.uk/bags', 'https://y.co.uk/bags', false);
    t('https://help.airline.com/bags', 'https://www.airline.com/baggage', true);
    t('https://www.airline.com/baggage', 'https://airline.com/baggage', true);
    t('https://airline.com/baggage', 'https://www.airline.com/baggage', true);
    t('https://WWW.Airline.COM/baggage', 'https://www.airline.com/baggage', true);
    t('https://www.airline.com/baggage', 'https://help.airline.com/bags', false);
    t('https://airline.com/baggage', 'https://help.airline.com/bags', false);
    t('https://shop.airline.com/x', 'https://help.airline.com/bags', false);
    t('https://deep.help.airline.com/x', 'https://help.airline.com/bags', true);
    t('https://notairline.com/x', 'https://www.airline.com/baggage', false);
    t('https://airline.com.evil.test/x', 'https://www.airline.com/baggage', false);
    t('https://www2.airline.com/x', 'https://www.airline.com/baggage', true);
    t('https://www.airline.com/x', 'https://www2.airline.com/baggage', false);
    t('https://www.airline.com:8443/x', 'https://www.airline.com/baggage', false);
    t('https://192.168.1.1/x', 'https://192.168.1.1/baggage', false);
    t('https://localhost/x', 'https://localhost/baggage', false);
  },

  async 'candidates: an own-site result beats an earlier off-site one, later routes run only when needed'() {
    const own = 'https://www.airline.example/en/cabin-baggage', gone = 'https://www.airline.example/old-cabin', off = 'https://baggage-guide.test/x';
    const { f, calls } = canned({ [gone]: { status: 404, body: 'Not found' }, [own]: { body: PAGE } });
    let searched = false;
    const { res, held } = await firstOwnResult([
      [{ url: off, modes: ['static'] }, { url: gone, modes: ['static'] }],
      async () => [{ url: own, modes: ['static'], via: 'sitemap-test' }],
      async () => { searched = true; return []; },
    ], tryStatic(f));
    assert.equal(res.verdict, 'CONFIRMED'); assert.equal(res.url, own); assert.equal(res.via, 'sitemap-test');
    pending(held); assert.equal(held.url, off);
    assert.equal(searched, false, 'the search route is not run once a page confirms');
    assert.deepEqual(calls, [gone, own]);
    // nothing on the site works: no result, the off-site page is held for pending
    const none = await firstOwnResult([[{ url: off, modes: ['static'] }], async () => [{ url: gone, modes: ['static'] }]], tryStatic(canned({ [gone]: { status: 404 } }).f));
    assert.equal(none.res, null); pending(none.held); assert.equal(none.held.url, off);
  },

  async 'adapter result without finalUrl is not taken as the requested page'() {
    const r = await tryPage(a, SRC, ['static', 'browser'], { loadPage: async () => ({ text: 'Cabin baggage: carry-on bag up to 55 x 40 x 20 cm and 7 kg. Personal item 40 x 30 x 15 cm.', title: 'Baggage' }) });
    pending(r); assert.equal(r.verdict, 'CHANGED');
  },

  async 'sitemap: an off-site match in the first sitemap does not hide an own page in the next'() {
    const sm = 'https://www.airline.example/sitemap.xml', idx = 'https://www.airline.example/sitemap_index.xml';
    const own = 'https://www.airline.example/en/cabin-baggage', off = 'https://baggage-guide.test/cabin-baggage';
    const { f, calls } = canned({ [sm]: { body: `<urlset><loc>${off}</loc></urlset>` }, [idx]: { body: `<urlset><loc>${own}</loc></urlset>` } });
    const found = await rediscover(SRC, a.src, { fetch: f });
    assert.deepEqual(found, [own, off]);
    assert.deepEqual(calls, [sm, idx], 'stops after the sitemap with an own page');
  },

  'accept: a pending entry\'s quote is reused only when its own page is on the airline\'s site'() {
    const air = { n: 'Example Air', src: SRC };
    assert.equal(pendingQuote({ url: 'https://www.airline.example/en/cabin', context: 'up to 7 kg' }, air), 'up to 7 kg');
    assert.equal(pendingQuote({ url: SRC }, air), '');
    for (const e of [{ url: 'https://baggage-guide.test/x', context: '7 kg', offSite: true },
      { url: 'https://baggage-guide.test/x', context: '7 kg' },        // written before entries were marked
      { url: 'http://www.airline.example/cabin', context: '7 kg' },
      { url: 'https://shop.airline.example/x', context: '7 kg', offSite: true }, { context: '7 kg' }])
      assert.equal(pendingQuote(e, air), null, JSON.stringify(e));
  },

  'accept --force: a pending entry off the site is classified by its URL, and never becomes the source'() {
    const air = { n: 'Lion Air', src: 'https://lionairgroupsupport.freshdesk.com/en/support/solutions/articles/1' };
    const legacy = { name: 'Lion Air', url: 'https://travel-agent.freshdesk.com/en/support/solutions/articles/9' };   // no offSite mark
    assert.throws(() => acceptSource({ entry: legacy, air, force: true }), /src=/);
    assert.throws(() => acceptSource({ entry: { ...legacy, offSite: true }, air, force: true }), /src=/);
    const own = 'https://lionairgroupsupport.freshdesk.com/en/support/solutions/articles/2';
    assert.equal(acceptSource({ entry: legacy, air, src: own }), own);
    const moved = 'https://www.lionair.example/baggage';
    assert.throws(() => acceptSource({ entry: legacy, air, src: moved }), /--force/);
    assert.equal(acceptSource({ entry: legacy, air, src: moved, force: true }), moved, 'force overrides only an explicit src');
  },

  async 'search: the airline\'s own pages are ranked before the cap'() {
    const LION = { n: 'Lion Air', src: 'https://lionairgroupsupport.freshdesk.com/en/support/solutions/articles/70000464473-ketentuan-bagasi-kabin' };
    const own = 'https://lionairgroupsupport.freshdesk.com/en/support/solutions/articles/70000999-cabin-baggage';
    const others = [1, 2, 3, 4, 5].map(i => `https://tenant${i}.freshdesk.com/en/support/solutions/articles/${i}-baggage`);
    const realFetch = globalThis.fetch;
    globalThis.fetch = async url => {
      if (!String(url).startsWith('https://www.googleapis.com/customsearch/v1?')) throw new Error(`unexpected request: ${url}`);
      return new Response(JSON.stringify({ items: [...others, own].map(link => ({ link })) }), { headers: { 'content-type': 'application/json' } });
    };
    let got;
    try { got = await searchCandidates(LION, [], searchPages); } finally { globalThis.fetch = realFetch; }
    assert.equal(got[0].url, own);
    assert.equal(got.length, 4);
    for (const c of got.slice(1)) assert.ok(others.includes(c.url) && !ownPage(c.url, LION.src), c.url);
  },

  async 'candidates: a URL that left the site is not tried again in another mode group'() {
    const off = 'https://baggage-guide.test/landing', other = 'https://www.airline.example/en/cabin';
    const tried = [];
    const tryOne = async (url, modes) => { tried.push([url, modes.join()]);
      return url === SRC ? { verdict: 'CHANGED', offSite: true, url: off, mode: modes[0] } : null; };
    const { res, held } = await firstOwnResult([
      [{ url: SRC, modes: ['browser', 'mobile'] }, { url: SRC, modes: ['static'] }, { url: other, modes: ['static'] }],
      async () => [{ url: SRC, modes: ['static', 'browser-open'] }],
    ], tryOne);
    assert.equal(res, null); assert.equal(held.url, off);
    assert.deepEqual(tried, [[SRC, 'browser,mobile'], [other, 'static']]);
  },

  async 'browser: nothing is read once the page leaves during the snapshot'() {
    const fb = fakeBrowser({ onTitle: api => api.commit('https://baggage-guide.test/x') });
    let snap = null;
    const page = await loadBrowser(SRC, 'browser', SRC, { getBrowser: async () => fb, onSnap: s => { snap = s; } });
    assert.equal(page.offSite, true); assert.equal(page.finalUrl, 'https://baggage-guide.test/x');
    assert.equal(fb.log.reads, 1, 'only the page text read while on the site');
    assert.equal(fb.log.shots, 0); assert.ok(!snap || !snap.text);
  },

  async 'browser: a non-https main-frame destination counts as having left'() {
    for (const u of ['blob:https://www.airline.example/0b1c2d3e', 'data:text/html,<p>55 x 40 x 20 cm</p>', 'http://www.airline.example/cabin', 'file:///tmp/x.html']) {
      const fb = fakeBrowser({ toggles: 2, onIdle: api => api.commit(u) });
      const page = await loadBrowser(SRC, 'browser-open', SRC, { getBrowser: async () => fb });
      assert.equal(page.offSite, true, u); assert.equal(page.finalUrl, u);
      assert.deepEqual([fb.log.reads, fb.log.clicks, fb.log.shots], [0, 0, 0], u);
    }
  },

  async 'browser: a failed load that ends on about:blank keeps the loader\'s error'() {
    // Chromium commits about:blank when a host does not resolve; that is not a destination off the site
    const fb = fakeBrowser({ gotoFail: { commit: 'about:blank', message: 'page.goto: net::ERR_NAME_NOT_RESOLVED at https://gone.airline.example/x' } });
    await assert.rejects(loadBrowser('https://gone.airline.example/x', 'browser', SRC, { getBrowser: async () => fb }), /domain does not resolve/);
    const fb2 = fakeBrowser({ onIdle: api => api.commit('about:blank') });
    const page = await loadBrowser(SRC, 'browser', SRC, { getBrowser: async () => fb2 });
    assert.equal(page.offSite, undefined, 'about:blank later in the load is not a destination either');
  },

  async 'search: scoped to the recorded source, not a remembered page'() {
    const seen = [];
    const search = async (name, scope) => { seen.push([name, scope]); return ['https://www.airline.example/help/baggage', 'https://www.airline.example/remembered'] };
    const got = await searchCandidates(a, ['https://www.airline.example/remembered', SRC], search);
    assert.deepEqual(seen, [['Example Air', SRC]]);
    assert.deepEqual(got, [{ url: 'https://www.airline.example/help/baggage', modes: ['static', 'browser-open'], via: 'search' }]);
  },

  async 'browser: an on-site page is read'() {
    const fb = fakeBrowser({ toggles: 2 });
    const page = await loadBrowser(SRC, 'browser-open', SRC, { getBrowser: async () => fb });
    assert.equal(page.offSite, undefined); assert.equal(page.finalUrl, SRC); assert.match(page.text, /55 x 40 x 20 cm/);
    assert.equal(fb.log.clicks, 2); assert.equal(fb.log.shots, 1); assert.ok(fb.log.closed);
  },

  async 'browser: a server redirect off the site at load is discarded unread'() {
    const fb = fakeBrowser({ redirects: { [SRC]: 'http://192.168.1.1/cabin' }, toggles: 2 });
    const page = await loadBrowser(SRC, 'browser-open', SRC, { getBrowser: async () => fb });
    assert.equal(page.offSite, true); assert.equal(page.finalUrl, 'http://192.168.1.1/cabin');
    assert.deepEqual([fb.log.reads, fb.log.clicks, fb.log.shots], [0, 0, 0]); assert.ok(fb.log.closed);
  },

  async 'browser: a navigation off the site after load is kept for pending, nothing read or clicked'() {
    const fb = fakeBrowser({ toggles: 3, onIdle: api => api.navigate('https://baggage-guide.test/x') });
    const page = await loadBrowser(SRC, 'browser-open', SRC, { getBrowser: async () => fb });
    assert.equal(page.offSite, true); assert.equal(page.finalUrl, 'https://baggage-guide.test/x');
    assert.ok(fb.log.aborted.some(u => u === 'https://baggage-guide.test/x'), 'the navigation was aborted');
    assert.deepEqual([fb.log.reads, fb.log.clicks, fb.log.shots], [0, 0, 0]);
  },

  async 'browser: a click that leads off the site through a redirect stops before reading or saving'() {
    const fb = fakeBrowser({ toggles: 5, onClick: async (i, api) => { if (i === 1) await api.navigate('https://www.airline.example/next', 'https://baggage-guide.test/landing'); } });
    const page = await loadBrowser(SRC, 'browser-open', SRC, { getBrowser: async () => fb });
    assert.equal(page.offSite, true); assert.equal(page.finalUrl, 'https://baggage-guide.test/landing');
    assert.deepEqual([fb.log.reads, fb.log.clicks, fb.log.shots], [0, 2, 0]);
  },

  async 'browser: a failed load that ended off the site is not snapshotted'() {
    const fb = fakeBrowser({ redirects: { [SRC]: 'https://baggage-guide.test/x' }, gotoThrows: true });
    let snap = null;
    const page = await loadBrowser(SRC, 'browser', SRC, { getBrowser: async () => fb, onSnap: s => { snap = s; } });
    assert.equal(page.offSite, true); assert.equal(fb.log.shots, 0); assert.ok(!snap || !snap.text);
  },

  'accept: an off-site pending entry needs an explicit src on the airline\'s own site'() {
    const air = { n: 'Example Air', src: SRC };
    const off = { name: 'Example Air', url: 'https://baggage-guide.test/example-air', offSite: true };
    assert.throws(() => acceptSource({ entry: off, air }), /src=/);
    assert.equal(acceptSource({ entry: off, air, src: 'https://www.airline.example/en/cabin' }), 'https://www.airline.example/en/cabin');
    assert.throws(() => acceptSource({ entry: off, air, src: off.url }), /--force/);
    assert.equal(acceptSource({ entry: off, air, src: off.url, force: true }), off.url, 'the owner can force it');
    // an on-site pending entry keeps its page as the source; no entry falls back to the recorded source
    assert.equal(acceptSource({ entry: { url: 'https://www.airline.example/new' }, air }), 'https://www.airline.example/new');
    assert.equal(acceptSource({ air }), SRC);
    // any src, and an unmarked entry written before off-site pages were marked, gets the same own-site test
    assert.throws(() => acceptSource({ air, src: 'http://www.airline.example/cabin' }), /--force/);
    assert.throws(() => acceptSource({ entry: { url: 'https://baggage-guide.test/x' }, air }), /src=/);
  },

  async 'on-site https page that confirms ends verified'() {
    const { f, calls } = canned({ [SRC]: { body: PAGE } });
    let unitsRead = false;
    const r = await tryPage(a, SRC, ['static'], { loadPage: staticOnly(f), readUnits: () => { unitsRead = true; return null; } });
    assert.equal(r.verdict, 'CONFIRMED'); assert.equal(r.url, SRC); assert.equal(r.offSite, undefined); assert.ok(unitsRead);
    assert.deepEqual(calls, [SRC]);
  },

  async 'redirect on the airline\'s site is followed and confirms'() {
    const moved = 'https://www.airline.example/en/travel/cabin-baggage';
    const { f, calls } = canned({ [SRC]: { status: 301, redirect: '/en/travel/cabin-baggage' }, [moved]: { body: PAGE } });
    const r = await tryPage(a, SRC, ['static'], { loadPage: staticOnly(f) });
    assert.equal(r.verdict, 'CONFIRMED'); assert.equal(r.url, moved);
    assert.deepEqual(calls, [SRC, moved]);
  },

  async 'redirect off the airline\'s site ends pending, target never requested'() {
    for (const target of ['https://baggage-guide.test/example-air', 'http://www.airline.example/cabin', 'https://192.168.1.1/cabin-baggage']) {
      const { f, calls } = canned({ [SRC]: { redirect: target } });
      const r = await tryPage(a, SRC, ['static', 'browser', 'browser-open', 'mobile'], { loadPage: staticOnly(f) });
      pending(r); assert.equal(r.url, target);
      assert.deepEqual(calls, [SRC], `only the airline's page was requested (${target})`);
    }
  },

  async 'sitemap: only own https sitemaps are fetched, off-site entries end pending unrequested'() {
    const sm = 'https://www.airline.example/sitemap.xml', nested = 'https://www.airline.example/sitemap-pages.xml';
    const own = 'https://www.airline.example/en/cabin-baggage';
    const offSite = ['https://baggage-guide.test/cabin-baggage', 'http://www.airline.example/carry-on', 'https://192.168.1.20/hand-baggage', 'https://localhost/cabin-bag'];
    const xml = ls => `<urlset>${ls.map(l => `<loc>${l}</loc>`).join('')}</urlset>`;
    const sitemap = xml([nested, 'https://sitemaps.other.test/s.xml', 'http://www.airline.example/old.xml', 'https://10.0.0.1/s.xml', ...offSite]);

    // with an own page listed in a nested sitemap: it comes first and confirms
    let { f, calls } = canned({ [sm]: { body: sitemap, type: 'application/xml' }, [nested]: { body: xml([own]), type: 'application/xml' }, [own]: { body: PAGE } });
    let found = await rediscover(SRC, a.src, { fetch: f });
    assert.equal(found[0], own);
    for (const u of found.slice(1)) assert.ok(offSite.includes(u), u);
    assert.deepEqual(calls, [sm, nested], 'only the airline\'s own sitemaps were fetched');
    const ok = await firstResult(found, f);
    assert.equal(ok.verdict, 'CONFIRMED'); assert.equal(ok.url, own);

    // with off-site entries only: the other sitemaps are still read, the airline ends pending and none of them is requested
    const idx = 'https://www.airline.example/sitemap_index.xml', en = 'https://www.airline.example/en/sitemap.xml';
    ({ f, calls } = canned({ [sm]: { body: sitemap, type: 'application/xml' }, [nested]: { body: xml([]), type: 'application/xml' }, [idx]: { status: 404 }, [en]: { status: 404 } }));
    found = await rediscover(SRC, a.src, { fetch: f });
    assert.deepEqual([...found].sort(), [...offSite].sort());
    const r = await firstResult(found, f);
    pending(r); assert.ok(offSite.includes(r.url));
    assert.deepEqual(calls, [sm, nested, idx, en]);
  },

  async 'sitemap redirect off the site is not followed'() {
    const sm = 'https://www.airline.example/sitemap.xml';
    const { f, calls } = canned({ [sm]: { redirect: 'https://sitemaps.other.test/sitemap.xml' },
      'https://www.airline.example/sitemap_index.xml': { status: 404 }, 'https://www.airline.example/en/sitemap.xml': { status: 404 } });
    assert.deepEqual(await rediscover(SRC, a.src, { fetch: f }), []);
    assert.ok(!calls.some(u => u.includes('other.test')), calls.join(' '));
  },

  async 'search: a look-alike host ends pending, never requested'() {
    const lookalike = 'https://examplebaggageguide.test/example-air-cabin-baggage';
    const searchCalls = [];
    const realFetch = globalThis.fetch;
    globalThis.fetch = async url => {   // the search API: nothing on the airline's site, a look-alike by name
      searchCalls.push(String(url));
      if (!String(url).startsWith('https://www.googleapis.com/customsearch/v1?')) throw new Error(`unexpected request: ${url}`);
      const site = decodeURIComponent(String(url)).includes('site:airline.example');
      return new Response(JSON.stringify({ items: site ? [] : [{ link: lookalike }] }), { headers: { 'content-type': 'application/json' } });
    };
    let hits;
    try { hits = await searchPages(a.n, a.src); } finally { globalThis.fetch = realFetch; }
    assert.deepEqual(hits, [lookalike]);
    assert.equal(searchCalls.length, 2);
    const { f, calls } = canned({});
    const r = await firstResult(hits, f);
    pending(r); assert.equal(r.url, lookalike);
    assert.deepEqual(calls, [], 'the look-alike page was not requested');
  },
};

let failed = 0;
for (const [name, t] of Object.entries(tests)) {
  try { await t(); console.log(`ok   ${name}`); }
  catch (e) { failed++; console.log(`FAIL ${name}\n     ${e.message.split('\n').join('\n     ')}`); }
}
if (failed) { console.log(`sources tests: ${failed} failed`); process.exit(1); }
console.log('sources tests: all passed');
