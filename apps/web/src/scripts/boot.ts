import { US_TIME_ZONE } from "./prefs.ts";

/**
 * Inline boot snippets placed in `<head>` to apply saved theme and units choices before first paint (ADR-0015), and to
 * load the controls module after it (ADR-0051).
 *
 * The snippets share parts so their theme and loader logic cannot drift:
 * - `bootScript(controlsPath?)` (`BOOT_SCRIPT` with no path), the full snippet (theme and units), on every page that
 *   renders a unit label (`usesUnits` in `build/site.ts`): bag pages and `/bags` load `bag-controls`, and the listing
 *   (`hasListingSurface`) loads `listing-controls`.
 * - `footerBootScript(controlsPath)` applies the saved choice on pages with only the footer label. The lightweight controls
 *   module applies the time-zone default when the reader has not chosen a unit.
 *
 * Budget: each strictly under 1 KB (`BOOT_SCRIPT_MAX_BYTES = 1000`, ADR-0015 / ADR-0017), the controls path included.
 * Security: self-contained, no `eval`, no external origin, all `localStorage`, Temporal and `Intl` access in `try/catch`, allowed
 * in the site CSP by their SHA-256 hashes (the build hashes each snippet with the controls path written into it).
 *
 * Behaviour:
 * - Both set `:root[data-js]` to "1" and the address's fragment, so "1" on a bare address and "1#about" on a section
 *   link, which `listing.css` lays out in full from the first frame (a section the browser meets only after it has
 *   painted would otherwise move the page).
 * - Outside bag and home controls, the history state follows the fragment. On return to a listing, "#place;…" keeps
 *   the page laid out in full until keepPlace restores the reader's position and removes the marker.
 *   Those snippets with a controls path also set :root[data-t] on touch so keepPlace never moves the page under
 *   a finger. The listing sets :root[data-w] on wheel input, which does not count as user activation.
 * - The home snippet, which `/bags` shares, sets `:root[data-q]` when the address names a filter or a sort.
 *   `listing.css` then keeps the directory out of sight until `filtered-open.ts` has applied it, so there both scripts
 *   are requested together, after the first frame painted once the page is parsed, without waiting for the load event.
 * - The listing's snippet sets the same mark when the address asks for a Type and names no section or bag.
 *   `listing.css` then shows only the title until `directory-dom.ts` has applied the Type.
 * - Both set `:root[data-theme="light"|"dark"]` synchronously if saved; they omit the theme
 *   attribute otherwise so `prefers-color-scheme` wins.
 * - The full snippet also picks the units (docs/units.md, rule 7): the saved choice, or with none, imperial when the
 *   browser's time zone is in the United States (`US_TIME_ZONE` in `prefs.ts`) and metric anywhere else. It reads the
 *   zone as `browserTimeZone()` does: Temporal's, or `Intl`'s when Temporal is absent, partial or throws.
 * - When the units are imperial, it sets `:root[data-units="imperial"]` synchronously and swaps every
 *   `<span data-i>` to its imperial text (`data-i`, written at build time from the maker's own figures
 *   where they exist, rule 1), skipping the spans `applyUnits` skips (an explicit unit other than `g`, `mm` or `gpl`, or an
 *   empty `data-i`) so the controls can always switch back what the snippet switched, on every animation frame
 *   while the document is still parsing (so no paint shows a metric value the snippet has not yet swapped: a
 *   deferred module can hold `DOMContentLoaded` past the first paint), each such pass leaving a label the parser has
 *   not closed yet (nothing follows it or any of its ancestors: its text may still be arriving in the next network
 *   chunk) for the next, and once more when the ready state changes (to "interactive" once the document is parsed,
 *   just before `DOMContentLoaded`; after that pass the snippet never swaps again, so a later ready state change cannot
 *   undo a switch to metric made by the controls), writing a label only when its text changes,
 *   storing the original static metric text in `data-m` so switching back to metric restores it without loss. Volume
 *   is never converted (rule 5): its spans carry no `data-i`.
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
const SCRIPT_PATH = /^\/assets\/[a-z0-9_-]+-[A-Za-z0-9_-]{8}\.js$/;

/** How long after the page is parsed the controls module is requested if the load event has still not fired. */
const LOAD_CAP = "3e3";

const THEME = 'try{l=localStorage;t=l["cj-theme"];if(t=="light"|t=="dark")S.theme=t;';

// `u` ends as the saved choice or, with none, the zone, so one test covers both: a saved "imperial", or a US zone. A
// saved "metric" and every other zone fail it. No IANA zone is named "imperial".
if (!US_TIME_ZONE.source.startsWith("^(")) throw new Error("US_TIME_ZONE must open with ^( for the boot snippet");
const IMPERIAL_OR_US_ZONE = `^(imperial$|${US_TIME_ZONE.source.slice(2)}`;

// The saved units are read inside the theme's `try`; the rest runs in a `try` of its own, so a storage error still
// leaves the time zone default (rule 7) and an error from both zone sources leaves metric. With no saved choice, `u`
// takes the zone: Temporal's, else (Temporal absent, partial or throwing) `Intl`'s, the order `browserTimeZone()` in
// `prefs.ts` uses so the controls never switch what the first paint chose. Temporal comes first because the first
// `Intl.DateTimeFormat()` in a page loads the locale's formatting data inside the parser's first task, before the
// first paint (#78: 8–18 ms on an M4 under Lighthouse, a task its 4x CPU counts as blocking). `f` swaps every closed
// label, then, while the document is still parsing, again on the next frame. The last pass runs when the ready state changes (to
// "interactive", just before `DOMContentLoaded`): `composeBoot` writes that handler, as the controls loader shares it.
// That pass, the first run once the document is parsed, disarms `f` (`f=0`, and every run checks `f` first), so the
// change to "complete", or a frame still queued, never runs it again: by then the controls may have switched the page to
// metric, and a later pass would put the imperial text back. Once the theme part is done, `l` and `t` are free, so the
// pass reuses them for the dataset and the metric text, and `u` for the label (the budget has no bytes for more names).
function unitsPart(hasPath: boolean): string {
  return (
    'u=l["cj-units"]}catch{}try{' +
    'try{u!="metric"&u!="imperial"&&(u=Temporal.Now.timeZoneId())}catch{u=Intl.DateTimeFormat().resolvedOptions().timeZone}' +
    `/${IMPERIAL_OR_US_ZONE}/.test(u)&&` +
    '(S.units="imperial",' +
    'f=()=>{if(f)for(u of D.querySelectorAll("[data-i]")){' +
    "for(p=u;L()&&p&&!p.nextSibling;p=p.parentNode);" +
    "l=u.dataset;p&&/^(g|mm|gpl)$/.test(l.unit??'g')&&l.i&&(t=u.textContent)!=l.i&&(l.m??=t,u.textContent=l.i)}" +
    "L()?A(f):f=0})()" +
    (hasPath ? "" : ";D.onreadystatechange=()=>f&&f()")
  );
}

const TAIL = "}catch{}}";

/**
 * Marks an address that asks `/bags` for a filter or a sort. A marked address with no valid value only waits. The keys
 * maker, build, fabric, style, carry and volume lack their first letter, to keep the snippet under its 1,000 bytes.
 */
const SHARED = "/(aker|uild|abric|tyle|arry|olume|\\bsort)=/.test(D.URL)&&(S.q=1);";

/** Marks an address that asks a list for a Type, in its query or as its fragment. One that also names a section or a bag
 * is left alone: the reader is brought there, and the list around it is held still as it changes. `parse` in
 * `listing-rules.ts` decodes the name, so any of its letters may be written as a percent code here. The snippet has no
 * bytes for their order: no other four letters of t, y, p and e name anything. */
const TYPED = "/[?#&]([type]|%..){4}=[^#]+#?$/.test(D.URL)&&(S.q=1);";

function composeBoot(mode: "measurements" | "footer", controlsPath?: string): string {
  const swapsText = mode === "measurements";
  const hasPath = controlsPath !== undefined;
  const bag = swapsText && controlsPath?.includes("/bag-controls-");
  const listing = controlsPath?.includes("/listing-controls-");
  const home = controlsPath?.includes("/home-controls-");
  if (hasPath && !SCRIPT_PATH.test(controlsPath)) {
    throw new Error(`the controls path ${JSON.stringify(controlsPath)} must be a hashed /assets/*.js file`);
  }
  // `g` imports the module, once. `h` waits for the next frame and a task after it, or, on a hidden page (which runs
  // no frames), calls `g` at once. `h` runs on the load event and `LOAD_CAP` ms after each ready state change, so a
  // stalled image or font cannot hold the module back. Listing drawings share that postpaint start marker.
  const vars = [
    "D=document",
    "S=D.documentElement.dataset",
    ...(swapsText || hasPath ? ["A=requestAnimationFrame"] : []),
    ...(hasPath
      ? [
          "T=setTimeout",
          "s",
          `g=()=>s||=${listing ? "(S.drawings=1," : home ? "(S.q&&(t=D.querySelector('template'))?.after(t.content)," : ""}import("${controlsPath}")${listing || home ? ")" : ""}`,
          "h=onload=()=>D.hidden?g():A(()=>T(g))",
        ]
      : []),
    ...(swapsText ? ['L=()=>D.readyState>"k"', "u", "f", "p"] : []),
    "l",
    "t",
    ...(bag ? ["b"] : []),
  ];
  const marks = `${listing ? "onwheel=e=>S.w=1;" : ""}${hasPath && !bag && !home ? "ontouchstart=e=>S.t=1;" : ""}`;
  // A block, not a function: `let` keeps the names off `window` in fewer bytes.
  const head = `{let ${vars.join(",")};S.js=1+location.hash${bag || home ? "" : "+[history.state]"};${home ? SHARED : listing ? TYPED : ""}${marks}`;
  // With units and a path, the one ready state handler also runs the last units pass (`f`, set only when imperial).
  const wait = home ? `S.q?0:${LOAD_CAP}` : LOAD_CAP;
  const load = hasPath ? `D.onreadystatechange=()=>${swapsText ? `T(h,${wait},f&&f())` : `T(h,${wait})`};` : "";
  const units = swapsText ? unitsPart(hasPath) : 't=l["cj-units"];if(t=="metric"|t=="imperial")S.units=t';
  // Radio ids match the hash; the existing prepaint marker starts with "1" plus that hash.
  // Only version links need a parsing-frame poll, within the unchanged 1KB boot budget.
  const version = bag ? "b=()=>(t=D.getElementById(location.hash))?t.checked=1:L()&&A(b);/^1#v-/.test(S.js)&&b();" : "";
  return `${head}${load}${version}${THEME}${units}${TAIL}`;
}

/**
 * The full boot snippet (theme and units); with `controlsPath`, it also loads that module after the first paint.
 * Throws unless the path is a hashed same-origin `/assets/*.js` file (it is written into a script string, so nothing
 * else may reach it).
 */
export function bootScript(controlsPath?: string): string {
  return composeBoot("measurements", controlsPath);
}

/** Applies the footer's unit preference without the text swaps used on measured pages. */
export function footerBootScript(controlsPath: string): string {
  return composeBoot("footer", controlsPath);
}

/** The full snippet without the controls loader: theme and units only. */
export const BOOT_SCRIPT = bootScript();
