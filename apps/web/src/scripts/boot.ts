/**
 * Inline boot snippets placed in `<head>` to apply saved theme and units choices before first paint (ADR-0015).
 *
 * Two snippets, both built below from the same parts so their theme logic cannot drift:
 * - `BOOT_SCRIPT`, the full snippet, on every page that renders a unit label (`usesUnits` in `build/site.ts`).
 * - `THEME_BOOT_SCRIPT`, the theme part alone, on every other page (the fabric notes, about, sources, 404): they have
 *   nothing to convert, and the units part costs them about 450 bytes of their 14 kB budget (ADR-0015 amendment,
 *   2026-11-30).
 *
 * Budget: each strictly under 1 KB (`BOOT_SCRIPT_MAX_BYTES = 1000`, ADR-0015 / ADR-0017).
 * Security: self-contained, no `eval`, no external origin, all `localStorage` access in `try/catch`, allowed in the
 * site CSP by their SHA-256 hashes.
 *
 * Behaviour:
 * - Both set `:root[data-js="1"]`, and `:root[data-theme="light"|"dark"]` synchronously if saved; they omit the
 *   theme attribute otherwise so `prefers-color-scheme` wins.
 * - The full snippet also sets `:root[data-units="imperial"]` synchronously if saved and converts every `<span data-unit data-v>` (g, l, mm and gpl) on
 *   every animation frame while the document is still parsing (so no paint shows a metric value the snippet has
 *   not yet converted: a deferred module can hold `DOMContentLoaded` past the first paint), each such pass leaving a
 *   label the parser has not closed yet (nothing follows it or any of its ancestors: its text may still be arriving in
 *   the next network chunk) for the next, and once more on
 *   `DOMContentLoaded`, writing a label only when its text changes (so the later passes write nothing), storing the
 *   original static metric text in
 *   `data-m` so switching back to metric restores it without loss. Conversion constants, rounding and typography (U+202F
 *   between thousands and before a unit, U+00A0 inside "cu in") match `units.ts`.
 */

export const BOOT_SCRIPT_MAX_BYTES = 1000;

/** Opens the snippet and reads the saved theme into `t` (and, in the full snippet, the saved units into `u`). */
const HEAD = '(()=>{var D=document,d=D.documentElement;d.dataset.js="1";try{var l=localStorage,t=l.getItem("cj-theme")';
const READ_UNITS = ',u=l.getItem("cj-units")';
const THEME = 'if(t==="light"||t==="dark")d.dataset.theme=t;';
const UNITS =
  'if(u==="imperial"){d.dataset.units=u;' +
  'var s="\u202f",F=(y,k,w)=>(Math.round(y*k)/k).toFixed(k>10?2:1)+s+w,r=function(){for(var L=D.readyState==="loading",q=d.querySelectorAll("[data-unit][data-v]"),i=0,e,a,v,n,x,p;i<q.length;i++){' +
  "e=q[i];if(L){for(p=e;p&&!p.nextSibling;p=p.parentNode);if(!p)continue}" +
  "a=e.dataset;v=a.v;if(!v||!/^\\d+(?:\\.\\d+)?$/.test(v))continue;n=+v;x=a.unit;" +
  'if(a.m==null)a.m=e.textContent||"";' +
  'x=x==="g"?n<453.59237?F(n/28.349523125,10,"oz"):F(n/453.59237,100,"lb"):' +
  'x==="l"?(""+Math.round(n*61.02374409473228)).replace(/\\B(?=(\\d{3})+$)/g,s)+s+"cu\u00a0in":' +
  'x==="mm"?F(n/25.4,10,"in"):x==="gpl"?F(453.59237/n,10,"L/lb"):a.m;' +
  "e.textContent!==x&&(e.textContent=x)}};" +
  'var f=function(){r();D.readyState==="loading"&&requestAnimationFrame(f)};f();' +
  'D.addEventListener("DOMContentLoaded",r,{once:true})}';
const TAIL = "}catch{}})();";

/** The full snippet: theme and units. */
export const BOOT_SCRIPT = `${HEAD}${READ_UNITS};${THEME}${UNITS}${TAIL}`;

/** The theme part alone, for pages with no unit label. */
export const THEME_BOOT_SCRIPT = `${HEAD};${THEME}${TAIL}`;
