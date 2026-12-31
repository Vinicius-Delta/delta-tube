import { describe, it, expect } from 'vitest';
import { buildMapLayout, packVector, unpackVector, videoLane, MapInput } from '../src/core';

function seeded(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

/** Three well separated topics with some noise around each. */
function sample(perTopic = 20): MapInput[] {
  const random = seeded(3);
  const noise = () => random() - 0.5;
  const topics = ['cooking', 'blender', 'music'];
  const bases = topics.map(() => Array.from({ length: 64 }, noise));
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
      expect(island.linked.length).toBe(2);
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
