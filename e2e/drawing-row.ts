import type { Locator } from "@playwright/test";

/**
 * A view's size labels and its name. A width or depth label is the `span` in its `.dw`, which is only as wide as the
 * view however far the label passes it.
 */
export const LABELS = ".dim:not(.vw > .dw), .vw > .dw > span, .vlab";

/** One view of a bag page's drawings, measured once its row has scrolled to it. */
export interface RowView {
  view: string;
  src: string | null;
  width: number;
  height: number;
  /** The size the build gave it for this screen, times the zoom it is drawn at. */
  intended: number;
  intendedHeight: number;
  zoom: number;
  cut: boolean;
  /** How far each part of it (the image, its lines and labels) stands inside what shows it, and over the caption. */
  parts: { name: string; left: number; right: number; top: number; bottom: number }[];
  /** The lengths of its width and depth lines. */
  lines: number[];
  /** The height line's length, and how far its foot is under the image's top. */
  ruler: { length: number; foot: number } | undefined;
  /** From the lowest ink beside it to its width line. */
  gap: number | undefined;
  /** From its image to its name. */
  under: number;
  /** Its size and name labels that lie over a drawing. */
  overlaps: (string | null)[];
}

/**
 * Reads every view a panel shows. On a phone the views stand in one row that scrolls: the panel's own, or a gallery's
 * with its photos. Each is brought in as a reader would see it, so one that cannot be seen whole has a part outside.
 */
export async function viewsInRow(draw: Locator): Promise<RowView[]> {
  await draw.locator(".dviews img").evaluateAll((images) =>
    Promise.all(
      (images as HTMLImageElement[]).map((image) => {
        // A lazy view past the row's edge would otherwise never load.
        image.loading = "eager";
        return image.decode();
      }),
    ),
  );
  return draw.evaluate((panel, LABELS) => {
    const seen = (el: Element) => el.checkVisibility({ opacityProperty: true, visibilityProperty: true });
    const own = panel.querySelector(".drawing-strip") as HTMLElement;
    // A gallery's row is the photos' too, and the panel then has no box of its own.
    const row = getComputedStyle(own).display === "contents" ? (panel.closest(".media") as HTMLElement) : own;
    const scrolls = getComputedStyle(row).overflowX !== "visible";
    const images = [...panel.querySelectorAll(".dviews img")].filter(seen);
    return [...panel.querySelectorAll(".dviews .vw")].filter(seen).map((view) => {
      if (scrolls) view.scrollIntoView({ behavior: "instant", block: "nearest", inline: "start" });
      const image = view.querySelector("img") as HTMLImageElement;
      const space = [...view.querySelectorAll(".drawing-space")].find(seen);
      const name = /-sketch-(\w+)\.svg/.exec(image.getAttribute("src") ?? "")?.[1] ?? "";
      if (!space) throw Error(`${name}: no space kept for its drawing`);
      const zoom = (space as Element & { currentCSSZoom: number }).currentCSSZoom;
      const box = image.getBoundingClientRect();
      const shown = (scrolls ? row : panel).getBoundingClientRect();
      const slide = view.querySelector(".slide-cap");
      const caption = slide && seen(slide) ? slide : panel.querySelector("figcaption");
      const bar = caption?.getBoundingClientRect().top ?? Number.NaN;
      const labels = [...view.querySelectorAll(LABELS)].filter(seen);
      const widths = [...view.querySelectorAll(".dw span svg")].filter(seen);
      const heights = [...view.querySelectorAll(".im:not(.tilted) > .dh > span")].filter(seen);
      const dw = view.querySelector(":scope > .dw");
      const beside = images
        .filter((img) => !img.getAttribute("src")?.includes("-sketch-iso."))
        .map((img) => img.getBoundingClientRect())
        .filter((img) => img.top < box.bottom && box.top < img.bottom);
      const ruler = heights[0]?.getBoundingClientRect();
      return {
        view: name,
        src: image.getAttribute("src"),
        width: box.width,
        height: box.height,
        intended: Number(space.getAttribute("width")) * zoom,
        intendedHeight: Number(space.getAttribute("height")) * zoom,
        zoom,
        cut: getComputedStyle(image).objectFit !== "contain",
        parts: [image, ...labels, ...widths].map((part) => {
          const at = part.getBoundingClientRect();
          return {
            name: part === image ? "drawing" : part.textContent || "line",
            left: at.left - shown.left,
            right: shown.right - at.right,
            top: at.top - shown.top,
            bottom: bar - at.bottom,
          };
        }),
        lines: widths.map((line) => line.getBoundingClientRect().width),
        ruler: ruler && { length: ruler.height, foot: ruler.bottom - box.top },
        gap: dw && seen(dw) ? dw.getBoundingClientRect().top - Math.max(...beside.map((img) => img.bottom)) : undefined,
        under: (view.querySelector(".vlab")?.getBoundingClientRect().top ?? Number.NaN) - box.bottom,
        overlaps: labels
          .filter((label) => {
            const at = label.getBoundingClientRect();
            return images
              .map((img) => img.getBoundingClientRect())
              .some((img) => at.left < img.right && at.right > img.left && at.top < img.bottom && at.bottom > img.top);
          })
          .map((label) => label.textContent),
      };
    });
  }, LABELS);
}
