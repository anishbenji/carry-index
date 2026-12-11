import { afterEach, expect, it, vi } from "vitest";
import { initViewer } from "../src/scripts/viewer.ts";

afterEach(() => {
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

it("preserves modified links and lazily builds one modal with ordered slides and active-only credits", () => {
  document.body.innerHTML =
    '<h1>Example</h1><div class="draw"><a data-viewer href="/front.svg"><img alt="Front" src="/front.svg"></a></div><div class="media"><ul><li><a data-viewer data-caption="Pocket open" href="/large.webp"><picture><img alt="Pocket" src="/small.webp"></picture></a><span data-photo-credit><a href="https://example.org/review">Example Review</a></span></li></ul></div>';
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
