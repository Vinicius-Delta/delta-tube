import { describe, it, expect } from 'vitest';
import {
  buildMapLayout,
  packVector,
  unpackVector,
  UNMATCHED_NAME,
  videoLane,
  MapInput,
} from '../src/core';

function seeded(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

/** Three well separated topics with some noise around each. */
function sample(perTopic = 20, dims = 64): MapInput[] {
  const random = seeded(3);
  const noise = () => random() - 0.5;
  const topics = ['cooking', 'blender', 'music'];
  const bases = topics.map(() => Array.from({ length: dims }, noise));
  return topics.flatMap((theme, t) =>
    Array.from({ length: perTopic }, (_, i) => ({
      id: `${theme}-${i}`,
      theme,
      vector: unpackVector(packVector(bases[t].map((x) => x + noise() * 0.4))),
    }))
  );
}

describe('Watch Later map', () => {
  it('groups similar videos into islands named after their most common theme', () => {
    const layout = buildMapLayout(sample());
    expect(layout.islands.map((i) => i.name).sort()).toEqual(['blender', 'cooking', 'music']);
    for (const island of layout.islands) {
      expect(island.videoIds.every((id) => id.startsWith(island.name))).toBe(true);
      // Separate topics share no link, so none is offered as related.
      expect(island.linked).toEqual([]);
      expect(island.area).toBeNull();
    }
  });

  it('places every video inside its island and never overlaps islands', () => {
    const layout = buildMapLayout(sample());
    for (const point of layout.points.values()) {
      const island = layout.islands[point.island];
      expect(Math.hypot(point.x - island.x, point.y - island.y)).toBeLessThan(island.radius + 12);
    }
    for (const a of layout.islands) {
      for (const b of layout.islands) {
        if (a.index < b.index) {
          expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(a.radius + b.radius);
        }
      }
    }
  });

  it('gives the same map for the same videos and lists the closest ones', () => {
    const first = buildMapLayout(sample());
    const second = buildMapLayout(sample());
    expect(second.points.get('music-3')).toEqual(first.points.get('music-3'));
    const closest = first.neighbors.get('music-3')!;
    expect(closest.length).toBe(8);
    expect(closest.every((n) => n.id.startsWith('music-'))).toBe(true);
  });

  it('leaves videos that are like nothing else out of the islands and without links', () => {
    const random = seeded(9);
    const noise = () => random() - 0.5;
    const loners: MapInput[] = Array.from({ length: 40 }, (_, i) => ({
      id: `loner-${i}`,
      theme: 'lifestyle',
      vector: unpackVector(packVector(Array.from({ length: 64 }, noise))),
    }));
    const layout = buildMapLayout([...sample(), ...loners]);
    const real = layout.islands.filter((i) => !i.area);
    const areas = layout.islands.filter((i) => i.area);
    expect(real.map((i) => i.name).sort()).toEqual(['blender', 'cooking', 'music']);
    expect(areas.map((i) => i.name)).toEqual([UNMATCHED_NAME]);
    expect(areas[0].linked).toEqual([]);

    const linked = loners.filter((v) => layout.neighbors.get(v.id)!.length > 0);
    expect(linked.length).toBeLessThanOrEqual(4);
    expect(areas[0].videoIds.length).toBeGreaterThanOrEqual(36);
    for (const [id, near] of layout.neighbors) {
      if (!id.startsWith('loner')) {
        expect(near.length).toBe(8);
        expect(near.every((n) => n.id.split('-')[0] === id.split('-')[0])).toBe(true);
      }
    }
    // The area sits outside every island.
    const left = areas[0].x - areas[0].area!.width / 2;
    for (const island of real) expect(left).toBeGreaterThan(island.x + island.radius);
  });

  it.each([2, 3, 4])('still finds the islands of a list with only %i topics', (topics) => {
    const random = seeded(33);
    const noise = () => random() - 0.5;
    const items: MapInput[] = [];
    for (let t = 0; t < topics; t++) {
      const base = Array.from({ length: 64 }, noise);
      for (let i = 0; i < 15; i++) {
        items.push({
          id: `t${t}-${i}`,
          theme: `topic ${t}`,
          vector: unpackVector(packVector(base.map((x) => x + noise() * 0.7))),
        });
      }
    }
    const layout = buildMapLayout(items);
    expect(layout.islands.map((i) => i.name).sort()).toEqual(
      Array.from({ length: topics }, (_, t) => `topic ${t}`)
    );
    expect(layout.islands.every((i) => !i.area)).toBe(true);
  });

  it('lets a shared theme link videos that are only somewhat alike, never unrelated ones', () => {
    const random = seeded(17);
    const noise = () => random() - 0.5;
    const first = Array.from({ length: 1024 }, noise);
    // About 0.125 alike: under the minimum for any pair, over the one for a shared theme.
    const second = first.map((x) => x * 0.126 + noise());
    const other = Array.from({ length: 1024 }, noise);
    const varied: MapInput[] = Array.from({ length: 100 }, (_, i) => ({
      id: `varied-${i}`,
      theme: null,
      vector: unpackVector(packVector(Array.from({ length: 1024 }, noise))),
    }));
    const linksOf = (themes: [string | null, string | null, string | null]) => {
      const extra = [first, second, other].map((vector, i) => ({
        id: `x${i}`,
        theme: themes[i],
        vector: unpackVector(packVector(vector)),
      }));
      const { neighbors } = buildMapLayout([...varied, ...extra]);
      return extra.map((v) => neighbors.get(v.id)!.map((n) => n.id));
    };
    expect(linksOf(['gaming', 'gaming', 'gaming'])).toEqual([['x1'], ['x0'], []]);
    expect(linksOf(['gaming', 'lifestyle', 'gaming'])).toEqual([[], [], []]);
    expect(linksOf([null, null, null])).toEqual([[], [], []]);
  });

  it('keeps an isolated pair linked, side by side, outside the islands', () => {
    const random = seeded(21);
    const noise = () => random() - 0.5;
    // As many dimensions as a real embedding: with 64, unrelated vectors are alike by chance.
    const base = Array.from({ length: 1024 }, noise);
    const pair: MapInput[] = ['a', 'b'].map((id) => ({
      id: `pair-${id}`,
      theme: 'dance',
      vector: unpackVector(packVector(base.map((x) => x + noise() * 0.3))),
    }));
    const layout = buildMapLayout([...sample(20, 1024), ...pair]);
    const area = layout.islands.find((i) => i.area)!;
    expect(area.videoIds.sort()).toEqual(['pair-a', 'pair-b']);
    expect(layout.neighbors.get('pair-a')!.map((n) => n.id)).toEqual(['pair-b']);
  });

  it('copes with empty and tiny lists', () => {
    for (const n of [0, 1, 2]) {
      const layout = buildMapLayout(sample().slice(0, n));
      expect(layout.points.size).toBe(n);
      for (const p of layout.points.values()) expect(Number.isFinite(p.x + p.y)).toBe(true);
    }
  });

  it('colours a video by the first lane it qualifies for', () => {
    const goals = [{ id: 'g', name: '3D', description: '', weight: 1 }];
    const limits = { relevanceThreshold: 5, inspiringThreshold: 6, funThreshold: 6 };
    const score = { id: 'v', theme: 't', relevance: { g: 2 }, inspiring: 7, fun: 9 };
    expect(videoLane({ ...score, relevance: { g: 8 } }, goals, limits)).toBe('useful');
    expect(videoLane(score, goals, limits)).toBe('inspiring');
    expect(videoLane({ ...score, inspiring: 0 }, goals, limits)).toBe('fun');
    expect(videoLane(undefined, goals, limits)).toBe('none');
  });
});
