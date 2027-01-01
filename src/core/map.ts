/**
 * Turns video embeddings into the Watch Later map: nearest neighbours, islands
 * (communities of the neighbour graph) and 2D positions.
 *
 * Islands and positions come from the embeddings. Videos are linked only when they are
 * clearly more alike than an ordinary pair of the list; the ones without an island go
 * to a separate area. A shared theme lowers how alike two videos have to be, but never
 * links them on its own. It also names the island. Everything is deterministic: the same
 * vectors and themes always give the same map.
 */
import { maxGoalRelevance, isEligibleForFun, isEligibleForInspiring } from './sequencer';
import { Goal, ScoreRecord, Settings, Video } from './types';

export const EMBEDDING_DIMS = 1024;

export const UNMATCHED_NAME = 'No close match';

/** Lowest similarity that can ever link two videos. */
const MIN_SIMILARITY = 0.15;
const MIN_SIMILARITY_SAME_THEME = 0.1;
/** The minimum for a list too short to measure. */
const SHORT_LIST_MINIMUM = 0.2;
/** The minimum never goes above this, however spread out the list is. */
const MAX_MINIMUM = 0.5;
/** How far above an ordinary pair a link must be, in standard deviations. */
const SIMILARITY_SPREAD = 3.25;
const SIMILARITY_SPREAD_SAME_THEME = 2.5;
/** With fewer videos there is no telling what an ordinary pair is. */
const MIN_VIDEOS_FOR_SPREAD = 20;
/** Smallest group that is an island when it has no link to a larger one. */
const MIN_ISLAND = 3;

export type MapLane = 'useful' | 'inspiring' | 'fun' | 'none';

export interface MapInput {
  id: string;
  vector: Float32Array;
  theme: string | null;
}

export interface MapNeighbor {
  id: string;
  similarity: number;
}

export interface MapIsland {
  index: number;
  name: string;
  x: number;
  y: number;
  radius: number;
  videoIds: string[];
  /** Indexes of the islands most connected to this one, strongest first. */
  linked: number[];
  /** Size of the separate area for videos without an island; null for real islands. */
  area: { width: number; height: number } | null;
}

export interface MapPoint {
  id: string;
  x: number;
  y: number;
  island: number;
}

export interface MapLayout {
  points: Map<string, MapPoint>;
  islands: MapIsland[];
  /** Only videos above the minimum similarity, closest first. */
  neighbors: Map<string, MapNeighbor[]>;
  bounds: { minX: number; minY: number; maxX: number; maxY: number };
}

/** Text sent to the embedding model for one video. */
export function embeddingText(video: Video): string {
  return [video.title, video.channel, video.descriptionExcerpt.slice(0, 300)]
    .map((part) => part.trim())
    .filter(Boolean)
    .join('\n');
}

export function textHash(text: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

/**
 * Truncates a vector and stores it as base64 int8, at most about 1,400 characters per
 * video, so a few thousand videos fit in extension storage.
 */
export function packVector(values: ArrayLike<number>): string {
  const n = Math.min(values.length, EMBEDDING_DIMS);
  let max = 0;
  for (let i = 0; i < n; i++) max = Math.max(max, Math.abs(values[i]));
  const scale = max > 0 ? 127 / max : 0;
  let binary = '';
  for (let i = 0; i < n; i++) {
    binary += String.fromCharCode(Math.round(values[i] * scale) & 0xff);
  }
  return btoa(binary);
}

export function unpackVector(packed: string): Float32Array {
  const binary = atob(packed);
  const out = new Float32Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    const byte = binary.charCodeAt(i);
    out[i] = byte > 127 ? byte - 256 : byte;
  }
  return normalize(out);
}

export function videoLane(
  score: ScoreRecord | undefined,
  goals: Goal[],
  settings: Pick<Settings, 'relevanceThreshold' | 'inspiringThreshold' | 'funThreshold'>
): MapLane {
  if (!score) return 'none';
  if (goals.length > 0 && maxGoalRelevance(score, goals) >= settings.relevanceThreshold) {
    return 'useful';
  }
  if (isEligibleForInspiring(score, settings.inspiringThreshold)) return 'inspiring';
  if (isEligibleForFun(score, settings.funThreshold)) return 'fun';
  return 'none';
}

function normalize(v: Float32Array): Float32Array {
  let sum = 0;
  for (let i = 0; i < v.length; i++) sum += v[i] * v[i];
  const len = Math.sqrt(sum);
  if (len > 0) for (let i = 0; i < v.length; i++) v[i] /= len;
  return v;
}

function dot(a: Float32Array, b: Float32Array): number {
  let sum = 0;
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) sum += a[i] * b[i];
  return sum;
}

function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

/**
 * Text embeddings share a large common component. Removing the mean makes the
 * differences between videos, which are what the map shows, much clearer.
 */
function center(vectors: Float32Array[]): Float32Array[] {
  if (vectors.length < 3) return vectors.map((v) => normalize(Float32Array.from(v)));
  const dims = vectors[0].length;
  const mean = new Float32Array(dims);
  for (const v of vectors) for (let d = 0; d < dims; d++) mean[d] += v[d] / vectors.length;
  return vectors.map((v) => {
    const out = new Float32Array(dims);
    for (let d = 0; d < dims; d++) out[d] = v[d] - mean[d];
    return normalize(out);
  });
}

interface Edge {
  to: number;
  sim: number;
}

/** Counts the similarities of all pairs in steps of 0.001, from -1 to 1. */
class SimilarityHistogram {
  private bins = new Uint32Array(2001);
  private total = 0;

  add(sim: number): void {
    this.bins[Math.round((Math.max(-1, Math.min(1, sim)) + 1) * 1000)]++;
    this.total++;
  }

  quantile(share: number): number {
    const target = this.total * share;
    let bin = 0;
    for (let seen = this.bins[0]; seen < target && bin < 2000; seen += this.bins[bin]) bin++;
    return bin / 1000 - 1;
  }
}

/**
 * Where a link starts to mean something. Only the least similar pairs are measured:
 * they are unrelated in any list, while in a list with few topics the related pairs
 * are so many that they would raise an average or a median.
 */
function minimumSimilarity(
  histogram: SimilarityHistogram,
  videos: number,
  spread: number,
  floor: number
): number {
  if (videos < MIN_VIDEOS_FOR_SPREAD) return SHORT_LIST_MINIMUM;
  const low = histogram.quantile(0.05);
  const quarter = histogram.quantile(0.25);
  // In a normal distribution these two sit 1.645 and 0.674 deviations below the middle.
  const deviation = (quarter - low) / 0.971;
  const middle = quarter + 0.674 * deviation;
  return Math.min(
    MAX_MINIMUM,
    Math.max(floor, middle + spread * deviation)
  );
}

function nearest(vectors: Float32Array[], k: number, histogram?: SimilarityHistogram): Edge[][] {
  const result: Edge[][] = vectors.map(() => []);
  const offer = (list: Edge[], to: number, sim: number) => {
    if (list.length === k && sim <= list[k - 1].sim) return;
    let i = list.length;
    while (i > 0 && list[i - 1].sim < sim) i--;
    list.splice(i, 0, { to, sim });
    if (list.length > k) list.pop();
  };
  for (let i = 0; i < vectors.length; i++) {
    for (let j = i + 1; j < vectors.length; j++) {
      const sim = dot(vectors[i], vectors[j]);
      histogram?.add(sim);
      offer(result[i], j, sim);
      offer(result[j], i, sim);
    }
  }
  return result;
}

/** Louvain community detection on a weighted undirected graph. */
function louvain(graph: Map<number, number>[]): number[] {
  let labels = graph.map((_, i) => i);
  let level = graph;

  for (let pass = 0; pass < 8; pass++) {
    const degree = level.map((edges) => {
      let sum = 0;
      for (const w of edges.values()) sum += w;
      return sum;
    });
    const total = degree.reduce((a, b) => a + b, 0);
    if (total === 0) break;

    const community = level.map((_, i) => i);
    const communityDegree = degree.slice();
    let moved = true;
    for (let round = 0; moved && round < 30; round++) {
      moved = false;
      for (let i = 0; i < level.length; i++) {
        const links = new Map<number, number>();
        for (const [j, w] of level[i]) {
          if (j !== i) links.set(community[j], (links.get(community[j]) ?? 0) + w);
        }
        const own = community[i];
        communityDegree[own] -= degree[i];
        let best = own;
        let bestGain = (links.get(own) ?? 0) - (communityDegree[own] * degree[i]) / total;
        for (const [c, w] of links) {
          const gain = w - (communityDegree[c] * degree[i]) / total;
          if (gain > bestGain + 1e-12) {
            best = c;
            bestGain = gain;
          }
        }
        communityDegree[best] += degree[i];
        if (best !== own) {
          community[i] = best;
          moved = true;
        }
      }
    }

    const ids = new Map<number, number>();
    for (const c of community) if (!ids.has(c)) ids.set(c, ids.size);
    if (ids.size === level.length) break;

    const next: Map<number, number>[] = Array.from({ length: ids.size }, () => new Map());
    for (let i = 0; i < level.length; i++) {
      const a = ids.get(community[i])!;
      for (const [j, w] of level[i]) {
        const b = ids.get(community[j])!;
        next[a].set(b, (next[a].get(b) ?? 0) + w);
      }
    }
    labels = labels.map((label) => ids.get(community[label])!);
    level = next;
  }
  return labels;
}

/**
 * Folds islands that are too small to read into the island they connect to most.
 * One that connects to nothing stays as it is.
 */
function mergeSmall(labels: number[], graph: Map<number, number>[], minSize: number): number[] {
  const out = labels.slice();
  const isolated = new Set<number>();
  for (;;) {
    const sizes = new Map<number, number>();
    for (const l of out) sizes.set(l, (sizes.get(l) ?? 0) + 1);
    if (sizes.size < 2) break;
    const small = [...sizes]
      .filter(([l, n]) => n < minSize && !isolated.has(l))
      .sort((a, b) => a[1] - b[1] || a[0] - b[0])[0];
    if (!small) break;
    const links = new Map<number, number>();
    out.forEach((l, i) => {
      if (l !== small[0]) return;
      for (const [j, w] of graph[i]) {
        if (out[j] !== small[0]) links.set(out[j], (links.get(out[j]) ?? 0) + w);
      }
    });
    const target = [...links].sort((a, b) => b[1] - a[1])[0]?.[0];
    if (target === undefined) {
      isolated.add(small[0]);
      continue;
    }
    for (let i = 0; i < out.length; i++) if (out[i] === small[0]) out[i] = target;
  }
  return out;
}

/** Two principal components, by power iteration. Used as the starting position. */
function principalPlane(vectors: Float32Array[]): [number, number][] {
  const n = vectors.length;
  if (n === 0) return [];
  const dims = vectors[0].length;
  const mean = new Float64Array(dims);
  for (const v of vectors) for (let d = 0; d < dims; d++) mean[d] += v[d] / n;
  const rows = vectors.map((v) => Float64Array.from(v, (x, d) => x - mean[d]));
  const random = seeded(11);
  const axes: Float64Array[] = [];

  for (let a = 0; a < 2; a++) {
    let axis = Float64Array.from({ length: dims }, () => random() - 0.5);
    for (let it = 0; it < 30; it++) {
      const next = new Float64Array(dims);
      for (const row of rows) {
        let p = 0;
        for (let d = 0; d < dims; d++) p += row[d] * axis[d];
        for (let d = 0; d < dims; d++) next[d] += row[d] * p;
      }
      for (const prev of axes) {
        let p = 0;
        for (let d = 0; d < dims; d++) p += next[d] * prev[d];
        for (let d = 0; d < dims; d++) next[d] -= p * prev[d];
      }
      const len = Math.sqrt(next.reduce((s, x) => s + x * x, 0));
      if (len < 1e-12) break;
      axis = next.map((x) => x / len);
    }
    axes.push(axis);
  }

  return rows.map((row) => {
    let x = 0;
    let y = 0;
    for (let d = 0; d < dims; d++) {
      x += row[d] * axes[0][d];
      y += row[d] * axes[1][d];
    }
    return [x, y];
  });
}

/** Pushes circles apart until none are closer than their radii plus a gap. */
function separate(pos: [number, number][], radius: number[], gap: number, rounds: number): void {
  for (let it = 0; it < rounds; it++) {
    let moved = false;
    for (let i = 0; i < pos.length; i++) {
      for (let j = i + 1; j < pos.length; j++) {
        let dx = pos[j][0] - pos[i][0];
        let dy = pos[j][1] - pos[i][1];
        let dist = Math.hypot(dx, dy);
        const want = radius[i] + radius[j] + gap;
        if (dist >= want) continue;
        if (dist < 1e-6) {
          dx = Math.cos(i * 2.4 + j);
          dy = Math.sin(i * 2.4 + j);
          dist = 1;
        }
        const push = ((want - dist) / 2) * 0.8;
        pos[i][0] -= (dx / dist) * push;
        pos[i][1] -= (dy / dist) * push;
        pos[j][0] += (dx / dist) * push;
        pos[j][1] += (dy / dist) * push;
        moved = true;
      }
    }
    if (!moved) break;
  }
}

/** Places island centres so that similar islands sit near each other, in a wide frame. */
function placeIslands(centroids: Float32Array[], radius: number[]): [number, number][] {
  const n = centroids.length;
  if (n === 0) return [];
  if (n === 1) return [[0, 0]];
  const sims = centroids.map((a) => centroids.map((b) => dot(a, b)));
  let min = Infinity;
  let max = -Infinity;
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      min = Math.min(min, sims[i][j]);
      max = Math.max(max, sims[i][j]);
    }
  }
  const span = max - min || 1;
  const meanRadius = radius.reduce((a, b) => a + b, 0) / n;
  const reach = meanRadius * Math.sqrt(n) * 1.3;
  const want = (i: number, j: number) =>
    radius[i] + radius[j] + 30 + ((max - sims[i][j]) / span) * reach;

  const plane = principalPlane(centroids);
  const scale = Math.max(...plane.map(([x, y]) => Math.hypot(x, y)), 1e-6);
  const pos: [number, number][] = plane.map(([x, y], i) => [
    (x / scale) * reach + Math.cos(i * 2.4) * 5,
    (y / scale) * reach * 0.6 + Math.sin(i * 2.4) * 5,
  ]);

  for (let it = 0; it < 300; it++) {
    const step = 0.25 * (1 - it / 300) + 0.02;
    for (let i = 0; i < n; i++) {
      let fx = 0;
      let fy = 0;
      let weight = 0;
      for (let j = 0; j < n; j++) {
        if (i === j) continue;
        const dx = pos[i][0] - pos[j][0];
        const dy = pos[i][1] - pos[j][1];
        const dist = Math.hypot(dx, dy) || 1;
        const target = want(i, j);
        const w = 1 / (target * target);
        fx += w * (pos[j][0] + (dx / dist) * target - pos[i][0]);
        fy += w * (pos[j][1] + (dy / dist) * target - pos[i][1]);
        weight += w;
      }
      pos[i][0] += (fx / weight) * step * 2;
      pos[i][1] += (fy / weight) * step * 2;
      pos[i][1] *= 0.995;
    }
  }
  separate(pos, radius, 34, 200);
  return pos;
}

/** Arranges the videos of one island around (0, 0), similar ones side by side. */
function placeMembers(
  members: number[],
  vectors: Float32Array[],
  radius: number,
  pull: [number, number][]
): [number, number][] {
  const m = members.length;
  if (m === 1) return [[0, 0]];
  const local = members.map((i) => vectors[i]);
  const plane = principalPlane(local);
  const scale = Math.max(...plane.map(([x, y]) => Math.hypot(x, y)), 1e-6);
  const random = seeded(members[0] + 3);
  const pos: [number, number][] = plane.map(([x, y], k) => [
    (x / scale) * radius * 0.7 + pull[k][0] * radius * 0.35 + (random() - 0.5) * 8,
    (y / scale) * radius * 0.7 + pull[k][1] * radius * 0.35 + (random() - 0.5) * 8,
  ]);
  const links = nearest(local, Math.min(4, m - 1));
  // Room each video would have if the island were filled evenly.
  const spacing = (radius * 1.75) / Math.sqrt(m);
  const iterations = m > 250 ? 120 : 220;

  for (let it = 0; it < iterations; it++) {
    const heat = 1 - it / iterations;
    const move: [number, number][] = pos.map(([x, y]) => [-x * 0.006, -y * 0.006]);
    // Short-range repulsion only, so islands fill up instead of turning into rings.
    for (let i = 0; i < m; i++) {
      for (let j = i + 1; j < m; j++) {
        const dx = pos[j][0] - pos[i][0];
        const dy = pos[j][1] - pos[i][1];
        const d = Math.hypot(dx, dy) + 0.01;
        if (d >= spacing) continue;
        const f = ((spacing - d) / d) * 0.3;
        move[i][0] -= dx * f;
        move[i][1] -= dy * f;
        move[j][0] += dx * f;
        move[j][1] += dy * f;
      }
    }
    for (let i = 0; i < m; i++) {
      for (const { to, sim } of links[i]) {
        const dx = pos[to][0] - pos[i][0];
        const dy = pos[to][1] - pos[i][1];
        const d = Math.hypot(dx, dy);
        if (d <= spacing) continue;
        const f = 0.012 * Math.max(0.2, sim) * ((d - spacing) / d);
        move[i][0] += dx * f;
        move[i][1] += dy * f;
        move[to][0] -= dx * f;
        move[to][1] -= dy * f;
      }
    }
    for (let i = 0; i < m; i++) {
      const len = Math.hypot(move[i][0], move[i][1]);
      const cap = 10 * heat + 0.5;
      const k = len > cap ? cap / len : 1;
      pos[i][0] += move[i][0] * k;
      pos[i][1] += move[i][1] * k;
      const dist = Math.hypot(pos[i][0], pos[i][1]);
      if (dist > radius) {
        pos[i][0] *= radius / dist;
        pos[i][1] *= radius / dist;
      }
    }
  }
  separate(pos, new Array(m).fill(6), 1.5, 40);
  return pos;
}

function themeCounts(members: number[], items: MapInput[]): [string, number][] {
  const counts = new Map<string, number>();
  for (const i of members) {
    const theme = items[i].theme?.trim().toLowerCase();
    if (theme) counts.set(theme, (counts.get(theme) ?? 0) + 1);
  }
  return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}

/** Each island takes its most common theme. Repeated names get a second theme. */
function nameIslands(groups: number[][], items: MapInput[]): string[] {
  const counts = groups.map((members) => themeCounts(members, items));
  const first = counts.map((c, i) => c[0]?.[0] ?? `island ${i + 1}`);
  const used = new Set<string>();
  return first.map((name, i) => {
    let label = name;
    if (first.filter((other) => other === name).length > 1 && counts[i][1]) {
      label = `${name} · ${counts[i][1][0]}`;
    }
    for (let n = 2; used.has(label); n++) label = `${name} ${n}`;
    used.add(label);
    return label;
  });
}

/** Up to three islands that share links with this one, the most connected first. */
function relatedIslands(links: Map<number, number>): number[] {
  return [...links]
    .sort((a, b) => b[1] - a[1])
    .map(([other]) => other)
    .slice(0, 3);
}

/** A plain grid: here the distance between videos means nothing. */
function unmatchedGrid(count: number): {
  offsets: [number, number][];
  width: number;
  height: number;
} {
  const gap = 24;
  const columns = Math.max(1, Math.ceil(Math.sqrt(count * 0.8)));
  const rows = Math.ceil(count / columns);
  const offsets = Array.from({ length: count }, (_, i): [number, number] => [
    ((i % columns) - (columns - 1) / 2) * gap,
    (Math.floor(i / columns) - (rows - 1) / 2) * gap,
  ]);
  return { offsets, width: (columns + 1) * gap, height: (rows + 1) * gap };
}

export function buildMapLayout(items: MapInput[]): MapLayout {
  const n = items.length;
  const empty: MapLayout = {
    points: new Map(),
    islands: [],
    neighbors: new Map(),
    bounds: { minX: -100, minY: -100, maxX: 100, maxY: 100 },
  };
  if (n === 0) return empty;

  const vectors = center(items.map((item) => item.vector));
  const histogram = new SimilarityHistogram();
  const closest = nearest(vectors, Math.min(12, n - 1), histogram);
  const minimum = minimumSimilarity(histogram, n, SIMILARITY_SPREAD, MIN_SIMILARITY);
  const sameThemeMinimum = minimumSimilarity(
    histogram,
    n,
    SIMILARITY_SPREAD_SAME_THEME,
    MIN_SIMILARITY_SAME_THEME
  );
  const sameTheme = (a: number, b: number) =>
    Boolean(items[a].theme) && items[a].theme === items[b].theme;
  const knn = closest.map((edges, i) =>
    edges.filter(({ to, sim }) => sim >= (sameTheme(i, to) ? sameThemeMinimum : minimum))
  );

  const graph: Map<number, number>[] = items.map(() => new Map());
  knn.forEach((edges, i) => {
    for (const { to, sim } of edges) {
      const w = sim ** 2;
      graph[i].set(to, (graph[i].get(to) ?? 0) + w);
      graph[to].set(i, (graph[to].get(i) ?? 0) + w);
    }
  });

  const minSize = Math.max(MIN_ISLAND, Math.round(n * 0.012));
  const labels = mergeSmall(louvain(graph), graph, minSize);
  const byLabel = new Map<number, number[]>();
  labels.forEach((label, i) => {
    const list = byLabel.get(label);
    if (list) list.push(i);
    else byLabel.set(label, [i]);
  });
  const sorted = [...byLabel.values()].sort((a, b) => b.length - a.length || a[0] - b[0]);
  const groups = sorted.filter((members) => members.length >= MIN_ISLAND);
  // Small groups stay together here, so a pair that is alike ends up side by side.
  const unmatched = sorted.filter((members) => members.length < MIN_ISLAND).flat();
  const islandOf = new Array<number | undefined>(n).fill(undefined);
  groups.forEach((members, g) => members.forEach((i) => (islandOf[i] = g)));

  const radius = groups.map((members) => 10 * Math.sqrt(members.length) + 16);
  const centroids = groups.map((members) => {
    const sum = new Float32Array(vectors[0].length);
    for (const i of members) for (let d = 0; d < sum.length; d++) sum[d] += vectors[i][d];
    return normalize(sum);
  });
  const centres = placeIslands(centroids, radius);

  const links = groups.map(() => new Map<number, number>());
  graph.forEach((edges, i) => {
    for (const [j, w] of edges) {
      const a = islandOf[i];
      const b = islandOf[j];
      if (a !== undefined && b !== undefined && a !== b) {
        links[a].set(b, (links[a].get(b) ?? 0) + w);
      }
    }
  });

  const names = nameIslands(groups, items);
  const layout: MapLayout = {
    points: new Map(),
    islands: [],
    neighbors: new Map(),
    bounds: { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity },
  };

  const place = (i: number, x: number, y: number, island: number) => {
    layout.points.set(items[i].id, { id: items[i].id, x, y, island });
    layout.bounds.minX = Math.min(layout.bounds.minX, x);
    layout.bounds.minY = Math.min(layout.bounds.minY, y);
    layout.bounds.maxX = Math.max(layout.bounds.maxX, x);
    layout.bounds.maxY = Math.max(layout.bounds.maxY, y);
  };

  groups.forEach((members, g) => {
    // Videos close to another island lean towards it.
    const pull: [number, number][] = members.map((i) => {
      let x = 0;
      let y = 0;
      for (const { to } of knn[i]) {
        const other = islandOf[to];
        if (other === undefined || other === g) continue;
        const dx = centres[other][0] - centres[g][0];
        const dy = centres[other][1] - centres[g][1];
        const len = Math.hypot(dx, dy) || 1;
        x += dx / len / knn[i].length;
        y += dy / len / knn[i].length;
      }
      return [x, y];
    });
    const local = placeMembers(members, vectors, radius[g], pull);
    members.forEach((i, k) => place(i, centres[g][0] + local[k][0], centres[g][1] + local[k][1], g));
    layout.islands.push({
      index: g,
      name: names[g],
      x: centres[g][0],
      y: centres[g][1],
      radius: radius[g],
      videoIds: members.map((i) => items[i].id),
      linked: relatedIslands(links[g]),
      area: null,
    });
  });

  if (unmatched.length > 0) {
    const { offsets, width, height } = unmatchedGrid(unmatched.length);
    const index = groups.length;
    const right = Math.max(...groups.map((_, g) => centres[g][0] + radius[g]));
    const x = groups.length > 0 ? right + 60 + width / 2 : 0;
    const y = groups.length > 0 ? (layout.bounds.minY + layout.bounds.maxY) / 2 : 0;
    unmatched.forEach((i, k) => place(i, x + offsets[k][0], y + offsets[k][1], index));
    layout.islands.push({
      index,
      name: UNMATCHED_NAME,
      x,
      y,
      radius: height / 2,
      videoIds: unmatched.map((i) => items[i].id),
      linked: [],
      area: { width, height },
    });
  }

  knn.forEach((edges, i) => {
    layout.neighbors.set(
      items[i].id,
      edges.slice(0, 8).map(({ to, sim }) => ({ id: items[to].id, similarity: sim }))
    );
  });

  return layout;
}
