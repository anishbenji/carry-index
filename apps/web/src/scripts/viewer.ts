import { add } from "./verified-asset.ts";

/** The native dialog owns modal focus, system close requests and browser pinch zoom. */
export function initViewer(doc: Document, loadStyle?: (signal: AbortSignal) => Promise<void>): void {
  const allLinks = [...doc.querySelectorAll<HTMLAnchorElement>(".draw a[data-viewer], .media a[data-viewer]")];
  if (!allLinks.length || typeof HTMLDialogElement.prototype.showModal !== "function") return;
  /** The open viewer has a history entry, so Back closes it. It stays true until a close has left that entry. */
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
  const moved = () => {
    // Closing sends the strip to its start, which is not the last photo viewed.
    if (!dialog?.open) return;
    const i = Math.max(0, Math.min(links.length - 1, Math.round(strip.scrollLeft / (strip.clientWidth || 1))));
    // The opening jump ends its scroll too, possibly after an arrow press that must not be lost.
    if (i === at) return;
    target = i;
    activate(i);
  };
  const activate = (i: number) => {
    if (at === i) return;
    const slides = [...strip.children] as HTMLLIElement[];
    if (slides.some((slide, n) => n !== i && slide.contains(doc.activeElement))) strip.focus({ preventScroll: true });
    at = i;
    slides.forEach((slide, n) => {
      slide.inert = n !== i;
    });
    counter.textContent = `${i + 1} of ${slides.length}`;
    status.textContent = `${i + 1} of ${slides.length}: ${slides[i]?.querySelector("figcaption")?.textContent}`;
    for (const n of [i - 1, i, i + 1]) slides[n]?.querySelector("img")?.setAttribute("loading", "eager");
  };
  const bring = (el: Element | undefined, behavior: ScrollBehavior = "instant") =>
    el?.scrollIntoView({ behavior, block: "nearest", inline: "start" });
  const show = (i: number, instant = false) => {
    if (i < 0 || i >= links.length) return;
    target = i;
    bring(strip.children[i], instant ? "instant" : "auto");
    if (instant) activate(i);
  };
  const visible = (link: Element) => link.checkVisibility({ visibilityProperty: true });
  const giveBack = () => {
    window.scrollTo(0, openedAt);
    const last = links[at] ?? opener;
    // "All photos" may hide the photo.
    if (!visible(last)) doc.querySelector<HTMLElement>(".morep input")?.click();
    const focus = [last, opener].find(visible) ?? doc.querySelector<HTMLInputElement>(".bsw input:checked");
    focus?.focus({ preventScroll: true });
    if (focus === last && last !== opener) bring(last);
  };
  window.addEventListener("popstate", () => {
    if (!pushed) return;
    pushed = false;
    dialog?.close();
    // After this event the browser may scroll the page, even to the version named in the address.
    requestAnimationFrame(giveBack);
  });
  const root = doc.documentElement;
  doc.addEventListener("keydown", () => root.removeAttribute("data-tapped"), true);
  const build = () => {
    dialog = add(doc.body, "dialog", "", "viewer");
    dialog.onkeydown = navigate;
    const label = doc.querySelector(".media")?.ariaLabel ?? "Drawings";
    dialog.setAttribute("aria-label", `${label}: ${doc.querySelector("h1")?.textContent ?? "Bag"}`);
    const bar = add(dialog, "div");
    const button = (text: string, name: string, run: () => void) => {
      const b = add(bar, "button", text);
      b.type = "button";
      b.setAttribute("aria-label", name);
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
    strip.setAttribute("aria-label", label);
    strip.tabIndex = 0;
    strip.autofocus = true;
    for (const link of links) {
      const image = link.firstElementChild?.cloneNode(true) as HTMLElement;
      const photo = image.localName === "picture";
      const figure = add(add(strip, "li"), "figure", "", photo ? "ph" : "");
      figure.appendChild(image);
      const img = (photo ? image.querySelector("img") : image) as HTMLImageElement;
      image.querySelectorAll("source, img").forEach((el) => {
        el.setAttribute("sizes", "100vw");
      });
      const caption = add(figure, "figcaption", link.dataset.caption || img.alt);
      caption.tabIndex = 0;
      const credit = link.closest("li")?.querySelector("[data-photo-credit]");
      if (credit) {
        caption.append(" · ");
        caption.append(...credit.cloneNode(true).childNodes);
      }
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
  let loading: AbortController | undefined;
  let request: AbortController;
  let style: Promise<void> | undefined;
  const ask = () => {
    request = new AbortController();
    style = loadStyle?.(request.signal);
    style?.catch(() => {
      style = undefined;
    });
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
    if (loading && e.key === "Escape") abandon();
    if (loading && e.target instanceof HTMLInputElement) return;
    const index = { ArrowLeft: target - 1, ArrowRight: target + 1, Home: 0, End: links.length - 1 }[e.key];
    if (index === undefined || target < 0) return;
    e.preventDefault();
    if (!loading) show(index, e.key === "Home" || e.key === "End");
    else if (index >= 0 && index < links.length) target = index;
  };
  for (const link of allLinks) {
    // Chrome does not scroll a row to a picture the keyboard reaches while part of it already shows.
    link.addEventListener("focus", () => {
      if (link.matches(":focus-visible")) bring(link);
    });
    // A press comes some tens of milliseconds before its click, which then waits that much less for the sheet.
    link.addEventListener("pointerdown", () => {
      if (!style) ask();
    });
    link.addEventListener("click", async (e) => {
      if (e.button !== 0 || mod(e)) return;
      e.preventDefault();
      if (pushed || loading) return;
      // Safari draws the keyboard outline on focus a script moves, even after a tap. Enter's click has no detail.
      root.toggleAttribute("data-tapped", e.detail > 0);
      const version = currentVersion();
      if (dialog && version !== selection) {
        dialog.remove();
        dialog = undefined;
      }
      selection = version;
      // A photo or drawing with no versions marked is true of them all.
      links = allLinks.filter(
        (item) =>
          version === "all" ||
          (item.closest<HTMLElement>("[data-bp]")?.dataset.bp ?? version).split(" ").includes(version),
      );
      target = links.indexOf(link);
      if (loadStyle) {
        // Keep quick arrow presses while the first open waits for CSS.
        if (!style) ask();
        loading = request;
        const timeout = setTimeout(() => request.abort(), 3000);
        const listen = { signal: request.signal };
        doc.addEventListener("keydown", navigate, listen);
        doc.addEventListener("click", leaving, listen);
        window.addEventListener("popstate", abandon, listen);
        window.addEventListener("pagehide", abandon, listen);
        try {
          await style;
          loadStyle = undefined;
        } catch {
          // Keep the loader for the next tap after Back.
        } finally {
          clearTimeout(timeout);
          request.abort();
          loading = undefined;
        }
        if (target < 0 || !visible(link) || version !== currentVersion()) return;
        if (loadStyle) {
          window.location.assign(link.href);
          return;
        }
      }
      if (!dialog) build();
      opener = link;
      opener.focus({ preventScroll: true });
      dialog?.showModal();
      history.pushState(history.state, "");
      pushed = true;
      openedAt = window.scrollY;
      at = -1;
      show(target, true);
    });
  }
}
