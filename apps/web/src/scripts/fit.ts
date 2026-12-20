import type { VerifiedAsset } from "./verified-asset.ts";
import { add, adoptStyle, digestAsset, verifiedText } from "./verified-asset.ts";

export { add };

declare const __FIT_DIGEST__: string;

export function bars(el: HTMLElement, counts: number[][], words: string[]) {
  el.replaceChildren();
  const sum = (counts[0] as number[]).reduce((a, b) => a + b);
  add(add(el, "h2", words[5]), "span", `${sum} airline${sum === 1 ? "" : "s"}`);
  const paints = counts.map((v, i) => {
    const row = add(el, "div"),
      w = i % 2,
      n = sum - (v[3] as number);
    add(row, "b", words[i]);
    const box = add(row, "div"),
      c = add(box, "canvas"),
      ctx = c.getContext("2d") as CanvasRenderingContext2D;
    c.ariaHidden = "true";
    c.width = sum || 1;
    c.height = 1;
    add(
      box,
      "span",
      v
        .map((a, k) => `${w || k === 3 ? a : n ? `${Math.round((a * 100) / n)}%` : "–"} ${words[7 + w * 4 + k]}`)
        .join(" · "),
    );
    return (st: CSSStyleDeclaration) => {
      let x = 0;
      v.forEach((a, k) => {
        ctx.fillStyle = st.getPropertyValue(`--${"gwrl"[k]}`);
        ctx.fillRect(x, 0, a, 1);
        x += a;
      });
    };
  });
  return () => {
    const st = getComputedStyle(el);
    for (const paint of paints) paint(st);
  };
}

export const summaryAsset = () => digestAsset("summary", "json", __FIT_DIGEST__, true);

export function checkedDate(date: string) {
  return `Checked ${new Date(date).toUTCString().slice(5, 16).replace(/^0/, "")}`;
}

export function initFit(): () => void {
  const box = document.querySelector<HTMLElement>(".af");
  if (!box) return () => {};
  const el = box;
  const fit = document.querySelector("#fit") as HTMLDetailsElement,
    panel = document.querySelector("#panel") as HTMLElement,
    slug = el.dataset.slug as string;
  const version = () => +(document.querySelector<HTMLInputElement>("[data-fit]:checked")?.dataset.fit ?? 0);
  // WebKit can retain a response even when its integrity check failed.
  let cache: RequestCache = "default";
  const load = async (asset: VerifiedAsset) => JSON.parse(await verifiedText(asset, AbortSignal.timeout(12000), cache));
  let summary: ReturnType<typeof load> | undefined,
    busy = false,
    reset: (() => void) | undefined;
  let selection = "",
    repaint: (() => void) | undefined;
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
      summary ??= load(summaryAsset());
      const { css, words, models, rules } = await summary;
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
        const [module, data] = await Promise.all([import("./airlines.ts"), load(rules)]);
        adoptStyle(document, data.css);
        reset = module.default(panel, data, slug, version, add, draw, checkedDate);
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
