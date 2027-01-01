import { describe, it, expect } from 'vitest';
import type { MapIsland, MapLayout } from '../src/core';
import {
  constellationLines,
  islandBridges,
  looseOffset,
  videosWithRays,
} from '../src/map/constellation';

/** Islands of videos on a line, joined by the given links. The last one can be the loose area. */
function layoutOf(groups: string[][], links: [string, string][], loose = false): MapLayout {
  const points: MapLayout['points'] = new Map();
  const neighbors: MapLayout['neighbors'] = new Map();
  const islands = groups.map((videoIds, index): MapIsland => {
    videoIds.forEach((id, k) => {
      points.set(id, { id, x: index * 500 + k * 10, y: (k * 7) % 5, island: index });
      neighbors.set(id, []);
    });
    const area = loose && index === groups.length - 1 ? { width: 50, height: 50 } : null;
    return { index, name: `${index}`, x: index * 500, y: 0, radius: 50, videoIds, linked: [], area };
  });
  for (const [a, b] of links) {
    neighbors.get(a)!.push({ id: b, similarity: 0.5 });
    neighbors.get(b)!.push({ id: a, similarity: 0.5 });
  }
  return { points, islands, neighbors, bounds: { minX: 0, minY: 0, maxX: 1, maxY: 1 } };
}

const ids = (prefix: string, count: number) => Array.from({ length: count }, (_, i) => `${prefix}${i}`);
const allPairs = (list: string[]) =>
  list.flatMap((a, i) => list.slice(i + 1).map((b): [string, string] => [a, b]));

describe('constellation lines', () => {
  it('joins 20 connected videos with 19 lines, all of them real links', () => {
    const videos = ids('v', 20);
    const links = allPairs(videos).filter(([a, b]) => Math.abs(+a.slice(1) - +b.slice(1)) <= 4);
    const layout = layoutOf([videos], links);
    const lines = constellationLines(layout);
    expect(lines.length).toBe(19);
    for (const [a, b] of lines) {
      expect(layout.neighbors.get(a)!.some((n) => n.id === b)).toBe(true);
    }
    const reached = new Set([videos[0]]);
    for (let i = 0; i < 20; i++) {
      for (const [a, b] of lines) if (reached.has(a) || reached.has(b)) reached.add(a).add(b);
    }
    expect(reached.size).toBe(20);
  });

  it('draws nothing between two parts that no link joins', () => {
    const videos = ids('v', 6);
    const lines = constellationLines(
      layoutOf([videos], [...allPairs(videos.slice(0, 3)), ...allPairs(videos.slice(3))])
    );
    expect(lines.length).toBe(4);
    expect(lines.some(([a, b]) => +a.slice(1) < 3 !== +b.slice(1) < 3)).toBe(false);
  });

  it('gives the same lines whatever the order of the links', () => {
    const videos = ids('v', 12);
    const links = allPairs(videos);
    expect(constellationLines(layoutOf([videos], links))).toEqual(
      constellationLines(layoutOf([videos], [...links].reverse()))
    );
  });

  it('joins a loose pair and leaves loose videos without a link alone', () => {
    const layout = layoutOf([ids('v', 3), ids('x', 4)], [['x0', 'x1']], true);
    expect(constellationLines(layout)).toEqual([['x0', 'x1']]);
  });

  it('keeps one bridge, the shortest, for each pair of related islands', () => {
    const layout = layoutOf([ids('a', 3), ids('b', 3)], [['a0', 'b2'], ['a2', 'b0'], ['a1', 'b1']]);
    expect(constellationLines(layout)).toEqual([]);
    expect(islandBridges(layout)).toEqual([['a2', 'b0']]);
  });
});

describe('rays', () => {
  it('go to the longest video, or the two longest of an island of 15 or more', () => {
    const layout = layoutOf([ids('a', 15), ids('b', 14), ids('x', 20)], [], true);
    const rays = videosWithRays(layout, (id) => +id.slice(1) * 60);
    expect([...rays].sort()).toEqual(['a13', 'a14', 'b13']);
  });

  it('do not multiply when every video has the same length', () => {
    expect(videosWithRays(layoutOf([ids('a', 10)], []), () => 60).size).toBe(1);
  });
});

describe('loose videos', () => {
  it('always move by the same small amount, each its own', () => {
    const moves = ids('video', 50).map(looseOffset);
    expect(ids('video', 50).map(looseOffset)).toEqual(moves);
    for (const { x, y } of moves) expect(Math.hypot(x, y)).toBeLessThanOrEqual(8);
    expect(new Set(moves.map(({ x, y }) => `${x},${y}`)).size).toBeGreaterThan(45);
  });
});
