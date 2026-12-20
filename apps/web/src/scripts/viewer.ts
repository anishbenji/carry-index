import { add } from "./verified-asset.ts";

/** The native dialog owns modal focus, system close requests and browser pinch zoom. */
export function initViewer(doc: Document, loadStyle?: (signal: AbortSignal) => Promise<void>): void {
  const allLinks = [...doc.querySelectorAll<HTMLAnchorElement>(".draw a[data-viewer], .media a[data-viewer]")];
  if (!allLinks.length || typeof HTMLDialogElement.prototype.showModal !== "function") return;
  const root = doc.documentElement;
  let pushed = false;
  let openedAt = 0;
  let links = allLinks;
  let selection = "";
  let dialog: HTMLDialogElement | undefined;
  let strip: HTMLUListElement;
  let status: HTMLSpanElement;
  let counter: HTMLSpanElement;
  let at = -1;
  let target = -1;
  let opener: HTMLAnchorElement;
  let loading: AbortController | undefined;
  const activate = (i: number) => {
    if (at === i) return;
    at = i;
    const slides = strip.children;
    const n = slides.length;
    for (let k = 0; k < n; k++) {
      const slide = slides[k] as HTMLLIElement;
      if (k !== i && slide.contains(doc.activeElement)) strip.focus({ preventScroll: true });
      slide.inert = k !== i;
      if (Math.abs(k - i) < 2) {
        const img = slide.querySelector("img");
        if (img) img.loading = "eager";
      }
    }
    const label = `${i + 1} of ${n}`;
    counter.textContent = label;
    status.textContent = `${label}: ${slides[i]?.querySelector("figcaption")?.textContent}`;
  };
  const moved = () => {
    if (!dialog?.open) return;
    const i = Math.max(0, Math.min(links.length - 1, Math.round(strip.scrollLeft / (strip.clientWidth || 1))));
    if (i === at) return;
    target = i;
    activate(i);
  };
  const show = (i: number, instant = false) => {
    if (i < 0 || i >= links.length) return;
    target = i;
    strip.children[i]?.scrollIntoView({ behavior: instant ? "instant" : "auto", block: "nearest", inline: "start" });
    if (instant) activate(i);
  };
  const visible = (link: Element) => link.checkVisibility({ visibilityProperty: true });
  const giveBack = () => {
    scrollTo(0, openedAt);
    const last = links[at] ?? opener;
    if (!visible(last)) doc.querySelector<HTMLElement>(`${last.closest(".draw") ? ".vsw" : ".morep"} input`)?.click();
    const focus = visible(last)
      ? last
      : visible(opener)
        ? opener
        : doc.querySelector<HTMLElement>(".bsw input:checked");
    focus?.focus({ preventScroll: true });
    if (focus === last && last !== opener)
      last.scrollIntoView({ behavior: "instant", block: "nearest", inline: "nearest" });
  };
  const abandon = () => {
    target = -1;
    loading?.abort();
  };
  const leaving = (e: MouseEvent) => {
    if (!e.defaultPrevented && e.target instanceof Element && e.target.closest("a[href]")) abandon();
  };
  const mod = (e: KeyboardEvent | MouseEvent) => e.altKey || e.ctrlKey || e.metaKey || e.shiftKey;
  const navigate = (e: KeyboardEvent) => {
    if (mod(e)) return;
    const k = e.key;
    if (loading && k === "Escape") abandon();
    if (loading && e.target instanceof HTMLInputElement) return;
    const i =
      k === "ArrowLeft"
        ? target - 1
        : k === "ArrowRight"
          ? target + 1
          : k === "Home"
            ? 0
            : k === "End"
              ? links.length - 1
              : -2;
    if (i === -2 || target < 0) return;
    e.preventDefault();
    if (!loading) show(i, k === "Home" || k === "End");
    else if (i >= 0 && i < links.length) target = i;
  };
  const build = () => {
    dialog = add(doc.body, "dialog", "", "viewer");
    dialog.onkeydown = navigate;
    dialog.ariaLabel = `Drawings and photos: ${doc.querySelector("h1")?.textContent ?? "Bag"}`;
    const bar = add(dialog, "div");
    const button = (text: string, name: string, run: () => void) => {
      const b = add(bar, "button", text);
      b.type = "button";
      b.ariaLabel = name;
      b.onclick = run;
    };
    button("‹", "Previous", () => show(target - 1));
    counter = add(bar, "span", "", "viewer-count");
    status = add(bar, "span", "", "sr-only");
    status.setAttribute("role", "status");
    button("›", "Next", () => show(target + 1));
    button("✕", "Close", () => dialog?.close());
    strip = add(dialog, "ul");
    strip.setAttribute("role", "list");
    strip.ariaLabel = "Drawings and photos";
    strip.tabIndex = 0;
    strip.autofocus = true;
    for (const link of links) {
      const image = link.firstElementChild?.cloneNode(true) as HTMLElement;
      const photo = image.localName === "picture";
      const figure = add(add(strip, "li"), "figure", "", photo ? "ph" : "");
      figure.append(image);
      const img = (image.localName === "picture" ? image.querySelector("img") : image) as HTMLImageElement;
      for (const el of image.querySelectorAll("source, img")) el.setAttribute("sizes", "100vw");
      const caption = add(figure, "figcaption", link.dataset.caption || img.alt);
      caption.tabIndex = 0;
      const credit = link.closest("li")?.querySelector("[data-photo-credit]");
      if (credit) caption.append(" · ", ...credit.cloneNode(true).childNodes);
      img.alt = "";
      img.loading = "lazy";
      img.removeAttribute("fetchpriority");
    }
    let settle: ReturnType<typeof setTimeout> | undefined;
    if ("onscrollend" in (strip as object)) strip.addEventListener("scrollend", moved);
    else
      strip.addEventListener("scroll", () => {
        clearTimeout(settle);
        settle = setTimeout(moved, 120);
      });
    dialog.onclose = () => {
      clearTimeout(settle);
      if (pushed) history.back();
    };
  };
  const currentVersion = () =>
    doc.defaultView?.CSS.supports("selector(:has(*))")
      ? (doc.querySelector<HTMLInputElement>(".bsw input:checked")?.value ?? "1")
      : "all";
  addEventListener("popstate", () => {
    if (!pushed) return;
    pushed = false;
    dialog?.close();
    requestAnimationFrame(giveBack);
  });
  doc.addEventListener("keydown", () => root.removeAttribute("data-tapped"), true);
  doc.addEventListener("click", async (e) => {
    if (e.button !== 0 || mod(e)) return;
    const link = e.target instanceof Element ? e.target.closest<HTMLAnchorElement>("a[data-viewer]") : null;
    if (!link || !allLinks.includes(link)) return;
    e.preventDefault();
    if (pushed || loading) return;
    root.toggleAttribute("data-tapped", e.detail > 0);
    const version = currentVersion();
    if (dialog && version !== selection) {
      dialog.remove();
      dialog = undefined;
    }
    selection = version;
    links = allLinks.filter(
      (item) =>
        item.closest(".draw,.unscaled-panel") ||
        version === "all" ||
        item.closest<HTMLElement>("li")?.dataset.bp?.split(" ").includes(version),
    );
    target = links.indexOf(link);
    if (loadStyle) {
      const request = new AbortController();
      loading = request;
      const timeout = setTimeout(() => request.abort(), 3000);
      const listen = { signal: request.signal };
      doc.addEventListener("keydown", navigate, listen);
      doc.addEventListener("click", leaving, listen);
      addEventListener("popstate", abandon, listen);
      addEventListener("pagehide", abandon, listen);
      try {
        await loadStyle(request.signal);
        loadStyle = undefined;
      } catch {
      } finally {
        clearTimeout(timeout);
        request.abort();
        loading = undefined;
      }
      if (target < 0 || !visible(link) || version !== currentVersion()) return;
      if (loadStyle) {
        location.assign(link.href);
        return;
      }
    }
    if (!dialog) build();
    opener = link;
    opener.focus({ preventScroll: true });
    dialog?.showModal();
    history.pushState(history.state, "");
    pushed = true;
    openedAt = scrollY;
    at = -1;
    show(target, true);
  });
}
