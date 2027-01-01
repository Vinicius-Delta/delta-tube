/**
 * The Watch Later map page: a sky of theme islands. Choosing a video or an island dives
 * into its constellation, where the stars become thumbnails, with a detail panel beside.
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
import type { MapData, PrioritizerStatus } from '../background/orchestrator';
import { BIN_ICON } from '../icons';
import {
  dotRadius,
  drawFrame,
  drawMinimap,
  fitCamera,
  paintNebula,
  starRadius,
  Camera,
  Dot,
  FrameState,
  Nebula,
  LANE_COLORS,
} from './draw';
import {
  constellationLines,
  islandBridges,
  looseOffset,
  videosWithRays,
  Line,
} from './constellation';
import {
  arrivalScale,
  ARROWS,
  cameraAt,
  cameraOnIsland,
  cameraOnVideo,
  createFlight,
  ease,
  mix,
  nextVideo,
  revealAt,
  spreadThumbs,
  TIMES,
  Point,
} from './dive';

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
  /**
   * Marks a video for removal on the next apply, or undoes it. Returns the marked ids and the
   * ids of the videos still in the list.
   */
  setMarked: (videoId: string, marked: boolean) => Promise<{ marked: string[]; listed: string[] }>;
  wait?: (ms: number) => Promise<void>;
}

const LANE_LABELS: Record<MapLane, string> = {
  useful: 'Useful',
  inspiring: 'Inspiring',
  fun: 'Fun',
  none: 'Unsorted',
};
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
  let nebula: Nebula | null = null;
  let lines: Line[] = [];
  let bridges: Line[] = [];
  let rays = new Set<string>();
  let camera: Camera = { scale: 1, x: 0, y: 0 };
  let hoverId: string | null = null;
  /** The island the person dived into; null in the sky. */
  let openIsland: number | null = null;
  let selectedId: string | null = null;
  /** Videos that the next apply, in the side panel, removes from Watch Later. */
  let marked = new Set<string>();
  /** Videos in the saved list, which may have lost some since the map was laid out. */
  let listed: Set<string> | null = null;
  const isGone = (id: string) => listed !== null && !listed.has(id);
  /** The marked videos and the ones that are gone, which look the same. */
  let greyed = new Set<string>();
  const updateGreyed = () => {
    greyed = new Set([...videos.keys()].filter((id) => isGone(id) || marked.has(id)));
  };
  /** What to say about a video that is leaving or has left; null for the others. */
  const leavingText = (id: string) =>
    isGone(id) ? 'No longer in Watch Later' : marked.has(id) ? 'Marked for removal' : null;
  /** Positions of the stars in the sky. In a constellation they move to make room. */
  let homes = new Map<string, Point>();
  /** Where the person was before the first dive, to bring them back there. */
  let sky: Camera | null = null;
  const flight = createFlight();
  /** On the way back to the sky, with the thumbnails still fading. */
  let surfacing = false;
  let reveal = 0;
  let warp = 0;
  /** Scale that fits the whole map. */
  let wholeScale = 1;
  /** Scale at which the thumbnails are at full size. */
  let depth = 1;
  /** Zooming out below this leaves the constellation. */
  let leaveBelow = 0;
  let query = '';
  const laneFilter = new Set<MapLane>();
  let building = false;
  let stopRequested = false;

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
    if (openIsland !== null) return showOverview(true);
    if (flight.active) return;
    fit();
    draw();
  });
  const zoom = el('div', 'zoom');
  zoom.append(zoomIn, zoomOut, zoomFit);
  controls.append(zoom, minimap);

  const thumbs = el('div', 'thumbs');
  const thumbGroup = el('div', 'thumb-group');
  thumbs.append(thumbGroup);
  const directions = el('div', 'directions');
  const panel = el('aside', 'panel');
  const notice = el('div', 'notice');
  notice.setAttribute('role', 'status');
  stage.append(canvas, labels, hoverCard, thumbs, directions, legend, controls, notice);
  const body = el('div', 'body');
  body.append(stage, panel);
  root.replaceChildren(header, body);

  const size = () => ({
    width: stage.clientWidth || 1280,
    height: stage.clientHeight || 720,
  });
  /** The stage as it is without the detail panel. */
  const fullSize = () => ({ ...size(), width: body.clientWidth || 1280 });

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
      nebula,
      lines,
      bridges,
      rays,
      dots,
      byId,
      hoverId,
      selectedId,
      marked: greyed,
      reveal,
      warp,
      wholeScale,
      matches,
    };

  const placeLabels = () => {
    if (!layout) return;
    labels.classList.toggle('far', camera.scale < 1);
    Array.from(labels.children).forEach((node, i) => {
      const island = layout!.islands[i];
      const label = node as HTMLElement;
      label.style.left = `${island.x * camera.scale + camera.x}px`;
      label.style.top = `${(island.y - island.radius) * camera.scale + camera.y - 8}px`;
    });
  };

  const draw = () => {
    const state = frame();
    if (!state) return;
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
    placeThumbs();
  };

  const fit = () => {
    if (!layout) return;
    const { width, height } = fullSize();
    camera = fitCamera(layout, width, height);
    wholeScale = camera.scale;
  };

  const zoomBy = (factor: number, at?: { x: number; y: number }) => {
    if (flight.active) return;
    if (openIsland !== null && factor < 1 && camera.scale * factor < leaveBelow) {
      showOverview();
      return;
    }
    const { width, height } = size();
    const point = at ?? { x: width / 2, y: height / 2 };
    const scale = Math.min(openIsland === null ? 6 : depth * 1.5, Math.max(0.2, camera.scale * factor));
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
      if (d < Math.max(9, starRadius(dot, camera.scale) + 5) && d < bestDistance) {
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
    foot.append(lane, el('span', 'open-hint', leavingText(dot.id) ?? 'Click for details'));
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

  const onStage = (e: MouseEvent) => {
    const box = stage.getBoundingClientRect();
    return { x: e.clientX - box.left, y: e.clientY - box.top };
  };

  // Thumbnails can cover the sky, so a drag may start on one of them too.
  let drag: { x: number; y: number; moved: boolean } | null = null;
  const startDrag = (e: PointerEvent) => {
    if (!flight.active && e.button === 0) drag = { x: e.clientX, y: e.clientY, moved: false };
  };
  canvas.addEventListener('pointerdown', startDrag);
  thumbs.addEventListener('pointerdown', startDrag);
  stage.addEventListener('pointermove', (e) => {
    if (drag) {
      const dx = e.clientX - drag.x;
      const dy = e.clientY - drag.y;
      if (drag.moved || Math.hypot(dx, dy) > 4) {
        // With the capture, letting go over a thumbnail does not count as a click on it.
        if (!drag.moved) canvas.setPointerCapture?.(e.pointerId);
        drag = { x: e.clientX, y: e.clientY, moved: true };
        camera = { ...camera, x: camera.x + dx, y: camera.y + dy };
        hideHover();
        draw();
      }
      return;
    }
    if (flight.active || e.target !== canvas) return;
    const at = onStage(e);
    const dot = dotAt(at.x, at.y);
    if (!dot && !hoverId) return;
    if (dot?.id === hoverId) return;
    if (dot) showHover(dot);
    else hideHover();
    draw();
  });
  window.addEventListener('pointercancel', () => (drag = null));
  window.addEventListener('pointerup', (e) => {
    const clicked = drag && !drag.moved;
    drag = null;
    if (!clicked || e.target !== canvas || flight.active || !layout) return;
    const at = onStage(e);
    const dot = dotAt(at.x, at.y);
    if (dot) {
      dive(dot.id);
      return;
    }
    if (openIsland !== null) {
      showOverview();
      return;
    }
    const wx = (at.x - camera.x) / camera.scale;
    const wy = (at.y - camera.y) / camera.scale;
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
  stage.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      zoomBy(Math.exp(-e.deltaY * 0.0015), onStage(e));
    },
    { passive: false }
  );

  // ---------- thumbnails of the open constellation ----------
  const nodes = new Map<string, HTMLButtonElement>();
  let thumbsIsland: number | null = null;

  /** False while the stars travel and the thumbnails wait where they will end up. */
  let followStars = true;
  const seats = new Map<string, Point>();

  /** Puts thumbnails in the group, in pixels at full size from the middle of the island. */
  const seatThumbs = (island: MapIsland, places: Map<string, Point>, onlySeen = false) => {
    const { width, height } = size();
    nodes.forEach((node, id) => {
      const place = places.get(id);
      if (!place) return;
      if (onlySeen) {
        const x = place.x * camera.scale + camera.x;
        const y = place.y * camera.scale + camera.y;
        if (x < -130 || y < -80 || x > width + 130 || y > height + 80) return;
      }
      const seat = { x: (place.x - island.x) * depth, y: (place.y - island.y) * depth };
      const old = seats.get(id);
      if (old && Math.abs(old.x - seat.x) < 0.1 && Math.abs(old.y - seat.y) < 0.1) return;
      seats.set(id, seat);
      node.style.left = `${seat.x}px`;
      node.style.top = `${seat.y}px`;
    });
  };

  // The group moves as one. Moving each thumbnail made an island of 130 stutter.
  const placeThumbs = () => {
    if (nodes.size === 0 || !layout || thumbsIsland === null) return;
    const island = layout.islands[thumbsIsland];
    // In a slide the ones out of view wait for the last frame.
    if (followStars) seatThumbs(island, byId, flight.active);
    const x = island.x * camera.scale + camera.x;
    const y = island.y * camera.scale + camera.y;
    thumbGroup.style.transform = `translate(${x}px, ${y}px) scale(${camera.scale / depth})`;
    thumbs.style.opacity = String(reveal);
    thumbs.style.visibility = reveal > 0 ? '' : 'hidden';
  };

  const markThumbs = () => {
    const near = selectedId
      ? new Set((layout?.neighbors.get(selectedId) ?? []).map((n) => n.id))
      : null;
    nodes.forEach((node, id) => {
      const chosen = id === selectedId;
      node.classList.toggle('chosen', chosen);
      node.classList.toggle('near', Boolean(near?.has(id)));
      node.classList.toggle('far-off', Boolean(near) && !chosen && !near!.has(id));
      node.classList.toggle('left-out', !matches(id));
      node.setAttribute('aria-pressed', String(chosen));
      const leaving = leavingText(id);
      node.classList.toggle('marked', leaving !== null);
      const title = videos.get(id)?.title ?? '';
      node.setAttribute(
        'aria-label',
        leaving ? `${title}, ${leaving[0].toLowerCase()}${leaving.slice(1)}` : title
      );
    });
  };

  const clearThumbs = () => {
    nodes.clear();
    seats.clear();
    thumbsIsland = null;
    thumbGroup.replaceChildren();
  };

  let firstClick: string | null = null;
  const fillThumbs = (island: MapIsland) => {
    clearThumbs();
    thumbsIsland = island.index;
    for (const id of island.videoIds) {
      const video = videos.get(id)!;
      const node = button('thumb', '', () => {
        if (!flight.active && id !== selectedId) dive(id);
      });
      // A double click opens the video it started on, even if the thumbnails moved meanwhile.
      node.addEventListener('click', (e) => {
        if (e.detail < 2) firstClick = id;
      });
      node.addEventListener('dblclick', () => {
        if (firstClick === id) deps.openVideo(watchUrl(id));
      });
      const lane = el('span', 'thumb-lane');
      lane.style.background = LANE_COLORS[lanes.get(id) ?? 'none'];
      const bin = el('span', 'thumb-bin');
      bin.innerHTML = BIN_ICON;
      node.append(
        thumbnail(id, ''),
        lane,
        bin,
        el('span', 'duration', duration(video.durationSeconds)),
        el('span', 'thumb-name', video.title)
      );
      nodes.set(id, node);
      thumbGroup.append(node);
    }

    directions.replaceChildren(
      ...island.linked.map((other) => {
        const target = layout!.islands[other];
        const angle = Math.atan2(target.y - island.y, target.x - island.x);
        const chip = button('direction', `${target.name} →`, () => showIsland(other));
        chip.style.left = `${50 + Math.cos(angle) * 43}%`;
        chip.style.top = `${50 + Math.sin(angle) * 46.5}%`;
        return chip;
      })
    );

    const members = island.videoIds.map((id) => videos.get(id)!);
    crumb.textContent = `/ ${island.name}`;
    crumb.append(el('span', 'crumb-count', `${members.length} videos · ${hours(members)}`));
  };

  // Tab can reach a thumbnail outside the view: bring it in.
  thumbs.addEventListener('focusin', (e) => {
    const id = [...nodes].find(([, node]) => node === e.target)?.[0];
    const dot = id ? byId.get(id) : undefined;
    if (!dot || flight.active || drag) return;
    const { width, height } = size();
    const inside = (value: number, length: number) => Math.max(80, Math.min(length - 80, value)) - value;
    const dx = inside(dot.x * camera.scale + camera.x, width);
    const dy = inside(dot.y * camera.scale + camera.y, height);
    if (!dx && !dy) return;
    camera = { ...camera, x: camera.x + dx, y: camera.y + dy };
    draw();
  });

  // ---------- detail panel ----------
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

    const head = el('div', 'panel-head');
    const close = button('icon-close', '', () => closeDetails());
    close.setAttribute('aria-label', 'Close details');
    head.append(el('span', '', layout.islands[layout.points.get(video.id)!.island].name), close);

    const parts: Node[] = [head, media, el('h2', '', video.title), el('div', 'meta', details(video)), pills];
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
    const gone = isGone(video.id);
    const leaving = gone || marked.has(video.id);
    panel.classList.toggle('is-marked', leaving);
    if (leaving) {
      parts.push(
        el(
          'p',
          'mark-notice',
          gone
            ? 'No longer in your Watch Later list. It leaves the map in a moment.'
            : 'Marked for removal. It leaves YouTube when you apply in the side panel.'
        )
      );
    }
    const mark = button('secondary watch mark-removal', '', () => void toggleMark(video.id));
    if (!leaving) mark.innerHTML = BIN_ICON;
    mark.append(leaving ? 'Undo removal' : 'Remove from Watch Later');
    parts.push(
      button(`${leaving ? 'secondary' : 'primary'} watch`, 'Watch on YouTube ↗', () =>
        deps.openVideo(watchUrl(video.id))
      )
    );
    // Nothing is left to remove or undo.
    if (!gone) parts.push(mark);

    const list = el('div', 'closest');
    for (const { id } of near) {
      const other = videos.get(id);
      if (!other) continue;
      const row = button('closest-row', '', () => dive(id));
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
    const scroll = panel.dataset.video === video.id ? panel.scrollTop : 0;
    panel.dataset.video = video.id;
    panel.replaceChildren(...parts);
    panel.scrollTop = scroll;
  };

  // ---------- marks for removal ----------
  /** Only the looks change: no video moves and the view stays. */
  const showMarks = (ids: string[] = data.marked, listedIds?: string[]) => {
    data.marked = ids;
    marked = new Set(ids);
    if (listedIds) listed = new Set(listedIds);
    updateGreyed();
    const focused = document.activeElement?.classList.contains('mark-removal');
    markThumbs();
    renderPanel();
    if (focused) panel.querySelector<HTMLElement>('.mark-removal')?.focus({ preventScroll: true });
    draw();
  };

  const toggleMark = async (id: string) => {
    const now = await deps.setMarked(id, !marked.has(id));
    showMarks(now.marked, now.listed);
  };

  // ---------- diving and coming back ----------
  interface Landing {
    camera: Camera;
    /** Where the stars end up. Those left out go home. */
    places: Map<string, Point>;
    reveal: number;
    /** The video that stays the centre of the movement, or else a point of the map. */
    anchor: string | null;
    middle: Point;
    ms: number;
    lift?: number;
    /** The thumbnails move with their stars, instead of waiting in their final places. */
    follow?: boolean;
    done?: () => void;
  }

  /** The only way the camera travels: dives, slides, flights between islands and the way back. */
  const fly = (to: Landing) => {
    const calm = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    const start = new Map<string, Point>(dots.map((d) => [d.id, { x: d.x, y: d.y }]));
    const end = (id: string) => to.places.get(id) ?? homes.get(id)!;
    const shown = reveal;
    const move = {
      from: camera,
      to: to.camera,
      start: to.anchor ? start.get(to.anchor)! : to.middle,
      end: to.anchor ? end(to.anchor) : to.middle,
      lift: to.lift ?? 0,
    };
    drag = null;
    hideHover();
    followStars = Boolean(to.follow);
    if (!followStars && openIsland !== null) seatThumbs(layout!.islands[openIsland], to.places);
    thumbs.classList.toggle('flying', !followStars);
    flight.start(calm ? 0 : to.ms, (t) => {
      const e = ease(t);
      const before = camera.scale;
      camera = cameraAt(move, e);
      warp = t < 1 ? Math.log(camera.scale / before) : 0;
      reveal = revealAt(shown, to.reveal, e);
      for (const dot of dots) {
        const a = start.get(dot.id)!;
        const b = end(dot.id);
        dot.x = mix(a.x, b.x, e);
        dot.y = mix(a.y, b.y, e);
      }
      if (t === 1) {
        thumbs.classList.remove('flying');
        followStars = !surfacing;
        to.done?.();
      }
      draw();
    });
  };

  /** Opens a constellation and says what kind of move leads there. */
  const enter = (index: number, instant: boolean) => {
    if (openIsland === null && !surfacing) sky = camera;
    const fresh = openIsland !== index;
    const between = openIsland !== null && fresh;
    surfacing = false;
    openIsland = index;
    if (fresh) {
      reveal = 0;
      fillThumbs(layout!.islands[index]);
    }
    root.classList.add('zoomed');
    return {
      fresh,
      ms: instant ? 0 : fresh ? TIMES.dive : TIMES.slide,
      lift: between ? 0.7 : 0,
      follow: !fresh,
    };
  };

  const land = (island: MapIsland, chosen: string | null) => {
    depth = arrivalScale(island, wholeScale);
    const places = spreadThumbs(island, homes, chosen, depth);
    const whole = cameraOnIsland(places, depth, size());
    // A large island is framed from further away, and that must not count as leaving.
    leaveBelow = Math.min(depth * 0.45, whole.scale * 0.7);
    markThumbs();
    return { places, whole };
  };

  const dive = (id: string, instant = false) => {
    const point = layout?.points.get(id);
    if (!layout || !point) return;
    const island = layout.islands[point.island];
    const { fresh, ...pace } = enter(point.island, instant);
    selectedId = id;
    root.classList.add('has-details');
    renderPanel();
    const { places } = land(island, id);
    const scale = fresh || camera.scale < depth * 0.8 ? depth : camera.scale;
    fly({
      camera: cameraOnVideo(places.get(id)!, island, scale, size()),
      places,
      reveal: 1,
      anchor: id,
      middle: island,
      ...pace,
    });
    if (!instant) nodes.get(id)?.focus({ preventScroll: true });
  };

  /** The whole constellation, with no video chosen. */
  const showIsland = (index: number, instant = false) => {
    if (!layout) return;
    const island = layout.islands[index];
    const { fresh: _, ...pace } = enter(index, instant);
    selectedId = null;
    root.classList.remove('has-details');
    renderPanel();
    const { places, whole } = land(island, null);
    fly({ camera: whole, places, reveal: 1, anchor: null, middle: island, ...pace });
    if (!instant) canvas.focus({ preventScroll: true });
  };

  const closeDetails = () => {
    if (openIsland !== null) showIsland(openIsland);
  };

  /** Takes away what belongs to a constellation, except the thumbnails that are still fading. */
  const leave = () => {
    openIsland = null;
    selectedId = null;
    root.classList.remove('zoomed', 'has-details');
    crumb.textContent = '';
    directions.replaceChildren();
    renderPanel();
  };

  /** The sky at rest, without a move. */
  const rest = () => {
    flight.cancel();
    leave();
    surfacing = false;
    reveal = 0;
    warp = 0;
    clearThumbs();
    for (const dot of dots) Object.assign(dot, homes.get(dot.id));
  };

  /** Back to the sky: to where the person was, or to the whole map. */
  const showOverview = (whole = false) => {
    if (openIsland === null || !layout) return;
    const middle = layout.islands[openIsland];
    const anchor = selectedId;
    const { width, height } = fullSize();
    leave();
    surfacing = true;
    canvas.focus({ preventScroll: true });
    fly({
      camera: whole || !sky ? fitCamera(layout, width, height) : sky,
      places: new Map(),
      reveal: 0,
      anchor,
      middle,
      ms: TIMES.surface,
      done: () => {
        surfacing = false;
        clearThumbs();
      },
    });
  };

  canvas.tabIndex = 0;
  canvas.setAttribute('role', 'application');
  canvas.setAttribute(
    'aria-label',
    'Map of videos. Arrow keys go to the nearest video, Escape goes back to the whole map.'
  );
  stage.addEventListener('keydown', (e) => {
    const way = ARROWS[e.key];
    if (!way || (e.target !== canvas && !thumbs.contains(e.target as Node))) return;
    e.preventDefault();
    if (flight.active) return;
    const open = dots.filter((d) => matches(d.id));
    const focused = [...nodes].find(([, node]) => node === document.activeElement)?.[0];
    const from = byId.get(selectedId ?? focused ?? '');
    if (from) {
      const next = nextVideo(from, open, way);
      if (next) dive(next.id);
      return;
    }
    // Nothing to start from: take the video nearest to the middle of the view.
    const { width, height } = size();
    const x = (width / 2 - camera.x) / camera.scale;
    const y = (height / 2 - camera.y) / camera.scale;
    const away = (d: Dot) => Math.hypot(d.x - x, d.y - y);
    const first = open.reduce<Dot | null>((a, b) => (a && away(a) <= away(b) ? a : b), null);
    if (first) dive(first.id);
  });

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
          draw();
        });
        chip.setAttribute('aria-pressed', String(laneFilter.has(lane)));
        const dot = el('span', 'chip-dot');
        dot.style.background = LANE_COLORS[lane];
        chip.append(dot, el('span', '', LANE_LABELS[lane]), el('span', 'count', String(counts[lane])));
        return chip;
      })
    );
  };

  search.addEventListener('input', () => {
    query = search.value.trim().toLowerCase();
    markThumbs();
    draw();
  });
  search.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || !query || !layout) return;
    const first = dots.find((d) => matches(d.id));
    if (first) dive(first.id);
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && openIsland !== null) showOverview();
    if (e.key === '/' && document.activeElement !== search) {
      e.preventDefault();
      search.focus();
    }
  });
  window.addEventListener('resize', () => {
    if (!layout) return;
    if (openIsland === null) {
      rest();
      fit();
      draw();
      return;
    }
    // The old view of the sky no longer fits this window.
    const { width, height } = fullSize();
    sky = fitCamera(layout, width, height);
    wholeScale = sky.scale;
    if (selectedId) dive(selectedId, true);
    else showIsland(openIsland, true);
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
    const chosen = selectedId;
    const members = openIsland === null ? [] : layout!.islands[openIsland].videoIds;
    const before = dots.map((d) => d.id).join();
    const view = openIsland !== null || surfacing ? sky : camera;
    const onScreen = (id: string): Point => {
      const dot = byId.get(id)!;
      return { x: dot.x * camera.scale + camera.x, y: dot.y * camera.scale + camera.y };
    };
    const held = chosen && !flight.active ? onScreen(chosen) : null;
    const focusedThumb = thumbs.contains(document.activeElement);
    const inside = camera;
    flight.cancel();
    surfacing = false;
    videos = new Map(data.videos.map((v) => [v.id, v]));
    marked = new Set(data.marked);
    updateGreyed();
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
      ? [...layout.points.values()].map((p) => {
          const shift = layout!.islands[p.island].area ? looseOffset(p.id) : { x: 0, y: 0 };
          return {
            id: p.id,
            x: p.x + shift.x,
            y: p.y + shift.y,
            r: dotRadius(videos.get(p.id)!.durationSeconds),
            lane: lanes.get(p.id) ?? 'none',
          };
        })
      : [];
    byId = new Map(dots.map((d) => [d.id, d]));
    homes = new Map(dots.map((d) => [d.id, { x: d.x, y: d.y }]));
    lines = layout ? constellationLines(layout) : [];
    bridges = layout ? islandBridges(layout) : [];
    rays = layout ? videosWithRays(layout, (id) => videos.get(id)!.durationSeconds || 0) : new Set();
    // The nebula shows where a topic gathers, which means nothing for unrelated videos.
    nebula = layout
      ? paintNebula(layout, dots.filter((d) => !layout!.islands[layout!.points.get(d.id)!.island].area))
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
    fit();
    if (view && dots.map((d) => d.id).join() === before) camera = view;
    sky = camera;
    const stay = chosen ? (byId.has(chosen) ? chosen : null) : members.find((id) => byId.has(id));
    if (stay && layout) {
      // Stay in the constellation: only its content is new.
      camera = inside;
      openIsland = layout.points.get(stay)!.island;
      fillThumbs(layout.islands[openIsland]);
      if (chosen) {
        dive(chosen, true);
        if (held) {
          const now = onScreen(chosen);
          camera = { ...camera, x: camera.x + held.x - now.x, y: camera.y + held.y - now.y };
          draw();
        }
      } else {
        showIsland(openIsland, true);
      }
      if (focusedThumb) (chosen ? nodes.get(chosen) : canvas)?.focus({ preventScroll: true });
    } else {
      rest();
      draw();
    }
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
    showMarks,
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
        async setMarked(videoId, marked) {
          const res = await chrome.runtime.sendMessage({ type: 'SET_MARKED', videoId, marked });
          const state = res.state as PrioritizerStatus;
          return { marked: state.marked, listed: state.videos.map((v) => v.id) };
        },
      });

      // A newly read list or new scores change the map. Embeddings are handled by the build.
      let pending: ReturnType<typeof setTimeout> | undefined;
      chrome.storage?.onChanged?.addListener((changes) => {
        // The map is laid out again only when the changes pause, which during an apply can take
        // long. Until then, a removed video is shown as gone.
        if ('markedForRemoval' in changes || 'lastReadVideos' in changes) {
          controller.showMarks(
            changes.markedForRemoval?.newValue as string[] | undefined,
            (changes.lastReadVideos?.newValue as Video[] | undefined)?.map((v) => v.id)
          );
        }
        if (!['lastReadVideos', 'scoreCache', 'overrides', 'settings'].some((k) => k in changes)) {
          return;
        }
        clearTimeout(pending);
        pending = setTimeout(() => void controller.reload(), 1500);
      });
    })();
  }
}
