/** Canvas drawing for the overview: island terrain, links, videos and minimap. */
import type { MapLane, MapLayout } from '../core';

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

export interface Terrain {
  canvas: HTMLCanvasElement;
  left: number;
  top: number;
  width: number;
  height: number;
}

const MARGIN = 80;
const SIGMA = 19;
const STEP = 5;
const LEVELS = [0.16, 0.7, 1.7, 3.1, 4.8, 6.8];
const FILLS = [10, 15, 18, 22, 26, 31, 36];
const EDGES = [0, 44, 30, 32, 36, 40, 46];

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

/** Density of videos drawn as flat tonal steps with a hairline at each contour. */
export function paintTerrain(layout: MapLayout, dots: Dot[]): Terrain | null {
  const { minX, minY, maxX, maxY } = layout.bounds;
  const left = minX - MARGIN;
  const top = minY - MARGIN;
  const width = maxX - minX + MARGIN * 2;
  const height = maxY - minY + MARGIN * 2;

  const canvas = document.createElement('canvas');
  const resolution = Math.min(3, Math.sqrt(6_000_000 / (width * height)));
  canvas.width = Math.ceil(width * resolution);
  canvas.height = Math.ceil(height * resolution);
  const ctx = canvas.getContext?.('2d');
  if (!ctx) return null;

  const gw = Math.ceil(width / STEP) + 2;
  const gh = Math.ceil(height / STEP) + 2;
  const grid = new Float32Array(gw * gh);
  const reach = Math.ceil((SIGMA * 3) / STEP);
  for (const dot of dots) {
    const cx = Math.round((dot.x - left) / STEP);
    const cy = Math.round((dot.y - top) / STEP);
    for (let gy = Math.max(0, cy - reach); gy < Math.min(gh, cy + reach); gy++) {
      for (let gx = Math.max(0, cx - reach); gx < Math.min(gw, cx + reach); gx++) {
        const dx = left + gx * STEP - dot.x;
        const dy = top + gy * STEP - dot.y;
        grid[gy * gw + gx] += Math.exp(-(dx * dx + dy * dy) / (2 * SIGMA * SIGMA));
      }
    }
  }

  const image = ctx.createImageData(canvas.width, canvas.height);
  const above = new Uint8Array(canvas.width);
  for (let py = 0; py < canvas.height; py++) {
    const fy = py / resolution / STEP;
    const gy = Math.min(gh - 2, Math.floor(fy));
    const ty = fy - gy;
    let before = 0;
    for (let px = 0; px < canvas.width; px++) {
      const fx = px / resolution / STEP;
      const gx = Math.min(gw - 2, Math.floor(fx));
      const tx = fx - gx;
      const i = gy * gw + gx;
      const value =
        (grid[i] * (1 - tx) + grid[i + 1] * tx) * (1 - ty) +
        (grid[i + gw] * (1 - tx) + grid[i + gw + 1] * tx) * ty;
      let level = 0;
      while (level < LEVELS.length && value >= LEVELS[level]) level++;
      let tone = FILLS[level];
      if (px > 0 && py > 0 && (level !== before || level !== above[px])) {
        const line = EDGES[Math.max(level, before, above[px])] / 255;
        tone = Math.round(tone + (255 - tone) * line);
      }
      before = level;
      above[px] = level;
      const o = (py * canvas.width + px) * 4;
      image.data[o] = image.data[o + 1] = image.data[o + 2] = tone;
      image.data[o + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);

  ctx.setTransform(resolution, 0, 0, resolution, -left * resolution, -top * resolution);
  ctx.globalCompositeOperation = 'screen';
  for (const dot of dots) {
    const radius = dot.r * 6;
    const glow = ctx.createRadialGradient(dot.x, dot.y, 0, dot.x, dot.y, radius);
    glow.addColorStop(0, `${LANE_COLORS[dot.lane]}30`);
    glow.addColorStop(1, `${LANE_COLORS[dot.lane]}00`);
    ctx.fillStyle = glow;
    ctx.fillRect(dot.x - radius, dot.y - radius, radius * 2, radius * 2);
  }

  return { canvas, left, top, width, height };
}

export interface FrameState {
  width: number;
  height: number;
  camera: Camera;
  layout: MapLayout;
  terrain: Terrain | null;
  dots: Dot[];
  byId: Map<string, Dot>;
  hoverId: string | null;
  /** False dims a video that the search or the lane filter leaves out. */
  matches: (id: string) => boolean;
}

function circle(ctx: CanvasRenderingContext2D, x: number, y: number, r: number): void {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
}

export function drawFrame(ctx: CanvasRenderingContext2D, state: FrameState): void {
  const { camera, layout, terrain, dots, byId, hoverId, matches } = state;
  const sx = (x: number) => x * camera.scale + camera.x;
  const sy = (y: number) => y * camera.scale + camera.y;

  ctx.fillStyle = '#0a0a0a';
  ctx.fillRect(0, 0, state.width, state.height);
  if (terrain) {
    ctx.drawImage(
      terrain.canvas,
      sx(terrain.left),
      sy(terrain.top),
      terrain.width * camera.scale,
      terrain.height * camera.scale
    );
  }

  for (const { x, y, area } of layout.islands) {
    if (!area) continue;
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(255,255,255,0.3)';
    ctx.setLineDash([5, 5]);
    ctx.beginPath();
    ctx.roundRect(
      sx(x - area.width / 2),
      sy(y - area.height / 2),
      area.width * camera.scale,
      area.height * camera.scale,
      12
    );
    ctx.stroke();
    ctx.setLineDash([]);
  }

  ctx.lineWidth = 0.8;
  ctx.strokeStyle = 'rgba(255,255,255,0.16)';
  ctx.beginPath();
  const bridges = new Map<string, number>();
  for (const dot of dots) {
    const island = layout.points.get(dot.id)?.island;
    for (const { id } of (layout.neighbors.get(dot.id) ?? []).slice(0, 2)) {
      const other = byId.get(id);
      const otherIsland = layout.points.get(id)?.island;
      if (!other || island === undefined || otherIsland === undefined) continue;
      if (island !== otherIsland) {
        // A few links between islands show which ones are related.
        const key = `${Math.min(island, otherIsland)}-${Math.max(island, otherIsland)}`;
        const used = bridges.get(key) ?? 0;
        if (used >= 3) continue;
        bridges.set(key, used + 1);
      } else if (Math.hypot(dot.x - other.x, dot.y - other.y) > 55) {
        continue;
      }
      ctx.moveTo(sx(dot.x), sy(dot.y));
      ctx.lineTo(sx(other.x), sy(other.y));
    }
  }
  ctx.stroke();

  const size = (dot: Dot) => Math.max(1.8, dot.r * camera.scale * 0.95);
  for (const dot of dots) {
    ctx.globalAlpha = matches(dot.id) ? 0.93 : 0.12;
    ctx.fillStyle = LANE_COLORS[dot.lane];
    circle(ctx, sx(dot.x), sy(dot.y), size(dot));
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.45)';
    circle(ctx, sx(dot.x) - size(dot) * 0.25, sy(dot.y) - size(dot) * 0.28, size(dot) * 0.32);
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  const hovered = hoverId ? byId.get(hoverId) : undefined;
  if (!hovered) return;
  const near = (layout.neighbors.get(hovered.id) ?? [])
    .map(({ id }) => byId.get(id))
    .filter((d): d is Dot => Boolean(d));
  ctx.lineWidth = 1.1;
  ctx.strokeStyle = 'rgba(255,255,255,0.75)';
  ctx.beginPath();
  for (const other of near) {
    ctx.moveTo(sx(hovered.x), sy(hovered.y));
    ctx.lineTo(sx(other.x), sy(other.y));
  }
  ctx.stroke();
  for (const dot of [...near, hovered]) {
    const main = dot === hovered;
    ctx.fillStyle = LANE_COLORS[dot.lane];
    circle(ctx, sx(dot.x), sy(dot.y), size(dot) + (main ? 2 : 0));
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = main ? 2 : 1;
    circle(ctx, sx(dot.x), sy(dot.y), size(dot) + (main ? 6 : 2.6));
    ctx.stroke();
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
    ctx.fillStyle = LANE_COLORS[dot.lane];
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
