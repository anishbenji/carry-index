export interface BuildPt {
  litres: number;
  grams: number;
  imperial: string;
  fabricIdx: number;
  /** The version's name where the list has one fabric to name, or both fabrics of a version in two. */
  name?: string | undefined;
}

export interface BagRecord {
  idx: number;
  slug: string;
  fullName: string;
  shortName: string;
  classIdx: number; // 0 structured, 1 ultralight, 2 packable
  builds: BuildPt[];
  volume?: string | undefined; // in words, where it is our estimate or the bag expands
  /** For a bag that expands: the grams of the version that does, then each volume, smallest first. */
  sizes?: readonly [number, ...number[]] | undefined;
  minL: number;
  maxL: number;
  minG: number;
  maxG: number;
}

export interface ScreenDot {
  x: number;
  y: number;
  r: number;
  /** Each fabric with a build here, lightest first: builds at one spot share a mark. */
  fabrics: number[];
}

export interface ScreenBag {
  bag: BagRecord;
  active: boolean; // matches current filter
  /** Position after separating ranges at the same volume. */
  x: number;

  yTop: number; // heaviest build (smallest screen y)
  yBot: number; // lightest build (largest screen y)
  hasRange: boolean;
  laneOffset: number;
  dots: ScreenDot[];
  /** The level bar across the volumes of a bag that expands. */
  level?: { left: number; right: number; y: number };
}

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface PlacedLabel {
  bagIdx: number;
  lines: string[];
  x: number; // text anchor x
  y: number; // first-line baseline y
  align: "left" | "right" | "center";
  /** Leader from anchor on bag (x1,y1) to edge near label (x2,y2), or null if adjacent. */
  leader: Line | null;
  box: Box;
}

interface Line {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface PlotRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
}

const MAIN_R = 5.6;
const SUB_R = 3.4;
const BAR_HALF = 2.6;

/**
 * Assign minimal horizontal micro-lanes to bags that share the EXACT same volume (litres)
 * AND whose vertical spans overlap in screen space. Uses greedy interval graph colouring
 * so non-overlapping bags at the same volume stay on the true gridline (offset = 0).
 */
export function layoutScreenBags(
  bags: readonly BagRecord[],
  activeSet: ReadonlySet<string> | null,
  xOf: (litres: number) => number,
  yOf: (grams: number) => number,
  compact: boolean,
): ScreenBag[] {
  const screenBags = bags.map<ScreenBag>((bag) => ({
    bag,
    active: !activeSet || activeSet.has(bag.slug),
    x: xOf(bag.minL),
    yTop: yOf(bag.maxG),
    yBot: yOf(bag.minG),
    hasRange: bag.maxG > bag.minG && bag.minL === bag.maxL,
    laneOffset: 0,
    dots: [],
  }));

  // Each side stops short of the midpoint to the next volume.
  {
    const columns = new Map<number, ScreenBag[]>();
    for (const s of screenBags) {
      const col = columns.get(s.bag.minL) || [];
      col.push(s);
      columns.set(s.bag.minL, col);
    }
    const volumes = [...columns.keys()].sort((a, b) => a - b);
    volumes.forEach((v, i) => {
      const col = columns.get(v) ?? [];
      const left = Math.min(0.3995, 0.49 * (v - (volumes[i - 1] ?? v - 1)));
      const right = Math.min(0.3995, 0.49 * ((volumes[i + 1] ?? v + 1) - v));
      const span = xOf(v + right) - xOf(v - left);
      const lanes: number[] = [];
      for (const s of col.sort((a, b) => a.yTop - b.yTop)) {
        let j = lanes.findIndex((end) => end + 11 < s.yTop);
        if (j < 0) j = lanes.length;
        lanes[j] = s.yBot;
        s.laneOffset = j;
      }
      if (lanes.length > 1) {
        const spread = Math.min(span, 12 * (lanes.length - 1));
        const offset = Math.max(xOf(v - left) - xOf(v), Math.min(-spread / 2, xOf(v + right) - xOf(v) - spread));
        for (const s of col) s.x += offset + (s.laneOffset * spread) / (lanes.length - 1);
      }
    });
  }
  for (const sb of screenBags) {
    const b = sb.bag;
    const seen = new Map<string, ScreenDot>();
    for (const [j, pt] of b.builds.entries()) {
      const dx = pt.litres === b.minL ? sb.x : xOf(pt.litres);
      const dy = yOf(pt.grams);
      const key = `${Math.round(dx * 2)}:${Math.round(dy * 2)}`;
      const same = seen.get(key);
      if (same) {
        if (!same.fabrics.includes(pt.fabricIdx)) same.fabrics.push(pt.fabricIdx);
        continue;
      }
      const dot = { x: dx, y: dy, r: j === 0 ? (compact ? 4.9 : MAIN_R) : SUB_R, fabrics: [pt.fabricIdx] };
      seen.set(key, dot);
      sb.dots.push(dot);
    }
    if (b.sizes) {
      const [grams, ...litres] = b.sizes,
        y = yOf(grams),
        own = sb.dots.find((d) => d.y === y),
        xs = litres.map((l) => (l === b.minL ? sb.x : xOf(l)));
      sb.level = { left: Math.min(...xs), right: Math.max(...xs), y };
      for (const x of xs) if (x !== own?.x) sb.dots.push({ x, y, r: SUB_R, fabrics: own?.fabrics ?? [] });
    }
  }

  return screenBags;
}

/** Straight-line distance across `x` and `y`. Run for every candidate place, where `Math.hypot` is slow. */
const length = (x: number, y: number) => Math.sqrt(x * x + y * y);

export function boxesHit(a: Box, b: Box, pad = 0): boolean {
  return a.x - pad < b.x + b.w && b.x - pad < a.x + a.w && a.y - pad < b.y + b.h && b.y - pad < a.y + a.h;
}

/** The longest pointer, in px, a name may get by moving others or by being moved. */
const NEAR = 60;

const span = ({ x1, y1, x2, y2 }: Line) => length(x2 - x1, y2 - y1);

const reach = ({ leader }: CandResult) => (leader ? span(leader) : 0);

function segHitsBox({ x1, y1, x2, y2 }: Line, b: Box, pad: number): boolean {
  const dx = x2 - x1;
  const dy = y2 - y1;
  let t0 = 0;
  let t1 = 1;
  const clip = (p: number, q: number) => {
    if (p === 0) return q >= 0;
    if (p < 0) t0 = Math.max(t0, q / p);
    else t1 = Math.min(t1, q / p);
    return t0 <= t1;
  };
  return (
    clip(-dx, x1 - b.x + pad) &&
    clip(dx, b.x + b.w + pad - x1) &&
    clip(-dy, y1 - b.y + pad) &&
    clip(dy, b.y + b.h + pad - y1)
  );
}

/** How far a point is from a pointer, which is always more than 6 px long. */
function segDistPt({ x1, y1, x2, y2 }: Line, px: number, py: number): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / (dx * dx + dy * dy)));
  return length(x1 + t * dx - px, y1 + t * dy - py);
}

function segsNear(a: Line, b: Line, pad: number): boolean {
  // Which side of a line a point is on, by sign.
  const side = ({ x1, y1, x2, y2 }: Line, x: number, y: number) => (x2 - x1) * (y - y1) - (y2 - y1) * (x - x1);
  const splits = (l: Line, m: Line) => side(l, m.x1, m.y1) * side(l, m.x2, m.y2) < 0;
  const touches = (l: Line, m: Line) => segDistPt(l, m.x1, m.y1) <= pad || segDistPt(l, m.x2, m.y2) <= pad;
  return (splits(a, b) && splits(b, a)) || touches(a, b) || touches(b, a);
}

interface Anchor {
  x: number;
  y: number;
  r: number;
  /** A crowded anchor can force a pointer left (-1), right (1) or vertical (0). */
  sides: number[];
}

type CandResult = Omit<PlacedLabel, "bagIdx">;

export function wrapTwoLines(text: string): [string, string] | null {
  if (text.length < 9) return null;
  const off = (i: number) => Math.abs(i - text.length / 2);
  let best = -1;
  for (let i = 0; i < text.length; i++) if (text[i] === " " && (best < 0 || off(i) < off(best))) best = i;
  if (best < 2 || text.length - best < 2) return null;
  return [text.slice(0, best), text.slice(best + 1)];
}

/**
 * Place as many unambiguous, non-crossing labels as fit cleanly inside `plot`.
 * - Labels may attach to ANY clear point along a bag's range bar, not only the lightest dot.
 * - Filtered-out (inactive) bags stay unnamed and do NOT block active labels.
 * - Zero overlapping labels, zero leader crossings, zero ambiguous endings.
 */
export async function placeLabels(
  screenBags: readonly ScreenBag[],
  plot: PlotRect,
  captionBoxes: readonly Box[],
  measureText: (text: string) => number,
  pause: () => Promise<void>,
  /** Zoomed in, short pointers find room for as many names in a third of the time. */
  zoomed: boolean,
): Promise<PlacedLabel[]> {
  const activeBags = screenBags.filter((sb) => sb.active);

  let started = performance.now();

  const pLeft = plot.left + 4;
  const pRight = plot.right - 4;
  const pTop = plot.top + 3;
  const pBottom = plot.bottom - 4;

  // Spatial bucket index by Y strip (32 px per strip) for fast O(1) collision checks
  const STRIP = 32;
  const nStrips = Math.ceil(plot.bottom / STRIP) + 1;
  const stripOf = (y: number) => Math.max(0, Math.min(nStrips - 1, (y / STRIP) | 0));

  // Static obstacles: active dots and active range bars (with owner bagIdx)
  interface ObsBox extends Box {
    owner: number;
    cx: number;
    /** The dot, unless this is a range bar. */
    dot?: ScreenDot;
    level?: true;
  }

  const strips: ObsBox[][] = Array.from({ length: nStrips }, () => []);
  const addObs = (o: ObsBox) => {
    for (let s = stripOf(o.y - 4); s <= stripOf(o.y + o.h + 4); s++) strips[s]?.push(o);
  };
  /** Whether `test` holds for any mark between `y0` and `y1`. */
  const anyMark = (y0: number, y1: number, test: (mark: ObsBox) => boolean) => {
    for (let s = stripOf(y0), end = stripOf(y1); s <= end; s++) if (strips[s]?.some(test)) return true;
    return false;
  };

  for (const sb of activeBags) {
    const owner = sb.bag.idx;
    if (sb.hasRange) {
      addObs({
        x: sb.x - BAR_HALF - 1.5,
        y: sb.yTop - BAR_HALF,
        w: BAR_HALF * 2 + 3,
        h: sb.yBot - sb.yTop + BAR_HALF * 2,
        owner,
        cx: sb.x,
      });
    }
    if (sb.level) {
      const { left, right, y } = sb.level;
      // No centre: a pointer beside a level bar may leave by either side.
      addObs({
        x: left,
        y: y - BAR_HALF - 1.5,
        w: right - left,
        h: BAR_HALF * 2 + 3,
        owner,
        cx: Number.NaN,
        level: true,
      });
    }
    for (const d of sb.dots) {
      addObs({
        x: d.x - d.r - 2,
        y: d.y - d.r - 2,
        w: d.r * 2 + 4,
        h: d.r * 2 + 4,
        owner,
        cx: d.x,
        dot: d,
      });
    }
  }

  /** The sides a pointer may leave a point of `owner`'s by, or null where the point could be another bag's. */
  const checkAnchor = (owner: number, ax: number, ay: number, onBar: boolean): number[] | null => {
    if (ax < pLeft || ax > pRight || ay < pTop || ay > pBottom) return null;
    let closeLeft = false;
    let closeRight = false;
    const unclear = anyMark(ay - 14, ay + 14, (o) => {
      // A level bar runs behind another bag's dot, which stays plain to point at.
      if (o.owner === owner || (o.level && !onBar)) return false;
      const left = o.cx < ax - 0.5;
      const right = o.cx > ax + 0.5;
      if (o.dot) {
        const dist = length(ax - o.cx, ay - o.dot.y);
        // Strict rejection if touching/overlapping another dot's visual halo
        if (dist < o.dot.r + 3) return true;
        // If close (e.g. micro-lane pair at 10.5 px centre-to-centre), force outward escape
        if (dist >= o.dot.r + 7) return false;
        if (!left && !right) return true;
      } else {
        // Another bag's range bar
        if (ax >= o.x - 1.5 && ax <= o.x + o.w + 1.5 && ay >= o.y - 1.5 && ay <= o.y + o.h + 1.5) return true;
        if (Math.abs(ax - o.cx) >= BAR_HALF + 11 || ay < o.y - 3 || ay > o.y + o.h + 3) return false;
      }
      closeLeft ||= left;
      closeRight ||= right;
      return false;
    });
    if (unclear) return null;
    return closeLeft && closeRight
      ? [0]
      : closeLeft
        ? [1]
        : closeRight
          ? [-1]
          : ax >= (pLeft + pRight) * 0.31
            ? [1, -1]
            : [-1, 1];
  };

  // Build valid anchors for each active bag (lightest dot, heaviest dot, build dots, plus points along range bar!)
  interface Spot {
    sb: ScreenBag;
    anchors: Anchor[];
    variants: { lines: string[]; w: number }[];
    crowd: number;
    /** Once no place was free for the name: those clear of the marks and captions. */
    clear?: CandResult[];
  }
  const spots = activeBags.map((sb): Spot => {
    const owner = sb.bag.idx;
    const text = sb.bag.shortName;
    const variants = [[text], wrapTwoLines(text)].flatMap((lines) =>
      lines ? [{ lines, w: Math.ceil(Math.max(...lines.map(measureText))) + 6 }] : [],
    );

    const anchors: Anchor[] = [];
    const seenY = new Set<number>();
    const tryPush = (ax: number, ay: number, onBar: boolean, r: number) => {
      const ky = Math.round(ay / 8);
      if (onBar && seenY.has(ky)) return;
      const sides = checkAnchor(owner, ax, ay, onBar);
      if (!sides) return;
      seenY.add(ky);
      anchors.push({ x: ax, y: ay, r, sides });
    };

    // Give the two ends of a range first choice of a pointer.
    const [main, ...others] = sb.dots,
      rest = others.filter((d) => d.x === sb.x);
    if (main) tryPush(main.x, main.y, false, main.r);
    for (const d of others) if (d.x !== sb.x) tryPush(d.x, d.y, false, d.r);
    if (sb.hasRange) {
      const last = rest.pop();
      if (last) rest.unshift(last);
      for (const d of rest) tryPush(d.x, d.y, false, d.r);
      const span = sb.yBot - sb.yTop;
      if (span >= 18) {
        const steps = Math.min(7, Math.max(2, Math.floor(span / 20)));
        for (let step = 1; step < steps; step++) {
          const frac = step / steps;
          const ay = sb.yTop + span * frac;
          tryPush(sb.x, ay, true, BAR_HALF);
        }
      }
    }

    // Measure local crowding within 55 px to prioritize trapped bags first
    let crowd = 0;
    anyMark(sb.yTop - 55, sb.yBot + 55, (o) => {
      if (o.owner !== owner && Math.abs(o.cx - sb.x) < 60) crowd++;
      return false;
    });
    if (
      plot.width > 500 &&
      !sb.hasRange &&
      activeBags.some(
        (other) => other.hasRange && Math.abs(other.x - sb.x) < 13 && other.yTop < sb.yTop && other.yBot > sb.yBot,
      )
    )
      crowd += 1000;
    return { sb, anchors, variants, crowd };
  });

  /** The names placed so far, each with the room it takes. */
  let placed: PlacedLabel[] = [];

  // Check if box hits static obstacles (captions, dots, range bars)
  const boxHitsStatic = (box: Box): boolean =>
    box.x < pLeft ||
    box.x + box.w > pRight ||
    box.y < pTop ||
    box.y + box.h > pBottom ||
    captionBoxes.some((caption) => boxesHit(box, caption, 2)) ||
    anyMark(box.y - 2, box.y + box.h + 2, (o) => boxesHit(box, o, 2));

  // Check if leader hits static obstacles (dots or range bars of OTHER bags)
  const leaderHitsStatic = (owner: number, l: Line): boolean =>
    anyMark(
      Math.min(l.y1, l.y2) - 4,
      Math.max(l.y1, l.y2) + 4,
      (o) => o.owner !== owner && (o.dot ? segDistPt(l, o.cx, o.dot.y) <= o.dot.r + 2.2 : segHitsBox(l, o, 1.0)),
    );

  /** Whether a pointer runs across a guide's caption. */
  const onCaption = (l?: Line | null) => captionBoxes.some((caption) => l && segHitsBox(l, caption, 1));
  let pass = 0;

  // Shorter phone pointers need more choices near the mark than at the edge.
  const radii =
    zoomed || plot.width <= 500
      ? [15, 20, 25, 30, 35, 43, 51, 62, 73, 87, 100]
      : Array.from({ length: 28 }, (_, i) => 15 + i * 6);
  // Angles in radians: horizontal first, then shallow diagonals, then steeper, then vertical
  const slants = [0, -0.24, 0.24, -0.52, 0.52, -0.85, 0.85, -1.25, 1.25, -Math.PI / 2, Math.PI / 2];
  const verticalAngles = [-Math.PI / 2, Math.PI / 2, -1.3, 1.3, -1.84, 1.84];

  // An adjacent name must read as belonging to its own mark.
  const boxCloserToOther = (owner: number, a: Anchor, box: Box, hasLeader: boolean): boolean => {
    const distBoxPt = (px: number, py: number) =>
      length(Math.max(box.x - px, px - (box.x + box.w), 0), Math.max(box.y - py, py - (box.y + box.h), 0));
    const ownDist = distBoxPt(a.x, a.y);
    const checkRadius = (hasLeader ? 10 : ownDist + 4) + 8;
    return anyMark(box.y - checkRadius, box.y + box.h + checkRadius, (o) => {
      if (o.owner === owner || !o.dot) return false;
      const dOther = distBoxPt(o.cx, o.dot.y) - o.dot.r;
      return hasLeader ? dOther < 8 : dOther <= ownDist - a.r + 3;
    });
  };

  /**
   * Puts a name in the first clear place: on one line before two, or with a pointer under `max`, by reach. From the third
   * pass a single name in the way moves to another place if it can, and so on. A name that finds no such place stays
   * where it is. Each bag gets one try, kept in `moved` even if it fails: more would take seconds on a crowded chart.
   */
  function place(spot: Spot, max: number, moved = new Set<number>()): boolean {
    const { sb, anchors, variants } = spot;
    const owner = sb.bag.idx;
    moved.add(owner);
    const put = (cand: CandResult): boolean => {
      const { box, leader } = cand;
      if (reach(cand) >= max || (pass > 2 && onCaption(leader))) return false;
      let other: PlacedLabel | undefined;
      for (const p of placed) {
        // Leave room for the 3.5 px text halo, half the pointer stroke and coordinate rounding.
        if (
          p.bagIdx === owner ||
          !(
            boxesHit(box, p.box, 1.5) ||
            (p.leader && segHitsBox(p.leader, box, 3.5)) ||
            (leader && (segHitsBox(leader, p.box, 3.5) || (p.leader && segsNear(leader, p.leader, 2.2))))
          )
        )
          continue;
        if (pass < 2 || other || moved.has(p.bagIdx)) return false;
        other = p;
      }
      const before = placed;
      placed = [...placed.filter((p) => p !== other && p.bagIdx !== owner), { ...cand, bagIdx: owner }];
      const done = !other || spots.some((next) => next.sb.bag.idx === other?.bagIdx && place(next, NEAR, moved));
      if (!done) placed = before;
      return done;
    };
    if (spot.clear) return spot.clear.some(put);

    const clear: CandResult[] = [];
    // At 0 the name sits beside its mark.
    const tries = [0, ...radii].flatMap((r) => variants.map((name) => ({ ...name, r })));
    if (max === Infinity) tries.sort((a, b) => a.lines.length - b.lines.length);

    for (const { lines, w, r } of tries) {
      // A pointer to two lines, centred, ends 18.5 px short of its reach.
      if (r > max + 19) break;
      for (const [ai, a] of anchors.entries()) {
        if (r > 120 && ai >= 4) break;
        for (const [side, dir] of a.sides.entries()) {
          // Start with short pointers and keep them on the open side of a crowded range.
          const angles = dir ? slants : verticalAngles;
          // Straight up and down are the same on both sides.
          for (const [angIdx, ang] of (r ? angles : dir ? [0] : []).entries()) {
            if ((side && angIdx >= 9) || (r > 135 && dir && angIdx > 4)) break;
            const dx = (dir || 1) * (r ? Math.cos(ang) * r : a.r + 5);
            const dy = Math.sin(ang) * r;
            const cx = a.x + dx;
            const cy = a.y + dy;
            // Text is 12 px, and two lines sit 15 px apart.
            const h = lines[1] ? 33 : 16;
            const by = cy - h / 2;
            // Where the name runs from the pointer's end: 1 right, -1 left, 0 centred. A steep pointer can take any.
            const runs = r && Math.abs(dx) < 8 ? [0, 1, -1] : [dx < 0 ? -1 : 1];
            for (const to of runs) {
              const box = { x: cx + ((to - 1) * w) / 2, y: by, w, h };
              // A pointer ends 2 px from the near edge of the name.
              const leader = r
                ? {
                    x1: a.x,
                    y1: a.y,
                    x2: cx - to * 2,
                    y2: to ? cy : cy - Math.sign(dy) * (h / 2 + 2),
                  }
                : null;
              if (
                boxHitsStatic(box) ||
                boxCloserToOther(owner, a, box, !!r) ||
                (leader && (span(leader) <= 6 || segHitsBox(leader, box, 1) || leaderHitsStatic(owner, leader)))
              )
                continue;
              const cand: CandResult = {
                box,
                x: cx + to * 3,
                y: lines[1] ? by + 13 : cy + 4,
                lines,
                align: to ? (to < 0 ? "right" : "left") : "center",
                leader,
              };
              if (put(cand)) return true;
              clear.push(cand);
            }
          }
        }
      }
    }
    // Only names move, so the next look needs just these, the shortest pointers first.
    if (max === Infinity) spot.clear = clear.sort((a, b) => reach(a) - reach(b));
    return false;
  }

  // On wide plots prioritise the busiest columns. On phones the outer names fit more often.
  spots.sort(
    (a, b) =>
      (plot.width > 500 ? b.crowd - a.crowd : a.crowd - b.crowd) ||
      a.anchors.length - b.anchors.length ||
      (a.sb.bag.slug < b.sb.bag.slug ? -1 : 1),
  );
  // Once the names have their places, those with a pointer move to a nearer one where they can, which can make room for
  // the bags still without a name. Then names move aside for the bags that are left, and none loses its own.
  // Last, a pointer across a guide's caption goes elsewhere if it can: ruled out from the start, it would cost names. It
  // stays under 90 px, as a longer one can cross the omitted strip.
  for (; pass < 4; pass++)
    for (const spot of spots) {
      const old = placed.find((p) => p.bagIdx === spot.sb.bag.idx);
      if (pass > 2 ? !onCaption(old?.leader) : old && (pass > 1 || !old.leader)) continue;
      if (performance.now() - started > 12) {
        await pause();
        started = performance.now();
      }
      place(spot, pass > 2 ? 90 : pass > 1 ? NEAR : old ? reach(old) : Infinity);
    }

  return placed;
}
