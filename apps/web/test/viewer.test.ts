import { afterEach, expect, it, vi } from "vitest";
import { initViewer } from "../src/scripts/viewer.ts";

const originalScrollEnd = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "onscrollend");

afterEach(() => {
  if (originalScrollEnd) Object.defineProperty(HTMLElement.prototype, "onscrollend", originalScrollEnd);
  else Reflect.deleteProperty(HTMLElement.prototype, "onscrollend");
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

it("preserves modified links and lazily builds one modal with ordered slides and active-only credits", () => {
  document.body.innerHTML =
    '<h1>Example</h1><div class="draw"><a data-viewer href="/front.svg"><img alt="Front" src="/front.svg"></a></div><div class="media"><ul><li data-pv="1"><a data-viewer data-caption="Pocket open" href="/large.webp"><picture><img alt="Pocket" src="/small.webp"></picture></a><span data-photo-credit><a href="https://example.org/review">Example Review</a></span></li></ul></div>';
  const show = vi.spyOn(HTMLDialogElement.prototype, "showModal").mockImplementation(function (
    this: HTMLDialogElement,
  ) {
    this.open = true;
  });
  vi.spyOn(HTMLElement.prototype, "scrollIntoView").mockImplementation(() => {});
  initViewer(document);
  const links = document.querySelectorAll<HTMLAnchorElement>("a[data-viewer]");
  const photo = links[1] as HTMLAnchorElement;
  const modified = new MouseEvent("click", { bubbles: true, cancelable: true, ctrlKey: true });
  photo.dispatchEvent(modified);
  expect(modified.defaultPrevented).toBe(false);
  expect(show).not.toHaveBeenCalled();
  photo.click();
  expect(show).toHaveBeenCalledOnce();
  const dialog = document.querySelector("dialog") as HTMLDialogElement;
  const slides = dialog.querySelectorAll("li");
  expect(slides).toHaveLength(2);
  expect(slides[0]?.inert).toBe(true);
  expect(slides[1]?.inert).toBe(false);
  expect(slides[1]?.querySelector("a")?.href).toBe("https://example.org/review");
  expect(dialog.querySelector('[role="status"]')?.textContent).toContain("2 of 2: Pocket open");
  expect(dialog.querySelector(".viewer-count")?.textContent).toBe("2 of 2");
  expect(dialog.querySelectorAll('[role="status"]')).toHaveLength(1);
  expect(dialog.querySelector('[role="status"]')?.className).toBe("sr-only");
  const alt = new KeyboardEvent("keydown", { key: "ArrowLeft", altKey: true, cancelable: true, bubbles: true });
  dialog.dispatchEvent(alt);
  expect(alt.defaultPrevented).toBe(false);
  dialog.dispatchEvent(new Event("close"));
  expect(document.activeElement).toBe(photo);
  (links[0] as HTMLAnchorElement).click();
  expect(document.querySelectorAll("dialog")).toHaveLength(1);
});

it("targets four quick arrows ahead, announces only on settling, and jumps Home/End instantly", () => {
  Object.defineProperty(HTMLElement.prototype, "onscrollend", { value: null, configurable: true });
  document.body.innerHTML =
    '<h1>Example</h1><div class="draw">' +
    Array.from(
      { length: 12 },
      (_, i) => `<a data-viewer href="/view-${i}.svg"><img alt="View ${i + 1}" src="/view-${i}.svg"></a>`,
    ).join("") +
    "</div>";
  vi.spyOn(HTMLDialogElement.prototype, "showModal").mockImplementation(function (this: HTMLDialogElement) {
    this.open = true;
  });
  const scroll = vi.spyOn(HTMLElement.prototype, "scrollIntoView").mockImplementation(() => {});
  initViewer(document);
  document.querySelector<HTMLAnchorElement>("a[data-viewer]")?.click();
  const dialog = document.querySelector("dialog");
  const strip = dialog?.querySelector("ul");
  if (!dialog || !strip) throw new Error("Missing viewer");
  Object.defineProperty(strip, "clientWidth", { value: 100 });
  const key = (key: string) =>
    dialog.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
  for (let i = 0; i < 4; i++) key("ArrowRight");
  expect(scroll.mock.contexts.at(-1)).toBe(strip.children[4]);
  strip.scrollLeft = 200;
  strip.dispatchEvent(new Event("scroll"));
  expect(dialog.querySelector('[role="status"]')?.textContent).toContain("1 of 12");
  strip.scrollLeft = 400;
  strip.dispatchEvent(new Event("scrollend"));
  expect(dialog.querySelector('[role="status"]')?.textContent).toContain("5 of 12");
  for (const [name, text] of [
    ["Home", "1 of 12"],
    ["End", "12 of 12"],
  ]) {
    key(name ?? "");
    expect(scroll.mock.lastCall?.[0]).toMatchObject({ behavior: "instant" });
    expect(dialog.querySelector('[role="status"]')?.textContent).toContain(text);
  }
});

it("settles swipes and arrows without scrollend support", () => {
  vi.useFakeTimers();
  const saved: Array<[object, PropertyDescriptor]> = [];
  for (let proto = HTMLElement.prototype; proto; proto = Object.getPrototypeOf(proto)) {
    const descriptor = Object.getOwnPropertyDescriptor(proto, "onscrollend");
    if (descriptor) {
      saved.push([proto, descriptor]);
      Reflect.deleteProperty(proto, "onscrollend");
    }
  }
  try {
    document.body.innerHTML =
      '<h1>Example</h1><div class="draw">' +
      ["Front", "Side", "Back"]
        .map((view) => `<a data-viewer href="/${view}.svg"><img alt="${view}" src="/${view}.svg"></a>`)
        .join("") +
      "</div>";
    vi.spyOn(HTMLDialogElement.prototype, "showModal").mockImplementation(function (this: HTMLDialogElement) {
      this.open = true;
    });
    const scroll = vi.spyOn(HTMLElement.prototype, "scrollIntoView").mockImplementation(() => {});
    initViewer(document);
    document.querySelector<HTMLAnchorElement>("a")?.click();
    const dialog = document.querySelector("dialog");
    const strip = dialog?.querySelector("ul");
    if (!dialog || !strip) throw new Error("Missing viewer");
    expect("onscrollend" in strip).toBe(false);
    Object.defineProperty(strip, "clientWidth", { value: 100 });
    const settle = (left: number, position: number, view: string) => {
      strip.scrollLeft = left;
      strip.dispatchEvent(new Event("scroll"));
      vi.advanceTimersByTime(120);
      expect(dialog.querySelector(".viewer-count")?.textContent).toBe(`${position} of 3`);
      expect(dialog.querySelector('[role="status"]')?.textContent).toBe(`${position} of 3: ${view}`);
      expect((strip.children[position - 1] as HTMLElement).inert).toBe(false);
    };
    settle(100, 2, "Side");
    dialog.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
    expect(scroll.mock.contexts.at(-1)).toBe(strip.children[2]);
    settle(200, 3, "Back");
  } finally {
    for (const [proto, descriptor] of saved) Object.defineProperty(proto, "onscrollend", descriptor);
    vi.useRealTimers();
  }
});
