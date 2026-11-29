/**
 * Inline boot snippet placed in `<head>` to apply saved theme and units choices before first paint (ADR-0015).
 *
 * Budget: strictly under 1 KB (`BOOT_SCRIPT_MAX_BYTES = 1000`, ADR-0015 / ADR-0017).
 * Security: self-contained, no `eval`, no external origin, all `localStorage` access in `try/catch`, allowed in the
 * site CSP by its single SHA-256 hash.
 *
 * Behaviour:
 * - Sets `:root[data-theme="light"|"dark"]` synchronously if saved; omits the attribute otherwise so
 *   `prefers-color-scheme` wins.
 * - Sets `:root[data-units="imperial"]` synchronously if saved and converts every `<span data-unit data-v>` (g, l, mm and gpl) on
 *   every animation frame while the document is still parsing (so no paint shows a metric value the snippet has
 *   not yet converted: a deferred module can hold `DOMContentLoaded` past the first paint), each such pass leaving a
 *   label the parser has not closed yet (nothing follows it or any of its ancestors: its text may still be arriving in
 *   the next network chunk) for the next, and once more on
 *   `DOMContentLoaded`, writing a label only when its text changes (so the later passes write nothing), storing the
 *   original static metric text in
 *   `data-m` so switching back to metric restores it without loss. Conversion constants and rounding match `units.ts`.
 */

export const BOOT_SCRIPT_MAX_BYTES = 1000;

export const BOOT_SCRIPT =
  '(()=>{var D=document,d=D.documentElement;d.dataset.js="1";try{var l=localStorage,t=l.getItem("cj-theme"),u=l.getItem("cj-units");' +
  'if(t==="light"||t==="dark")d.dataset.theme=t;' +
  'if(u==="imperial"){d.dataset.units=u;' +
  'var r=function(){for(var L=D.readyState==="loading",q=d.querySelectorAll("[data-unit][data-v]"),i=0,e,a,v,n,x,p;i<q.length;i++){' +
  "e=q[i];if(L){for(p=e;p&&!p.nextSibling;p=p.parentNode);if(!p)continue}" +
  "a=e.dataset;v=a.v;if(!v||!/^\\d+(?:\\.\\d+)?$/.test(v))continue;n=+v;x=a.unit;" +
  'if(a.m==null)a.m=e.textContent||"";' +
  'x=x==="g"?n<453.59237?(Math.round(n/28.349523125*10)/10).toFixed(1)+" oz":' +
  '(Math.round(n/453.59237*100)/100).toFixed(2)+" lb":x==="l"?Math.round(n*61.02374409473228)+" cu in":' +
  'x==="mm"?(Math.round(n/25.4*10)/10).toFixed(1)+" in":x==="gpl"?(Math.round(453.59237/n*10)/10).toFixed(1)+" L/lb":a.m;' +
  "e.textContent!==x&&(e.textContent=x)}};" +
  'var f=function(){r();D.readyState==="loading"&&requestAnimationFrame(f)};f();' +
  'D.addEventListener("DOMContentLoaded",r,{once:true})}}catch{}})();';
