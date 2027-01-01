/**
 * The Watch Later map page: an overview of theme islands and, inside each island,
 * the videos as thumbnails with a detail panel.
 */
import {
  buildMapLayout,
  defaultOpenRouterSettings,
  maxGoalRelevance,
  UNMATCHED_NAME,
  unpackVector,
  videoLane,
  MapIsland,
  MapLane,
  MapLayout,
  Video,
} from '../core';
import type { MapData } from '../background/orchestrator';
import {
  dotRadius,
  drawFrame,
  drawMinimap,
  fitCamera,
  paintTerrain,
  Camera,
  Dot,
  FrameState,
  Terrain,
  LANE_COLORS,
} from './draw';

export interface EmbedResponse {
  ok: boolean;
  done?: number;
  total?: number;
  error?: string;
  rateLimited?: boolean;
}

export interface MapDeps {
  getData: () => Promise<MapData>;
  embedBatch: () => Promise<EmbedResponse>;
  openVideo: (url: string) => void;
  openOptions: () => void;
  wait?: (ms: number) => Promise<void>;
}

const LANE_LABELS: Record<MapLane, string> = {
  useful: 'Useful',
  inspiring: 'Inspiring',
  fun: 'Fun',
  none: 'Unsorted',
};
const NODE = { w: 80, h: 45 };
const SELECTED = { w: 150, h: 84 };
const MAX_RATE_LIMIT_RETRIES = 6;

export function watchUrl(id: string): string {
  return `https://www.youtube.com/watch?v=${encodeURIComponent(id)}`;
}

function thumbnailUrl(id: string): string {
  return `https://i.ytimg.com/vi/${encodeURIComponent(id)}/mqdefault.jpg`;
}

function duration(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = String(Math.floor(seconds % 60)).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}

function hours(videos: Video[]): string {
  const total = videos.reduce((sum, v) => sum + (v.durationSeconds || 0), 0);
  return total >= 3600 ? `${Math.round(total / 3600)} h` : `${Math.round(total / 60)} min`;
}

function details(video: Video): string {
  const parts = [video.channel];
  if (video.viewCount !== undefined) {
    parts.push(
      `${new Intl.NumberFormat('en', { notation: 'compact' }).format(video.viewCount)} views`
    );
  }
  if (video.addedAt) {
    const days = Math.max(0, Math.floor((Date.now() - video.addedAt) / 86_400_000));
    parts.push(
      days < 1 ? 'saved today' : days < 30 ? `saved ${days}d ago` : `saved ${Math.floor(days / 30)}mo ago`
    );
  }
  return parts.join(' · ');
}

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className = '',
  text?: string
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function button(className: string, text: string, onClick: () => void): HTMLButtonElement {
  const node = el('button', className, text);
  node.type = 'button';
  node.addEventListener('click', onClick);
  return node;
}

function thumbnail(id: string, className: string): HTMLImageElement {
  const img = el('img', className);
  img.alt = '';
  img.loading = 'lazy';
  img.draggable = false;
  img.addEventListener('error', () => (img.style.visibility = 'hidden'));
  img.src = thumbnailUrl(id);
  return img;
}

export async function mountMap(root: HTMLElement, deps: MapDeps) {
  const wait = deps.wait ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));

  let data = await deps.getData();
  let videos = new Map<string, Video>();
  let lanes = new Map<string, MapLane>();
  let layout: MapLayout | null = null;
  let dots: Dot[] = [];
  let byId = new Map<string, Dot>();
  let terrain: Terrain | null = null;
  let camera: Camera = { scale: 1, x: 0, y: 0 };
  let hoverId: string | null = null;
  let openIsland: number | null = null;
  let selectedId: string | null = null;
  let query = '';
  const laneFilter = new Set<MapLane>();
  let building = false;
  let stopRequested = false;
  let needsFit = false;

  // ---------- static structure ----------
  const header = el('header', 'topbar');
  const brand = el('h1', 'brand');
  const crumb = el('span', 'crumb');
  brand.append(el('span', 'mark'), el('span', '', 'DeltaTube'), el('span', 'brand-sub', 'Map'), crumb);
  const search = el('input', 'search');
  search.type = 'search';
  search.placeholder = 'Search titles, channels or themes   /';
  search.setAttribute('aria-label', 'Search the map');
  const chips = el('div', 'chips');
  const totals = el('span', 'totals');
  const back = button('secondary back', 'Back to map  Esc', () => showOverview());
  header.append(brand, search, chips, totals, back);

  const stage = el('main', 'stage');
  const canvas = el('canvas', 'overview');
  const labels = el('div', 'labels');
  const hoverCard = el('div', 'hover-card');
  const legend = el('div', 'legend', 'Closer = similar videos   ·   Size = video length');
  const controls = el('div', 'controls');
  const minimap = el('canvas', 'minimap');
  minimap.width = 184;
  minimap.height = 96;
  const zoomIn = button('secondary', '+', () => zoomBy(1.3));
  zoomIn.setAttribute('aria-label', 'Zoom in');
  const zoomOut = button('secondary', '−', () => zoomBy(1 / 1.3));
  zoomOut.setAttribute('aria-label', 'Zoom out');
  const zoomFit = button('secondary', 'Fit', () => {
    fit();
    draw();
  });
  const zoom = el('div', 'zoom');
  zoom.append(zoomIn, zoomOut, zoomFit);
  controls.append(zoom, minimap);

  const islandView = el('div', 'island-view');
  const islandScroll = el('div', 'island-scroll');
  const islandWorld = el('div', 'island-world');
  islandScroll.append(islandWorld);
  const directions = el('div', 'directions');
  islandView.append(islandScroll, directions);
  const panel = el('aside', 'panel');
  const notice = el('div', 'notice');
  notice.setAttribute('role', 'status');
  stage.append(canvas, labels, hoverCard, legend, controls, islandView, notice);
  const body = el('div', 'body');
  body.append(stage, panel);
  root.replaceChildren(header, body);

  const size = () => ({
    width: stage.clientWidth || 1280,
    height: stage.clientHeight || 720,
  });

  const matches = (id: string): boolean => {
    if (laneFilter.size > 0 && !laneFilter.has(lanes.get(id) ?? 'none')) return false;
    if (!query) return true;
    const video = videos.get(id);
    const theme = data.scores[id]?.theme ?? '';
    return `${video?.title} ${video?.channel} ${theme}`.toLowerCase().includes(query);
  };

  // ---------- drawing the overview ----------
  const frame = (): FrameState | null =>
    layout && {
      ...size(),
      camera,
      layout,
      terrain,
      dots,
      byId,
      hoverId,
      matches,
    };

  const placeLabels = () => {
    if (!layout) return;
    Array.from(labels.children).forEach((node, i) => {
      const island = layout!.islands[i];
      const label = node as HTMLElement;
      label.style.left = `${island.x * camera.scale + camera.x}px`;
      label.style.top = `${(island.y - island.radius) * camera.scale + camera.y - 8}px`;
    });
  };

  const draw = () => {
    const state = frame();
    if (!state || openIsland !== null) return;
    const ratio = window.devicePixelRatio || 1;
    const pixelWidth = Math.round(state.width * ratio);
    const pixelHeight = Math.round(state.height * ratio);
    // Resizing a canvas reallocates it, so only do it when the size really changed.
    if (canvas.width !== pixelWidth) canvas.width = pixelWidth;
    if (canvas.height !== pixelHeight) canvas.height = pixelHeight;
    const ctx = canvas.getContext?.('2d');
    if (ctx) {
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      drawFrame(ctx, state);
    }
    drawMinimap(minimap, state);
    placeLabels();
  };

  const fit = () => {
    if (!layout) return;
    const { width, height } = size();
    camera = fitCamera(layout, width, height);
  };

  const zoomBy = (factor: number, at?: { x: number; y: number }) => {
    const { width, height } = size();
    const point = at ?? { x: width / 2, y: height / 2 };
    const scale = Math.min(6, Math.max(0.2, camera.scale * factor));
    camera = {
      scale,
      x: point.x - ((point.x - camera.x) / camera.scale) * scale,
      y: point.y - ((point.y - camera.y) / camera.scale) * scale,
    };
    hideHover();
    draw();
  };

  const hideHover = () => {
    hoverId = null;
    hoverCard.classList.remove('visible');
    canvas.style.cursor = 'grab';
  };

  const dotAt = (x: number, y: number): Dot | undefined => {
    let best: Dot | undefined;
    let bestDistance = Infinity;
    for (const dot of dots) {
      const d = Math.hypot(dot.x * camera.scale + camera.x - x, dot.y * camera.scale + camera.y - y);
      if (d < Math.max(7, dot.r * camera.scale + 3) && d < bestDistance) {
        best = dot;
        bestDistance = d;
      }
    }
    return best;
  };

  const goalLine = (id: string): string => {
    const lane = lanes.get(id) ?? 'none';
    const score = data.scores[id];
    if (lane !== 'useful' || !score) return LANE_LABELS[lane];
    const goals = data.settings.goals;
    const best = goals.reduce((a, b) =>
      (score.relevance[b.id] ?? 0) > (score.relevance[a.id] ?? 0) ? b : a
    );
    return `Useful · ${best.name}`;
  };

  const showHover = (dot: Dot) => {
    const video = videos.get(dot.id);
    const island = layout?.islands[layout.points.get(dot.id)?.island ?? 0];
    if (!video || !island) return;
    hoverId = dot.id;
    const media = el('div', 'media');
    media.append(thumbnail(video.id, ''), el('span', 'duration', duration(video.durationSeconds)));
    const foot = el('div', 'hover-foot');
    const lane = el('span', 'lane', goalLine(video.id));
    lane.style.setProperty('--lane', LANE_COLORS[dot.lane]);
    foot.append(lane, el('span', 'open-hint', 'Click to open ↗'));
    hoverCard.replaceChildren(
      media,
      el('div', 'title', video.title),
      el('div', 'meta', `${video.channel} · ${island.name}`),
      foot
    );
    const { width, height } = size();
    const x = dot.x * camera.scale + camera.x;
    const y = dot.y * camera.scale + camera.y;
    hoverCard.style.left = `${x + 320 > width ? x - 318 : x + 18}px`;
    hoverCard.style.top = `${Math.max(8, Math.min(height - 268, y + 14))}px`;
    hoverCard.classList.add('visible');
    canvas.style.cursor = 'pointer';
  };

  let drag: { x: number; y: number; moved: boolean } | null = null;
  canvas.addEventListener('pointerdown', (e) => {
    drag = { x: e.clientX, y: e.clientY, moved: false };
    canvas.setPointerCapture?.(e.pointerId);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (drag) {
      const dx = e.clientX - drag.x;
      const dy = e.clientY - drag.y;
      if (drag.moved || Math.hypot(dx, dy) > 4) {
        drag = { x: e.clientX, y: e.clientY, moved: true };
        camera = { ...camera, x: camera.x + dx, y: camera.y + dy };
        hideHover();
        draw();
      }
      return;
    }
    const dot = dotAt(e.offsetX, e.offsetY);
    if (dot?.id === hoverId) return;
    if (dot) showHover(dot);
    else hideHover();
    draw();
  });
  canvas.addEventListener('pointerup', (e) => {
    const wasDrag = drag?.moved;
    drag = null;
    if (wasDrag || !layout) return;
    const dot = dotAt(e.offsetX, e.offsetY);
    if (dot) {
      deps.openVideo(watchUrl(dot.id));
      return;
    }
    const wx = (e.offsetX - camera.x) / camera.scale;
    const wy = (e.offsetY - camera.y) / camera.scale;
    const island = layout.islands.find((i) =>
      i.area
        ? Math.abs(i.x - wx) <= i.area.width / 2 && Math.abs(i.y - wy) <= i.area.height / 2
        : Math.hypot(i.x - wx, i.y - wy) <= i.radius + 12
    );
    if (island) showIsland(island.index);
  });
  canvas.addEventListener('pointerleave', () => {
    if (!hoverId) return;
    hideHover();
    draw();
  });
  canvas.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      zoomBy(Math.exp(-e.deltaY * 0.0015), { x: e.offsetX, y: e.offsetY });
    },
    { passive: false }
  );

  // ---------- island view ----------
  const nodes = new Map<string, HTMLButtonElement>();
  let edgeLayer: SVGSVGElement | null = null;
  let base: { id: string; x: number; y: number }[] = [];

  let arranged: { id: string | null; positions: Map<string, { x: number; y: number }> } | null = null;

  /** Spreads thumbnails so none overlap, keeping similar videos side by side. */
  const arrange = (): Map<string, { x: number; y: number }> => {
    if (arranged && arranged.id === selectedId) return arranged.positions;
    const out = base.map((p) => ({ ...p }));
    const boxes = out.map((p) => (p.id === selectedId ? SELECTED : NODE));
    const rounds = out.length > 250 ? 220 : 500;
    for (let it = 0; it < rounds; it++) {
      let moved = false;
      for (let i = 0; i < out.length; i++) {
        for (let j = i + 1; j < out.length; j++) {
          const dx = out[j].x - out[i].x;
          const dy = out[j].y - out[i].y;
          const wantX = (boxes[i].w + boxes[j].w) / 2 + 13;
          const wantY = (boxes[i].h + boxes[j].h) / 2 + 13;
          const ox = wantX - Math.abs(dx);
          const oy = wantY - Math.abs(dy);
          if (ox <= 0 || oy <= 0) continue;
          moved = true;
          if (ox / wantX < oy / wantY) {
            const push = ox * 0.3 * (dx < 0 ? -1 : 1);
            out[i].x -= push;
            out[j].x += push;
          } else {
            const push = oy * 0.3 * (dy < 0 ? -1 : 1);
            out[i].y -= push;
            out[j].y += push;
          }
        }
      }
      if (!moved) break;
    }
    arranged = { id: selectedId, positions: new Map(out.map((p) => [p.id, { x: p.x, y: p.y }])) };
    return arranged.positions;
  };

  const updateIsland = (center: boolean) => {
    if (openIsland === null || !layout || !edgeLayer) return;
    const positions = arrange();
    const xs = [...positions.values()].map((p) => p.x);
    const ys = [...positions.values()].map((p) => p.y);
    const view = size();
    const spanX = Math.max(...xs) - Math.min(...xs) + 280;
    const spanY = Math.max(...ys) - Math.min(...ys) + 220;
    const width = Math.max(view.width, spanX);
    const height = Math.max(view.height, spanY);
    const offsetX = width / 2 - (Math.max(...xs) + Math.min(...xs)) / 2;
    const offsetY = height / 2 - (Math.max(...ys) + Math.min(...ys)) / 2;
    islandWorld.style.width = `${width}px`;
    islandWorld.style.height = `${height}px`;
    edgeLayer.setAttribute('width', String(width));
    edgeLayer.setAttribute('height', String(height));

    const near = new Set((layout.neighbors.get(selectedId ?? '') ?? []).map((n) => n.id));
    nodes.forEach((node, id) => {
      const p = positions.get(id)!;
      node.style.left = `${p.x + offsetX}px`;
      node.style.top = `${p.y + offsetY}px`;
      node.classList.toggle('selected', id === selectedId);
      node.classList.toggle('near', near.has(id));
      node.classList.toggle('dimmed', !matches(id));
      node.setAttribute('aria-pressed', String(id === selectedId));
    });

    const lines: SVGLineElement[] = [];
    const seen = new Set<string>();
    const link = (a: string, b: string, strong: boolean) => {
      const from = positions.get(a);
      const to = positions.get(b);
      const key = a < b ? `${a}|${b}` : `${b}|${a}`;
      if (!from || !to || seen.has(key)) return;
      seen.add(key);
      const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
      line.setAttribute('x1', String(from.x + offsetX));
      line.setAttribute('y1', String(from.y + offsetY));
      line.setAttribute('x2', String(to.x + offsetX));
      line.setAttribute('y2', String(to.y + offsetY));
      if (strong) line.setAttribute('class', 'strong');
      lines.push(line);
    };
    if (selectedId) near.forEach((id) => link(selectedId!, id, true));
    for (const { id } of base) {
      for (const n of (layout.neighbors.get(id) ?? []).slice(0, 2)) link(id, n.id, false);
    }
    edgeLayer.replaceChildren(...lines);

    if (center && selectedId) {
      const p = positions.get(selectedId)!;
      islandScroll.scrollLeft = p.x + offsetX - view.width / 2;
      islandScroll.scrollTop = p.y + offsetY - view.height / 2;
    }
  };

  const scoreRow = (label: string, value: number, color: string) => {
    const row = el('div', 'score');
    const track = el('span', 'track');
    const fill = el('span', 'fill');
    fill.style.width = `${value * 10}%`;
    fill.style.background = color;
    track.append(fill);
    row.append(el('span', 'score-label', label), track, el('span', 'score-value', `${value}/10`));
    return row;
  };

  const renderPanel = () => {
    const video = selectedId ? videos.get(selectedId) : undefined;
    if (!video || !layout) {
      panel.replaceChildren();
      return;
    }
    const score = data.scores[video.id];
    const lane = lanes.get(video.id) ?? 'none';
    const media = button('media', '', () => deps.openVideo(watchUrl(video.id)));
    media.setAttribute('aria-label', `Watch ${video.title} on YouTube`);
    media.append(
      thumbnail(video.id, ''),
      el('span', 'play'),
      el('span', 'duration', duration(video.durationSeconds))
    );
    const pills = el('div', 'pills');
    const lanePill = el('span', 'pill lane-pill', goalLine(video.id));
    lanePill.style.setProperty('--lane', LANE_COLORS[lane]);
    pills.append(lanePill);
    if (score?.theme) pills.append(el('span', 'pill', score.theme));
    const near = layout.neighbors.get(video.id) ?? [];
    if (near.length === 0) pills.append(el('span', 'pill', UNMATCHED_NAME));

    const parts: Node[] = [media, el('h2', '', video.title), el('div', 'meta', details(video)), pills];
    if (score) {
      const scores = el('div', 'scores');
      if (data.settings.goals.length > 0) {
        scores.append(
          scoreRow('Goal match', maxGoalRelevance(score, data.settings.goals), LANE_COLORS.useful)
        );
      }
      scores.append(
        scoreRow('Inspiring', score.inspiring, LANE_COLORS.inspiring),
        scoreRow('Fun', score.fun, LANE_COLORS.fun)
      );
      parts.push(scores);
    }
    parts.push(
      button('primary watch', 'Watch on YouTube ↗', () => deps.openVideo(watchUrl(video.id)))
    );

    const list = el('div', 'closest');
    for (const { id } of near) {
      const other = videos.get(id);
      if (!other) continue;
      const row = button('closest-row', '', () => select(id));
      const text = el('span', 'closest-text');
      text.append(
        el('span', 'closest-title', other.title),
        el('span', 'closest-time', duration(other.durationSeconds))
      );
      row.append(thumbnail(id, ''), text);
      list.append(row);
    }
    parts.push(
      el('h3', '', 'Closest videos'),
      near.length > 0
        ? list
        : el('p', 'no-match', 'Nothing in your list is close enough to this video.')
    );
    panel.replaceChildren(...parts);
    panel.scrollTop = 0;
  };

  const select = (id: string) => {
    if (!layout) return;
    const island = layout.points.get(id)?.island;
    if (island === undefined) return;
    if (island !== openIsland) {
      showIsland(island, id);
      return;
    }
    selectedId = id;
    renderPanel();
    updateIsland(true);
    nodes.get(id)?.focus?.({ preventScroll: true });
  };

  const showIsland = (index: number, videoId?: string) => {
    if (!layout) return;
    const island: MapIsland = layout.islands[index];
    openIsland = index;
    hideHover();
    root.classList.add('in-island');

    const central = island.videoIds
      .map((id) => layout!.points.get(id)!)
      .sort(
        (a, b) =>
          Math.hypot(a.x - island.x, a.y - island.y) - Math.hypot(b.x - island.x, b.y - island.y)
      )[0];
    selectedId = videoId ?? central.id;

    // Grow the island until the thumbnails have room.
    const needed = Math.sqrt((island.videoIds.length * 93 * 58 * 1.6) / Math.PI);
    const spread = Math.max(1, needed / island.radius);
    base = island.videoIds.map((id) => {
      const p = layout!.points.get(id)!;
      return { id, x: (p.x - island.x) * spread, y: (p.y - island.y) * spread };
    });

    nodes.clear();
    arranged = null;
    edgeLayer = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    edgeLayer.setAttribute('class', 'edges');
    islandWorld.replaceChildren(edgeLayer);
    for (const id of island.videoIds) {
      const video = videos.get(id)!;
      const node = button('node', '', () => select(id));
      node.title = video.title;
      node.setAttribute('aria-label', video.title);
      const mark = el('span', 'node-lane');
      mark.style.background = LANE_COLORS[lanes.get(id) ?? 'none'];
      node.append(el('span', 'node-name', video.title), thumbnail(id, ''), mark);
      node.addEventListener('dblclick', () => deps.openVideo(watchUrl(id)));
      nodes.set(id, node);
      islandWorld.append(node);
    }

    directions.replaceChildren(
      ...island.linked.map((other) => {
        const target = layout!.islands[other];
        const angle = Math.atan2(target.y - island.y, target.x - island.x);
        const chip = button('direction', `${target.name} →`, () => showIsland(other));
        chip.style.left = `${50 + Math.cos(angle) * 40}%`;
        chip.style.top = `${50 + Math.sin(angle) * 44}%`;
        return chip;
      })
    );

    const members = island.videoIds.map((id) => videos.get(id)!);
    crumb.textContent = `/ ${island.name}`;
    crumb.append(el('span', 'crumb-count', `${members.length} videos · ${hours(members)}`));
    renderPanel();
    updateIsland(true);
  };

  const showOverview = () => {
    openIsland = null;
    selectedId = null;
    root.classList.remove('in-island');
    crumb.textContent = '';
    panel.replaceChildren();
    islandWorld.replaceChildren();
    directions.replaceChildren();
    nodes.clear();
    if (needsFit) {
      needsFit = false;
      fit();
    }
    draw();
  };

  // ---------- header ----------
  const renderChips = () => {
    const counts: Record<MapLane, number> = { useful: 0, inspiring: 0, fun: 0, none: 0 };
    lanes.forEach((lane) => counts[lane]++);
    chips.replaceChildren(
      ...(Object.keys(LANE_LABELS) as MapLane[]).map((lane) => {
        const chip = button('chip', '', () => {
          if (laneFilter.has(lane)) laneFilter.delete(lane);
          else laneFilter.add(lane);
          renderChips();
          refresh();
        });
        chip.setAttribute('aria-pressed', String(laneFilter.has(lane)));
        const dot = el('span', 'chip-dot');
        dot.style.background = LANE_COLORS[lane];
        chip.append(dot, el('span', '', LANE_LABELS[lane]), el('span', 'count', String(counts[lane])));
        return chip;
      })
    );
  };

  const refresh = () => {
    if (openIsland === null) draw();
    else updateIsland(false);
  };

  search.addEventListener('input', () => {
    query = search.value.trim().toLowerCase();
    refresh();
  });
  search.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || !query || !layout) return;
    const first = dots.find((d) => matches(d.id));
    if (first) select(first.id);
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && openIsland !== null) showOverview();
    if (e.key === '/' && document.activeElement !== search) {
      e.preventDefault();
      search.focus();
    }
  });
  window.addEventListener('resize', () => {
    if (openIsland === null) fit();
    else needsFit = true;
    refresh();
  });

  // ---------- notices and building ----------
  const providerName = () =>
    data.embeddingProvider === 'gemini' ? 'Google Gemini' : 'OpenRouter';
  const mapped = () => Object.keys(data.vectors).length;
  const missing = () => data.videos.length - mapped();
  const upToDate = () => mapped() - data.outdated.length;

  const showNotice = (
    kind: 'card' | 'banner',
    title: string,
    text: string,
    actions: HTMLElement[] = [],
    progress?: number
  ) => {
    notice.className = `notice ${kind}`;
    const parts: Node[] = [el('h2', '', title), el('p', '', text)];
    if (progress !== undefined) {
      const track = el('div', 'track');
      const fill = el('div', 'fill');
      fill.style.width = `${Math.round(progress * 100)}%`;
      track.append(fill);
      parts.push(track);
    }
    if (actions.length > 0) {
      const row = el('div', 'actions');
      row.append(...actions);
      parts.push(row);
    }
    notice.replaceChildren(...parts);
  };

  const hideNotice = () => {
    notice.className = 'notice';
    notice.replaceChildren();
  };

  const idleNotice = () => {
    if (data.videos.length === 0) {
      showNotice(
        'card',
        'No videos yet',
        'Read your Watch Later list in the side panel, then come back to this tab.'
      );
    } else if (upToDate() < data.videos.length && !data.hasApiKey) {
      showNotice(
        layout ? 'banner' : 'card',
        'Add an API key',
        `The map compares videos with an AI model. Add your ${providerName()} API key in Options.`,
        [button('primary', 'Open Options', () => deps.openOptions())]
      );
    } else if (mapped() === 0) {
      const sent = `Sends the title, channel and description of ${data.videos.length} videos to ${providerName()} to place similar videos together. Later, only new videos are sent.`;
      const cost =
        data.embeddingProvider !== 'openrouter'
          ? ''
          : data.embeddingModel === defaultOpenRouterSettings.embeddingModel
            ? ` This uses ${data.embeddingModel}, a paid model, and your OpenRouter credits: about US$0.01 per million tokens, well under 1 cent for a few thousand videos.`
            : ` If ${data.embeddingModel} is a paid model, this uses your OpenRouter credits.`;
      showNotice('card', 'Build your map', sent + cost, [
        button('primary', 'Build map', () => void build()),
      ]);
    } else if (data.outdated.length > 0) {
      const count = data.outdated.length;
      showNotice(
        'banner',
        count === 1 ? '1 video has a new description or title' : `${count} videos have new descriptions or titles`,
        `Update ${count === 1 ? 'it' : 'them'} to place ${count === 1 ? 'it' : 'them'} again.${
          missing() > 0 ? ` This also adds ${missing()} not on the map yet.` : ''
        } Sends the title, channel and description to ${providerName()}.`,
        [button('primary', 'Update map', () => void build())]
      );
    } else if (missing() > 0) {
      const one = missing() === 1;
      showNotice(
        'banner',
        one ? '1 video is not on the map yet' : `${missing()} videos are not on the map yet`,
        one ? 'Add it to see where it belongs.' : 'Add them to see where they belong.',
        [button('primary', one ? 'Add it' : 'Add them', () => void build())]
      );
    } else if (Object.keys(data.scores).length === 0) {
      showNotice(
        'banner',
        'Score your videos to name the islands',
        'Island names and dot colours come from the scores made in the side panel.'
      );
    } else {
      hideNotice();
    }
  };

  const apply = () => {
    // A new score or a new video must not throw the person out of where they were.
    const previous = openIsland === null ? null : selectedId;
    const before = dots.map((d) => d.id).join();
    const view = camera;
    videos = new Map(data.videos.map((v) => [v.id, v]));
    const onMap = data.videos.filter((v) => data.vectors[v.id]);
    lanes = new Map(
      onMap.map((v) => [v.id, videoLane(data.scores[v.id], data.settings.goals, data.settings)])
    );
    totals.textContent = onMap.length > 0 ? `${onMap.length} videos · ${hours(onMap)}` : '';
    layout =
      onMap.length > 0
        ? buildMapLayout(
            onMap.map((v) => ({
              id: v.id,
              vector: unpackVector(data.vectors[v.id]),
              theme: data.scores[v.id]?.theme ?? null,
            }))
          )
        : null;
    dots = layout
      ? [...layout.points.values()].map((p) => ({
          id: p.id,
          x: p.x,
          y: p.y,
          r: dotRadius(videos.get(p.id)!.durationSeconds),
          lane: lanes.get(p.id) ?? 'none',
        }))
      : [];
    byId = new Map(dots.map((d) => [d.id, d]));
    // Terrain shows how dense a topic is, which means nothing for unrelated videos.
    terrain = layout
      ? paintTerrain(layout, dots.filter((d) => !layout!.islands[layout!.points.get(d.id)!.island].area))
      : null;
    root.classList.toggle('has-map', Boolean(layout));

    labels.replaceChildren(
      ...(layout?.islands ?? []).map((island) => {
        const members = island.videoIds.map((id) => videos.get(id)!);
        const label = button('island-label', '', () => showIsland(island.index));
        label.append(
          el('span', 'island-name', island.name),
          el('span', 'island-count', `${members.length} videos · ${hours(members)}`)
        );
        return label;
      })
    );
    renderChips();
    hideHover();
    // Measure the overview with the side panel closed.
    openIsland = null;
    root.classList.remove('in-island');
    if (dots.map((d) => d.id).join() === before) camera = view;
    else fit();
    showOverview();
    if (previous && layout?.points.has(previous)) select(previous);
    idleNotice();
  };

  const reload = async () => {
    data = await deps.getData();
    apply();
  };

  const build = async () => {
    if (building) return;
    building = true;
    stopRequested = false;
    let done = upToDate();
    let total = data.videos.length;
    let retries = 0;
    let failure: string | null = null;
    const stop = () =>
      button('secondary', 'Stop', () => {
        stopRequested = true;
        showNotice(layout ? 'banner' : 'card', 'Stopping…', 'Finishing the current batch.');
      });
    const progress = (text: string) =>
      showNotice(
        layout ? 'banner' : 'card',
        'Comparing your videos',
        text,
        [stop()],
        total > 0 ? done / total : 0
      );

    try {
      while (!stopRequested) {
        progress(`${done} of ${total} done. Keep this tab open.`);
        const res = await deps.embedBatch();
        if (res.ok) {
          done = res.done ?? done;
          total = res.total ?? total;
          retries = 0;
          if (done >= total) break;
          await wait(data.embeddingProvider === 'gemini' ? 1000 : 3100);
        } else if (res.rateLimited && retries < MAX_RATE_LIMIT_RETRIES) {
          retries++;
          progress(`${done} of ${total} done. Waiting for the provider’s rate limit…`);
          await wait(20_000 * retries);
        } else {
          failure = res.error ?? 'The provider did not answer.';
          break;
        }
      }
    } catch (err) {
      failure = err instanceof Error ? err.message : String(err);
    }

    if (!stopRequested && !failure) {
      showNotice('card', 'Arranging the map…', `${total} videos.`);
      await wait(30);
    }
    building = false;
    await reload();
    if (failure) {
      showNotice(
        layout ? 'banner' : 'card',
        `Stopped at ${upToDate()} of ${data.videos.length} videos`,
        failure,
        [button('primary', 'Try again', () => void build())]
      );
    }
  };

  apply();

  return {
    reload: async () => {
      if (!building) await reload();
    },
  };
}

if (typeof document !== 'undefined') {
  const appEl = document.getElementById('map-app');
  if (appEl && typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
    void (async () => {
      const controller = await mountMap(appEl, {
        async getData() {
          const res = await chrome.runtime.sendMessage({ type: 'GET_MAP_DATA' });
          return res.data;
        },
        async embedBatch() {
          return chrome.runtime.sendMessage({ type: 'EMBED_BATCH' });
        },
        openVideo(url) {
          void chrome.tabs.create({ url });
        },
        openOptions() {
          chrome.runtime.openOptionsPage?.();
        },
      });

      // A newly read list or new scores change the map. Embeddings are handled by the build.
      let pending: ReturnType<typeof setTimeout> | undefined;
      chrome.storage?.onChanged?.addListener((changes) => {
        if (!['lastReadVideos', 'scoreCache', 'overrides', 'settings'].some((k) => k in changes)) {
          return;
        }
        clearTimeout(pending);
        pending = setTimeout(() => void controller.reload(), 1500);
      });
    })();
  }
}
