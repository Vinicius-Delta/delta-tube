/** What the sky is made of: pure functions of the layout, with no drawing. */
import type { MapLayout } from '../core';

export type Line = [string, string];

interface Link {
  a: string;
  b: string;
  length: number;
}

/** Real links only, each pair once, the shortest first. Ties are settled by id. */
function sortedLinks(layout: MapLayout): Link[] {
  const links = new Map<string, Link>();
  layout.neighbors.forEach((near, from) => {
    const p = layout.points.get(from);
    for (const { id: to } of near) {
      const q = layout.points.get(to);
      if (!p || !q) continue;
      const [a, b] = from < to ? [from, to] : [to, from];
      links.set(`${a}|${b}`, { a, b, length: Math.hypot(p.x - q.x, p.y - q.y) });
    }
  });
  return [...links.values()].sort(
    (m, n) => m.length - n.length || (m.a === n.a ? (m.b < n.b ? -1 : 1) : m.a < n.a ? -1 : 1)
  );
}

const islandOf = (layout: MapLayout, id: string) => layout.points.get(id)!.island;

/** The fewest, shortest links that keep the linked videos of each island together. */
export function constellationLines(layout: MapLayout): Line[] {
  const parent = new Map<string, string>();
  const root = (id: string): string => {
    let top = id;
    while (parent.has(top)) top = parent.get(top)!;
    if (top !== id) parent.set(id, top);
    return top;
  };
  const lines: Line[] = [];
  for (const { a, b } of sortedLinks(layout)) {
    if (islandOf(layout, a) !== islandOf(layout, b)) continue;
    const from = root(a);
    const to = root(b);
    if (from === to) continue;
    parent.set(from, to);
    lines.push([a, b]);
  }
  return lines;
}

/** One link, the shortest, for each pair of islands that share any. */
export function islandBridges(layout: MapLayout): Line[] {
  const bridges = new Map<string, Line>();
  for (const { a, b } of sortedLinks(layout)) {
    const key = [islandOf(layout, a), islandOf(layout, b)].sort((m, n) => m - n);
    if (key[0] !== key[1] && !bridges.has(key.join())) bridges.set(key.join(), [a, b]);
  }
  return [...bridges.values()];
}

/** The longest video of each island, or the two longest from 15 videos up. */
export function videosWithRays(layout: MapLayout, seconds: (id: string) => number): Set<string> {
  const out = new Set<string>();
  for (const { area, videoIds } of layout.islands) {
    if (area) continue;
    [...videoIds]
      .sort((a, b) => seconds(b) - seconds(a) || (a < b ? -1 : 1))
      .slice(0, videoIds.length >= 15 ? 2 : 1)
      .forEach((id) => out.add(id));
  }
  return out;
}

/** A small fixed shift, so videos without a match do not look like a grid. */
export function looseOffset(id: string): { x: number; y: number } {
  let hash = 2166136261;
  for (let i = 0; i < id.length; i++) hash = Math.imul(hash ^ id.charCodeAt(i), 16777619) >>> 0;
  // Mix the bits, or ids that differ only at the end would shift alike.
  hash = Math.imul(hash ^ (hash >>> 16), 0x85ebca6b);
  hash = (hash ^ (hash >>> 13)) >>> 0;
  const angle = ((hash & 0xffff) / 0x10000) * Math.PI * 2;
  const distance = 4 + ((hash >>> 16) / 0x10000) * 4;
  return { x: Math.cos(angle) * distance, y: Math.sin(angle) * distance };
}
