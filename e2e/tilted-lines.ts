import { BODY_BOXES, BODY_CENTRES, DRAWINGS } from "../apps/web/src/drawings.ts";
import { modelSummary } from "../apps/web/src/view.ts";
import type { PublicBuild, PublicModel } from "../packages/schema/src/public.ts";
import { bagOfSet, drawingFrames, setPanel, sizeDrawn } from "./drawing-catalogue.ts";
import type { TiltedBody } from "./tilted-fixture.ts";

/** The bodies of the live bags drawn at an angle, by their set in `DRAWINGS`: their lines run along the bag, so `tiltedLines` reads them. */
export const TILTED: Record<string, Record<string, TiltedBody>> = {};
for (const [key, code] of Object.entries(DRAWINGS))
  for (const view of ["front", "back"] as const) {
    const box = BODY_BOXES[code]?.[view];
    const centre = BODY_CENTRES[code]?.[view];
    if (box?.[3] === undefined || !centre) continue;
    TILTED[key] = { ...TILTED[key], [view]: { box, centre, frames: drawingFrames(code, view) } };
  }

// A converted label can round to a whole centimetre. The line still uses the exact millimetres.
const sizeOf = (key: string, { dimensionsMm: mm, converted }: PublicBuild) => ({
  mm: mm && sizeDrawn(key, mm),
  converted: converted.dimensions,
});
export const sizesOf = (models: readonly PublicModel[]) =>
  Object.fromEntries(models.map((model) => [model.slug, sizeOf(model.slug, modelSummary(model).versions[0])]));

/** The size a set is drawn at on its bag's page: that of the version `showSet` chooses. */
export const sizeOfSet = (key: string) =>
  sizeOf(key, setPanel(key)?.builds[0] ?? modelSummary(bagOfSet(key)).versions[0]);

/**
 * Measures the lines of a bag drawn at an angle. Everything is read off the painted page and compared
 * with where the bag's own body is in its painted image, so a line at the wrong scale, angle or place fails.
 */
export async function tiltedLines({ bodies, sizes }: { bodies: typeof TILTED; sizes: ReturnType<typeof sizesOf> }) {
  type Point = readonly [x: number, y: number];
  const degrees = 180 / Math.PI;
  const middleOf = (r: DOMRect): Point => [r.left + r.width / 2, r.top + r.height / 2];
  const boxOf = (r: DOMRect): Point[] => [
    [r.left, r.top],
    [r.right, r.top],
    [r.right, r.bottom],
    [r.left, r.bottom],
  ];
  const turned = ([x, y]: Point, width: number, height: number, angle: number): Point[] => {
    const [cos, sin] = [Math.cos(angle / degrees), Math.sin(angle / degrees)];
    return (
      [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
      ] as const
    ).map(([i, j]) => {
      const [along, down] = [(i * width) / 2, (j * height) / 2];
      return [x + along * cos - down * sin, y + along * sin + down * cos];
    });
  };
  // Two convex shapes are apart when some side of one has the whole of the other beyond it.
  const apart = (a: readonly Point[], b: readonly Point[]) =>
    [a, b].some((shape) =>
      shape.some(([x, y], i) => {
        const [nextX, nextY] = shape[(i + 1) % shape.length] as Point;
        const along = (points: readonly Point[]) => points.map(([px, py]) => px * (nextY - y) - py * (nextX - x));
        return Math.max(...along(a)) < Math.min(...along(b)) || Math.max(...along(b)) < Math.min(...along(a));
      }),
    );
  const found = [];
  const panels: { draw: Element; parts: Point[][]; roomy: Point[][] }[] = [];
  const tilted = [...document.querySelectorAll(".draw .tilted")].filter((panel) =>
    panel.checkVisibility({ visibilityProperty: true }),
  );
  // Every wait comes before the first measurement: a card above that grows meanwhile would move one view and not the next.
  await Promise.all(tilted.map((panel) => panel.querySelector("img")?.decode()));
  for (const panel of tilted) {
    const draw = panel.closest(".draw") as Element;
    const image = panel.querySelector("img") as HTMLImageElement;
    const view = /-sketch-(\w+)\.svg/.exec(image.getAttribute("src") ?? "")?.[1] ?? "";
    const slug = panel.closest("[data-model]")?.getAttribute("data-model") ?? location.pathname.split("/").pop() ?? "";
    const mm = sizes[slug]?.mm;
    const body = bodies[slug]?.[view];
    if (!mm || !body) throw Error(`Missing measurements for ${slug} ${view}`);
    const [top, bottom, frame, angle = Number.NaN] = body.box;
    const { whole, trim } = body.frames ?? { whole: frame, trim: frame };
    const [, , , height] = whole;
    const painted = image.getBoundingClientRect();
    const scale = painted.height / trim[3];
    // The body was measured turned about the middle of its committed frame, wherever that is in the trimmed one.
    const centre: Point = [
      painted.left + (whole[0] + whole[2] / 2 - trim[0]) * scale,
      painted.top + (whole[1] + whole[3] / 2 - trim[1]) * scale,
    ];
    // How far along and below the bag's own axes a painted point is from the body's middle.
    const onBag = ([x, y]: Point) => {
      const [dx, dy] = [x - centre[0], y - centre[1]];
      const [cos, sin] = [Math.cos(angle / degrees), Math.sin(angle / degrees)];
      return {
        along: dx * cos + dy * sin - (body.centre[0] - body.centre[1] / 2) * scale,
        down: dy * cos - dx * sin - ((top + bottom) / 2 - height / 2) * scale,
      };
    };
    const drawn = [...panel.querySelectorAll(".tilt-line .dw")]
      .filter((rule) => rule.checkVisibility())
      .flatMap((rule) => [...rule.querySelectorAll<SVGElement>("span svg")].filter((svg) => svg.checkVisibility()))
      .map((svg) => {
        const label = svg.parentElement?.querySelector<HTMLElement>("[data-i]");
        if (!label) throw Error("Incomplete line");
        // Without its thickness, a turned line's bounds are its two ends.
        svg.style.borderWidth = "0";
        const ends = svg.getBoundingClientRect();
        svg.style.borderWidth = "";
        const at = middleOf(ends);
        const words = middleOf(label.getBoundingClientRect());
        const [toX, toY] = [words[0] - at[0], words[1] - at[1]];
        // The bounds give the slope but not its sign: the label sits square to its line, so it settles that.
        const slope = Math.atan2(ends.height, ends.width) * degrees;
        const off = (turn: number) => toX * Math.cos(turn / degrees) + toY * Math.sin(turn / degrees);
        const turn = Math.abs(off(slope)) < Math.abs(off(-slope)) ? slope : -slope;
        const length = Math.hypot(ends.width, ends.height);
        // `offsetWidth` leaves out the zoom a phone's drawings are painted at; every other figure here is as painted.
        const [wide, high] = [label.offsetWidth * label.currentCSSZoom, label.offsetHeight * label.currentCSSZoom];
        const text = turned(words, wide, high, turn);
        return {
          text: label.textContent,
          length,
          turn,
          at: onBag(at),
          label: off(turn),
          outside: toY * Math.cos(turn / degrees) - toX * Math.sin(turn / degrees),
          rows: label.offsetHeight / Number.parseFloat(getComputedStyle(label).lineHeight),
          line: turned(at, length, 1, turn),
          words: text,
          // A label's size differs by a fraction of a pixel between machines, so it needs more room than none.
          roomy: turned(words, wide + 8, high + 8, turn),
        };
      });
    const [width, side] = drawn;
    if (!width || !side || drawn.length !== 2) throw Error(`${drawn.length} lines on ${slug} ${view}`);
    const parts = [width.line, width.words, side.line, side.words];
    const roomy = [width.line, width.roomy, side.line, side.roomy];
    panels.push({ draw, parts, roomy });
    const shown = (selector: string) =>
      [...draw.querySelectorAll(selector)].filter((el) => el.checkVisibility({ visibilityProperty: true }));
    const others = [
      ...shown(".vlab, .fig-cap > *, .dw:not(.tilt-line *), .dh").map((el) => {
        const words = document.createRange();
        words.selectNodeContents(el);
        return words.getBoundingClientRect();
      }),
      ...shown("img")
        .filter((img) => img !== image)
        .map((img) => img.getBoundingClientRect()),
    ]
      .filter((r) => r.width > 0)
      .map(boxOf);
    let inked = 0;
    const canvas = new OffscreenCanvas(Math.ceil(painted.width * 2), Math.ceil(painted.height * 2));
    const context = canvas.getContext("2d") as OffscreenCanvasRenderingContext2D;
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
    if (!data.some((value, i) => i % 4 === 3 && value > 128)) throw Error("The drawing has no ink");
    for (const [a, b, c, d] of parts as [Point, Point, Point, Point][])
      for (let i = 0; i <= 200; i++)
        for (let j = 0; j <= 20; j++) {
          const mix = (k: 0 | 1) => (a[k] * (200 - i) + b[k] * i) * (20 - j) + (d[k] * (200 - i) + c[k] * i) * j;
          const x = Math.floor((mix(0) / 4000 - painted.left) * 2);
          const y = Math.floor((mix(1) / 4000 - painted.top) * 2);
          if (x < 0 || y < 0 || x >= canvas.width || y >= canvas.height) continue;
          if ((data[(y * canvas.width + x) * 4 + 3] ?? 0) > 128) inked++;
        }
    found.push({
      slug,
      view,
      texts: [side.text, width.text],
      heightLine: side.length,
      bodyHeight: (bottom - top) * scale,
      widthLength: width.length - (mm.width * side.length) / mm.height,
      widthTurn: width.turn - angle,
      heightTurn: side.turn - (angle - Math.sign(angle) * 90),
      middle: width.at.along,
      beside: side.at.down,
      // How far each line clears the bag's edge or the other line's end; below 0 it runs over the bag.
      under: width.at.down - ((bottom - top) * scale) / 2,
      past: Math.sign(angle) * side.at.along - width.length / 2,
      labels: [width.label, side.label],
      outside: Math.min(width.outside, side.outside),
      rows: Math.max(width.rows, side.rows),
      touching:
        roomy.filter((part) => others.some((other) => !apart(part, other))).length +
        parts.filter((part, i) => i > 1 && parts.slice(0, 2).some((other) => !apart(part, other))).length,
      inked,
    });
  }
  // One view's labels can face the next one's.
  for (const [i, one] of panels.entries())
    for (const other of panels)
      if (other !== one && other.draw === one.draw)
        (found[i] as { touching: number }).touching += one.roomy.filter((part) =>
          other.parts.some((next) => !apart(part, next)),
        ).length;
  return found;
}
