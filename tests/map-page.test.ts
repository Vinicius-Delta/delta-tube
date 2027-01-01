// @vitest-environment jsdom
import { afterEach, beforeEach, describe, it, expect } from 'vitest';
import type { MapData } from '../src/background/orchestrator';
import {
  buildMapLayout,
  defaultSettings,
  packVector,
  UNMATCHED_NAME,
  unpackVector,
  Video,
} from '../src/core';
import { mountMap, watchUrl } from '../src/map';
import { looseOffset } from '../src/map/constellation';
import { Dot, drawFrame, fitCamera, LANE_COLORS } from '../src/map/draw';

function seeded(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 0x100000000 - 0.5;
  };
}

/** Three topics of 12 videos and one video like nothing else. */
function sample(outdated: string[] = []): MapData {
  const noise = seeded(3);
  const videos: Video[] = [];
  const vectors: Record<string, string> = {};
  const add = (id: string, title: string, vector: number[]) => {
    videos.push({
      id,
      title,
      channel: 'Ch',
      durationSeconds: 60,
      descriptionExcerpt: '',
      position: videos.length + 1,
    });
    vectors[id] = packVector(vector);
  };
  for (const topic of ['cooking', 'blender', 'music']) {
    const base = Array.from({ length: 64 }, noise);
    for (let i = 0; i < 12; i++) add(`${topic}-${i}`, `${topic} ${i}`, base.map((x) => x + noise() * 0.4));
  }
  add('juggle', 'Juggling', Array.from({ length: 64 }, noise));
  return {
    videos,
    vectors,
    outdated,
    marked: [],
    scores: {},
    settings: { ...defaultSettings, goals: [] },
    embeddingProvider: 'openrouter',
    embeddingModel: defaultSettings.embeddingModel,
    hasApiKey: true,
  };
}

const reloads = new WeakMap<HTMLElement, () => Promise<void>>();
/** What the page does when the marks change in the side panel. */
const markElsewhere = new WeakMap<HTMLElement, (ids?: string[], listed?: string[]) => void>();

async function mount(
  data: MapData,
  onBatch: () => void = () => {},
  openVideo: (url: string) => void = () => {}
) {
  const root = document.createElement('div');
  document.body.replaceChildren(root);
  const controller = await mountMap(root, {
    getData: async () => data,
    embedBatch: async () => {
      onBatch();
      data.outdated = [];
      return { ok: true, done: data.videos.length, total: data.videos.length };
    },
    openVideo,
    openOptions: () => {},
    setMarked: async (id, marked) => {
      data.marked = [...data.marked.filter((m) => m !== id), ...(marked ? [id] : [])];
      return { marked: data.marked, listed: data.videos.map((v) => v.id) };
    },
    wait: async () => {},
  });
  reloads.set(root, controller.reload);
  markElsewhere.set(root, controller.showMarks);
  return root;
}

const labelled = (root: HTMLElement, name: string) =>
  [...root.querySelectorAll<HTMLButtonElement>('.island-label')].find((l) =>
    l.querySelector('.island-name')!.textContent!.startsWith(name)
  );

const thumb = (root: HTMLElement, title: string) =>
  root.querySelector<HTMLButtonElement>(`.thumb[aria-label="${title}"]`)!;
const chosen = (root: HTMLElement) =>
  [...root.querySelectorAll('.thumb.chosen')].map((n) => n.getAttribute('aria-label'));
const zoomed = (root: HTMLElement) => root.classList.contains('zoomed');
/** The titles follow the camera, so their places tell where it is. */
const cameraOf = (root: HTMLElement) =>
  [...root.querySelectorAll<HTMLElement>('.island-label')].map((l) => `${l.style.left} ${l.style.top}`);
const press = (target: EventTarget, key: string) =>
  target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));

function pointer(root: HTMLElement, type: string, x: number, y: number, on = '.overview') {
  root
    .querySelector(on)!
    .dispatchEvent(new MouseEvent(type, { clientX: x, clientY: y, bubbles: true }));
}
function clickAt(root: HTMLElement, x: number, y: number) {
  pointer(root, 'pointerdown', x, y);
  pointer(root, 'pointerup', x, y);
}

/** Where a star is on the screen before anyone moves the map. */
function starAt(data: MapData, id: string) {
  const layout = buildMapLayout(
    data.videos.map((v) => ({ id: v.id, vector: unpackVector(data.vectors[v.id]), theme: null }))
  );
  const camera = fitCamera(layout, 1280, 720);
  const home = layout.points.get(id)!;
  const shift = layout.islands[home.island].area ? looseOffset(id) : { x: 0, y: 0 };
  return {
    x: (home.x + shift.x) * camera.scale + camera.x,
    y: (home.y + shift.y) * camera.scale + camera.y,
  };
}

let reducedMotion = true;
beforeEach(() => {
  reducedMotion = true;
  // jsdom refuses to capture a pointer that no real device pressed.
  HTMLElement.prototype.setPointerCapture = () => {};
  window.matchMedia = (() => ({ matches: reducedMotion })) as unknown as typeof window.matchMedia;
});
afterEach(() => document.body.replaceChildren());

describe('map page', () => {
  it('opens the separate area and says when a video has no close match', async () => {
    const root = await mount(sample());
    const label = labelled(root, UNMATCHED_NAME)!;
    expect(label.textContent).toContain('1 video');
    label.click();
    expect(root.querySelector('.panel')!.childElementCount).toBe(0);
    thumb(root, 'Juggling').click();
    const panel = root.querySelector('.panel')!;
    expect(panel.querySelector('h2')!.textContent).toBe('Juggling');
    expect(panel.textContent).toContain('Nothing in your list is close enough to this video.');
    expect(panel.querySelectorAll('.closest-row').length).toBe(0);
    expect(root.querySelectorAll('.direction').length).toBe(0);
  });

  it('finds a video in the separate area by search', async () => {
    const root = await mount(sample());
    const search = root.querySelector<HTMLInputElement>('.search')!;
    search.value = 'juggl';
    search.dispatchEvent(new Event('input'));
    search.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    expect(root.querySelector('.panel h2')!.textContent).toBe('Juggling');
  });

  it('lists real matches for a video that has them', async () => {
    const root = await mount(sample());
    labelled(root, 'island 1')!.click();
    root.querySelector<HTMLButtonElement>('.thumb')!.click();
    expect(root.querySelectorAll('.closest-row').length).toBe(8);
    expect(root.querySelector('.panel')!.textContent).not.toContain(UNMATCHED_NAME);
  });

  it('offers one update for changed and new videos', async () => {
    const data = sample(['music-1']);
    delete data.vectors.juggle;
    const notice = (await mount(data)).querySelector('.notice')!;
    expect(notice.textContent).toContain('1 video has a new description or title');
    expect(notice.textContent).toContain('also adds 1 not on the map yet');
    expect(notice.querySelector('button')!.textContent).toBe('Update map');
  });

  it('keeps the map while descriptions are new, and sends nothing until asked', async () => {
    let batches = 0;
    const root = await mount(sample(['juggle', 'music-1']), () => batches++);
    expect(root.querySelectorAll('.island-label').length).toBe(4);
    const notice = root.querySelector('.notice')!;
    expect(notice.textContent).toContain('2 videos have new descriptions or titles');
    expect(notice.textContent).toContain('OpenRouter');
    expect(batches).toBe(0);
    notice.querySelector<HTMLButtonElement>('button.primary')!.click();
    await new Promise((r) => setTimeout(r, 20));
    expect(batches).toBe(1);
    expect(notice.textContent).not.toContain('new descriptions');
  });
});

describe('diving into a constellation', () => {
  it('shows the details of a clicked star and opens no tab', async () => {
    const data = sample();
    const opened: string[] = [];
    const root = await mount(data, undefined, (url) => opened.push(url));
    const at = starAt(data, 'juggle');
    clickAt(root, at.x, at.y);
    expect(root.querySelector('.panel h2')!.textContent).toBe('Juggling');
    expect(root.querySelector('.panel .scores')).toBeNull();
    expect(chosen(root)).toEqual(['Juggling']);
    expect(opened).toEqual([]);
    root.querySelector<HTMLButtonElement>('.panel .watch')!.click();
    expect(opened).toEqual([watchUrl('juggle')]);
  });

  it('has thumbnails only for the open island, each named after its video', async () => {
    const data = sample();
    const root = await mount(data);
    expect(root.querySelectorAll('.thumb').length).toBe(0);
    const at = starAt(data, 'music-3');
    clickAt(root, at.x, at.y);
    const names = [...root.querySelectorAll('.thumb')].map((n) => n.getAttribute('aria-label')!);
    expect(names.sort()).toEqual(Array.from({ length: 12 }, (_, i) => `music ${i}`).sort());
    expect(root.querySelectorAll('.thumb.near').length).toBe(8);
    expect(root.querySelectorAll('.thumb.far-off').length).toBe(3);
  });

  it('opens a thumbnail on YouTube only with a double click', async () => {
    const opened: string[] = [];
    const root = await mount(sample(), undefined, (url) => opened.push(url));
    labelled(root, 'island 1')!.click();
    const node = root.querySelector<HTMLButtonElement>('.thumb')!;
    node.dispatchEvent(new MouseEvent('click', { detail: 1 }));
    expect(opened).toEqual([]);
    node.dispatchEvent(new MouseEvent('dblclick', { detail: 2 }));
    expect(opened.length).toBe(1);
  });

  it('goes to another video from a thumbnail and from the closest videos', async () => {
    const data = sample();
    const root = await mount(data);
    const at = starAt(data, 'music-3');
    clickAt(root, at.x, at.y);
    thumb(root, 'music 7').click();
    expect(chosen(root)).toEqual(['music 7']);
    expect(root.querySelector('.panel h2')!.textContent).toBe('music 7');
    const row = root.querySelector<HTMLButtonElement>('.closest-row')!;
    const title = row.querySelector('.closest-title')!.textContent;
    row.click();
    expect(chosen(root)).toEqual([title]);
  });

  it('shows the same whole constellation from the title and after closing the details', async () => {
    const root = await mount(sample());
    labelled(root, 'island 1')!.click();
    const whole = cameraOf(root);
    expect(root.querySelectorAll('.thumb').length).toBe(12);
    expect(chosen(root)).toEqual([]);
    root.querySelector<HTMLButtonElement>('.thumb')!.click();
    expect(cameraOf(root)).not.toEqual(whole);
    root.querySelector<HTMLButtonElement>('.icon-close')!.click();
    expect(cameraOf(root)).toEqual(whole);
    expect(root.querySelector('.panel')!.childElementCount).toBe(0);
  });

  it('pans when the drag starts on a thumbnail', async () => {
    const root = await mount(sample());
    labelled(root, 'island 1')!.click();
    const before = parseFloat(root.querySelector<HTMLElement>('.island-label')!.style.left);
    pointer(root, 'pointerdown', 300, 300, '.thumb');
    pointer(root, 'pointermove', 340, 300, '.thumb');
    pointer(root, 'pointerup', 340, 300);
    expect(parseFloat(root.querySelector<HTMLElement>('.island-label')!.style.left)).toBeCloseTo(before + 40);
    expect(zoomed(root)).toBe(true);
  });

  it('ends in the same place with and without animation', async () => {
    const data = sample();
    const at = starAt(data, 'music-3');
    const calm = await mount(data);
    clickAt(calm, at.x, at.y);
    const placesOf = (page: HTMLElement) => [
      page.querySelector<HTMLElement>('.thumb-group')!.style.transform,
      ...[...page.querySelectorAll<HTMLElement>('.thumb')].map((n) => `${n.style.left} ${n.style.top}`),
    ];
    const places = placesOf(calm);
    const end = cameraOf(calm);

    reducedMotion = false;
    const root = await mount(data);
    clickAt(root, at.x, at.y);
    expect(cameraOf(root)).not.toEqual(end);
    await new Promise((r) => setTimeout(r, 1700));
    expect(cameraOf(root)).toEqual(end);
    expect(placesOf(root)).toEqual(places);
  });
});

describe('coming back to the sky', () => {
  async function pannedSky() {
    const data = sample();
    const root = await mount(data);
    pointer(root, 'pointerdown', 5, 5);
    pointer(root, 'pointermove', 65, 45);
    pointer(root, 'pointerup', 65, 45);
    return { root, data, view: cameraOf(root) };
  }

  it('returns to the panned view with Escape, the button and a click on empty sky', async () => {
    const { root, view } = await pannedSky();
    const ways = [
      () => press(document, 'Escape'),
      () => root.querySelector<HTMLButtonElement>('.back')!.click(),
      () => clickAt(root, 2, 718),
    ];
    for (const goBack of ways) {
      labelled(root, 'island 1')!.click();
      root.querySelector<HTMLButtonElement>('.thumb')!.click();
      expect(cameraOf(root)).not.toEqual(view);
      goBack();
      expect(zoomed(root)).toBe(false);
      expect(cameraOf(root)).toEqual(view);
      expect(root.querySelectorAll('.thumb').length).toBe(0);
      expect(root.querySelector('.panel')!.childElementCount).toBe(0);
      expect(document.activeElement).toBe(root.querySelector('.overview'));
    }
  });

  it('returns by zooming out, but not by zooming in or a little out', async () => {
    const { root, view } = await pannedSky();
    const wheel = (deltaY: number) =>
      root.querySelector('.stage')!.dispatchEvent(new WheelEvent('wheel', { deltaY, clientX: 600, clientY: 300 }));
    labelled(root, 'island 1')!.click();
    wheel(-100);
    wheel(200);
    expect(zoomed(root)).toBe(true);
    for (let i = 0; i < 8 && zoomed(root); i++) wheel(200);
    expect(zoomed(root)).toBe(false);
    expect(cameraOf(root)).toEqual(view);
  });

  it('returns to the view from before the first of several constellations', async () => {
    const { root, view } = await pannedSky();
    const search = root.querySelector<HTMLInputElement>('.search')!;
    for (const words of ['music 2', 'blender 4', 'juggl']) {
      search.value = words;
      search.dispatchEvent(new Event('input'));
      press(search, 'Enter');
    }
    expect(root.querySelector('.panel h2')!.textContent).toBe('Juggling');
    press(document, 'Escape');
    expect(cameraOf(root)).toEqual(view);
  });

  it('shows the whole sky when the window changed size meanwhile', async () => {
    const { root, view, data } = await pannedSky();
    const fitted = cameraOf(await mount(data));
    document.body.replaceChildren(root);
    labelled(root, 'island 1')!.click();
    window.dispatchEvent(new Event('resize'));
    expect(zoomed(root)).toBe(true);
    press(document, 'Escape');
    expect(cameraOf(root)).toEqual(fitted);
    expect(fitted).not.toEqual(view);
  });
});

describe('moving by keyboard', () => {
  it('goes from video to video, keeps the focus and skips those left out', async () => {
    const root = await mount(sample());
    const search = root.querySelector<HTMLInputElement>('.search')!;
    search.value = 'music';
    search.dispatchEvent(new Event('input'));
    press(root.querySelector('.overview')!, 'ArrowRight');
    const seen = new Set(chosen(root));
    expect(seen.size).toBe(1);
    for (const key of ['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowLeft', 'ArrowUp', 'ArrowUp', 'ArrowRight']) {
      press(document.activeElement!, key);
      expect(document.activeElement!.getAttribute('aria-label')).toBe(chosen(root)[0]);
      seen.add(chosen(root)[0]);
    }
    expect(seen.size).toBeGreaterThan(2);
    expect([...seen].every((title) => title!.startsWith('music'))).toBe(true);
  });

  it('stays where it is when there is no video on that side', async () => {
    const root = await mount(sample());
    const search = root.querySelector<HTMLInputElement>('.search')!;
    search.value = 'juggl';
    search.dispatchEvent(new Event('input'));
    press(search, 'Enter');
    press(document.activeElement!, 'ArrowLeft');
    expect(chosen(root)).toEqual(['Juggling']);
  });
});

describe('new data during a visit', () => {
  async function visiting() {
    const data = sample();
    const root = await mount(data);
    const view = cameraOf(root);
    const at = starAt(data, 'music-3');
    clickAt(root, at.x, at.y);
    return { data, root, view };
  }

  it('keeps the chosen video, shows its new score and still knows the way back', async () => {
    const { data, root, view } = await visiting();
    data.scores = { 'music-3': { id: 'music-3', theme: null, relevance: {}, inspiring: 8, fun: 2 } as never };
    await reloads.get(root)!();
    expect(chosen(root)).toEqual(['music 3']);
    expect(root.querySelector('.panel .scores')!.textContent).toContain('8/10');
    press(document, 'Escape');
    expect(cameraOf(root)).toEqual(view);
  });

  it('keeps a constellation open when no video is chosen', async () => {
    const { root } = await visiting();
    root.querySelector<HTMLButtonElement>('.icon-close')!.click();
    await reloads.get(root)!();
    expect(zoomed(root)).toBe(true);
    expect(root.querySelectorAll('.thumb').length).toBe(12);
  });

  it('shows the sky when the chosen video is gone', async () => {
    const { data, root } = await visiting();
    data.videos = data.videos.filter((v) => v.id !== 'music-3');
    await reloads.get(root)!();
    expect(zoomed(root)).toBe(false);
    expect(root.querySelectorAll('.thumb').length).toBe(0);
  });
});

describe('marking a video for removal on the map', () => {
  const marked = (root: HTMLElement) =>
    [...root.querySelectorAll('.thumb.marked')].map((n) => n.getAttribute('aria-label'));
  const markButton = (root: HTMLElement) => root.querySelector<HTMLButtonElement>('.mark-removal')!;
  const places = (root: HTMLElement) => [
    ...cameraOf(root),
    root.querySelector<HTMLElement>('.thumb-group')!.style.transform,
    ...[...root.querySelectorAll<HTMLElement>('.thumb')].map((t) => `${t.style.left} ${t.style.top}`),
  ];

  it('marks and undoes from the details, which stay open', async () => {
    const data = sample();
    const root = await mount(data);
    const at = starAt(data, 'music-3');
    clickAt(root, at.x, at.y);
    const before = places(root);
    expect(markButton(root).textContent).toBe('Remove from Watch Later');
    markButton(root).focus();
    markButton(root).click();
    await Promise.resolve();
    await Promise.resolve();

    expect(data.marked).toEqual(['music-3']);
    expect(marked(root)).toEqual(['music 3, marked for removal']);
    expect(chosen(root)).toEqual(['music 3, marked for removal']);
    expect(root.querySelector('.panel .mark-notice')!.textContent).toContain('apply in the side panel');
    expect(markButton(root).textContent).toBe('Undo removal');
    expect(document.activeElement).toBe(markButton(root));
    expect(places(root)).toEqual(before);
    expect([...root.querySelectorAll('button')].some((b) => /^apply/i.test(b.textContent!))).toBe(false);

    markButton(root).click();
    await Promise.resolve();
    await Promise.resolve();
    expect(data.marked).toEqual([]);
    expect(marked(root)).toEqual([]);
    expect(root.querySelector('.mark-notice')).toBeNull();
    expect(places(root)).toEqual(before);
  });

  it('follows marks made in the side panel, without losing the video or the view', async () => {
    const data = sample();
    const root = await mount(data);
    const at = starAt(data, 'music-3');
    clickAt(root, at.x, at.y);
    const before = places(root);
    markElsewhere.get(root)!(['music-3', 'music-5', 'cooking-1']);
    expect(marked(root).sort()).toEqual(['music 3, marked for removal', 'music 5, marked for removal']);
    expect(markButton(root).textContent).toBe('Undo removal');
    expect(chosen(root)).toEqual(['music 3, marked for removal']);
    expect(places(root)).toEqual(before);
    markElsewhere.get(root)!([]);
    expect(marked(root)).toEqual([]);
  });

  it('shows a removed video as gone at once, with nothing to undo', async () => {
    const data = sample();
    data.marked = ['music-3', 'music-5'];
    const root = await mount(data);
    const at = starAt(data, 'music-3');
    clickAt(root, at.x, at.y);
    const before = places(root);
    const left = data.videos.map((v) => v.id).filter((id) => id !== 'music-3');
    markElsewhere.get(root)!(['music-5'], left);
    expect(marked(root).sort()).toEqual(['music 3, no longer in Watch Later', 'music 5, marked for removal']);
    expect(root.querySelector('.panel .mark-notice')!.textContent).toContain('No longer in your Watch Later');
    expect(markButton(root)).toBeNull();
    expect(places(root)).toEqual(before);

    // Without news about the marks they stay as they are.
    markElsewhere.get(root)!(undefined, left);
    expect(marked(root)).toContain('music 5, marked for removal');
  });

  it('finds out from an undo that the video is already gone', async () => {
    const data = sample();
    data.marked = ['music-3'];
    const root = await mount(data);
    const at = starAt(data, 'music-3');
    clickAt(root, at.x, at.y);
    data.videos = data.videos.filter((v) => v.id !== 'music-3');
    markButton(root).click();
    await Promise.resolve();
    await Promise.resolve();
    expect(marked(root)).toEqual(['music 3, no longer in Watch Later']);
    expect(markButton(root)).toBeNull();
  });

  it('keeps a marked video selectable and shows marks from before the page opened', async () => {
    const data = sample();
    data.marked = ['juggle'];
    const root = await mount(data);
    labelled(root, UNMATCHED_NAME)!.click();
    thumb(root, 'Juggling, marked for removal').click();
    expect(root.querySelector('.panel h2')!.textContent).toBe('Juggling');
    expect(markButton(root).textContent).toBe('Undo removal');
  });

  it('draws a marked star as a grey ring of the same size in the same place', () => {
    const layout = buildMapLayout(
      sample().videos.map((v) => ({ id: v.id, vector: unpackVector(sample().vectors[v.id]), theme: null }))
    );
    const home = layout.points.get('music-3')!;
    const dot: Dot = { id: 'music-3', x: home.x, y: home.y, r: 6, lane: 'fun' };
    let arc: number[] = [];
    const painted: Array<{ how: string; style: unknown; arc: number[] }> = [];
    const ctx: any = new Proxy({} as Record<string, unknown>, {
      get: (own, key: string) => {
        if (key in own) return own[key];
        if (key === 'arc') return (...args: number[]) => (arc = args.slice(0, 3));
        if (key === 'fill' || key === 'stroke') {
          return () => painted.push({ how: key, style: own[`${key}Style`], arc });
        }
        return () => ({ addColorStop() {} });
      },
    });
    const getContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = (() => ctx) as never;
    const paint = (ids: string[]) => {
      painted.length = 0;
      drawFrame(ctx, {
        width: 800,
        height: 600,
        camera: { scale: 1, x: 0, y: 0 },
        layout,
        nebula: null,
        lines: [],
        bridges: [],
        rays: new Set(['music-3']),
        dots: [dot],
        byId: new Map([[dot.id, dot]]),
        hoverId: null,
        selectedId: null,
        marked: new Set(ids),
        reveal: 0,
        warp: 0,
        wholeScale: 1,
        matches: () => true,
      });
      return [...painted];
    };
    try {
      const star = paint([]);
      const edge = star.find((p) => p.style === LANE_COLORS.fun && p.arc.length)!.arc[2];
      const ring = paint(['music-3']);
      expect(ring.some((p) => p.style === LANE_COLORS.fun)).toBe(false);
      const stroke = ring.find((p) => p.how === 'stroke' && p.style === '#b0b0b0')!;
      expect(stroke.arc.slice(0, 2)).toEqual([home.x, home.y]);
      expect(stroke.arc[2] + ctx.lineWidth / 2).toBeCloseTo(edge);
    } finally {
      HTMLCanvasElement.prototype.getContext = getContext;
    }
  });
});
