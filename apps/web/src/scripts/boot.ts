/**
 * Inline boot snippets placed in `<head>` to apply saved theme and units choices before first paint (ADR-0015), and to
 * load the controls module after it (ADR-0051).
 *
 * Two snippets, both built below from the same parts so their theme and loader logic cannot drift:
 * - `bootScript(controlsPath?)` (`BOOT_SCRIPT` with no path), the full snippet, on every page that renders a unit
 *   label (`usesUnits` in `build/site.ts`).
 * - `themeBootScript(controlsPath?)` (`THEME_BOOT_SCRIPT` with no path), the theme part alone, on every other page
 *   (the fabric notes, about, sources, 404): they have nothing to convert, and the units part costs them about 600
 *   bytes of their 14 kB budget (ADR-0015 amendment, 2026-11-30).
 *
 * Budget: each strictly under 1 KB (`BOOT_SCRIPT_MAX_BYTES = 1000`, ADR-0015 / ADR-0017), the controls path included.
 * Security: self-contained, no `eval`, no external origin, all `localStorage` access in `try/catch`, allowed in the
 * site CSP by their SHA-256 hashes (the build hashes each snippet with the controls path written into it).
 *
 * Behaviour:
 * - Both set `:root[data-js="1"]`, and `:root[data-theme="light"|"dark"]` synchronously if saved; they omit the theme
 *   attribute otherwise so `prefers-color-scheme` wins.
 * - The full snippet also sets `:root[data-units="imperial"]` synchronously if saved and converts every
 *   `<span data-unit data-v>` (g, l, mm and gpl) on every animation frame while the document is still parsing (so no
 *   paint shows a metric value the snippet has not yet converted: a deferred module can hold `DOMContentLoaded` past
 *   the first paint), each such pass leaving a label the parser has not closed yet (nothing follows it or any of its
 *   ancestors: its text may still be arriving in the next network chunk) for the next, and once more on
 *   `DOMContentLoaded`, writing a label only when its text changes (so the later passes write nothing), storing the
 *   original static metric text in `data-m` so switching back to metric restores it without loss. Conversion constants,
 *   rounding and typography (U+202F between thousands and before a unit, U+00A0 inside "cu in") match `units.ts`.
 * - With a controls path, both load that module with `import(path)`, once, in a task after the next painted frame,
 *   starting from the window's load event or, if that is held back (a stalled image or font), 3 s after the page is
 *   parsed, whichever comes first; so the module is not requested before the first paint (ADR-0051), and the theme
 *   and units are already right without it. A hidden page runs no frames, so there it is loaded at once. It runs
 *   whether or not storage works. `import()` rather than an appended `<script type="module">`: a script element's
 *   `src` is a Trusted Types sink, which the site's `require-trusted-types-for 'script'; trusted-types 'none'`
 *   refuses with no policy to get round it, and `import()` is not one; the CSP's `script-src 'self'` still allows the
 *   module. The `import()` promise's rejection is deliberately left unhandled (no `.catch`): a module that fails to
 *   load or evaluate then surfaces as a `pageerror` in the end-to-end tests, and visitors keep the controls hidden.
 */

export const BOOT_SCRIPT_MAX_BYTES = 1000;

/** A hashed same-origin script under `/assets/`, as the build emits it (also the CSP's `'self'` scope). */
const CONTROLS_PATH = /^\/assets\/[a-z0-9_-]+-[A-Za-z0-9_-]{8}\.js$/;

/** How long after the page is parsed the controls module is requested if the load event has still not fired. */
const LOAD_CAP = "3e3";

const THEME = 'try{l=localStorage;t=l.getItem("cj-theme");if(t=="light"||t=="dark")S.theme=t;';

const UNITS =
  'u=l.getItem("cj-units");if(u=="imperial"){S.units=u;' +
  'r=()=>{for(e of D.querySelectorAll("[data-unit]")){' +
  "for(p=e;L()&&p&&!p.nextSibling;p=p.parentNode);" +
  "if(!p||!/^\\d+(\\.\\d+)?$/.test((a=e.dataset).v))continue;n=+a.v;x=a.unit;c=e.textContent;a.m??=c;" +
  'x=x=="g"?n<P?F(n*16/P,"oz"):F(n/P,"lb",2):' +
  'x=="l"?F(n*1e6/25.4**3,"cu\u00a0in",0):' +
  'x=="mm"?F(n/25.4,"in"):x=="gpl"?F(P/n,"L/lb"):a.m;' +
  "c!=x&&(e.textContent=x)}};" +
  "(f=()=>{r();L()&&A(f)})();" +
  'D.addEventListener("DOMContentLoaded",r)}';

const TAIL = "}catch{}})();";

function composeBoot(units: boolean, controlsPath?: string): string {
  const hasPath = controlsPath !== undefined;
  if (hasPath && !CONTROLS_PATH.test(controlsPath)) {
    throw new Error(`the controls path ${JSON.stringify(controlsPath)} must be a hashed /assets/*.js file`);
  }
  // `g` imports the module, once. `h` waits for the next frame and a task after it, or, on a hidden page (which runs
  // no frames), calls `g` at once. `h` runs on the load event and `LOAD_CAP` ms after each ready state change, so a
  // stalled image or font cannot hold the module back.
  const vars = [
    "D=document",
    "S=D.documentElement.dataset",
    ...(units || hasPath ? ["A=requestAnimationFrame"] : []),
    ...(hasPath
      ? ["T=setTimeout", "s", `g=()=>s||(s=import("${controlsPath}"))`, "h=onload=()=>D.hidden?g():A(()=>T(g))"]
      : []),
    ...(units
      ? [
          "P=453.59237",
          'L=()=>D.readyState>"k"',
          'F=(v,w,p=1,k=10**p)=>(Math.round(v*k)/k).toFixed(p).replace(/\\B(?=(\\d{3})+$)/g,"\u202f")+"\u202f"+w',
          "u",
          "r",
          "f",
          "e",
          "a",
          "n",
          "x",
          "p",
          "c",
        ]
      : []),
    "l",
    "t",
  ];
  const head = `(()=>{var ${vars.join(",")};S.js=1;`;
  const load = hasPath ? `D.onreadystatechange=()=>T(h,${LOAD_CAP});` : "";
  return `${head}${load}${THEME}${units ? UNITS : ""}${TAIL}`;
}

/**
 * The full boot snippet (theme and units); with `controlsPath`, it also loads that module after the first paint.
 * Throws unless the path is a hashed same-origin `/assets/*.js` file (it is written into a script string, so nothing
 * else may reach it).
 */
export function bootScript(controlsPath?: string): string {
  return composeBoot(true, controlsPath);
}

/**
 * The theme-only boot snippet, for pages with no unit label; with `controlsPath`, it also loads that module after the
 * first paint. Validates `controlsPath` with the same rule as `bootScript`.
 */
export function themeBootScript(controlsPath?: string): string {
  return composeBoot(false, controlsPath);
}

/** The full snippet without the controls loader: theme and units only. */
export const BOOT_SCRIPT = bootScript();

/** The theme-only snippet without the controls loader. */
export const THEME_BOOT_SCRIPT = themeBootScript();
