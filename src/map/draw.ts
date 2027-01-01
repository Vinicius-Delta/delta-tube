/** Canvas drawing for the overview: sky, nebula, constellations, videos and minimap. */
import type { MapLane, MapLayout } from '../core';
import type { Line } from './constellation';

export const LANE_COLORS: Record<MapLane, string> = {
  useful: '#22c55e',
  inspiring: '#38bdf8',
  fun: '#c084fc',
  none: '#8c8c8c',
};

export interface Camera {
  scale: number;
  x: number;
  y: number;
}

export interface Dot {
  id: string;
  x: number;
  y: number;
  r: number;
  lane: MapLane;
}

/** The light behind the islands, painted once per layout. */
export interface Nebula {
  canvas: HTMLCanvasElement;
  left: number;
  top: number;
  width: number;
  height: number;
}

const LANE_RGB: Record<MapLane, [number, number, number]> = {
  useful: [34, 197, 94],
  inspiring: [56, 189, 248],
  fun: [192, 132, 252],
  none: [150, 150, 150],
};

// The look approved in the mockup. More nebula hides the videos and less loses the effect.
const NEBULA = { margin: 120, step: 3, spread: 25, density: 0.34, opacity: 62, tint: 0.62, grey: 200 };
const HALO = { reach: 4.6, stops: [[0, 0.55], [0.22, 0.25], [0.52, 0.06], [1, 0]] };
const RAYS = { reach: 4.2, width: 0.7, opacity: 0.62 };
const SKY = { stars: 1700, width: 2400, height: 1700 };
/** A video marked for removal: no light and no lane colour. */
const MARKED = { ring: '#b0b0b0', inside: '#0a0a0a', width: 1.5 };
const DIMMED = { video: 0.14, nebula: 0.35 };
/** Around a chosen video: its closest ones stay at full strength. */
const AROUND = { sameIsland: 0.62, elsewhere: 0.4 };

export function dotRadius(durationSeconds: number): number {
  const minutes = Math.min(95, Math.max(3, durationSeconds / 60));
  return 2.3 + Math.sqrt(minutes) * 0.62;
}

export function fitCamera(layout: MapLayout, width: number, height: number): Camera {
  const { minX, minY, maxX, maxY } = layout.bounds;
  const w = maxX - minX + 100;
  const h = maxY - minY + 150;
  const scale = Math.min(2.2, Math.max(0.2, Math.min(width / w, height / h)));
  return {
    scale,
    x: width / 2 - ((minX + maxX) / 2) * scale,
    y: height / 2 - ((minY + maxY) / 2 - 18) * scale,
  };
}

/** Radius on screen of the solid disc of a video. */
export function starRadius(dot: Dot, scale: number): number {
  return Math.max(2, (dot.r - 1.2) * 0.78 * Math.sqrt(scale));
}

/** Fixed pseudo-random value between 0 and 1 for a grid cell. */
function speck(x: number, y: number): number {
  const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return n - Math.floor(n);
}

function smoothNoise(x: number, y: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const u = (x - ix) ** 2 * (3 - 2 * (x - ix));
  const v = (y - iy) ** 2 * (3 - 2 * (y - iy));
  const top = speck(ix, iy) * (1 - u) + speck(ix + 1, iy) * u;
  const bottom = speck(ix, iy + 1) * (1 - u) + speck(ix + 1, iy + 1) * u;
  return top * (1 - v) + bottom * v;
}

/** Soft light where videos gather, tinted by their lanes. Pass only videos in islands. */
export function paintNebula(layout: MapLayout, dots: Dot[]): Nebula | null {
  const { margin, step, spread, density, opacity, tint, grey } = NEBULA;
  const { minX, minY, maxX, maxY } = layout.bounds;
  const left = minX - margin;
  const top = minY - margin;
  const width = maxX - minX + margin * 2;
  const height = maxY - minY + margin * 2;

  const canvas = document.createElement('canvas');
  const gw = (canvas.width = Math.ceil(width / step));
  const gh = (canvas.height = Math.ceil(height / step));
  const ctx = canvas.getContext?.('2d');
  if (!ctx) return null;

  const light = new Float32Array(gw * gh);
  const colour = new Float32Array(gw * gh * 3);
  const reach = Math.ceil((spread * 3.6) / step);
  for (const dot of dots) {
    const cx = Math.round((dot.x - left) / step);
    const cy = Math.round((dot.y - top) / step);
    const rgb = LANE_RGB[dot.lane];
    for (let y = Math.max(0, cy - reach); y < Math.min(gh, cy + reach); y++) {
      for (let x = Math.max(0, cx - reach); x < Math.min(gw, cx + reach); x++) {
        const distance = ((x - cx) ** 2 + (y - cy) ** 2) * step * step;
        const weight = Math.exp(-distance / (2 * spread * spread));
        const i = y * gw + x;
        light[i] += weight;
        for (let k = 0; k < 3; k++) colour[i * 3 + k] += weight * rgb[k];
      }
    }
  }

  const image = ctx.createImageData(gw, gh);
  for (let y = 0; y < gh; y++) {
    for (let x = 0; x < gw; x++) {
      const i = y * gw + x;
      if (light[i] < 0.002) continue;
      const wx = x * step;
      const wy = y * step;
      const wisp =
        smoothNoise(wx / 52, wy / 40) * 0.55 +
        smoothNoise(wx / 23 + 9, wy / 19) * 0.3 +
        smoothNoise(wx / 10 + 4, wy / 9) * 0.15;
      const cloud = 0.12 + 1.5 * wisp * wisp + 0.25 * wisp;
      for (let k = 0; k < 3; k++) {
        image.data[i * 4 + k] = (colour[i * 3 + k] / light[i]) * tint + grey * (1 - tint);
      }
      // A little grain hides the banding of such a faint gradient.
      const grain = (speck(x, y) - 0.5) * 1.6;
      image.data[i * 4 + 3] = (1 - Math.exp(-light[i] * density)) * cloud * opacity + grain;
    }
  }
  ctx.putImageData(image, 0, 0);
  return { canvas, left, top, width, height };
}

const halos = new Map<MapLane, HTMLCanvasElement>();

function halo(lane: MapLane): HTMLCanvasElement {
  const saved = halos.get(lane);
  if (saved) return saved;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  const glow = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  for (const [at, alpha] of HALO.stops) {
    glow.addColorStop(at, `rgba(${LANE_RGB[lane].join()},${alpha})`);
  }
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, 128, 128);
  halos.set(lane, canvas);
  return canvas;
}

interface SkyStar {
  x: number;
  y: number;
  size: number;
  fill: string;
  /** Share of the camera movement it follows: always far less than the videos. */
  depth: number;
  light: number;
}

let skyStars: SkyStar[] | null = null;

function makeSky(): SkyStar[] {
  let seed = 5;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  return Array.from({ length: SKY.stars }, () => {
    const x = random() * SKY.width;
    const y = random() * SKY.height;
    const near = random();
    const light = 0.06 + random() ** 4 * 0.4;
    return {
      x,
      y,
      light,
      size: near > 0.93 ? 1.5 : 1,
      fill: `rgba(255,255,255,${light.toFixed(3)})`,
      depth: 0.1 + near * 0.28,
    };
  });
}

/** Background stars. They follow the camera a little, and that is what gives a dive its depth. */
function drawSky(ctx: CanvasRenderingContext2D, state: FrameState): void {
  skyStars ??= makeSky();
  const { width, height, camera, wholeScale, warp } = state;
  const cx = ((width / 2 - camera.x) / camera.scale) * wholeScale;
  const cy = ((height / 2 - camera.y) / camera.scale) * wholeScale;
  const centred = (value: number, length: number) =>
    (((value % length) + length) % length) - length / 2;
  for (const star of skyStars) {
    const zoom = Math.max(0.9, (camera.scale / wholeScale) ** star.depth);
    const x0 = centred(star.x - cx * star.depth, SKY.width);
    const y0 = centred(star.y - cy * star.depth, SKY.height);
    // The sky repeats, so windows wider than it have no empty edge.
    const across = Math.max(0, Math.ceil((width / zoom / SKY.width - 1) / 2));
    const down = Math.max(0, Math.ceil((height / zoom / SKY.height - 1) / 2));
    const streak = Math.max(-0.16, Math.min(0.16, warp * star.depth * 2.2));
    for (let i = -across; i <= across; i++) {
      for (let j = -down; j <= down; j++) {
        const x = (x0 + i * SKY.width) * zoom;
        const y = (y0 + j * SKY.height) * zoom;
        const px = width / 2 + x;
        const py = height / 2 + y;
        if (px < -40 || py < -40 || px > width + 40 || py > height + 40) continue;
        if (Math.abs(streak) > 0.004) {
          ctx.strokeStyle = `rgba(255,255,255,${Math.min(0.5, star.light * 1.5)})`;
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(px, py);
          ctx.lineTo(px - x * streak, py - y * streak);
          ctx.stroke();
        } else {
          ctx.fillStyle = star.fill;
          ctx.fillRect(px, py, star.size, star.size);
        }
      }
    }
  }
}

export interface FrameState {
  width: number;
  height: number;
  camera: Camera;
  layout: MapLayout;
  nebula: Nebula | null;
  lines: Line[];
  bridges: Line[];
  /** Videos drawn with rays. */
  rays: Set<string>;
  dots: Dot[];
  byId: Map<string, Dot>;
  hoverId: string | null;
  selectedId: string | null;
  /** Videos marked for removal, drawn as grey rings. */
  marked: Set<string>;
  /** 0 in the sky, 1 once the thumbnails have taken the place of the stars. */
  reveal: number;
  /** How much the scale changed in this frame, during a dive. */
  warp: number;
  /** Scale that fits the whole map. */
  wholeScale: number;
  /** False dims a video that the search or the lane filter leaves out. */
  matches: (id: string) => boolean;
}

function circle(ctx: CanvasRenderingContext2D, x: number, y: number, r: number): void {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
}

export function drawFrame(ctx: CanvasRenderingContext2D, state: FrameState): void {
  const { camera, layout, nebula, lines, bridges, rays, dots, byId, hoverId, selectedId } = state;
  const sx = (x: number) => x * camera.scale + camera.x;
  const sy = (y: number) => y * camera.scale + camera.y;
  const size = (dot: Dot) => starRadius(dot, camera.scale);
  const matching = new Set(dots.filter((d) => state.matches(d.id)).map((d) => d.id));
  const islandOf = (id: string) => layout.points.get(id)!.island;
  const closest = (id: string) =>
    (layout.neighbors.get(id) ?? []).map((n) => byId.get(n.id)).filter((d): d is Dot => Boolean(d));
  const chosenIsland = selectedId ? islandOf(selectedId) : null;
  const bright = selectedId ? new Set([selectedId, ...closest(selectedId).map((d) => d.id)]) : null;

  ctx.fillStyle = '#0a0a0a';
  ctx.fillRect(0, 0, state.width, state.height);
  drawSky(ctx, state);
  if (nebula) {
    // With a search or a filter on, the light steps back and the matching videos stand out.
    ctx.globalAlpha = matching.size === dots.length ? 1 : DIMMED.nebula;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(
      nebula.canvas,
      sx(nebula.left),
      sy(nebula.top),
      nebula.width * camera.scale,
      nebula.height * camera.scale
    );
    ctx.globalAlpha = 1;
  }

  /** Adds a line that stops short of both stars, as on a star chart. */
  const join = (p: Dot, q: Dot, gap: number) => {
    const dx = sx(q.x) - sx(p.x);
    const dy = sy(q.y) - sy(p.y);
    const length = Math.hypot(dx, dy);
    const start = size(p) + gap;
    const end = size(q) + gap;
    if (length <= start + end + 1) return;
    ctx.moveTo(sx(p.x) + (dx / length) * start, sy(p.y) + (dy / length) * start);
    ctx.lineTo(sx(q.x) - (dx / length) * end, sy(q.y) - (dy / length) * end);
  };
  const joinAll = (pairs: Line[], full: string, dimmed: string) => {
    for (const lit of [false, true]) {
      ctx.strokeStyle = lit ? full : dimmed;
      ctx.beginPath();
      for (const [a, b] of pairs) {
        const p = byId.get(a);
        const q = byId.get(b);
        const on =
          matching.has(a) &&
          matching.has(b) &&
          (chosenIsland === null || islandOf(a) === chosenIsland || islandOf(b) === chosenIsland);
        if (p && q && on === lit) join(p, q, 3);
      }
      ctx.stroke();
    }
  };
  ctx.lineWidth = 1;
  ctx.setLineDash([1, 6]);
  joinAll(bridges, 'rgba(255,255,255,0.2)', 'rgba(255,255,255,0.08)');
  ctx.setLineDash([]);
  joinAll(lines, 'rgba(255,255,255,0.34)', 'rgba(255,255,255,0.1)');

  for (const dot of dots) {
    const x = sx(dot.x);
    const y = sy(dot.y);
    const r = size(dot);
    const island = islandOf(dot.id);
    const level = !matching.has(dot.id)
      ? DIMMED.video
      : !bright || bright.has(dot.id)
        ? 1
        : island === chosenIsland
          ? AROUND.sameIsland
          : AROUND.elsewhere;
    const loose = Boolean(layout.islands[island].area);

    if (state.marked.has(dot.id)) {
      ctx.globalAlpha = level;
      ctx.fillStyle = MARKED.inside;
      ctx.strokeStyle = MARKED.ring;
      ctx.lineWidth = MARKED.width;
      // The ring is drawn inwards, so the size still shows the length.
      circle(ctx, x, y, r - MARKED.width / 2);
      ctx.fill();
      ctx.stroke();
      continue;
    }

    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = level * (loose ? 0.5 : 1);
    const glow = r * HALO.reach;
    ctx.drawImage(halo(dot.lane), x - glow, y - glow, glow * 2, glow * 2);
    ctx.fillStyle = LANE_COLORS[dot.lane];
    if (rays.has(dot.id)) {
      ctx.globalAlpha = level * RAYS.opacity;
      const reach = r * RAYS.reach;
      for (const [w, h] of [[reach, RAYS.width], [RAYS.width, reach]]) {
        ctx.beginPath();
        ctx.moveTo(x - w, y);
        ctx.lineTo(x, y - h);
        ctx.lineTo(x + w, y);
        ctx.lineTo(x, y + h);
        ctx.fill();
      }
    }
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = level;
    circle(ctx, x, y, r);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.88)';
    circle(ctx, x, y, r * 0.36);
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  for (const id of new Set([selectedId, hoverId])) {
    const main = id ? byId.get(id) : undefined;
    if (!main) continue;
    const chosen = id === selectedId;
    const near = closest(main.id);
    ctx.strokeStyle = chosen ? 'rgba(255,255,255,0.72)' : 'rgba(255,255,255,0.5)';
    ctx.lineWidth = chosen ? 1.2 : 1;
    ctx.beginPath();
    for (const other of near) join(main, other, 5);
    ctx.stroke();
    // Once there are thumbnails, they show by themselves which video is chosen.
    ctx.globalAlpha = chosen ? 1 - state.reveal : 1;
    ctx.lineWidth = 1;
    for (const other of near) {
      circle(ctx, sx(other.x), sy(other.y), size(other) + 3.5);
      ctx.stroke();
    }
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = chosen ? 2 : 1.4;
    circle(ctx, sx(main.x), sy(main.y), size(main) + 6);
    ctx.stroke();
    ctx.globalAlpha = 1;
  }
}

export function drawMinimap(canvas: HTMLCanvasElement, state: FrameState): void {
  const ctx = canvas.getContext?.('2d');
  if (!ctx) return;
  const { minX, minY, maxX, maxY } = state.layout.bounds;
  const pad = 8;
  const scale = Math.min(
    (canvas.width - pad * 2) / Math.max(1, maxX - minX),
    (canvas.height - pad * 2) / Math.max(1, maxY - minY)
  );
  const ox = canvas.width / 2 - ((minX + maxX) / 2) * scale;
  const oy = canvas.height / 2 - ((minY + maxY) / 2) * scale;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  for (const dot of state.dots) {
    ctx.fillStyle = state.marked.has(dot.id) ? MARKED.ring : LANE_COLORS[dot.lane];
    circle(ctx, dot.x * scale + ox, dot.y * scale + oy, 1.8);
    ctx.fill();
  }
  const { camera, width, height } = state;
  ctx.strokeStyle = 'rgba(255,255,255,0.55)';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(
    (-camera.x / camera.scale) * scale + ox,
    (-camera.y / camera.scale) * scale + oy,
    (width / camera.scale) * scale,
    (height / camera.scale) * scale
  );
}
