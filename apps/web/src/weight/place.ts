export interface BuildPt {
  litres: number;
  grams: number;
  imperial: string;
  fabricIdx: number;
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
  fabricIdx: number;
  isMain: boolean;
  litres: number;
  grams: number;
}

export interface ScreenBag {
  bag: BagRecord;
  active: boolean; // matches current filter
  visible: boolean; // intersects current viewport
  /** Screen x after deterministic micro-lane separation (same-volume overlaps only). */
  x: number;
  /** True screen x without lane offset. */
  rawX: number;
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
  text: string;
  lines: string[];
  x: number; // text anchor x
  y: number; // first-line baseline y
  lineHeight: number;
  align: "left" | "right" | "center";
  box: Box;
  /** Leader from anchor on bag (x1,y1) to edge near label (x2,y2), or null if adjacent. */
  leader: { x1: number; y1: number; x2: number; y2: number; onBar: boolean; ax: number; ay: number } | null;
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
  plot: PlotRect,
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
      visible: false,
      x: rawX,
      rawX,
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
  const xMin = plot.left - 12;
  const xMax = plot.right + 12;
  const yMin = plot.top - 12;
  const yMax = plot.bottom + 12;

  for (const sb of screenBags) {
    const b = sb.bag;
    const seen = new Set<string>();
    const dots: ScreenDot[] = [];
    for (const [j, pt] of b.builds.entries()) {
      const dx = pt.litres === b.minL ? sb.x : xOf(pt.litres);
      const dy = yOf(pt.grams);
      const key = `${Math.round(dx * 2)}:${Math.round(dy * 2)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      dots.push({
        x: dx,
        y: dy,
        r: j === 0 ? (compact ? 4.9 : MAIN_R) : SUB_R,
        fabricIdx: pt.fabricIdx,
        isMain: j === 0,
        litres: pt.litres,
        grams: pt.grams,
      });
    }
    sb.dots = dots;
    sb.visible = sb.x >= xMin && sb.x <= xMax && sb.yBot >= yMin && sb.yTop <= yMax;
  }

  return screenBags;
}

// Fast geometry helpers
function boxesHit(a: Box, b: Box, pad = 0): boolean {
  return a.x - pad < b.x + b.w && b.x - pad < a.x + a.w && a.y - pad < b.y + b.h && b.y - pad < a.y + a.h;
}

function segHitsBox(x1: number, y1: number, x2: number, y2: number, b: Box, pad: number): boolean {
  const bx1 = b.x - pad;
  const bx2 = b.x + b.w + pad;
  const by1 = b.y - pad;
  const by2 = b.y + b.h + pad;
  if (Math.max(x1, x2) < bx1 || Math.min(x1, x2) > bx2 || Math.max(y1, y2) < by1 || Math.min(y1, y2) > by2) {
    return false;
  }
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
  return clip(-dx, x1 - bx1) && clip(dx, bx2 - x1) && clip(-dy, y1 - by1) && clip(dy, by2 - y1) && t0 <= t1;
}

function segDistPt(x1: number, y1: number, x2: number, y2: number, px: number, py: number): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len2 = dx * dx + dy * dy;
  if (len2 < 1e-6) return Math.hypot(px - x1, py - y1);
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / len2));
  return Math.hypot(x1 + t * dx - px, y1 + t * dy - py);
}

function segsNear(
  ax1: number,
  ay1: number,
  ax2: number,
  ay2: number,
  bx1: number,
  by1: number,
  bx2: number,
  by2: number,
  pad = 2,
): boolean {
  if (
    Math.max(ax1, ax2) + pad < Math.min(bx1, bx2) ||
    Math.max(bx1, bx2) + pad < Math.min(ax1, ax2) ||
    Math.max(ay1, ay2) + pad < Math.min(by1, by2) ||
    Math.max(by1, by2) + pad < Math.min(ay1, ay2)
  ) {
    return false;
  }
  const ccw = (p1x: number, p1y: number, p2x: number, p2y: number, p3x: number, p3y: number) =>
    (p2x - p1x) * (p3y - p1y) - (p2y - p1y) * (p3x - p1x);
  const d1 = ccw(ax1, ay1, ax2, ay2, bx1, by1);
  const d2 = ccw(ax1, ay1, ax2, ay2, bx2, by2);
  const d3 = ccw(bx1, by1, bx2, by2, ax1, ay1);
  const d4 = ccw(bx1, by1, bx2, by2, ax2, ay2);
  if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) {
    return true;
  }
  return (
    segDistPt(ax1, ay1, ax2, ay2, bx1, by1) <= pad ||
    segDistPt(ax1, ay1, ax2, ay2, bx2, by2) <= pad ||
    segDistPt(bx1, by1, bx2, by2, ax1, ay1) <= pad ||
    segDistPt(bx1, by1, bx2, by2, ax2, ay2) <= pad
  );
}

interface Anchor {
  x: number;
  y: number;
  onBar: boolean;
  r: number;
  /** If restricted to outward half-plane (from a close neighbour), dirX is -1 or +1, else 0. */
  forceDirX: -1 | 0 | 1;
  /** True if close neighbours sit on BOTH left and right (allow vertical escape only). */
  verticalOnly: boolean;
}

interface CandResult {
  box: Box;
  lx: number;
  ly: number;
  lines: string[];
  lineHeight: number;
  align: "left" | "right" | "center";
  leader: PlacedLabel["leader"];
}

export function wrapTwoLines(text: string): [string, string] | null {
  if (text.length < 9 || !text.includes(" ")) return null;
  const mid = text.length / 2;
  let best = -1;
  let bestDist = Infinity;
  for (let i = 0; i < text.length; i++) {
    if (text[i] === " ") {
      const d = Math.abs(i - mid);
      if (d < bestDist) {
        bestDist = d;
        best = i;
      }
    }
  }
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
): Promise<PlacedLabel[]> {
  const activeBags = screenBags.filter((sb) => sb.active && sb.visible);
  if (activeBags.length === 0) return [];

  const boxH = Math.ceil(fontSize + 4);

  const baselineOffset = Math.round(fontSize * 0.36);
  const maxReach = plot.width > 500 ? 180 : 100;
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

  const obsStrips: ObsBox[][] = Array.from({ length: nStrips }, () => []);
  const addObs = (o: ObsBox) => {
    const s0 = stripOf(o.y - 4);
    const s1 = stripOf(o.y + o.h + 4);
    for (let s = s0; s <= s1; s++) obsStrips[s]?.push(o);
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

  // Helper: check if an anchor point is unambiguously bag `owner`'s
  const checkAnchor = (
    owner: number,
    ax: number,
    ay: number,
  ): { ok: boolean; forceDirX: -1 | 0 | 1; verticalOnly: boolean } => {
    if (ax < pLeft || ax > pRight || ay < pTop || ay > pBottom) {
      return { ok: false, forceDirX: 0, verticalOnly: false };
    }
    const s0 = stripOf(ay - 14);
    const s1 = stripOf(ay + 14);
    let closeLeft = false;
    let closeRight = false;
    for (let s = s0; s <= s1; s++) {
      for (const o of obsStrips[s] ?? []) {
        if (o.owner === owner) continue;
        if (o.isDot) {
          const dist = Math.hypot(ax - o.cx, ay - o.cy);
          // Strict rejection if touching/overlapping another dot's visual halo
          if (dist < o.r + 3) return { ok: false, forceDirX: 0, verticalOnly: false };
          // If close (e.g. micro-lane pair at 10.5 px centre-to-centre), force outward escape
          if (dist < o.r + 7) {
            if (o.cx < ax - 0.5) closeLeft = true;
            else if (o.cx > ax + 0.5) closeRight = true;
            else return { ok: false, forceDirX: 0, verticalOnly: false };
          }
        } else {
          // Another bag's range bar
          if (ax >= o.x - 1.5 && ax <= o.x + o.w + 1.5 && ay >= o.y - 1.5 && ay <= o.y + o.h + 1.5) {
            return { ok: false, forceDirX: 0, verticalOnly: false };
          }
          if (Math.abs(ax - o.cx) < BAR_HALF + 11 && ay >= o.y - 3 && ay <= o.y + o.h + 3) {
            if (o.cx < ax - 0.5) closeLeft = true;
            else if (o.cx > ax + 0.5) closeRight = true;
          }
        }
      }
    }
    if (closeLeft && closeRight) return { ok: true, forceDirX: 0, verticalOnly: true };
    return { ok: true, forceDirX: closeLeft ? 1 : closeRight ? -1 : 0, verticalOnly: false };
  };

  // Build valid anchors for each active bag (lightest dot, heaviest dot, build dots, plus points along range bar!)
  const bagAnchors = new Map<number, Anchor[]>();
  const bagWidths = new Map<number, number>();
  const bagWrapped = new Map<number, { lines: string[]; w: number } | null>();
  const crowdCount = new Map<number, number>();

  for (const sb of activeBags) {
    const owner = sb.bag.idx;
    const text = sb.bag.shortName || sb.bag.fullName;
    bagWidths.set(owner, Math.ceil(measureText(text)) + 6);
    const wrapped = wrapTwoLines(text);
    bagWrapped.set(
      owner,
      wrapped ? { lines: wrapped, w: Math.ceil(Math.max(measureText(wrapped[0]), measureText(wrapped[1]))) + 6 } : null,
    );

    const anchors: Anchor[] = [];
    const seenY = new Set<number>();
    const tryPush = (ax: number, ay: number, onBar: boolean, r: number) => {
      const ky = Math.round(ay / 8);
      if (onBar && seenY.has(ky)) return;
      const res = checkAnchor(owner, ax, ay);
      if (!res.ok) return;
      seenY.add(ky);
      anchors.push({ x: ax, y: ay, onBar, r, forceDirX: res.forceDirX, verticalOnly: res.verticalOnly });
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

    bagAnchors.set(owner, anchors);

    // Measure local crowding within 55 px to prioritize trapped bags first
    let crowd = 0;
    const s0 = stripOf(sb.yTop - 55);
    const s1 = stripOf(sb.yBot + 55);
    for (let s = s0; s <= s1; s++) {
      for (const o of obsStrips[s] ?? []) {
        if (o.owner !== owner && Math.abs(o.cx - sb.x) < 60) crowd++;
      }
    }
    if (
      plot.width > 500 &&
      !sb.hasRange &&
      activeBags.some(
        (other) => other.hasRange && Math.abs(other.x - sb.x) < 13 && other.yTop < sb.yTop && other.yBot > sb.yBot,
      )
    )
      crowd += 1000;
    crowdCount.set(owner, crowd);
  }

  // Placed structures (indexed by Y strip for fast collision queries)
  const placed: PlacedLabel[] = [];
  const labelStrips: Box[][] = Array.from({ length: nStrips }, () => []);
  const leaderStrips: NonNullable<PlacedLabel["leader"]>[][] = Array.from({ length: nStrips }, () => []);

  const addPlaced = (lbl: PlacedLabel): number => {
    const idx = placed.length;
    placed.push(lbl);
    const s0 = stripOf(lbl.box.y - 3);
    const s1 = stripOf(lbl.box.y + lbl.box.h + 3);
    for (let s = s0; s <= s1; s++) labelStrips[s]?.push(lbl.box);
    if (lbl.leader) {
      const ls0 = stripOf(Math.min(lbl.leader.y1, lbl.leader.y2) - 4);
      const ls1 = stripOf(Math.max(lbl.leader.y1, lbl.leader.y2) + 4);
      for (let s = ls0; s <= ls1; s++) leaderStrips[s]?.push(lbl.leader);
    }
    return idx;
  };

  // Check if box hits static obstacles (captions, dots, range bars)
  const boxHitsStatic = (box: Box): boolean => {
    if (box.x < pLeft || box.x + box.w > pRight || box.y < pTop || box.y + box.h > pBottom) return true;
    for (const caption of captionBoxes) {
      if (boxesHit(box, caption, 2)) return true;
    }
    const s0 = stripOf(box.y - 2);
    const s1 = stripOf(box.y + box.h + 2);
    for (let s = s0; s <= s1; s++) {
      for (const o of obsStrips[s] ?? []) {
        if (boxesHit(box, o, 2)) return true;
      }
    }
    return false;
  };

  // Check if leader hits static obstacles (dots or range bars of OTHER bags)
  const leaderHitsStatic = (owner: number, x1: number, y1: number, x2: number, y2: number): boolean => {
    const s0 = stripOf(Math.min(y1, y2) - 4);
    const s1 = stripOf(Math.max(y1, y2) + 4);
    for (let s = s0; s <= s1; s++) {
      for (const o of obsStrips[s] ?? []) {
        if (o.owner === owner) continue;
        if (o.isDot) {
          if (segDistPt(x1, y1, x2, y2, o.cx, o.cy) <= o.r + 2.2) return true;
        } else {
          if (segHitsBox(x1, y1, x2, y2, o, 1.0)) return true;
        }
      }
    }
    return false;
  };

  const blocked = (box: Box, leader: PlacedLabel["leader"]): boolean => {
    const bs0 = stripOf(box.y - 2);
    const bs1 = stripOf(box.y + box.h + 2);
    for (let s = bs0; s <= bs1; s++) {
      for (const other of labelStrips[s] ?? []) {
        if (boxesHit(box, other, 1.5)) {
          return true;
        }
      }
      for (const l of leaderStrips[s] ?? []) {
        if (segHitsBox(l.x1, l.y1, l.x2, l.y2, box, 2)) {
          return true;
        }
      }
    }

    if (leader) {
      const ls0 = stripOf(Math.min(leader.y1, leader.y2) - 4);
      const ls1 = stripOf(Math.max(leader.y1, leader.y2) + 4);
      for (let s = ls0; s <= ls1; s++) {
        for (const other of labelStrips[s] ?? []) {
          if (segHitsBox(leader.x1, leader.y1, leader.x2, leader.y2, other, 2)) {
            return true;
          }
        }
        for (const ol of leaderStrips[s] ?? []) {
          if (segsNear(leader.x1, leader.y1, leader.x2, leader.y2, ol.x1, ol.y1, ol.x2, ol.y2, 2.2)) {
            return true;
          }
        }
      }
    }

    return false;
  };

  // Candidate generator for a single bag
  const plotMidX = (pLeft + pRight) / 2;
  const radii = [15, 23, 34, 51, 73, 87, 100, 125, 158, 180].filter((r) => r <= maxReach);
  const lineH = Math.ceil(fontSize * 1.18);
  // Angles in radians: horizontal first, then shallow diagonals, then steeper, then vertical
  const baseAnglesRight = [0, -0.24, 0.24, -0.52, 0.52, -0.85, 0.85, -1.25, 1.25, -Math.PI / 2, Math.PI / 2];
  const baseAnglesLeft = [
    Math.PI,
    Math.PI + 0.24,
    Math.PI - 0.24,
    Math.PI + 0.52,
    Math.PI - 0.52,
    Math.PI + 0.85,
    Math.PI - 0.85,
    Math.PI + 1.25,
    Math.PI - 1.25,
    -Math.PI / 2,
    Math.PI / 2,
  ];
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
    let align: "left" | "right" | "center";
    let bx: number;
    let lx: number;
    if (forceAlign) {
      align = forceAlign;
    } else if (Math.abs(dx) < 6 && Math.abs(dy) >= 12) {
      align = "center";
    } else if (dx >= 0) {
      align = "left";
    } else {
      align = "right";
    }
    if (align === "center") {
      bx = cx - w / 2;
      lx = cx;
    } else if (align === "left") {
      bx = cx;
      lx = cx + 3;
    } else {
      bx = cx - w;
      lx = cx - 3;
    }
    const by = cy - curHalfH;
    const ly = lines.length === 1 ? cy + baselineOffset : by + fontSize + 1;
    const box: Box = { x: bx, y: by, w, h: totalH };

    if (adjacent) {
      return { box, lx, ly, lines, lineHeight: lineH, align, leader: null };
    }

    // Target edge on label box
    const tx = align === "left" ? bx - 2 : align === "right" ? bx + w + 2 : cx;
    const ty = align === "center" ? (dy < 0 ? by + totalH : by) : cy;
    const vx = tx - a.x;
    const vy = ty - a.y;
    const dist = Math.hypot(vx, vy);
    const startOff = 0;
    if (dist <= 6) {
      return { box, lx, ly, lines, lineHeight: lineH, align, leader: null };
    }
    const ux = vx / dist;
    const uy = vy / dist;
    return {
      box,
      lx,
      ly,
      lines,
      lineHeight: lineH,
      align,
      leader: {
        x1: a.x + ux * startOff,
        y1: a.y + uy * startOff,
        x2: tx,
        y2: ty,
        onBar: a.onBar,
        ax: a.x,
        ay: a.y,
      },
    };
  }

  // Rule B: Ensure a label box never sits closer to another bag's mark than to its own anchor (when adjacent/short)
  const boxCloserToOther = (owner: number, a: Anchor, box: Box, hasLeader: boolean): boolean => {
    const distBoxPt = (px: number, py: number) =>
      Math.hypot(Math.max(box.x - px, px - (box.x + box.w), 0), Math.max(box.y - py, py - (box.y + box.h), 0));
    const ownDist = distBoxPt(a.x, a.y);
    const checkRadius = hasLeader ? 10 : ownDist + 4;
    const s0 = stripOf(box.y - checkRadius - 8);
    const s1 = stripOf(box.y + box.h + checkRadius + 8);
    for (let s = s0; s <= s1; s++) {
      for (const o of obsStrips[s] ?? []) {
        if (o.owner === owner || !o.isDot) continue;
        const dOther = distBoxPt(o.cx, o.cy) - o.r;
        if (!hasLeader && dOther <= ownDist - a.r + 3) return true;
        if (hasLeader && dOther < 8) return true;
      }
    }
    return false;
  };

  function findSlotForBag(sb: ScreenBag): CandResult | null {
    const owner = sb.bag.idx;
    const anchors = bagAnchors.get(owner);
    if (!anchors || anchors.length === 0) return null;
    const text = sb.bag.shortName || sb.bag.fullName;
    const w1 = bagWidths.get(owner) ?? Infinity;
    const wrap = bagWrapped.get(owner);
    const variants: Array<{ lines: string[]; w: number }> = wrap
      ? [{ lines: [text], w: w1 }, wrap]
      : [{ lines: [text], w: w1 }];

    const preferRight = sb.x >= plotMidX * 0.62;
    const sideOrder: (-1 | 1)[] = preferRight ? [1, -1] : [-1, 1];

    for (const { lines, w } of variants) {
      for (const a of anchors)
        for (const dir of sideOrder) {
          if (a.verticalOnly || (a.forceDirX && a.forceDirX !== dir)) continue;
          const cand = buildCandidate(a, lines, w, dir * (a.r + 5), 0, true);
          if (!boxHitsStatic(cand.box) && !boxCloserToOther(owner, a, cand.box, false) && !blocked(cand.box, null))
            return cand;
        }
      // Tier 1 & 2: Radial leaders expanding outward across anchors (shortest radius first!)
      // Rule A: Strict outward half-plane when a lane neighbour sits close (`forceDirX`), never jumping across it!
      for (const r of radii) {
        const anchorLimit = r > 120 ? Math.min(4, anchors.length) : anchors.length;
        for (let ai = 0; ai < anchorLimit; ai++) {
          const a = anchors[ai];
          if (!a) continue;
          const angleLists = a.verticalOnly
            ? [verticalAngles]
            : a.forceDirX === 1
              ? [baseAnglesRight]
              : a.forceDirX === -1
                ? [baseAnglesLeft]
                : preferRight
                  ? [baseAnglesRight, baseAnglesLeft]
                  : [baseAnglesLeft, baseAnglesRight];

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
                if (
                  cand.leader &&
                  leaderHitsStatic(owner, cand.leader.x1, cand.leader.y1, cand.leader.x2, cand.leader.y2)
                ) {
                  continue;
                }
                if (!blocked(cand.box, cand.leader)) return cand;
              }
            }
          }
        }
      }
    }

    return null;
  }

  // Order bags: most crowded & fewest anchors first (trapped bags claim scarce escape corridors before open-space bags)
  const ordered = [...activeBags].sort((a, b) => {
    const ca = crowdCount.get(a.bag.idx) ?? 0;
    const cb = crowdCount.get(b.bag.idx) ?? 0;
    if (cb !== ca) return plot.width > 500 ? cb - ca : ca - cb;
    const aa = bagAnchors.get(a.bag.idx)?.length ?? 0;
    const ab = bagAnchors.get(b.bag.idx)?.length ?? 0;
    if (aa !== ab) return aa - ab;
    return a.bag.slug < b.bag.slug ? -1 : 1;
  });

  for (const sb of ordered) {
    if (performance.now() - started > 12) {
      await pause();
      started = performance.now();
    }
    const res = findSlotForBag(sb);
    if (res) {
      addPlaced({
        bagIdx: sb.bag.idx,
        text: sb.bag.shortName || sb.bag.fullName,
        lines: res.lines,
        x: res.lx,
        y: res.ly,
        lineHeight: res.lineHeight,
        align: res.align,
        box: res.box,
        leader: res.leader,
      });
    }
  }

  return placed;
}
