import { bars, summaryAsset } from "./fit.ts";
import { adoptStyle, verifiedText } from "./verified-asset.ts";

export function cardFit(doc: Document) {
  const ready = verifiedText(summaryAsset(), AbortSignal.timeout(12000)).then((text) => {
    const data = JSON.parse(text);
    adoptStyle(doc, data.css);
    return data;
  });
  const paints = new Map<HTMLElement, () => void>();
  const repaint = () => {
    for (const draw of paints.values()) draw();
  };
  new MutationObserver(repaint).observe(doc.documentElement, { attributeFilter: ["data-theme"] });
  matchMedia("(prefers-color-scheme: dark)").onchange = repaint;
  return (card: HTMLElement) => {
    const el = card.querySelector<HTMLElement>(".af");
    if (!el) return;
    ready
      .then(({ words, models }) => {
        const update = () => {
          const index = card.querySelector<HTMLInputElement>("[data-fit]:checked")?.dataset.fit ?? 0;
          const paint = bars(el, models[card.dataset.model as string][index], words);
          paints.set(el, paint);
          paint();
        };
        card.addEventListener("change", update);
        addEventListener("pageshow", update);
        update();
      })
      .catch(() => {
        el.textContent = "The airline list didn’t load.";
      });
  };
}
