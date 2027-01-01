// @vitest-environment jsdom
import { afterEach, describe, it, expect, vi } from 'vitest';
import {
  BackgroundOrchestrator,
  createChromeTabMessenger,
  PrioritizerStatus,
  TabMessenger,
} from '../src/background/orchestrator';
import { ScoreStore, StorageLike } from '../src/background/storage';
import { ApplyResult, isListFullyLoaded } from '../src/content/page-adapter';
import { defaultSettings, Video } from '../src/core';

const list: Video[] = ['a', 'b', 'c'].map((id, i) => ({
  id,
  title: `Title ${id}`,
  channel: 'Channel',
  durationSeconds: 300,
  descriptionExcerpt: '',
  position: i + 1,
}));
const WATCH_LATER_TAB = 7;
const settle = () => new Promise((r) => setTimeout(r, 5));

const result = (removedVideoIds: string[]): ApplyResult => ({
  completedMoves: 0,
  totalMoves: 0,
  removedVideoIds,
  totalRemovals: 2,
  skippedVideoIds: [],
  cancelled: false,
});

/** A background with "a" and "b" marked and no goals, so that an apply only removes. */
async function setup() {
  const data: Record<string, unknown> = {};
  const storage: StorageLike = {
    get: async (key) => structuredClone({ [key as string]: data[key as string] }),
    set: async (items) => void Object.assign(data, structuredClone(items)),
  };
  const store = new ScoreStore(storage);
  await store.saveSettings({ ...defaultSettings, goals: [] });
  await store.saveVideos(list);
  await store.setMarked('a', true);
  await store.setMarked('b', true);

  const page = {
    /** Answers the apply or the read that is waiting. */
    answer: (_resp: Record<string, unknown>) => {},
    /** What the tab of the apply answers to other messages. */
    tab: (_message: Record<string, unknown>): Record<string, unknown> => ({ ok: true }),
  };
  const active: string[] = [];
  const toTab: Array<[number, unknown]> = [];
  const events: Array<Record<string, unknown>> = [];
  const messenger: TabMessenger = {
    async sendToActiveTab(message, onTab) {
      active.push(message.type as string);
      await onTab?.(WATCH_LATER_TAB);
      return new Promise((r) => (page.answer = r));
    },
    async sendToTab(tabId, message) {
      toTab.push([tabId, message.type]);
      return page.tab(message);
    },
    broadcastEvent: (event) => void events.push(event),
  };
  const start = () => {
    const background = new BackgroundOrchestrator(new ScoreStore(storage), undefined, messenger);
    const ask = async (type: string, more: Record<string, unknown> = {}) =>
      (await background.handleMessage({ type, ...more })) as Record<string, unknown> & {
        state: PrioritizerStatus;
      };
    return { ask, apply: () => ask('APPLY_QUEUE', { removeVideoIds: ['a', 'b'] }) };
  };
  return { store, page, active, toTab, events, start, ...start() };
}

const progress = {
  completedMoves: 0,
  totalMoves: 0,
  completedRemovals: 1,
  totalRemovals: 2,
  removedVideoId: 'a',
  skippedVideoIds: [],
};

describe('Cancelling an apply', () => {
  it('goes to the tab of the apply, whichever tab is in front', async () => {
    const { ask, apply, page, active, toTab } = await setup();
    const done = apply();
    await settle();
    expect(await ask('CANCEL_APPLY')).toEqual({ ok: true });
    expect(toTab).toEqual([[WATCH_LATER_TAB, 'CONTENT_CANCEL_APPLY']]);
    expect(active).toEqual(['CONTENT_APPLY_QUEUE']);
    page.answer({ ok: true, result: result([]) });
    await done;
  });

  it('says so when the tab does not get it', async () => {
    const { ask, apply, page } = await setup();
    const done = apply();
    await settle();
    page.tab = () => ({ ok: false });
    const res = await ask('CANCEL_APPLY');
    expect(res.ok).toBe(false);
    expect(res.error).toContain('may still be running');
    page.answer({ ok: true, result: result([]) });
    await done;
  });
});

describe('The tab messenger', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('tells the id of the active tab before sending, and sends to a given tab', async () => {
    const log: unknown[] = [];
    vi.stubGlobal('chrome', {
      tabs: {
        query: async () => [{ id: 3, url: 'https://www.youtube.com/playlist?list=WL' }],
        sendMessage: async (id: number, message: { type: string }) => {
          if (id === 9) throw new Error('no such tab');
          log.push([id, message.type]);
          return { ok: true };
        },
      },
    });
    const messenger = createChromeTabMessenger();
    await messenger.sendToActiveTab({ type: 'APPLY' }, async (id) => void log.push(id));
    expect(log).toEqual([3, [3, 'APPLY']]);
    expect(await messenger.sendToTab(5, { type: 'CANCEL' })).toEqual({ ok: true });
    expect(log[2]).toEqual([5, 'CANCEL']);
    expect(await messenger.sendToTab(9, { type: 'CANCEL' })).toEqual({ ok: false });
  });
});

describe('An apply in progress', () => {
  it('is in the state with its progress, and no longer once it ends', async () => {
    const { ask, apply, page, events } = await setup();
    const done = apply();
    await settle();
    expect((await ask('GET_STATE')).state.applying).toMatchObject({ totalRemovals: 2, completedRemovals: 0 });
    await ask('APPLY_PROGRESS_EVENT', { progress });
    expect((await ask('GET_STATE')).state.applying).toEqual(progress);

    page.answer({ ok: true, result: result(['a', 'b']) });
    expect((await done).state.applying).toBeNull();
    expect((await ask('GET_STATE')).state.applying).toBeNull();
    expect(events.at(-1)).toEqual({ type: 'APPLY_ENDED_EVENT', applyResult: result(['a', 'b']) });
  });

  it('refuses a second apply, and accepts one after the first failed', async () => {
    const { apply, page, active } = await setup();
    const [first, second] = [apply(), apply()];
    expect(await second).toMatchObject({ ok: false, error: expect.stringContaining('apply is running') });
    await settle();
    expect(active).toEqual(['CONTENT_APPLY_QUEUE']);
    page.answer({ ok: false, error: 'the tab was closed' });
    expect(await first).toMatchObject({ ok: false, error: 'the tab was closed' });
    void apply();
    await settle();
    expect(active).toHaveLength(2);
  });

  it('is found again after the background restarts, and can be cancelled', async () => {
    const { apply, page, start, toTab, active } = await setup();
    void apply();
    await settle();
    page.tab = () => ({ ok: true, applying: true });
    const restarted = start();
    expect((await restarted.ask('GET_STATE')).state.applying).toMatchObject({ totalRemovals: 2 });
    expect((await restarted.apply()).ok).toBe(false);
    expect(active).toHaveLength(1);
    await restarted.ask('APPLY_PROGRESS_EVENT', { progress });
    expect((await restarted.ask('GET_STATE')).state.applying).toEqual(progress);
    expect((await restarted.ask('CANCEL_APPLY')).ok).toBe(true);
    expect(toTab.at(-1)).toEqual([WATCH_LATER_TAB, 'CONTENT_CANCEL_APPLY']);
  });

  it('ends after a restart when the page reports it, with its result', async () => {
    const { apply, page, start, events, store } = await setup();
    void apply();
    await settle();
    page.tab = () => ({ ok: true, applying: true });
    const { ask } = start();
    await ask('APPLY_ENDED', { response: { ok: true, result: result(['a', 'b']) } });
    expect((await ask('GET_STATE')).state.applying).toBeNull();
    expect(events.at(-1)).toMatchObject({ type: 'APPLY_ENDED_EVENT' });
    expect(await store.getMarked()).toEqual([]);
  });

  it('is forgotten after a restart when its tab no longer runs it', async () => {
    const { apply, page, start, store } = await setup();
    void apply();
    await settle();
    page.tab = () => ({ ok: false });
    const { ask } = start();
    expect((await ask('GET_STATE')).state.applying).toBeNull();
    expect(await store.getApplyRun()).toBeNull();
  });
});

describe('A tab that does not answer', () => {
  afterEach(() => vi.useRealTimers());

  it('blocks neither the state nor the cancel, and its apply still counts as running', async () => {
    const { apply, page, start, store } = await setup();
    void apply();
    await settle();
    page.tab = () => new Promise(() => {}) as never;
    vi.useFakeTimers();
    const { ask, apply: again } = start();
    /** Each answer within 5 s, or the test times out. */
    const answer = async <T>(asked: Promise<T>) => {
      await vi.advanceTimersByTimeAsync(5000);
      return asked;
    };
    expect((await answer(ask('GET_STATE'))).state.applying).toMatchObject({ totalRemovals: 2 });
    expect(await answer(again())).toMatchObject({ ok: false, error: expect.stringContaining('apply is running') });
    expect(await answer(ask('CANCEL_APPLY'))).toMatchObject({
      ok: false,
      error: expect.stringContaining('Close that tab'),
    });
    expect(await store.getApplyRun()).not.toBeNull();

    // Closing the tab, as the message says, frees the panel.
    page.tab = () => ({ ok: false });
    expect((await answer(ask('GET_STATE'))).state.applying).toBeNull();
  });
});

describe('Reading the list and applying', () => {
  it('does not read during an apply, so removed videos do not come back', async () => {
    const { ask, apply, page, active } = await setup();
    const done = apply();
    await settle();
    await ask('APPLY_PROGRESS_EVENT', { progress });
    const read = await ask('READ_LIST');
    expect(read).toMatchObject({ ok: false, error: expect.stringContaining('apply is running') });
    expect(active).toEqual(['CONTENT_APPLY_QUEUE']);
    expect(read.state.videos.map((v) => v.id)).toEqual(['b', 'c']);
    page.answer({ ok: true, result: result(['a']) });
    await done;
  });

  it('does not apply during a read, which would save the list from before', async () => {
    const { ask, apply, page, active } = await setup();
    const read = ask('READ_LIST');
    expect(await apply()).toMatchObject({ ok: false, error: expect.stringContaining('being read') });
    await settle();
    expect(active).toEqual(['CONTENT_READ_LIST']);
    page.answer({ ok: true, videos: list });
    expect((await read).ok).toBe(true);
    void apply();
    await settle();
    expect(active).toEqual(['CONTENT_READ_LIST', 'CONTENT_APPLY_QUEUE']);
  });
});

describe('Marks after a read that did not get the whole list', () => {
  const read = async (answer: Record<string, unknown>) => {
    const { ask, page, store } = await setup();
    const done = ask('READ_LIST');
    await settle();
    page.answer({ ok: true, ...answer });
    await done;
    return store.getMarked();
  };

  it('stay when the page showed no videos or stopped loading', async () => {
    expect(await read({ videos: [] })).toEqual(['a', 'b']);
    expect(await read({ videos: list.slice(1), complete: false })).toEqual(['a', 'b']);
  });

  it('go when a whole list no longer has the video', async () => {
    expect(await read({ videos: list.slice(1), complete: true })).toEqual(['b']);
  });

  it('tells a list that is still loading by its own continuation, not by others on the page', () => {
    document.body.innerHTML =
      '<ytd-playlist-video-list-renderer></ytd-playlist-video-list-renderer><ytd-continuation-item-renderer></ytd-continuation-item-renderer>';
    expect(isListFullyLoaded()).toBe(true);
    document.querySelector('ytd-playlist-video-list-renderer')!.innerHTML =
      '<ytd-continuation-item-renderer></ytd-continuation-item-renderer>';
    expect(isListFullyLoaded()).toBe(false);
  });
});

describe('Marking a video that has left the list', () => {
  it('is refused, with a list that no longer has it', async () => {
    const { ask, store } = await setup();
    await store.forgetRemoved(['a']);
    for (const marked of [false, true]) {
      const res = await ask('SET_MARKED', { videoId: 'a', marked });
      expect(res).toMatchObject({ ok: false, error: expect.stringContaining('no longer') });
      expect(res.state.videos.map((v) => v.id)).toEqual(['b', 'c']);
      expect(res.state.marked).toEqual(['b']);
    }
    expect(await store.getMarked()).toEqual(['b']);
  });
});

describe('The page during an apply', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.doUnmock('../src/content/page-adapter');
    vi.resetModules();
  });

  it('says that it is applying, refuses a second apply and reports the end', async () => {
    let listener: (m: unknown, s: unknown, respond: (r: unknown) => void) => boolean = () => false;
    const sent: unknown[] = [];
    vi.stubGlobal('chrome', {
      runtime: {
        onMessage: { addListener: (l: typeof listener) => (listener = l) },
        sendMessage: async (message: unknown) => void sent.push(message),
      },
    });
    let finish = () => {};
    let cancelled = () => false;
    vi.resetModules();
    vi.doMock('../src/content/page-adapter', async (original) => ({
      ...(await original<object>()),
      runApplyLoop: (options: { isCancelled: () => boolean }) => {
        cancelled = options.isCancelled;
        return new Promise((r) => (finish = () => r(result(['a']))));
      },
    }));
    await import('../src/content/index');
    const ask = (type: string) => new Promise<unknown>((r) => listener({ type }, null, r));

    expect(await ask('CONTENT_IS_APPLYING')).toEqual({ ok: true, applying: false });
    const first = ask('CONTENT_APPLY_QUEUE');
    expect(await ask('CONTENT_IS_APPLYING')).toEqual({ ok: true, applying: true });
    await ask('CONTENT_CANCEL_APPLY');
    expect(await ask('CONTENT_APPLY_QUEUE')).toMatchObject({ ok: false });
    // The refused apply does not take the cancel away from the running one.
    expect(cancelled()).toBe(true);

    finish();
    const response = { ok: true, result: result(['a']) };
    expect(await first).toEqual(response);
    expect(sent).toEqual([{ type: 'APPLY_ENDED', response }]);
    expect(await ask('CONTENT_IS_APPLYING')).toEqual({ ok: true, applying: false });
  });
});
