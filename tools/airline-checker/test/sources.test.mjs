// node test/sources.test.mjs — only pages on the airline's own https site can confirm (no network:
// every response is canned, and any request the test did not expect fails it)
import assert from 'node:assert/strict';

// the search fallback reads its keys when it loads: give it test keys, so a local search.config.json is never used
process.env.GOOGLE_CSE_KEY = 'test-key';
process.env.GOOGLE_CSE_CX = 'test-cx';
const { ownPage, loadStatic, rediscover, tryPage, acceptSource, firstOwnResult, SHARED_HOSTS } = await import('../lib/sources.mjs');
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
const pending = r => { assert.equal(r.verdict, 'CHANGED'); assert.equal(r.offSite, true); assert.match(r.missing[0], /not on the airline's own https site/); };

const tests = {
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
    for (const u of ['https://another-tenant.freshdesk.com/en/support/solutions/articles/1', 'https://freshdesk.com/en/x',
      'https://sub.lionairgroupsupport.freshdesk.com/x'])
      assert.equal(ownPage(u, LION), false, u);
    for (const [src, other] of [['https://airline.zendesk.com/hc/en-us/articles/1', 'https://other.zendesk.com/hc/en-us/articles/1'],
      ['https://airline.helpscoutdocs.com/article/1', 'https://other.helpscoutdocs.com/article/1'],
      ['https://airline.github.io/baggage', 'https://other.github.io/baggage'],
      ['https://airline.custhelp.com/app/answers/1', 'https://other.custhelp.com/app/answers/1'],
      ['https://airline-help.web.app/baggage', 'https://other.web.app/baggage'],
      ['https://airline.myshopify.com/pages/baggage', 'https://other.myshopify.com/pages/baggage']])
      assert.equal(ownPage(other, src), false, `${other} against ${src}`);
  },

  'shared hosts include the multi-tenant help-desk and hosting services'() {
    for (const h of ['freshdesk.com', 'zendesk.com', 'helpscoutdocs.com', 'github.io', 'custhelp.com', 'zohodesk.com', 'freshservice.com',
      'kustomer.help', 'helpshift.com', 'service-now.com', 'myshopify.com', 'web.app', 'firebaseapp.com', 'appspot.com', 'squarespace.com'])
      assert.ok(SHARED_HOSTS.includes(h), h);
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
    assert.throws(() => acceptSource({ entry: { url: 'https://baggage-guide.test/x' }, air }), /--force/);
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
