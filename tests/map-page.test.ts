// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import type { MapData } from '../src/background/orchestrator';
import { defaultSettings, packVector, UNMATCHED_NAME, Video } from '../src/core';
import { mountMap } from '../src/map';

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
    scores: {},
    settings: { ...defaultSettings, goals: [] },
    embeddingProvider: 'openrouter',
    embeddingModel: defaultSettings.embeddingModel,
    hasApiKey: true,
  };
}

async function mount(data: MapData, onBatch: () => void = () => {}) {
  const root = document.createElement('div');
  document.body.replaceChildren(root);
  await mountMap(root, {
    getData: async () => data,
    embedBatch: async () => {
      onBatch();
      data.outdated = [];
      return { ok: true, done: data.videos.length, total: data.videos.length };
    },
    openVideo: () => {},
    openOptions: () => {},
    wait: async () => {},
  });
  return root;
}

const labelled = (root: HTMLElement, name: string) =>
  [...root.querySelectorAll<HTMLButtonElement>('.island-label')].find((l) =>
    l.querySelector('.island-name')!.textContent!.startsWith(name)
  );

describe('map page', () => {
  it('opens the separate area and says when a video has no close match', async () => {
    const root = await mount(sample());
    const label = labelled(root, UNMATCHED_NAME)!;
    expect(label.textContent).toContain('1 video');
    label.click();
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
