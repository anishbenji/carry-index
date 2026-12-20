import { syncSimpleScrollBoxes } from "./controls-dom.ts";

/** CSS owns the photo panes; scripts synchronize native radios, history, scroll and focus. */
export function initGallery(doc: Document, onChange?: () => void): void {
  const view = doc.defaultView;
  if (!view?.CSS.supports("selector(:has(*))")) return;
  const radios = [...doc.querySelectorAll<HTMLInputElement>(".card .bsw input[data-version]")];
  if (!radios.length) return;
  const media = doc.querySelector<HTMLElement>(".media");
  let lastPhoto: HTMLElement | null = null;
  let selected = radios.find((radio) => radio.checked)?.value;
  const toStart = () => media?.scrollTo({ left: 0, behavior: "instant" });
  const reset = () => {
    const next = radios.find((radio) => radio.checked);
    if (selected !== next?.value) {
      doc.querySelector<HTMLDialogElement>(".viewer[open]")?.close();
      // A scroll still running moves the strip on again after the reset below, unless focus has moved into it since.
      view.requestAnimationFrame(() => {
        if (!media?.contains(doc.activeElement)) toStart();
      });
    }
    selected = next?.value;
    toStart();
    if (
      lastPhoto &&
      !lastPhoto.checkVisibility() &&
      (doc.activeElement === doc.body || lastPhoto.contains(doc.activeElement))
    ) {
      next?.focus({ preventScroll: true });
    }
    syncSimpleScrollBoxes(doc);
    onChange?.();
  };
  const fromHash = () => {
    const next = radios.find((radio) => radio.dataset.version === view.location.hash.slice(1));
    if (next) next.checked = true;
    reset();
  };
  doc.addEventListener("focusin", (event) => {
    lastPhoto = event.target instanceof Element ? event.target.closest<HTMLElement>(".photos a") : null;
  });
  doc.addEventListener("change", (event) => {
    const input = event.target;
    if (!(input instanceof HTMLInputElement) || !radios.includes(input)) return;
    reset();
    view.history.replaceState(view.history.state, "", `#${input.dataset.version}`);
  });
  view.addEventListener("hashchange", fromHash);
  view.addEventListener("pageshow", fromHash);
  fromHash();
}
