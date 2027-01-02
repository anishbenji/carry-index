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
    '<h1>Example</h1><div class="draw"><a data-viewer href="/front.svg"><img alt="Front" src="/front.svg"></a></div><div class="media"><ul><li data-bp="1"><a data-viewer data-caption="Pocket open" href="/large.webp"><picture><img alt="Pocket" src="/small.webp"></picture></a><span data-photo-credit><a href="https://example.org/review">Example Review</a></span></li></ul></div>';
  const show = vi.spyOn(HTMLDialogElement.prototype, "showModal").mockImplementation(function (
    this: HTMLDialogElement,
  ) {
    this.open = true;
  });
  vi.spyOn(HTMLElement.prototype, "scrollIntoView").mockImplementation(() => {});
  vi.spyOn(HTMLElement.prototype, "checkVisibility").mockReturnValue(true);
  vi.spyOn(window.history, "back").mockImplementation(() => {});
  vi.spyOn(window, "requestAnimationFrame").mockImplementation((run) => {
    run(0);
    return 0;
  });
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
  dialog.close();
  window.dispatchEvent(new PopStateEvent("popstate"));
  expect(document.activeElement).toBe(photo);
  (links[0] as HTMLAnchorElement).click();
  expect(show, "the viewer opens again").toHaveBeenCalledTimes(2);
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
  key("ArrowRight");
  // The jump that opened the viewer ends its scroll after the first press.
  strip.dispatchEvent(new Event("scrollend"));
  for (let i = 0; i < 3; i++) key("ArrowRight");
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

it("keeps one history entry while open and hands focus to the last photo viewed, not the strip's closed position", () => {
  Object.defineProperty(HTMLElement.prototype, "onscrollend", { value: null, configurable: true });
  document.body.innerHTML = `<h1>Example</h1><div class="draw">${["Front", "Side", "Back"]
    .map((view) => `<a data-viewer href="/${view}.svg"><img alt="${view}" src="/${view}.svg"></a>`)
    .join("")}</div>`;
  vi.spyOn(HTMLDialogElement.prototype, "showModal").mockImplementation(function (this: HTMLDialogElement) {
    this.open = true;
  });
  vi.spyOn(HTMLElement.prototype, "checkVisibility").mockReturnValue(true);
  const view = document.defaultView as Window;
  vi.spyOn(view, "requestAnimationFrame").mockImplementation((run) => {
    run(0);
    return 0;
  });
  const scroll = vi.spyOn(HTMLElement.prototype, "scrollIntoView").mockImplementation(() => {});
  const push = vi.spyOn(view.history, "pushState");
  const back = vi.spyOn(view.history, "back").mockImplementation(() => {});
  view.history.replaceState("#place;kept", "");
  initViewer(document);
  const links = document.querySelectorAll<HTMLAnchorElement>("a[data-viewer]");
  links[0]?.click();
  expect(push).toHaveBeenCalledExactlyOnceWith("#place;kept", "");
  const dialog = document.querySelector("dialog") as HTMLDialogElement;
  const strip = dialog.querySelector("ul") as HTMLUListElement;
  dialog.dispatchEvent(new KeyboardEvent("keydown", { key: "End", bubbles: true }));

  dialog.close();
  expect(back).toHaveBeenCalledOnce();
  links[1]?.click();
  expect(dialog.open, "a press before the close has left its entry opens nothing").toBe(false);
  expect(push).toHaveBeenCalledOnce();
  strip.scrollLeft = 0;
  strip.dispatchEvent(new Event("scrollend"));
  view.dispatchEvent(new PopStateEvent("popstate"));
  expect(document.activeElement).toBe(links[2]);
  expect(scroll.mock.contexts.at(-1)).toBe(links[2]);

  links[1]?.click();
  scroll.mockClear();
  view.dispatchEvent(new PopStateEvent("popstate"));
  expect(dialog.open).toBe(false);
  expect(back, "Back has already left the viewer's entry").toHaveBeenCalledOnce();
  expect(document.activeElement).toBe(links[1]);
  expect(scroll, "the photo that was opened leaves the page still").not.toHaveBeenCalled();
});

it("marks a viewer opened by tap until a key is pressed, so Safari draws no keyboard outline", () => {
  document.body.innerHTML =
    '<h1>Example</h1><div class="draw"><a data-viewer href="/front.svg"><img alt="Front" src="/front.svg"></a></div>';
  vi.spyOn(HTMLDialogElement.prototype, "showModal").mockImplementation(function (this: HTMLDialogElement) {
    this.open = true;
  });
  vi.spyOn(HTMLElement.prototype, "scrollIntoView").mockImplementation(() => {});
  vi.spyOn(HTMLElement.prototype, "checkVisibility").mockReturnValue(true);
  vi.spyOn(window.history, "back").mockImplementation(() => {});
  initViewer(document);
  const link = document.querySelector("a[data-viewer]") as HTMLAnchorElement;
  const press = (detail: number) =>
    link.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, detail }));
  const root = document.documentElement;
  press(1);
  expect(root.hasAttribute("data-tapped")).toBe(true);
  document.querySelector("dialog")?.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", bubbles: true }));
  expect(root.hasAttribute("data-tapped")).toBe(false);
  window.dispatchEvent(new PopStateEvent("popstate"));
  press(0);
  expect(root.hasAttribute("data-tapped"), "Enter on a photo keeps the outline").toBe(false);
});

function pendingOpen(detail = 0) {
  document.body.innerHTML =
    '<div class="bsw"><input type="radio" value="2"></div><div class="draw"><a data-viewer href="#front"><img alt="Front"></a><a data-viewer href="#side"><img alt="Side"></a></div>';
  vi.spyOn(window.CSS, "supports").mockReturnValue(true);
  vi.spyOn(HTMLElement.prototype, "checkVisibility").mockReturnValue(true);
  const assign = vi.spyOn(window.location, "assign").mockImplementation(() => {});
  let fail!: () => void;
  const load = vi.fn(
    (signal: AbortSignal) =>
      new Promise<void>((_, reject) => {
        fail = () => reject(new Error("unavailable"));
        signal?.addEventListener("abort", fail);
      }),
  );
  initViewer(document, load);
  const [front, side] = document.querySelectorAll("a");
  if (!front || !side) throw Error("Missing links");
  front.dispatchEvent(new MouseEvent("click", { detail, bubbles: true, cancelable: true }));
  return { front, side, load, assign, fail: () => fail() };
}

it("aborts stalled viewer styles after three seconds, follows the link and allows retry", async () => {
  vi.useFakeTimers();
  try {
    const { front, load, assign, fail } = pendingOpen();
    await vi.advanceTimersByTimeAsync(2999);
    expect(assign).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(assign).toHaveBeenCalledWith(front.href);
    front.click();
    expect(load).toHaveBeenCalledTimes(2);
    fail();
    await Promise.resolve();
  } finally {
    vi.useRealTimers();
  }
});

it.each([1, 0])("keeps the first link on repeated activation with detail %i", async (detail) => {
  const { front, side, load, assign, fail } = pendingOpen(detail);
  for (const link of [front, side]) {
    expect(link.dispatchEvent(new MouseEvent("click", { detail, bubbles: true, cancelable: true }))).toBe(false);
  }
  expect(load).toHaveBeenCalledOnce();
  fail();
  await Promise.resolve();
  expect(assign).toHaveBeenCalledWith(front.href);
});

it.each(["pagehide", "popstate"])("abandons a pending open on %s and allows a fresh request", async (event) => {
  const { front, load, assign, fail } = pendingOpen();
  window.dispatchEvent(new Event(event));
  await Promise.resolve();
  expect(load.mock.calls[0]?.[0].aborted).toBe(true);
  expect(assign).not.toHaveBeenCalled();
  front.click();
  expect(load).toHaveBeenCalledTimes(2);
  fail();
  await Promise.resolve();
});

it.each(["Escape", "version change"])("does not follow a failed viewer link after %s", async (action) => {
  const { assign, fail } = pendingOpen();
  if (action === "Escape") document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
  else document.querySelector("input")?.click();
  fail();
  await Promise.resolve();
  expect(assign).not.toHaveBeenCalled();
});

it("shows the chosen version's drawings only, and returns to the one last viewed on closing", () => {
  Object.defineProperty(HTMLElement.prototype, "onscrollend", { value: null, configurable: true });
  const view = (name: string, set: string) =>
    `<a data-viewer data-caption="${set} · ${name}" href="/${set}-${name}.svg"><img alt="${name}" src="/${set}.svg"></a>`;
  const panels = (set: string, bp: string) =>
    `<figure class="draw" data-bp="${bp}">${view("Front", set)}${view("Back", set)}</figure>` +
    `<figure class="unscaled-panel" data-bp="${bp}">${view("Inside", set)}</figure>`;
  document.body.innerHTML =
    '<h1>Example</h1><div class="card"><fieldset class="bsw"><input type="radio" name="v" value="1" checked><input type="radio" name="v" value="2"></fieldset>' +
    `<section class="media" aria-label="Drawings">${panels("Black", "1 3")}${panels("White", "2")}</section></div>`;
  vi.spyOn(window.CSS, "supports").mockReturnValue(true);
  vi.spyOn(HTMLDialogElement.prototype, "showModal").mockImplementation(function (this: HTMLDialogElement) {
    this.open = true;
  });
  vi.spyOn(HTMLElement.prototype, "scrollIntoView").mockImplementation(() => {});
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  vi.spyOn(window.history, "back").mockImplementation(() => {});
  vi.spyOn(window, "requestAnimationFrame").mockImplementation((run) => {
    run(0);
    return 0;
  });
  const link = (caption: string) => document.querySelector(`section [data-caption="${caption}"]`) as HTMLAnchorElement;
  vi.spyOn(HTMLElement.prototype, "checkVisibility").mockReturnValue(true);
  initViewer(document);
  const captions = () => [...document.querySelectorAll("dialog figcaption")].map((el) => el.textContent);
  link("Black · Front").click();
  expect(captions()).toEqual(["Black · Front", "Black · Back", "Black · Inside"]);
  const dialog = () => document.querySelector("dialog") as HTMLDialogElement;
  expect(dialog().getAttribute("aria-label")).toBe("Drawings: Example");
  expect(dialog().querySelector("ul")?.getAttribute("aria-label")).toBe("Drawings");
  const close = () => {
    dialog().close();
    window.dispatchEvent(new PopStateEvent("popstate"));
  };
  close();
  (document.querySelectorAll<HTMLInputElement>(".bsw input")[1] as HTMLInputElement).checked = true;
  link("White · Front").click();
  expect(captions()).toEqual(["White · Front", "White · Back", "White · Inside"]);
  Object.defineProperty(dialog().querySelector("ul"), "clientWidth", { value: 100 });
  dialog().dispatchEvent(new KeyboardEvent("keydown", { key: "End", bubbles: true, cancelable: true }));
  dialog().dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true, cancelable: true }));
  const strip = dialog().querySelector("ul") as HTMLUListElement;
  strip.scrollLeft = 100;
  strip.dispatchEvent(new Event("scrollend"));
  expect(dialog().querySelector(".viewer-count")?.textContent).toBe("2 of 3");
  close();
  expect(document.activeElement).toBe(link("White · Back"));
});

it("asks for the sheet once when a press starts, and again only after that request fails", async () => {
  document.body.innerHTML =
    '<h1>Example</h1><div class="draw"><a data-viewer href="/front.svg"><img alt="Front" src="/front.svg"></a></div>';
  const show = vi.spyOn(HTMLDialogElement.prototype, "showModal").mockImplementation(function (
    this: HTMLDialogElement,
  ) {
    this.open = true;
  });
  vi.spyOn(HTMLElement.prototype, "scrollIntoView").mockImplementation(() => {});
  vi.spyOn(HTMLElement.prototype, "checkVisibility").mockReturnValue(true);
  const asked: { resolve: () => void; reject: (reason: Error) => void }[] = [];
  initViewer(
    document,
    () =>
      new Promise((resolve, reject) => {
        asked.push({ resolve, reject });
      }),
  );
  expect(asked, "before a press").toHaveLength(0);
  const link = document.querySelector("a[data-viewer]") as HTMLAnchorElement;
  const press = () => link.dispatchEvent(new Event("pointerdown"));
  press();
  press();
  expect(asked, "a second press while the first request runs").toHaveLength(1);
  asked[0]?.reject(new Error("offline"));
  await vi.waitFor(() => {
    press();
    expect(asked, "a press after it failed").toHaveLength(2);
  });
  link.click();
  expect(show, "the sheet is still on its way").not.toHaveBeenCalled();
  asked[1]?.resolve();
  await vi.waitFor(() => expect(show).toHaveBeenCalledOnce());
  press();
  expect(asked, "once the sheet is in").toHaveLength(2);
});
