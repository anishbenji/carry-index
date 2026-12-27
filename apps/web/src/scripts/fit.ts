import type { Bag, Pair, Piece, Row } from "./airlines.ts";
import type { VerifiedAsset } from "./verified-asset.ts";
import { add, adoptStyle, verifiedText } from "./verified-asset.ts";

export type Rules = { rows: Row[]; bag: (Bag | null)[]; help: string };
type PackedPiece = [Piece[0], string, Piece[2], number, Pair | 0];
/** The rules download as `pack` (build/fit.ts) writes it: each piece without its size pair, which follows from its limits. */
export type Packed = Omit<Rules, "rows" | "bag"> & {
  rows: [string, string, string | null, string[], PackedPiece, PackedPiece][];
};
/** A bag's versions as `packBag` writes them: a repeat is the index of the earlier identical version. */
export type PackedBag = (Bag | number | null)[];
const join = (...words: string[]) => words.filter(Boolean).join(" · ");
/** A piece's printed size in centimetres and inches, from its limits. */
export function sizes(rule: Piece[0], strict: number): Pair | 0 {
  if (!Array.isArray(rule)) return 0;
  const total = rule.find((t) => t[0] === 3);
  return [2, 3].map((col) => {
    const unit = col === 2 ? " cm" : " in";
    const sides = rule.filter((t) => t[0] !== 3).map((t) => t[col]);
    return join(
      sides.length ? sides.join(" × ") + unit : "",
      total ? `${(strict ? "< " : "≤ ") + total[col] + unit} total` : "",
    );
  }) as Pair;
}
export function unpack({ rows, ...rest }: Packed, versions: PackedBag): Rules {
  const piece = ([rule, words, w, strict, weights]: PackedPiece): Piece => [
    rule,
    words,
    w,
    strict,
    sizes(rule, strict),
    weights,
  ];
  return {
    ...rest,
    // Only a repeat is an index into the list, so any other version falls through to itself.
    bag: versions.map((v) => (versions[v as number] ?? v) as Bag | null),
    rows: rows.map(([n, url, date, regions, a, b]) => [n, url, date, regions, piece(a), piece(b)]),
  };
}

export { add };

/** Enough that a reader's share of the bags stays small at 600 of them, and few enough that naming the files adds little
 * to the summary, which readers who never open the airline list download too. */
export const SIZES_FILES = 4;
/** Which of those files holds a bag. The build and the page both ask here, so they cannot disagree. */
export const sizesFile = (slug: string) => slug.length % SIZES_FILES;

/** The page names the summary, so that a new bag, which changes the file, leaves the scripts readers hold as they are. */
export function summaryAsset(doc: Document): VerifiedAsset | undefined {
  const { summary: url, sri: integrity } = doc.querySelector("main")?.dataset ?? {};
  return url && integrity ? { url, integrity } : undefined;
}

export function fitRows<T>(
  el: HTMLElement,
  counts: number[][],
  words: string[],
  heading: "h2" | "h4",
  bar: (box: HTMLElement, values: number[], sum: number) => T,
) {
  el.replaceChildren();
  const sum = (counts[0] as number[]).reduce((a, b) => a + b);
  add(add(el, heading, words[5]), "span", `${sum} airline${sum === 1 ? "" : "s"}`);
  return counts.map((v, i) => {
    const row = add(el, "div");
    const w = i % 2;
    const n = sum - (v[3] as number);
    add(row, "b", words[i]);
    const box = add(row, "div");
    const result = bar(box, v, sum);
    add(
      box,
      "span",
      v
        .map((a, k) => `${w || k === 3 ? a : n ? `${Math.round((a * 100) / n)}%` : "–"} ${words[7 + w * 4 + k]}`)
        .join(" · "),
    );
    return result;
  });
}

function bars(el: HTMLElement, counts: number[][], words: string[]) {
  const ctxs = fitRows(el, counts, words, "h2", (box, _, sum) => {
    const c = add(box, "canvas");
    c.ariaHidden = "true";
    c.width = sum || 1;
    c.height = 1;
    return c.getContext("2d") as CanvasRenderingContext2D;
  });
  return () => {
    const st = getComputedStyle(el);
    const cols = [..."gwrl"].map((k) => st.getPropertyValue(`--${k}`));
    counts.forEach((v, i) => {
      const ctx = ctxs[i] as CanvasRenderingContext2D;
      let x = 0;
      v.forEach((a, k) => {
        ctx.fillStyle = cols[k] as string;
        ctx.fillRect(x, 0, a, 1);
        x += a;
      });
    });
  };
}

export function checkedDate(date: string) {
  return `Checked ${new Date(date).toUTCString().slice(5, 16).replace(/^0/, "")}`;
}

/**
 * The rows whose airline name holds the text, or "" for a blank text: the name typed first, then names that start with
 * the text, names with a word that does, and the rest, each group in the order given. Case and accents don't count.
 */
export function matching(rows: Row[], text: string): Row[] | "" {
  const fold = (s: string) => s.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replaceAll("ø", "o");
  const needle = fold(text.trim());
  // Bars mark where a name starts and ends. The set keeps each row at the first, and so best, form it holds.
  const names = rows.map(([name]) => `|${fold(name)}|`);
  const forms = [`|${needle}|`, `|${needle}`, ` ${needle}`, needle];
  return needle && [...new Set(forms.flatMap((form) => rows.filter((_, i) => names[i]?.includes(form))))];
}

/**
 * Lets a screen reader hear the airline just chosen, if any, the airline count, then the airlines on offer, once the
 * reader pauses: call what it returns at each change. The count itself changes at every key, so it stays silent and a
 * hidden copy speaks.
 */
export function speaker(panel: HTMLElement, count: HTMLElement, offers: HTMLElement) {
  const spoken = add(panel, "div", "", "sr-only");
  let timer: number | undefined;
  count.ariaLive = "off";
  spoken.ariaLive = "polite";
  return (chosen: string) => {
    clearTimeout(timer);
    timer = window.setTimeout(() => {
      const names = [...offers.children].map((e) => e.textContent);
      spoken.textContent = [chosen, count.textContent, ...names].filter(Boolean).join(", ");
    }, 700);
  };
}

export function initFit(): () => void {
  const box = document.querySelector<HTMLElement>(".af");
  if (!box) return () => {};
  const el = box;
  const fit = document.querySelector("#fit") as HTMLDetailsElement;
  const panel = document.querySelector("#panel") as HTMLElement;
  const slug = el.dataset.slug as string;
  const version = () => +(document.querySelector<HTMLInputElement>("[data-fit]:checked")?.dataset.fit ?? 0);
  // WebKit can retain a response even when its integrity check failed.
  let cache: RequestCache = "default";
  const load = async (asset: VerifiedAsset) => JSON.parse(await verifiedText(asset, AbortSignal.timeout(12000), cache));
  let summary: ReturnType<typeof load> | undefined;
  let busy = false;
  let reset: (() => void) | undefined;
  let selection = "";
  let repaint: (() => void) | undefined;
  // Restoring preferences and changing theme must leave the paginated rows and focused link intact.
  const update = () => {
    if (!reset) return;
    const next = `${version()}:${document.documentElement.dataset.units}`;
    if (next === selection) repaint?.();
    else {
      selection = next;
      reset();
    }
  };
  async function start() {
    if (busy) return;
    busy = true;
    try {
      summary ??= load(summaryAsset(document) as VerifiedAsset);
      const { css, words, models, rules, sizes } = await summary;
      const draw = (counts: number[][]) => {
        repaint = bars(el, counts, words);
        repaint();
      };
      if (!reset) {
        adoptStyle(document, css);
        add(el.nextElementSibling as HTMLElement, "p", words[4]);
        reset = () => draw(models[slug][version()]);
        update();
      }
      if (fit.open) {
        const [module, data, bags] = await Promise.all([
          import("./airlines.ts"),
          load(rules),
          load(sizes[sizesFile(slug)]),
        ]);
        adoptStyle(document, data.css);
        reset = module.default(panel, unpack(data, bags[slug]), version, add, draw, checkedDate, speaker, matching);
        return;
      }
    } catch {
      cache = "reload";
      if (!reset) {
        summary = undefined;
        el.textContent = el.dataset.err ?? "";
      }
      if (fit.open) panel.textContent = el.dataset.err ?? "";
    }
    busy = false;
  }
  fit.ontoggle = () => {
    if (fit.open) void start();
  };
  if (fit.open) void start();
  new IntersectionObserver(
    ([entry], observer) => {
      if (entry?.isIntersecting) {
        observer.disconnect();
        void start();
      }
    },
    { rootMargin: "400px" },
  ).observe(el);
  return update;
}
