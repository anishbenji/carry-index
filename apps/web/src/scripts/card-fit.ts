import { add, fitRows, summaryAsset } from "./fit.ts";
import { adoptStyle, verifiedText } from "./verified-asset.ts";

// CSS colours follow the theme even on cards detached by pagination.
function segments(box: HTMLElement, values: number[]) {
  const bar = add(box, "div");
  values.forEach((value, i) => {
    const part = add(bar, "i").style;
    part.flexGrow = String(value);
    part.backgroundColor = `var(--${"gwrl"[i]})`;
  });
}

export function cardFit(doc: Document) {
  const asset = summaryAsset(doc);
  if (!asset) return;
  const updates: (() => void)[] = [];
  addEventListener("pageshow", () => {
    for (const update of updates) update();
  });
  let cache: RequestCache = "default";
  const load = async () => {
    const data = JSON.parse(await verifiedText(asset, AbortSignal.timeout(12000), cache));
    adoptStyle(doc, data.css);
    return data;
  };
  let ready: ReturnType<typeof load> | undefined;
  async function mount(el: HTMLElement) {
    const card = el.closest<HTMLElement>("[data-model]") as HTMLElement;
    try {
      ready ??= load();
      const { words } = await ready;
      const versions = JSON.parse(el.dataset.own as string);
      const update = () => {
        const index =
          card.querySelector<HTMLInputElement>("[data-fit]:checked")?.dataset.fit ?? (el.dataset.fit as string);
        const counts = versions[index];
        el.hidden = !counts;
        if (counts) fitRows(el, counts, words, "h4", segments);
      };
      card.onchange = update;
      updates.push(update);
      update();
    } catch {
      // Retry on the next card. WebKit may cache a response that failed integrity.
      ready = undefined;
      cache = "reload";
      el.textContent = "The airline list didn’t load.";
    }
  }
  const observer = new IntersectionObserver(
    (entries) => {
      for (const { target, isIntersecting } of entries) {
        if (!isIntersecting) continue;
        observer.unobserve(target);
        void mount(target as HTMLElement);
      }
    },
    { rootMargin: "400px" },
  );
  return (card: HTMLElement) => {
    const el = card.querySelector(".af");
    if (el && !card.onchange) observer.observe(el);
  };
}
