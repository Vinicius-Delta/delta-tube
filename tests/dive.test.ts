import { describe, it, expect } from 'vitest';
import type { MapIsland } from '../src/core';
import {
  arrivalScale,
  ARROWS,
  cameraAt,
  cameraOnIsland,
  cameraOnVideo,
  CHOSEN,
  createFlight,
  ease,
  nextVideo,
  revealAt,
  spreadThumbs,
  THUMB,
  Move,
  Point,
} from '../src/map/dive';
import type { Dot } from '../src/map/draw';

/** An island shaped like the real ones: videos on a sunflower spiral. */
function islandOf(count: number): { island: MapIsland; homes: Map<string, Point> } {
  const radius = 10 * Math.sqrt(count) + 16;
  const homes = new Map<string, Point>();
  for (let i = 0; i < count; i++) {
    const r = (radius - 12) * Math.sqrt((i + 0.5) / count);
    homes.set(`v${i}`, { x: 300 + r * Math.cos(i * 2.4), y: -90 + r * Math.sin(i * 2.4) });
  }
  const videoIds = [...homes.keys()];
  return {
    homes,
    island: { index: 0, name: 'x', x: 300, y: -90, radius, videoIds, linked: [], area: null },
  };
}

describe('thumbnail places', () => {
  for (const count of [8, 33, 120, 300]) {
    for (const chosen of [null, 'v3']) {
      it(`never overlap in an island of ${count}${chosen ? ' with a chosen video' : ''}`, () => {
        const { island, homes } = islandOf(count);
        const scale = arrivalScale(island, 1);
        const places = [...spreadThumbs(island, homes, chosen, scale)];
        const box = (id: string) => (id === chosen ? CHOSEN : THUMB);
        let overlaps = 0;
        places.forEach(([a, p], i) => {
          for (const [b, q] of places.slice(i + 1)) {
            const x = Math.abs(p.x - q.x) * scale < (box(a).w + box(b).w) / 2;
            const y = Math.abs(p.y - q.y) * scale < (box(a).h + box(b).h) / 2;
            if (x && y) overlaps++;
          }
        });
        expect(overlaps).toBe(0);
      });
    }
  }
});

describe('landing', () => {
  const view = { width: 900, height: 700 };

  it('shows the chosen video in full, even at the edge of a large island', () => {
    const { island, homes } = islandOf(120);
    const scale = arrivalScale(island, 1);
    for (const id of ['v0', 'v60', 'v119']) {
      const place = spreadThumbs(island, homes, id, scale).get(id)!;
      const camera = cameraOnVideo(place, island, scale, view);
      const x = place.x * camera.scale + camera.x;
      const y = place.y * camera.scale + camera.y;
      expect(x - CHOSEN.w / 2).toBeGreaterThan(0);
      expect(x + CHOSEN.w / 2).toBeLessThan(view.width);
      expect(y - CHOSEN.h / 2).toBeGreaterThan(0);
      expect(y + CHOSEN.h / 2).toBeLessThan(view.height);
    }
  });

  it('frames every video of an island', () => {
    const { island, homes } = islandOf(120);
    const depth = arrivalScale(island, 1);
    const places = spreadThumbs(island, homes, null, depth);
    const camera = cameraOnIsland(places, depth, view);
    for (const p of places.values()) {
      const x = p.x * camera.scale + camera.x;
      const y = p.y * camera.scale + camera.y;
      expect(x > 0 && x < view.width && y > 0 && y < view.height).toBe(true);
    }
  });
});

describe('camera move', () => {
  const move: Move = {
    from: { scale: 1.3, x: 40, y: -20 },
    to: { scale: 5.7, x: -900, y: 310 },
    start: { x: 120, y: 80 },
    end: { x: 131, y: 77 },
    lift: 0,
  };

  it('starts where the camera is and ends at the exact target', () => {
    const first = cameraAt(move, 0);
    expect(first.scale).toBeCloseTo(1.3);
    expect(first.x).toBeCloseTo(40);
    expect(first.y).toBeCloseTo(-20);
    expect(cameraAt(move, ease(1))).toEqual(move.to);
  });

  it('keeps the clicked star on a straight path', () => {
    const at = (e: number) => {
      const c = cameraAt(move, e);
      const x = move.start.x + (move.end.x - move.start.x) * e;
      return x * c.scale + c.x;
    };
    expect(at(0.5)).toBeCloseTo((at(0) + (move.end.x * 5.7 - 900)) / 2);
  });

  it('pulls back halfway only between islands', () => {
    expect(cameraAt({ ...move, lift: 0.7 }, 0.5).scale).toBeLessThan(cameraAt(move, 0.5).scale);
  });

  it('shows thumbnails in the second half', () => {
    expect(revealAt(0, 1, 0.5)).toBe(0);
    expect(revealAt(0, 1, 1)).toBe(1);
    expect(revealAt(1, 0, 0.45)).toBe(0);
  });
});

describe('flight', () => {
  function fakeFrames() {
    let time = 0;
    let waiting: ((now: number) => void)[] = [];
    return {
      next: (step: (now: number) => void) => void waiting.push(step),
      advance(ms: number) {
        time += ms;
        const due = waiting;
        waiting = [];
        due.forEach((step) => step(time));
      },
    };
  }

  it('runs to the end and then stops', () => {
    const { next, advance } = fakeFrames();
    const flight = createFlight(next);
    const seen: number[] = [];
    flight.start(1000, (t) => seen.push(t));
    expect(flight.active).toBe(true);
    advance(300);
    advance(500);
    advance(700);
    advance(100);
    expect(seen).toEqual([0, 0.5, 1]);
    expect(flight.active).toBe(false);
  });

  it('drops the old move when a new one starts', () => {
    const { next, advance } = fakeFrames();
    const flight = createFlight(next);
    const seen: string[] = [];
    flight.start(1000, () => seen.push('old'));
    advance(100);
    flight.start(100, () => seen.push('new'));
    advance(100);
    advance(1000);
    advance(1000);
    expect(seen).toEqual(['old', 'new', 'new']);
  });

  it('ends at once without time, and never after a cancel', () => {
    const { next, advance } = fakeFrames();
    const flight = createFlight(next);
    const seen: number[] = [];
    flight.start(0, (t) => seen.push(t));
    expect(seen).toEqual([1]);
    expect(flight.active).toBe(false);
    flight.start(100, (t) => seen.push(t));
    flight.cancel();
    advance(200);
    expect(seen).toEqual([1]);
  });
});

describe('arrow keys', () => {
  const dot = (id: string, x: number, y: number): Dot => ({ id, x, y, r: 3, lane: 'none' });
  const from = dot('a', 0, 0);
  const dots = [from, dot('near', 10, 2), dot('far', 40, 0), dot('up', 1, -12)];

  it('go to the nearest video on that side, or nowhere', () => {
    expect(nextVideo(from, dots, ARROWS.ArrowRight)?.id).toBe('near');
    expect(nextVideo(from, dots, ARROWS.ArrowUp)?.id).toBe('up');
    expect(nextVideo(from, dots, ARROWS.ArrowLeft)).toBeUndefined();
  });
});
