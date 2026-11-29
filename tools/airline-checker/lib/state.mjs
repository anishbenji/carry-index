/* How one check's result updates the airline's entry in state/state.json, and the pending entry
   it writes to reports/pending.json. Kept apart from check.mjs so the tests can run it offline.

   A page found off the airline's own https site (lib/sources.mjs) is written to pending for
   review, but for state it is a failure: the airline backs off and reaches the repair queue as
   it would if nothing had been found. */
import { ownPage } from './sources.mjs';

export const BACKOFF_DAYS = [1, 2, 4, 7];
const addDaysFrom = (d, n) => new Date(new Date(d).getTime() + n * 864e5).toISOString().slice(0, 10);
export const isBlockedError = e => /blocked automated|refused the connection|HTTP (401|403|406|429)\b/.test(e);

export function recordResult(st, r, today) {
  st.last = today;
  if (r.verdict === 'FAILED' || r.offSite) {
    // the kind comes from the loader's own errors only; the off-site page is kept apart, as offSite
    const loaderErrors = [...new Set((r.errors || []).map(e => e.replace(/^[\w-]+: /, '')))].slice(0, 4).join(' | ');
    st.fails = (st.fails || 0) + 1;
    st.lastError = loaderErrors || (r.offSite ? "page found is not on the airline's own https site" : '');
    if (r.offSite) st.offSite = r.url; else delete st.offSite;
    st.kind = isBlockedError(loaderErrors) ? 'blocked' : /PDF/.test(loaderErrors) ? 'pdf'
      : /does not resolve/.test(loaderErrors) ? 'gone' : /HTTP 404|HTTP 410/.test(loaderErrors) ? 'moved'
      : /no sizes found/.test(loaderErrors) ? 'unread' : 'other';
    if (st.fails >= 3 || ['blocked', 'pdf', 'gone'].includes(st.kind)) { st.repair = true; delete st.nextRetry; }   // retrying won't help these
    else st.nextRetry = addDaysFrom(today, BACKOFF_DAYS[st.fails - 1]);
    return;
  }
  Object.assign(st, { fails: 0, ok: today, mode: r.mode, url: r.url });
  delete st.nextRetry; delete st.repair; delete st.lastError; delete st.kind; delete st.offSite;
}

/* The reports/pending.json entry for a CHANGED result; offSite marks a page off the airline's site,
   which apply.mjs accepts only with an explicit src= on the airline's own site. */
export function pendingEntry(a, r, today) {
  const p = { name: a.n, date: today, url: r.url, missing: r.missing, foundTriples: r.triples, foundKg: r.kg, foundLinear: r.linear, context: r.quote };
  if (r.offSite) p.offSite = true;
  return p;
}

/* Puts an airline's new pending entry into the list. A page found off the airline's site never
   replaces an entry read from its own site: that entry keeps the airline's URL, figures and quote. */
export function mergePending(pending, p, source) {
  const i = pending.findIndex(x => x.name === p.name);
  if (i < 0) { pending.push(p); return; }
  const kept = pending[i];   // an older entry without the offSite mark is judged by its URL
  if (p.offSite && !kept.offSite && kept.url && ownPage(kept.url, source)) return;
  pending[i] = p;
}
