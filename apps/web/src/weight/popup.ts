import type { ChartDetails, WeightChart } from "@cj/schema";
import type { BagRecord, ScreenBag } from "./place.ts";
import css from "./popup.css?inline";

export interface Card {
  box: HTMLElement;
  /** Shows a bag, kept until it is closed or only while the mouse is on it. Below 0 closes. */
  show: (bag: number, kept: boolean) => void;
  /** Shows the bag under the mouse, after a wait. */
  over: (bag: number) => void;
}

const NNBSP = "\u202f";
const GAP = 14;
const TYPES = ["Structured", "Ultralight", "Packable"];
const POUND = 453.59237;

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, set: object = {}, ...kids: (Node | string)[]) => {
  const node = Object.assign(document.createElement(tag), set);
  node.append(...kids);
  return node;
};
const tenth = (n: number) => (Math.round(n * 10) / 10).toFixed(1);

/**
 * The popup, for the chart's script, which loads this file when the chart is first used. `scale` has the fabrics'
 * colours in each theme, `picks` the bags being compared. `now` gives the bags as drawn, and where the reader last
 * pointed, or nothing after the picker. `highlight` shows a bag for as long as the mouse is on it, and below 0 goes back
 * to the chosen one. Plain arguments, as their names would take the calling script past its limit.
 */
export function popup(
  bags: readonly BagRecord[],
  scale: Pick<WeightChart["scale"], "light" | "night">,
  details: ChartDetails,
  picks: ReadonlySet<number>,
  now: () => [drawn: ScreenBag[], spot: MouseEvent | undefined],
  select: (bag: number) => void,
  highlight: (bag: number) => void,
): Card {
  const marks = (id: number) => now()[0].find((s) => s.bag.idx === id),
    spot = () => now()[1];
  const part = <T extends Element>(css: string) => document.querySelector<T>(`#vplot ${css}`) as T;
  const root = part<HTMLElement>(""),
    svg = part<SVGSVGElement>("svg.chart"),
    pick = part<HTMLSelectElement>("select"),
    compare = part<HTMLButtonElement>(".plot-zoom > button:last-of-type"),
    line = part<HTMLOutputElement>("output"),
    settings = document.documentElement.dataset,
    systemDark = matchMedia("(prefers-color-scheme: dark)"),
    ink = (fabric: number) =>
      (settings.theme === "dark" || (settings.theme !== "light" && systemDark.matches) ? scale.night : scale.light)[
        fabric
      ] ?? "",
    imperial = () => settings.units === "imperial";
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(css);
  document.adoptedStyleSheets.push(sheet);
  const phone = matchMedia("(max-width: 760px)"),
    still = matchMedia("(prefers-reduced-motion: reduce)");
  const box = el("div", { className: "pop", role: "group", hidden: true });
  pick.after(box);
  root.classList.add("ready");
  let shown = -1,
    // The bag the mouse is on its way to, and the wait before it shows.
    aim = -1,
    wait = 0,
    // How far the mouse last was from the popup.
    gap = 0,
    drawn = "",
    seen: MouseEvent | undefined,
    // The mark the reader is on, by its place among the bag's marks, and the weight it stands for.
    mark = -1,
    version: number | undefined;

  // Comparing a bag the mouse is only passing over keeps it first.
  const add = () => {
    select(shown);
    compare.click();
  };
  const controls = () => [...box.querySelectorAll<HTMLElement>("a,button")];

  const fill = (bag: BagRecord, version: number | undefined) => {
    const [maker, front, versions] = details.bags[bag.idx] ?? [0, null, []];
    const { builds, level, sizes, volume, slug, fullName } = bag,
      brand = details.makers[maker] ?? "";
    const about = volume && level === undefined;
    const litres = about ? [] : [...new Set([...builds.map((b) => b.litres), ...sizes])].sort((a, b) => a - b);
    let from = 0;
    const rows = versions.map(([name, fabric, price, points]) => {
      const own = builds.slice(from, from + points),
        [b] = own,
        shell = details.fabrics[fabric] ?? "";
      from += points;
      const label = el("th", { scope: "row" }, el("i"), name || shell);
      const more = shell.split(" · ").filter((f) => f !== name);
      if (name && more.length) label.append(el("small", {}, more.join(" · ")));
      const inks = own.map((p) => ink(p.fabricIdx));
      (label.firstChild as HTMLElement).style.background =
        `linear-gradient(90deg,${inks.map((c, i) => `${c} ${(100 * i) / inks.length}% ${(100 * (i + 1)) / inks.length}%`)})`;
      const row = el("tr", {}, label);
      if (!b) return row;
      if (versions.length > 1 && b.grams === version) row.className = "at";
      const grams = `${String(b.grams).replace(/\B(?=(\d{3})+$)/g, NNBSP)}${NNBSP}g`;
      row.append(
        el("td", {}, imperial() ? b.imperial : grams),
        ...(about ? [el("td")] : []),
        ...litres.map((l) => {
          const each = Math.round((b.grams / l) * 10) / 10;
          const text = imperial() ? `${tenth(POUND / each)}${NNBSP}L/lb` : `${tenth(each)}${NNBSP}g/L`;
          return el("td", {}, l === b.litres || sizes.includes(l) ? text : "");
        }),
        el("td", {}, price),
      );
      return row;
    });
    const heads = about ? [volume] : litres.map((l) => `${l}${NNBSP}L`);
    const table = el(
      "div",
      { className: "rows", role: "group", ariaLabel: "Versions" },
      el(
        "table",
        {},
        el(
          "tr",
          {},
          el("td", { className: "count" }),
          el("td"),
          ...heads.map((h) => el("th", { scope: "col" }, h)),
          el("td"),
        ),
        ...rows,
      ),
    );
    // The controls are made again here, and the keyboard stays on the one it was on.
    const on = controls().indexOf(document.activeElement as HTMLElement);
    box.ariaLabel = fullName;
    box.replaceChildren(
      el(
        "div",
        { className: "top" },
        ...(front ? [el("img", { src: front, alt: "" })] : []),
        el(
          "div",
          {},
          el("span", {}, `${brand} · ${TYPES[bag.classIdx]}`),
          el("strong", {}, fullName.slice(brand.length + 1)),
        ),
        el("button", { type: "button", ariaLabel: "Close", className: "x", onclick: () => select(-1) }, "×"),
      ),
      table,
      el(
        "div",
        { className: "do" },
        el("a", { href: `/bags/${slug}` }, "See the bag"),
        el("button", { type: "button", onclick: add }, picks.has(bag.idx) ? "Remove" : "Add to compare"),
      ),
    );
    controls()[on]?.focus({ preventScroll: true });
  };

  /** The range of every shown bag that has more than one weight and more than one volume. */
  const shade = () => {
    for (const old of svg.querySelectorAll(".range")) old.remove();
    const { width: w, height: h } = svg.viewBox.baseVal;
    for (const g of svg.querySelectorAll<SVGGElement>(".hot")) {
      const bag = bags[Number(g.dataset.point)],
        dots = bag && marks(bag.idx)?.dots;
      if (!dots || bag.level === undefined || bag.minG === bag.maxG) continue;
      const [x, right] = [Math.min, Math.max].map((end) =>
          Math.max(40, Math.min(end(...dots.map((d) => d.x)), w - 14)),
        ),
        [y, foot] = [Math.min, Math.max].map((end) => Math.max(25, Math.min(end(...dots.map((d) => d.y)), h - 35)));
      const range = document.createElementNS("http://www.w3.org/2000/svg", "rect");
      const size = { x, y, width: (right ?? 0) - (x ?? 0), height: (foot ?? 0) - (y ?? 0) };
      for (const [k, v] of Object.entries({ class: "range", ...size })) range.setAttribute(k, String(v));
      g.prepend(range);
    }
  };

  const rects = (g: Element) => [...g.querySelectorAll(".build-dot,.range-bar")].map((m) => m.getBoundingClientRect());

  /** The place on each of a bag's bars in view nearest the pointer, or its middle after the picker. */
  const onBars = (g: Element, spotted?: MouseEvent) => {
    const frame = svg.getBoundingClientRect();
    return [...g.querySelectorAll(".range-bar")].map((bar) => {
      const r = bar.getBoundingClientRect();
      const within = (from: number, to: number, at = (from + to) / 2) => Math.max(from, Math.min(at, to));
      return new DOMRect(
        within(Math.max(r.left, frame.left), Math.min(r.right, frame.right), spotted?.clientX),
        within(Math.max(r.top, frame.top), Math.min(r.bottom, frame.bottom), spotted?.clientY),
      );
    });
  };

  let away = false;
  /** Beside the bag's marks, on the side that covers the fewest marks of the compared bags. */
  const place = (g: Element, at: DOMRect) => {
    const own = rects(g),
      frame = svg.getBoundingClientRect(),
      base = root.getBoundingClientRect();
    let top = Math.max(0, (root.querySelector(".plot-zoom")?.getBoundingClientRect().bottom ?? 0) + 4),
      foot = innerHeight - 8;
    away = at.y < top || at.bottom > innerHeight;
    box.style.maxHeight = "";
    // A bag picked from the list low in the window has its card above the list, until the page scrolls to the bag.
    const over = Math.min((pick.parentElement?.getBoundingClientRect().top ?? 0) - 8, foot);
    if (away && foot - top < box.offsetHeight && over > foot - top) [top, foot] = [8, over];
    // With large text or a low window, the versions scroll in what is left.
    box.style.maxHeight = `${foot - top}px`;
    // The count of versions can make the card taller.
    settle();
    const { offsetWidth: w, offsetHeight: h } = box;
    const y = Math.max(top, Math.min(at.y + at.height / 2 - 44, foot - h));
    const others = [...svg.querySelectorAll(".hot")].filter((o) => o !== g).flatMap(rects);
    const covers = (x: number) =>
      others.filter((m) => m.right > x && m.left < x + w && m.bottom > y && m.top < y + h).length;
    const [x] = [Math.max(...own.map((m) => m.right)) + GAP, Math.min(...own.map((m) => m.left)) - GAP - w]
      .filter((x) => x >= frame.x && x + w <= frame.right)
      .sort((a, b) => covers(a) - covers(b));
    // A range too wide for either side has it below, or above at the foot of the window.
    const below = Math.max(...own.map((m) => m.bottom)) + GAP,
      above = Math.min(...own.map((m) => m.top)) - GAP - h;
    const left = x ?? Math.max(frame.x, Math.min(at.x - w / 2, frame.right - w));
    box.style.left = `${left - base.x}px`;
    const wanted = x !== undefined ? y : below + h < innerHeight || above < top ? below : above;
    box.style.top = `${Math.max(top, Math.min(wanted, foot - h)) - base.y}px`;
  };

  /** Lets the keyboard into a table that has to scroll, and keeps the page's foot clear of the panel. */
  const settle = () => {
    const table = box.querySelector(".rows"),
      count = box.querySelector(".count");
    // A phone shows no scrollbar, and the last row in view can end neatly at the edge.
    if (table && count) {
      // Measured without the count: it can widen its column until the versions fit, and would then come and go for ever.
      count.textContent = "";
      const n = table.querySelectorAll("[scope=row]").length;
      if (n > 1 && table.scrollHeight > table.clientHeight) count.textContent = `${n} versions`;
    }
    if (table && (table.scrollHeight > table.clientHeight || table.scrollWidth > table.clientWidth))
      table.setAttribute("tabindex", "0");
    else table?.removeAttribute("tabindex");
    document.documentElement.style.setProperty("--pop", `${box.offsetHeight}px`);
  };
  // Also when text or the window changes size, and when the panel comes back with a chart that was off the screen.
  new ResizeObserver(settle).observe(box);

  /** Notes which of the bag's marks the reader is on, or its bar where a zoom leaves no mark, and the weight there. */
  const aimAt = (bag: BagRecord, g: Element | null) => {
    const on = marks(bag.idx),
      dots = [...(g?.querySelectorAll(".build-dot") ?? [])].map((d) => d.getBoundingClientRect()),
      spotted = spot();
    if (g && !dots.length) dots.push(...onBars(g, spotted));
    if (seen !== spotted || shown !== bag.idx) {
      const far = (r: DOMRect) =>
        spotted ? Math.hypot(r.x + r.width / 2 - spotted.clientX, r.y + r.height / 2 - spotted.clientY) : 0;
      // The largest mark is drawn last, and stands for the bag when the picker chose it.
      mark = dots.reduceRight((best, dot, i) => (far(dot) < far(dots[best] ?? dot) ? i : best), dots.length - 1);
      version = bag.builds[0]?.grams;
      const dot = dots[mark];
      if (dot && on && on.yBot > on.yTop) {
        const y = dot.y + dot.height / 2 - svg.getBoundingClientRect().y,
          grams = bag.minG + ((on.yBot - y) / (on.yBot - on.yTop)) * (bag.maxG - bag.minG);
        version = bag.builds.map((b) => b.grams).sort((a, b) => Math.abs(a - grams) - Math.abs(b - grams))[0];
      }
    }
    seen = spotted;
    return dots[mark] ?? dots.at(-1);
  };
  const write = (bag: BagRecord) => {
    const key = [bag.idx, version, imperial(), ink(0), picks.has(bag.idx)].join();
    if (key !== drawn) {
      fill(bag, version);
      settle();
    }
    drawn = key;
  };

  const over = (id: number) => {
    const r = box.getBoundingClientRect(),
      at = spot(),
      before = gap;
    gap = at
      ? Math.hypot(
          Math.max(r.x - at.clientX, 0, at.clientX - r.right),
          Math.max(r.y - at.clientY, 0, at.clientY - r.bottom),
        )
      : 0;
    if (id === aim) {
      // Another version of the same bag: its row, with the popup where the reader has it.
      const bag = bags[shown];
      if (bag && id === shown) {
        aimAt(bag, svg.querySelector(`[data-point="${id}"]`));
        write(bag);
      }
      return;
    }
    aim = id;
    clearTimeout(wait);
    wait = window.setTimeout(highlight, shown < 0 ? 0 : id < 0 || gap < before ? 300 : 120, id);
  };

  // Safari drops the click of a tap when a mark moves under it, which a wait that ends mid-tap would do.
  svg.addEventListener("pointerdown", () => {
    clearTimeout(wait);
    aim = shown;
  });

  // This code can come long after the pick, and then never moves the page under a finger or a button held down, or once
  // the reader has scrolled by any means. That changes both numbers. A page that grows above the chart changes only one.
  const [top = 0, y] = (settings.t ?? "").split(",").map(Number);
  let busy =
    y === undefined ||
    (Math.abs(scrollY - y) > 1 && Math.abs(svg.getBoundingClientRect().top - top) > 1) ||
    !!root.querySelector("button:active");
  const show = (id: number, kept: boolean) => {
    const free = !busy;
    busy = false;
    clearTimeout(wait);
    aim = kept ? -1 : id;
    shade();
    const bag = bags[id],
      g = svg.querySelector(`[data-point="${id}"]`),
      fresh = shown !== id || seen !== spot();
    if (!bag || (!g && !phone.matches)) {
      // Focus never falls to the page when the popup it was in goes.
      if (box.contains(document.activeElement)) pick.focus({ preventScroll: true });
      box.hidden = true;
      drawn = "";
      shown = -1;
      return;
    }
    const at = aimAt(bag, g);
    shown = id;
    box.querySelector("p")?.remove();
    box.hidden = false;
    box.classList.toggle("kept", kept);
    write(bag);
    if (!phone.matches) {
      if (g && at) place(g, at);
      return;
    }
    // A phone turned upright leaves the card's place behind.
    box.removeAttribute("style");
    const hidden = at && kept && fresh && free ? at.bottom + 24 + box.offsetHeight - innerHeight : 0;
    if (hidden > 0) scrollBy({ top: hidden, behavior: still.matches ? "auto" : "smooth" });
  };

  const held = () => box.classList.contains("kept");
  compare.addEventListener("click", () => {
    const told = line.textContent;
    // Anything but the bag's own facts is an answer to the click.
    if (shown >= 0 && !told.startsWith(bags[shown]?.fullName ?? "")) box.lastElementChild?.before(el("p", {}, told));
  });
  box.onpointerenter = () => {
    if (!held()) over(shown);
  };
  box.onpointerleave = (e) => {
    if (e.pointerType === "mouse" && !held()) over(-1);
  };
  addEventListener("click", ({ target }) => {
    // A control elsewhere on the page does its own work: the units button changes the popup's figures, for one.
    // What the click has already redrawn, such as the open bag's shading, is off the page by now and has no parents.
    const el = target as Element;
    if (shown >= 0 && el.isConnected && !el.closest?.("#vplot svg,.pop,a,button,input,select,label,summary"))
      select(-1);
  });
  // A bag picked from the list can be below the window: its card waits in the window until the page scrolls to the bag.
  addEventListener("scroll", () => {
    if (away && shown >= 0) show(shown, held());
  });

  // A finger moving down from the panel's head closes it. Two still pinch the page.
  let from: number | undefined;
  box.onpointerdown = (e) => {
    const head = (e.target as Element).closest(".top,.x");
    if (!phone.matches || !e.isPrimary || head?.className !== "top") return;
    from = e.clientY;
    box.setPointerCapture(e.pointerId);
  };
  box.onpointermove = (e) => {
    if (from !== undefined && e.isPrimary) box.style.translate = `0 ${Math.max(0, e.clientY - from)}px`;
  };
  // `touch-action` only hides the glide that Chrome starts from a quick swipe: on Android it still runs, and the next tap
  // is spent on stopping it.
  box.ontouchmove = (e) => {
    if (from !== undefined && !e.touches[1]) e.preventDefault();
  };
  box.onpointerup = box.onpointercancel = (e) => {
    if (from === undefined || !e.isPrimary) return;
    const far = e.type === "pointerup" && e.clientY - from > 56;
    from = undefined;
    box.style.translate = "";
    if (far) select(-1);
  };

  return { box, show, over };
}
