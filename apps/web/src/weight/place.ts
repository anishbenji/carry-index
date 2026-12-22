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
  height: number;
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
  const screenBags: ScreenBag[] = new Array(bags.length);

  for (const [i, b] of bags.entries()) {
    const active = !activeSet || activeSet.has(b.slug);
    const rawX = xOf(b.minL);
    const yTop = yOf(b.maxG);
    const yBot = yOf(b.minG);
    screenBags[i] = {
      bag: b,
      active,
      x: rawX,
      yTop,
      yBot,
      hasRange: b.maxG > b.minG && b.minL === b.maxL,
      laneOffset: 0,
      dots: [],
    };
  }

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
    const dots: ScreenDot[] = [];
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
      dots.push(dot);
    }
    sb.dots = dots;
  }

  return screenBags;
}

// Fast geometry helpers
function boxesHit(a: Box, b: Box, pad = 0): boolean {
  return a.x - pad < b.x + b.w && b.x - pad < a.x + a.w && a.y - pad < b.y + b.h && b.y - pad < a.y + a.h;
}

function segHitsBox({ x1, y1, x2, y2 }: Line, b: Box, pad: number): boolean {
  const dx = x2 - x1;
  const dy = y2 - y1;
  let t0 = 0;
  let t1 = 1;
  const clip = (p: number, q: number) => {
    if (p === 0) return q >= 0;
    const r = q / p;
    if (p < 0) {
      if (r > t1) return false;
      if (r > t0) t0 = r;
    } else {
      if (r < t0) return false;
      if (r < t1) t1 = r;
    }
    return true;
  };
  return (
    clip(-dx, x1 - b.x + pad) &&
    clip(dx, b.x + b.w + pad - x1) &&
    clip(-dy, y1 - b.y + pad) &&
    clip(dy, b.y + b.h + pad - y1) &&
    t0 <= t1
  );
}

function segDistPt({ x1, y1, x2, y2 }: Line, px: number, py: number): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len2 = dx * dx + dy * dy;
  if (len2 < 1e-6) return Math.hypot(px - x1, py - y1);
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / len2));
  return Math.hypot(x1 + t * dx - px, y1 + t * dy - py);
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
  /** If restricted to outward half-plane (from a close neighbour), dirX is -1 or +1, else 0. */
  forceDirX: -1 | 0 | 1;
  /** True if close neighbours sit on BOTH left and right (allow vertical escape only). */
  verticalOnly: boolean;
}

interface CandResult extends Omit<PlacedLabel, "bagIdx"> {
  box: Box;
}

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
  fontSize: number,
  pause: () => Promise<void>,
  /** Zoomed in, short pointers find room for as many names in a third of the time. */
  zoomed: boolean,
): Promise<PlacedLabel[]> {
  const activeBags = screenBags.filter((sb) => sb.active);
  if (activeBags.length === 0) return [];

  const boxH = Math.ceil(fontSize + 4);

  const baselineOffset = Math.round(fontSize * 0.36);
  let started = performance.now();

  const pLeft = plot.left + 4;
  const pRight = plot.right - 4;
  const pTop = plot.top + 3;
  const pBottom = plot.bottom - 4;

  // Spatial bucket index by Y strip (32 px per strip) for fast O(1) collision checks
  const STRIP = 32;
  const nStrips = Math.max(1, Math.ceil((plot.bottom + 32) / STRIP));
  const stripOf = (y: number) => Math.max(0, Math.min(nStrips - 1, (y / STRIP) | 0));

  // Static obstacles: active dots and active range bars (with owner bagIdx)
  interface ObsBox extends Box {
    owner: number;
    isDot: boolean;
    cx: number;
    cy: number;
    r: number;
  }

  const strips = <T>(): T[][] => Array.from({ length: nStrips }, () => []);
  /** Adds `item` to each strip its height, `y0` to `y1`, crosses. */
  const file = <T>(into: T[][], item: T, y0: number, y1: number) => {
    for (let s = stripOf(y0); s <= stripOf(y1); s++) into[s]?.push(item);
  };
  /** Whether `test` holds for anything filed between `y0` and `y1`. */
  const any = <T>(from: T[][], y0: number, y1: number, test: (item: T) => boolean) => {
    for (let s = stripOf(y0), end = stripOf(y1); s <= end; s++)
      for (const item of from[s] ?? []) if (test(item)) return true;
    return false;
  };
  const obsStrips = strips<ObsBox>();
  const addObs = (o: ObsBox) => file(obsStrips, o, o.y - 4, o.y + o.h + 4);

  for (const sb of activeBags) {
    const owner = sb.bag.idx;
    if (sb.hasRange) {
      addObs({
        x: sb.x - BAR_HALF - 1.5,
        y: sb.yTop - BAR_HALF,
        w: BAR_HALF * 2 + 3,
        h: sb.yBot - sb.yTop + BAR_HALF * 2,
        owner,
        isDot: false,
        cx: sb.x,
        cy: (sb.yTop + sb.yBot) / 2,
        r: BAR_HALF,
      });
    }
    for (const d of sb.dots) {
      addObs({
        x: d.x - d.r - 2,
        y: d.y - d.r - 2,
        w: d.r * 2 + 4,
        h: d.r * 2 + 4,
        owner,
        isDot: true,
        cx: d.x,
        cy: d.y,
        r: d.r,
      });
    }
  }

  /** The sides a pointer may leave a point of `owner`'s by, or null where the point could be another bag's. */
  const checkAnchor = (owner: number, ax: number, ay: number): Pick<Anchor, "forceDirX" | "verticalOnly"> | null => {
    if (ax < pLeft || ax > pRight || ay < pTop || ay > pBottom) return null;
    let closeLeft = false;
    let closeRight = false;
    const unclear = any(obsStrips, ay - 14, ay + 14, (o) => {
      if (o.owner === owner) return false;
      const left = o.cx < ax - 0.5;
      const right = o.cx > ax + 0.5;
      if (o.isDot) {
        const dist = Math.hypot(ax - o.cx, ay - o.cy);
        // Strict rejection if touching/overlapping another dot's visual halo
        if (dist < o.r + 3) return true;
        // If close (e.g. micro-lane pair at 10.5 px centre-to-centre), force outward escape
        if (dist >= o.r + 7) return false;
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
    const verticalOnly = closeLeft && closeRight;
    return { forceDirX: verticalOnly ? 0 : closeLeft ? 1 : closeRight ? -1 : 0, verticalOnly };
  };

  // Build valid anchors for each active bag (lightest dot, heaviest dot, build dots, plus points along range bar!)
  const widthOf = (lines: string[]) => Math.ceil(Math.max(...lines.map(measureText))) + 6;
  const spots = activeBags.map((sb) => {
    const owner = sb.bag.idx;
    const text = sb.bag.shortName;
    const variants = [[text], wrapTwoLines(text)].flatMap((lines) => (lines ? [{ lines, w: widthOf(lines) }] : []));

    const anchors: Anchor[] = [];
    const seenY = new Set<number>();
    const tryPush = (ax: number, ay: number, onBar: boolean, r: number) => {
      const ky = Math.round(ay / 8);
      if (onBar && seenY.has(ky)) return;
      const res = checkAnchor(owner, ax, ay);
      if (!res) return;
      seenY.add(ky);
      anchors.push({ x: ax, y: ay, r, ...res });
    };

    // 1. Lightest dot first
    const main = sb.dots[0];
    if (main) tryPush(main.x, main.y, false, main.r);

    // 2. If range exists, try heaviest dot, then other build dots, then evenly spaced bar points
    if (sb.hasRange) {
      const heaviest = sb.dots[sb.dots.length - 1];
      if (heaviest && heaviest !== main) tryPush(heaviest.x, heaviest.y, false, heaviest.r);
      for (let k = 1; k < sb.dots.length - 1; k++) {
        const d = sb.dots[k];
        if (!d) continue;
        tryPush(d.x, d.y, false, d.r);
      }
      const span = sb.yBot - sb.yTop;
      if (span >= 18) {
        const steps = Math.min(7, Math.max(2, Math.floor(span / 20)));
        // Try top/bottom ends first, then middle
        for (let step = 1; step < steps; step++) {
          const frac = step / steps;
          const ay = sb.yTop + span * frac;
          tryPush(sb.x, ay, true, BAR_HALF);
        }
      }
    }

    // Measure local crowding within 55 px to prioritize trapped bags first
    let crowd = 0;
    any(obsStrips, sb.yTop - 55, sb.yBot + 55, (o) => {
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

  // Placed structures (indexed by Y strip for fast collision queries)
  const placed: PlacedLabel[] = [];
  const labelStrips = strips<Box>();
  const leaderStrips = strips<Line>();
  /** The height a pointer crosses, with room for its stroke. */
  const span = ({ y1, y2 }: Line) => [Math.min(y1, y2) - 4, Math.max(y1, y2) + 4] as const;

  const addPlaced = (lbl: PlacedLabel, box: Box) => {
    placed.push(lbl);
    file(labelStrips, box, box.y - 3, box.y + box.h + 3);
    if (lbl.leader) file(leaderStrips, lbl.leader, ...span(lbl.leader));
  };

  // Check if box hits static obstacles (captions, dots, range bars)
  const boxHitsStatic = (box: Box): boolean =>
    box.x < pLeft ||
    box.x + box.w > pRight ||
    box.y < pTop ||
    box.y + box.h > pBottom ||
    captionBoxes.some((caption) => boxesHit(box, caption, 2)) ||
    any(obsStrips, box.y - 2, box.y + box.h + 2, (o) => boxesHit(box, o, 2));

  // Check if leader hits static obstacles (dots or range bars of OTHER bags)
  const leaderHitsStatic = (owner: number, l: Line): boolean =>
    any(
      obsStrips,
      ...span(l),
      (o) => o.owner !== owner && (o.isDot ? segDistPt(l, o.cx, o.cy) <= o.r + 2.2 : segHitsBox(l, o, 1.0)),
    );

  // Leave room for the 3.5 px text halo, half the pointer stroke and coordinate rounding.
  const blocked = (box: Box, leader: Line | null): boolean =>
    any(labelStrips, box.y - 2, box.y + box.h + 2, (other) => boxesHit(box, other, 1.5)) ||
    any(leaderStrips, box.y - 2, box.y + box.h + 2, (l) => segHitsBox(l, box, 3.5)) ||
    (!!leader &&
      (any(labelStrips, ...span(leader), (other) => segHitsBox(leader, other, 3.5)) ||
        any(leaderStrips, ...span(leader), (l) => segsNear(leader, l, 2.2))));

  // Candidate generator for a single bag
  // Shorter phone pointers need more choices near the mark than at the edge.
  const radii =
    zoomed || plot.width <= 500
      ? [15, 20, 25, 30, 35, 43, 51, 62, 73, 87, 100]
      : Array.from({ length: 28 }, (_, i) => 15 + i * 6);
  const lineH = Math.ceil(fontSize * 1.18);
  // Angles in radians: horizontal first, then shallow diagonals, then steeper, then vertical
  const baseAnglesRight = [0, -0.24, 0.24, -0.52, 0.52, -0.85, 0.85, -1.25, 1.25, -Math.PI / 2, Math.PI / 2];
  const baseAnglesLeft = baseAnglesRight.map((angle, i) => (i < 9 ? Math.PI - angle : angle));
  const verticalAngles = [-Math.PI / 2, Math.PI / 2, -1.3, 1.3, -1.84, 1.84];

  function buildCandidate(
    a: Anchor,
    lines: string[],
    w: number,
    dx: number,
    dy: number,
    adjacent: boolean,
    forceAlign?: "left" | "right" | "center",
  ): CandResult {
    const cx = a.x + dx;
    const cy = a.y + dy;
    const totalH = lines.length === 1 ? boxH : lineH * lines.length + 3;
    const curHalfH = totalH / 2;
    const align = forceAlign ?? (Math.abs(dx) < 6 && Math.abs(dy) >= 12 ? "center" : dx >= 0 ? "left" : "right");
    const [bx, lx] =
      align === "center" ? [cx - w / 2, cx] : align === "left" ? [cx, cx + 3] : ([cx - w, cx - 3] as const);
    const by = cy - curHalfH;
    const ly = lines.length === 1 ? cy + baselineOffset : by + fontSize + 1;
    const box: Box = { x: bx, y: by, w, h: totalH };

    // Target edge on label box
    const tx = align === "left" ? bx - 2 : align === "right" ? bx + w + 2 : cx;
    const ty = align === "center" ? (dy < 0 ? by + totalH + 2 : by - 2) : cy;
    const beside = adjacent || Math.hypot(tx - a.x, ty - a.y) <= 6;
    return { box, x: lx, y: ly, lines, align, leader: beside ? null : { x1: a.x, y1: a.y, x2: tx, y2: ty } };
  }

  // An adjacent name must read as belonging to its own mark.
  const boxCloserToOther = (owner: number, a: Anchor, box: Box, hasLeader: boolean): boolean => {
    const distBoxPt = (px: number, py: number) =>
      Math.hypot(Math.max(box.x - px, px - (box.x + box.w), 0), Math.max(box.y - py, py - (box.y + box.h), 0));
    const ownDist = distBoxPt(a.x, a.y);
    const checkRadius = (hasLeader ? 10 : ownDist + 4) + 8;
    return any(obsStrips, box.y - checkRadius, box.y + box.h + checkRadius, (o) => {
      if (o.owner === owner || !o.isDot) return false;
      const dOther = distBoxPt(o.cx, o.cy) - o.r;
      return hasLeader ? dOther < 8 : dOther <= ownDist - a.r + 3;
    });
  };

  function findSlotForBag({ sb, anchors, variants }: (typeof spots)[number]): CandResult | null {
    const owner = sb.bag.idx;
    const preferRight = sb.x >= (pLeft + pRight) * 0.31;
    const sideOrder: (-1 | 1)[] = preferRight ? [1, -1] : [-1, 1];

    for (const { lines, w } of variants) {
      for (const a of anchors)
        for (const dir of sideOrder) {
          if (a.verticalOnly || (a.forceDirX && a.forceDirX !== dir)) continue;
          const cand = buildCandidate(a, lines, w, dir * (a.r + 5), 0, true);
          if (!boxHitsStatic(cand.box) && !boxCloserToOther(owner, a, cand.box, false) && !blocked(cand.box, null))
            return cand;
        }
      // Start with short pointers and keep them on the open side of a crowded range.
      for (const r of radii) {
        const anchorLimit = r > 120 ? Math.min(4, anchors.length) : anchors.length;
        for (let ai = 0; ai < anchorLimit; ai++) {
          const a = anchors[ai];
          if (!a) continue;
          const angleLists = a.verticalOnly
            ? [verticalAngles]
            : sideOrder
                .filter((dir) => !a.forceDirX || a.forceDirX === dir)
                .map((dir, i) => {
                  const angles = dir > 0 ? baseAnglesRight : baseAnglesLeft;
                  // The last two, straight up and down, are the same on both sides.
                  return i ? angles.slice(0, 9) : angles;
                });

          for (const angles of angleLists) {
            for (const [angIdx, ang] of angles.entries()) {
              if (r > 135 && !a.verticalOnly && angIdx > 4) break;
              const dx = Math.cos(ang) * r;
              const dy = Math.sin(ang) * r;
              // For vertical/near-vertical leaders, try center, left, and right alignment so the label can extend into open space above/below a neighbour
              const aligns: Array<"left" | "right" | "center" | undefined> =
                Math.abs(dx) < 8 ? ["center", "left", "right"] : [undefined];
              for (const forceAlign of aligns) {
                const cand = buildCandidate(a, lines, w, dx, dy, false, forceAlign);
                if (!cand.leader || boxHitsStatic(cand.box) || boxCloserToOther(owner, a, cand.box, true)) continue;
                if (segHitsBox(cand.leader, cand.box, 1) || leaderHitsStatic(owner, cand.leader)) continue;
                if (!blocked(cand.box, cand.leader)) return cand;
              }
            }
          }
        }
      }
    }

    return null;
  }

  // On wide plots prioritise the busiest columns. On phones the outer names fit more often.
  spots.sort(
    (a, b) =>
      (plot.width > 500 ? b.crowd - a.crowd : a.crowd - b.crowd) ||
      a.anchors.length - b.anchors.length ||
      (a.sb.bag.slug < b.sb.bag.slug ? -1 : 1),
  );

  for (const spot of spots) {
    if (performance.now() - started > 12) {
      await pause();
      started = performance.now();
    }
    const res = findSlotForBag(spot);
    if (res) addPlaced({ bagIdx: spot.sb.bag.idx, ...res }, res.box);
  }

  return placed;
}
