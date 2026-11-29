// node test/state.test.mjs — how a check's result updates the per-airline state and the pending list (offline)
import assert from 'node:assert/strict';
import { recordResult, pendingEntry, mergePending } from '../lib/state.mjs';

const TODAY = '2026-11-29';
const SRC = 'https://www.airline.example/baggage/cabin';
const failedBefore = () => ({ last: '2026-11-20', fails: 3, repair: true, nextRetry: '2026-11-21', lastError: 'HTTP 403', kind: 'blocked',
  ok: '2026-10-01', mode: 'static', url: SRC });
const offSite = { verdict: 'CHANGED', offSite: true, url: 'https://baggage-guide.test/example-air', mode: 'static',
  missing: ["page is not on the airline's own https site; check it by hand before accepting"], triples: [[55, 40, 20]], kg: [7], linear: [], quote: '55 x 40 x 20 cm',
  errors: ['static: HTTP 404'] };

const tests = {
  'a confirming check clears the retry date, repair flag, last error and kind'() {
    const st = failedBefore();
    recordResult(st, { verdict: 'CONFIRMED', url: 'https://www.airline.example/en/cabin', mode: 'browser' }, TODAY);
    assert.deepEqual(st, { last: TODAY, fails: 0, ok: TODAY, mode: 'browser', url: 'https://www.airline.example/en/cabin' });
  },

  'an on-site changed page also counts as a successful check'() {
    const st = failedBefore();
    recordResult(st, { verdict: 'CHANGED', url: SRC, mode: 'static', missing: ['carry-on weight 7'] }, TODAY);
    for (const k of ['nextRetry', 'repair', 'lastError', 'kind']) assert.ok(!(k in st), k);
    assert.equal(st.fails, 0); assert.equal(st.ok, TODAY);
  },

  'a failed check raises fails and backs off'() {
    const st = { last: '2026-10-30', ok: '2026-10-30', url: SRC };
    recordResult(st, { verdict: 'FAILED', errors: ['static: HTTP 404', 'browser: HTTP 404'] }, TODAY);
    assert.deepEqual(st, { last: TODAY, ok: '2026-10-30', url: SRC, fails: 1, lastError: 'HTTP 404', kind: 'moved', nextRetry: '2026-11-30' });
  },

  'a page found off the airline\'s site counts as a failure for state'() {
    const st = { last: '2026-10-30', ok: '2026-10-30', mode: 'static', url: SRC, fails: 1, nextRetry: '2026-11-28' };
    recordResult(st, offSite, TODAY);
    assert.equal(st.fails, 2);
    assert.equal(st.nextRetry, '2026-12-01');
    assert.equal(st.lastError, 'HTTP 404');
    assert.equal(st.offSite, 'https://baggage-guide.test/example-air', 'the page found is kept as its own diagnostic');
    assert.equal(st.kind, 'moved');
    assert.equal(st.ok, '2026-10-30', 'no check date for a page nothing verified');
    assert.equal(st.url, SRC, 'the off-site page is not remembered');
    assert.ok(!st.repair);
  },

  'the off-site URL never decides the failure kind'() {
    const st = {};
    recordResult(st, { ...offSite, url: 'https://baggage-guide.test/Baggage-Policy.PDF', errors: ['static: HTTP 503'] }, TODAY);
    assert.equal(st.kind, 'other'); assert.ok(!st.repair, 'retries go on'); assert.equal(st.nextRetry, '2026-11-30');
    assert.ok(!/PDF/.test(st.lastError)); assert.equal(st.offSite, 'https://baggage-guide.test/Baggage-Policy.PDF');
    const st2 = {};
    recordResult(st2, { ...offSite, url: 'https://blocked-automated.test/does-not-resolve', errors: [] }, TODAY);
    assert.equal(st2.kind, 'other'); assert.ok(!st2.repair);
    recordResult(st2, { verdict: 'CONFIRMED', url: SRC, mode: 'static' }, TODAY);
    assert.ok(!('offSite' in st2), 'cleared by a success');
  },

  'off-site pages for three days send the airline to the repair queue'() {
    const st = {};
    for (const d of ['2026-11-27', '2026-11-28', TODAY]) recordResult(st, { ...offSite, errors: [] }, d);
    assert.equal(st.fails, 3); assert.equal(st.repair, true); assert.ok(!('nextRetry' in st)); assert.equal(st.kind, 'other');
  },

  'the pending entry for an off-site page is marked off-site'() {
    const a = { n: 'Example Air' };
    assert.deepEqual(pendingEntry(a, offSite, TODAY), { name: 'Example Air', date: TODAY, url: offSite.url, missing: offSite.missing,
      foundTriples: [[55, 40, 20]], foundKg: [7], foundLinear: [], context: '55 x 40 x 20 cm', offSite: true });
    const onSite = pendingEntry(a, { verdict: 'CHANGED', url: SRC, missing: ['carry-on weight 7'], triples: [], kg: [8], linear: [], quote: 'q' }, TODAY);
    assert.ok(!('offSite' in onSite));
    assert.deepEqual(Object.keys(onSite), ['name', 'date', 'url', 'missing', 'foundTriples', 'foundKg', 'foundLinear', 'context']);
  },

  'an off-site result does not replace an on-site pending entry'() {
    const a = { n: 'Example Air' };
    const own = pendingEntry(a, { verdict: 'CHANGED', url: SRC, missing: ['carry-on weight 7'], triples: [[55, 40, 20]], kg: [8], linear: [], quote: 'up to 8 kg' }, '2026-11-20');
    const other = { name: 'Other Air', date: '2026-11-20', url: 'https://www.other.example/bags', missing: ['x'], foundTriples: [], foundKg: [], foundLinear: [], context: '' };
    const list = [other, own];
    mergePending(list, pendingEntry(a, offSite, TODAY), SRC);
    assert.deepEqual(list, [other, own], 'the airline\'s own URL, figures and quote are kept');
    // an on-site entry replaces an off-site one, and a newer off-site entry replaces an older one
    const offList = [pendingEntry(a, offSite, '2026-11-20')];
    mergePending(offList, pendingEntry(a, { ...offSite, url: 'https://baggage-guide.test/newer' }, TODAY), SRC);
    assert.equal(offList.length, 1); assert.equal(offList[0].url, 'https://baggage-guide.test/newer'); assert.equal(offList[0].date, TODAY);
    const newer = pendingEntry(a, { verdict: 'CHANGED', url: SRC, missing: ['carry-on weight 7'], triples: [], kg: [9], linear: [], quote: 'up to 9 kg' }, TODAY);
    mergePending(offList, newer, SRC);
    assert.deepEqual(offList, [newer]);
    // a new airline is added
    const fresh = [];
    mergePending(fresh, pendingEntry(a, offSite, TODAY), SRC);
    assert.equal(fresh.length, 1); assert.equal(fresh[0].offSite, true);
  },

  'an unmarked pending entry off the site is treated as off-site'() {
    const a = { n: 'Example Air' };
    const legacy = { name: 'Example Air', date: '2026-11-01', url: 'https://baggage-guide.test/old', missing: ['x'], foundTriples: [], foundKg: [], foundLinear: [], context: 'old' };
    const list = [legacy];
    const fresh = pendingEntry(a, offSite, TODAY);
    mergePending(list, fresh, SRC);
    assert.deepEqual(list, [fresh], 'a newer result replaces it');
  },
};

let failed = 0;
for (const [name, t] of Object.entries(tests)) {
  try { await t(); console.log(`ok   ${name}`); }
  catch (e) { failed++; console.log(`FAIL ${name}\n     ${e.message.split('\n').join('\n     ')}`); }
}
if (failed) { console.log(`state tests: ${failed} failed`); process.exit(1); }
console.log('state tests: all passed');
