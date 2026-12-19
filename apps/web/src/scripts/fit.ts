import { adoptStyle, verifiedText } from "./verified-asset.ts";

type Asset = { url: string; integrity: string };
declare const __FIT__: Asset;
export function add<K extends keyof HTMLElementTagNameMap>(p: HTMLElement, t: K, s = "") {
  const e = document.createElement(t);
  e.textContent = s;
  p.append(e);
  return e;
}
function bars(el: HTMLElement, counts: number[][], words: string[]) {
  el.replaceChildren();
  const sum = (counts[0] as number[]).reduce((a, b) => a + b);
  const title = add(el, "h2", "Airline fit");
  add(title, "span", sum + (sum === 1 ? " airline" : " airlines"));
  counts.forEach((v, i) => {
    const row = add(el, "div"),
      w = i % 2,
      n = sum - (v[3] as number);
    add(row, "b", words[i]);
    let box = add(row, "div"),
      c = add(box, "canvas"),
      x = 0;
    c.ariaHidden = "true";
    c.width = sum || 1;
    c.height = 1;
    v.forEach((a, k) => {
      const ctx = c.getContext("2d") as CanvasRenderingContext2D;
      ctx.fillStyle = getComputedStyle(c).getPropertyValue(`--${"gwrl"[k]}`);
      ctx.fillRect(x, 0, a, 1);
      x += a;
    });
    add(
      box,
      "span",
      v
        .map(
          (a, k) =>
            (w || k === 3 ? a : n ? `${Math.round((a * 100) / n)}%` : "–") +
            " " +
            (w ? ["light", "medium", "heavy", "no data"] : ["fit", "close", "no", "no data"])[k],
        )
        .join(" · "),
    );
  });
  const d = add(el, "details");
  add(d, "summary", "Size and weight bands");
  add(d, "p", words[4]);
}

const load = async (asset: Asset) => JSON.parse(await verifiedText(asset, AbortSignal.timeout(12000)));
export function initFit() {
  const el = document.querySelector(".af") as HTMLElement;
  if (!el) return;
  const fit = document.querySelector("#fit") as HTMLDetailsElement,
    panel = document.querySelector("#panel") as HTMLElement,
    slug = el.dataset.slug as string;
  const version = () => Number(document.querySelector<HTMLInputElement>("[data-fit]:checked")?.dataset.fit || 0);
  let summary: ReturnType<typeof load> | undefined,
    busy = false,
    reset: (() => void) | undefined;
  const update = () => reset?.();
  async function start() {
    if (busy) return;
    busy = true;
    let target = el;
    try {
      summary ??= load(__FIT__);
      const { css, words, models, rules } = await summary;
      const draw = (counts: number[][]) => bars(el, counts, words);
      if (!reset) {
        adoptStyle(document, css);
        reset = () => draw(models[slug][version()]);
        update();
      }
      if (fit.open) {
        target = panel;
        const [module, data] = await Promise.all([import("./airlines.ts"), load(rules)]);
        reset = module.default(panel, data, slug, version, add, draw);
        return;
      }
    } catch {
      if (!reset) summary = undefined;
      target.textContent = "Check your fare and packed size. Reopen to retry.";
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
  document.addEventListener("change", update);
  window.addEventListener("hashchange", update);
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", update);
  new MutationObserver(update).observe(document.documentElement, { attributeFilter: ["data-units", "data-theme"] });
}
