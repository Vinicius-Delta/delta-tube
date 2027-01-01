/** The dive into a constellation: where things go and how the camera gets there. No drawing. */
import type { MapIsland } from '../core';
import type { Camera, Dot } from './draw';

export interface Point {
  x: number;
  y: number;
}

export interface View {
  width: number;
  height: number;
}

export const THUMB = { w: 116, h: 65 };
export const CHOSEN = { w: 216, h: 122 };
const GAP = 18;

/** Milliseconds. The dive is long on purpose; the slide keeps repeated clicks quick. */
export const TIMES = { dive: 1400, slide: 550, surface: 1050 };

// ---------- places ----------

/** Scale at which all the thumbnails of an island have room. */
export function arrivalScale(island: MapIsland, wholeScale: number): number {
  const area = island.videoIds.length * (THUMB.w + GAP) * (THUMB.h + GAP) * 1.7;
  const radius = island.area
    ? Math.max(island.area.width, island.area.height) / 2
    : island.radius;
  return Math.max(wholeScale * 2.6, Math.sqrt(area / Math.PI) / radius);
}

/** Places in map units for the thumbnails: near their stars, and none over another. */
export function spreadThumbs(
  island: MapIsland,
  homes: Map<string, Point>,
  chosen: string | null,
  scale: number
): Map<string, Point> {
  const out = island.videoIds.map((id) => {
    const home = homes.get(id)!;
    return { id, x: (home.x - island.x) * scale, y: (home.y - island.y) * scale };
  });
  const boxes = out.map(({ id }) => (id === chosen ? CHOSEN : THUMB));
  const rounds = out.length > 250 ? 250 : 800;
  for (let round = 0; round < rounds; round++) {
    let moved = false;
    for (let i = 0; i < out.length; i++) {
      for (let j = i + 1; j < out.length; j++) {
        const dx = out[j].x - out[i].x;
        const dy = out[j].y - out[i].y;
        const wantX = (boxes[i].w + boxes[j].w) / 2 + GAP;
        const wantY = (boxes[i].h + boxes[j].h) / 2 + GAP;
        const overX = wantX - Math.abs(dx);
        const overY = wantY - Math.abs(dy);
        // Half a pixel is not worth another round.
        if (overX <= 0.5 || overY <= 0.5) continue;
        moved = true;
        if (overX / wantX < overY / wantY) {
          const push = overX * 0.3 * (dx < 0 ? -1 : 1);
          out[i].x -= push;
          out[j].x += push;
        } else {
          const push = overY * 0.3 * (dy < 0 ? -1 : 1);
          out[i].y -= push;
          out[j].y += push;
        }
      }
    }
    if (!moved) break;
  }
  return new Map(
    out.map(({ id, x, y }) => [id, { x: island.x + x / scale, y: island.y + y / scale }])
  );
}

// ---------- landing ----------

/** The chosen video near the centre, leaning to the middle of its island so less is cut off. */
export function cameraOnVideo(place: Point, island: Point, scale: number, view: View): Camera {
  const lean = (from: number, to: number, room: number) =>
    from + Math.max(-room, Math.min(room, (to - from) * 0.4));
  const x = lean(place.x, island.x, (view.width * 0.22) / scale);
  const y = lean(place.y, island.y, (view.height * 0.2) / scale);
  return { scale, x: view.width / 2 - x * scale, y: view.height / 2 - y * scale };
}

/** The whole island in view. */
export function cameraOnIsland(places: Map<string, Point>, scale: number, view: View): Camera {
  const xs = [...places.values()].map((p) => p.x);
  const ys = [...places.values()].map((p) => p.y);
  const [left, right] = [Math.min(...xs), Math.max(...xs)];
  const [top, bottom] = [Math.min(...ys), Math.max(...ys)];
  const fitted = Math.min(
    scale,
    Math.max(80, view.width - 200) / (right - left + 1),
    Math.max(80, view.height - 170) / (bottom - top + 1)
  );
  return {
    scale: fitted,
    x: view.width / 2 - ((left + right) / 2) * fitted,
    y: view.height / 2 - ((top + bottom) / 2) * fitted,
  };
}

// ---------- movement ----------

export const mix = (a: number, b: number, k: number): number => a + (b - a) * k;

/** Slow at both ends, fast in the middle. */
export function ease(t: number): number {
  return t < 0.5 ? 8 * t ** 4 : 1 - (2 - 2 * t) ** 4 / 2;
}

export interface Move {
  from: Camera;
  to: Camera;
  /** The point that stays the centre of the movement, where it is and where it will be. */
  start: Point;
  end: Point;
  /** How far the camera pulls back halfway, for flights between islands. */
  lift: number;
}

export function cameraAt({ from, to, start, end, lift }: Move, e: number): Camera {
  if (e >= 1) return { ...to };
  const scale = Math.exp(
    mix(Math.log(from.scale), Math.log(to.scale), e) - lift * Math.sin(Math.PI * e)
  );
  const on = (c: Camera, p: Point) => ({ x: p.x * c.scale + c.x, y: p.y * c.scale + c.y });
  const a = on(from, start);
  const b = on(to, end);
  return {
    scale,
    x: mix(a.x, b.x, e) - mix(start.x, end.x, e) * scale,
    y: mix(a.y, b.y, e) - mix(start.y, end.y, e) * scale,
  };
}

/** Thumbnails appear in the second half of a dive and go early on the way back. */
export function revealAt(from: number, to: number, e: number): number {
  return mix(from, to, to > from ? Math.max(0, (e - 0.5) / 0.5) : Math.min(1, e / 0.45));
}

/** Runs one move at a time. A new one replaces the old one, and 0 ms goes straight to the end. */
export function createFlight(
  nextFrame: (step: (now: number) => void) => void = (step) => void requestAnimationFrame(step)
) {
  let current = 0;
  let active = false;
  return {
    get active() {
      return active;
    },
    start(ms: number, onFrame: (t: number) => void): void {
      const mine = ++current;
      // Counted from the first frame, so slow preparation does not eat the start of the move.
      let began: number | null = null;
      const step = (now: number) => {
        if (mine !== current) return;
        began ??= now;
        const t = ms > 0 ? Math.min(1, (now - began) / ms) : 1;
        active = t < 1;
        onFrame(t);
        if (t < 1) nextFrame(step);
      };
      active = true;
      if (ms > 0) nextFrame(step);
      else step(0);
    },
    cancel(): void {
      current++;
      active = false;
    },
  };
}

// ---------- keyboard ----------

export const ARROWS: Record<string, [number, number]> = {
  ArrowRight: [1, 0],
  ArrowLeft: [-1, 0],
  ArrowDown: [0, 1],
  ArrowUp: [0, -1],
};

/** The nearest video on that side, preferring those straight ahead. */
export function nextVideo(from: Dot, dots: Dot[], [wx, wy]: [number, number]): Dot | undefined {
  let best: Dot | undefined;
  let lowest = Infinity;
  for (const dot of dots) {
    const ahead = (dot.x - from.x) * wx + (dot.y - from.y) * wy;
    const aside = Math.abs((dot.x - from.x) * wy) + Math.abs((dot.y - from.y) * wx);
    if (ahead <= 0 || aside > ahead * 1.6) continue;
    const cost = ahead + aside * 1.5;
    if (cost < lowest) {
      lowest = cost;
      best = dot;
    }
  }
  return best;
}
