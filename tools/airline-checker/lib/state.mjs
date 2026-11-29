/* How one check's result updates the airline's entry in state/state.json, and the pending entry
   it writes to reports/pending.json. Kept apart from check.mjs so the tests can run it offline.

   A page found off the airline's own https site (lib/sources.mjs) is written to pending for
   review, but for state it is a failure: the airline backs off and reaches the repair queue as
   it would if nothing had been found. */
export const BACKOFF_DAYS = [1, 2, 4, 7];
const addDaysFrom = (d, n) => new Date(new Date(d).getTime() + n * 864e5).toISOString().slice(0, 10);
export const isBlockedError = e => /blocked automated|refused the connection|HTTP (401|403|406|429)\b/.test(e);

export function recordResult(st, r, today) {
  st.last = today;
  if (r.verdict === 'FAILED' || r.offSite) {
    const errors = [...(r.offSite ? [`${r.mode}: page found is not on the airline's own https site: ${r.url}`] : []), ...(r.errors || [])];
    st.fails = (st.fails || 0) + 1;
    st.lastError = [...new Set(errors.map(e => e.replace(/^[\w-]+: /, '')))].slice(0, 4).join(' | ');
    st.kind = isBlockedError(st.lastError) ? 'blocked' : /PDF/.test(st.lastError) ? 'pdf'
      : /does not resolve/.test(st.lastError) ? 'gone' : /HTTP 404|HTTP 410/.test(st.lastError) ? 'moved'
      : /no sizes found/.test(st.lastError) ? 'unread' : 'other';
    if (st.fails >= 3 || ['blocked', 'pdf', 'gone'].includes(st.kind)) { st.repair = true; delete st.nextRetry; }   // retrying won't help these
    else st.nextRetry = addDaysFrom(today, BACKOFF_DAYS[st.fails - 1]);
    return;
  }
  Object.assign(st, { fails: 0, ok: today, mode: r.mode, url: r.url });
  delete st.nextRetry; delete st.repair; delete st.lastError; delete st.kind;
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
export function mergePending(pending, p) {
  const i = pending.findIndex(x => x.name === p.name);
  if (i < 0) { pending.push(p); return; }
  if (p.offSite && !pending[i].offSite) return;
  pending[i] = p;
}
