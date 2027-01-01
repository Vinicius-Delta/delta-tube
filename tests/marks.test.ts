import { describe, it, expect } from 'vitest';
import {
  BackgroundOrchestrator,
  MapData,
  PrioritizerStatus,
  TabMessenger,
} from '../src/background/orchestrator';
import { ScoreStore, StorageLike } from '../src/background/storage';
import { OpenRouterClient } from '../src/background/openrouter';
import type { ApplyResult } from '../src/content/page-adapter';
import { defaultSettings, Goal, Video } from '../src/core';

/** Every call takes a turn of the event loop, as in Chrome, so that updates can overlap. */
function createSlowStorage(): StorageLike & { failNextSet: () => void } {
  const data: Record<string, unknown> = {};
  let fail = false;
  const turn = () => new Promise((r) => setTimeout(r, 0));
  return {
    failNextSet: () => {
      fail = true;
    },
    async get(keys) {
      await turn();
      return typeof keys === 'string' ? { [keys]: data[keys] } : { ...data };
    },
    async set(items) {
      await turn();
      if (fail) {
        fail = false;
        throw new Error('storage is full');
      }
      Object.assign(data, items);
    },
  };
}

const goals: Goal[] = [{ id: 'g1', name: 'Rust', description: 'Learn Rust', weight: 1 }];

function video(id: string, position: number): Video {
  return {
    id,
    title: `Title ${id}`,
    channel: 'Channel',
    durationSeconds: 300,
    descriptionExcerpt: '',
    position,
  };
}

/** Four videos for the goal, best first, and one that fits nothing. The queue takes three. */
const list = ['a', 'b', 'c', 'd', 'low'].map((id, i) => video(id, i + 1));
const relevance: Record<string, number> = { a: 10, b: 9, c: 8, d: 7, low: 0 };

async function setup(
  read: (message: Record<string, unknown>) => unknown = () => ({ ok: true, videos: list })
) {
  const storage = createSlowStorage();
  const store = new ScoreStore(storage);
  await store.saveSettings({ ...defaultSettings, goals, k: 3 });
  await store.saveVideos(list);
  await store.saveScores(
    list.map((v) => ({
      id: v.id,
      theme: `theme ${v.id}`,
      relevance: { g1: relevance[v.id] },
      inspiring: 0,
      fun: 0,
    })),
    goals
  );
  const sent: Array<Record<string, unknown>> = [];
  const messenger: TabMessenger = {
    async sendToActiveTab(message) {
      sent.push(message);
      return (await read(message)) as Record<string, unknown>;
    },
    sendToTab: async () => ({ ok: true }), broadcastEvent() {},
  };
  const orchestrator = new BackgroundOrchestrator(
    store,
    new OpenRouterClient({ minIntervalMs: 0 }),
    messenger
  );
  const mark = async (videoId: string, marked = true) =>
    (await orchestrator.handleMessage({ type: 'SET_MARKED', videoId, marked }))
      .state as PrioritizerStatus;
  const state = async () =>
    (await orchestrator.handleMessage({ type: 'GET_STATE' })).state as PrioritizerStatus;
  return { storage, store, orchestrator, sent, mark, state };
}

const queued = (state: PrioritizerStatus) => state.preview!.queue.map((q) => q.video.id);

describe('Marks for removal', () => {
  it('keeps both of two marks made at the same time', async () => {
    const { mark, state } = await setup();
    await Promise.all([mark('a'), mark('b')]);
    expect((await state()).marked.sort()).toEqual(['a', 'b']);
  });

  it('ends with the last action when a video is marked and undone at once', async () => {
    const { mark, state } = await setup();
    await Promise.all([mark('a'), mark('a', false)]);
    expect((await state()).marked).toEqual([]);
  });

  it('marks a video once and changes nothing when an unmarked one is undone', async () => {
    const { mark, store } = await setup();
    await mark('a');
    await mark('a');
    await mark('b', false);
    expect(await store.getMarked()).toEqual(['a']);
  });

  it('goes on after an update that could not be saved', async () => {
    const { storage, store } = await setup();
    storage.failNextSet();
    await expect(store.setMarked('a', true)).rejects.toThrow('storage is full');
    await store.setMarked('b', true);
    expect(await store.getMarked()).toEqual(['b']);
  });

  it('sends nothing to the page', async () => {
    const { mark, sent } = await setup();
    await mark('a');
    await mark('a', false);
    expect(sent).toEqual([]);
  });
});

describe('Marks and the list read', () => {
  it('keeps the marks of listed videos and forgets those of videos that left', async () => {
    const { orchestrator, mark, store } = await setup(() => ({
      ok: true,
      videos: list.filter((v) => v.id !== 'b'),
    }));
    await mark('a');
    await mark('b');
    const res = await orchestrator.handleMessage({ type: 'READ_LIST' });
    expect((res.state as PrioritizerStatus).marked).toEqual(['a']);
    expect(await store.getMarked()).toEqual(['a']);
  });

  it('keeps every mark when the read fails', async () => {
    const { orchestrator, mark, store } = await setup(() => ({ ok: false, error: 'no page' }));
    await mark('a');
    await mark('b');
    const res = await orchestrator.handleMessage({ type: 'READ_LIST' });
    expect(res.ok).toBe(false);
    expect(await store.getMarked()).toEqual(['a', 'b']);
  });
});

describe('Marks and the queue', () => {
  it('replaces a marked video with the next eligible one, and restores the queue on undo', async () => {
    const { mark, state } = await setup();
    const before = queued(await state());
    expect(before).toEqual(['a', 'b', 'c']);

    const marked = await mark('b');
    expect(marked.marked).toEqual(['b']);
    expect(queued(marked)).toEqual(['a', 'c', 'd']);
    expect(marked.videos.map((v) => v.id)).toContain('b');

    expect(queued(await mark('b', false))).toEqual(before);
  });

  it('leaves the cleanup candidates as they are', async () => {
    const { mark, state } = await setup();
    const ids = (s: PrioritizerStatus) => s.preview!.cleanup.map((v) => v.id);
    expect(ids(await state())).toEqual(['low']);
    expect(ids(await mark('low'))).toEqual(['low']);
    expect(ids(await mark('a'))).toEqual(['low']);
  });

  it('gives the map the marks without taking the videos away', async () => {
    const { orchestrator, mark } = await setup();
    await mark('b');
    const data = (await orchestrator.handleMessage({ type: 'GET_MAP_DATA' })).data as MapData;
    expect(data.marked).toEqual(['b']);
    expect(data.videos.map((v) => v.id)).toEqual(list.map((v) => v.id));
  });
});

describe('Marks and the apply', () => {
  const result = (removedVideoIds: string[]): ApplyResult => ({
    completedMoves: 0,
    totalMoves: 0,
    removedVideoIds,
    totalRemovals: removedVideoIds.length,
    skippedVideoIds: [],
    cancelled: false,
  });

  it('sends only videos that were confirmed and are still marked', async () => {
    const { orchestrator, mark, sent } = await setup(() => ({ ok: true, result: result([]) }));
    await mark('a');
    await mark('b');
    // "b" was marked after the confirmation opened, and "c" was undone.
    await orchestrator.handleMessage({ type: 'APPLY_QUEUE', removeVideoIds: ['a', 'c'] });
    expect(sent).toMatchObject([{ removeVideoIds: ['a'], queueVideoIds: ['c', 'd'] }]);
  });

  it('removes nothing when the confirmation listed no removal', async () => {
    const { orchestrator, mark, sent } = await setup(() => ({ ok: true, result: result([]) }));
    await mark('a');
    await orchestrator.handleMessage({ type: 'APPLY_QUEUE' });
    expect(sent).toMatchObject([{ removeVideoIds: [] }]);
  });

  it('runs with only removals when no goal is set, and not with nothing to do', async () => {
    const { orchestrator, store, mark, sent } = await setup(() => ({
      ok: true,
      result: result(['a']),
    }));
    await store.saveSettings({ ...defaultSettings, goals: [] });
    expect((await orchestrator.handleMessage({ type: 'APPLY_QUEUE' })).ok).toBe(false);
    expect(sent).toEqual([]);

    await mark('a');
    const res = await orchestrator.handleMessage({ type: 'APPLY_QUEUE', removeVideoIds: ['a'] });
    expect(res.ok).toBe(true);
    expect(sent).toMatchObject([{ removeVideoIds: ['a'], queueVideoIds: [] }]);
    const after = res.state as PrioritizerStatus;
    expect(after.marked).toEqual([]);
    expect(after.videos.map((v) => v.id)).not.toContain('a');
  });

  it('answers whether a video is marked, counting an undo that is still being saved', async () => {
    const { orchestrator, mark } = await setup();
    const isMarked = async (videoId: string) =>
      (await orchestrator.handleMessage({ type: 'IS_MARKED', videoId })).marked;
    await mark('a');
    expect(await isMarked('a')).toBe(true);
    expect(await isMarked('b')).toBe(false);
    const undo = mark('a', false);
    expect(await isMarked('a')).toBe(false);
    await undo;
  });

  it('saves each removal as it happens, so an interrupted apply loses none', async () => {
    const ids = Array.from({ length: 10 }, (_, i) => `m${i}`);
    const { orchestrator, store, mark, state } = await setup(async () => {
      // All at once: none may undo what another one saved.
      await Promise.all(
        ids.slice(0, 4).map((removedVideoId) =>
          orchestrator.handleMessage({
            type: 'APPLY_PROGRESS_EVENT',
            progress: { completedMoves: 0, totalMoves: 0, skippedVideoIds: [], removedVideoId },
          })
        )
      );
      return { ok: false, error: 'the tab was closed' };
    });
    await store.saveVideos(ids.map((id, i) => video(id, i + 1)));
    for (const id of ids) await mark(id);
    const res = await orchestrator.handleMessage({ type: 'APPLY_QUEUE', removeVideoIds: ids });
    expect(res.ok).toBe(false);
    const after = await state();
    expect(after.marked).toEqual(ids.slice(4));
    expect(after.videos.map((v) => v.id)).toEqual(ids.slice(4));
  });
});
