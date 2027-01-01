// @vitest-environment jsdom
import { beforeEach, describe, it, expect, vi } from 'vitest';
import {
  MoveToTopActionNotFoundError,
  NotOnWatchLaterError,
  RemoveActionNotFoundError,
  RemoveNotAppliedError,
  removeVideo,
  RemoveVideoOptions,
  runApplyLoop,
  VideoNotFoundError,
} from '../src/content/page-adapter';
import {
  clickRemoveMenuItem,
  installMainWorldBridge,
  removalTarget,
  RendererElement,
} from '../src/content/main-world-helper';

const WL = 'https://www.youtube.com/playlist?list=WL';
const OTHER = 'https://www.youtube.com/playlist?list=PL123';

/** The menu of a Watch Later video, as read from the real page on 2027-01-01. */
function menuData(setVideoId: string, playlistId = 'WL'): Array<Record<string, unknown>> {
  const edit = (action: string) => ({
    playlistEditEndpoint: { playlistId, actions: [{ setVideoId, action }] },
  });
  return [
    { icon: { iconType: 'ADD_TO_QUEUE_TAIL' }, serviceEndpoint: { signalServiceEndpoint: {} } },
    { icon: { iconType: 'DELETE' }, serviceEndpoint: edit('ACTION_REMOVE_VIDEO') },
    { icon: { iconType: 'SHARE' }, serviceEndpoint: { shareEntityServiceEndpoint: {} } },
    { icon: { iconType: 'VERTICAL_ALIGN_TOP' }, serviceEndpoint: edit('ACTION_MOVE_VIDEO_AFTER') },
    { icon: { iconType: 'VERTICAL_ALIGN_BOTTOM' }, serviceEndpoint: edit('ACTION_MOVE_VIDEO_BEFORE') },
  ];
}

/**
 * A page like YouTube's: one popup shared by every row, filled when a row's menu opens. The
 * extension talks to it through the real MAIN-world bridge.
 */
function fakePage(ids: string[]) {
  document.body.innerHTML = `
    <div id="contents"></div>
    <tp-yt-iron-dropdown><ytd-menu-popup-renderer></ytd-menu-popup-renderer></tp-yt-iron-dropdown>
  `;
  const contents = document.querySelector('#contents')!;
  const popup = document.querySelector('ytd-menu-popup-renderer')!;
  const dropdown = document.querySelector('tp-yt-iron-dropdown') as HTMLElement & {
    opened: boolean;
    close: () => void;
  };
  const clicks: string[] = [];
  const page = {
    clicks,
    opens: 0,
    closes: 0,
    dropdown,
    /** What a click on a removal does. */
    onRemove: (id: string) => page.row(id)?.remove(),
    /** The menu entries shown when the menu of a row opens. */
    menuFor: (id: string) => menuData(`set-${id}`),
    row: (id: string) =>
      Array.from(document.querySelectorAll<RendererElement>('ytd-playlist-video-renderer')).find(
        (r) => r.data?.videoId === id
      ),
    ids: () =>
      Array.from(document.querySelectorAll<RendererElement>('ytd-playlist-video-renderer')).map(
        (r) => r.data?.videoId
      ),
    fillMenu(entries: Array<Record<string, unknown>>) {
      popup.innerHTML = '';
      for (const data of entries) {
        const el = document.createElement('ytd-menu-service-item-renderer') as RendererElement;
        el.data = data;
        el.addEventListener('click', () => {
          const icon = (data.icon as { iconType: string }).iconType;
          const edit = (data.serviceEndpoint as Record<string, any>).playlistEditEndpoint;
          const id = edit?.actions[0].setVideoId?.replace('set-', '');
          clicks.push(`${icon} ${id}`);
          dropdown.opened = false;
          if (icon === 'DELETE') page.onRemove(id);
        });
        popup.appendChild(el);
      }
    },
    addRow(id: string) {
      const row = document.createElement('ytd-playlist-video-renderer') as RendererElement;
      row.data = { videoId: id, setVideoId: `set-${id}` };
      row.innerHTML = `
        <a id="video-title" href="/watch?v=${id}&list=WL">${id}</a>
        <ytd-menu-renderer><button></button></ytd-menu-renderer>`;
      row.querySelector('button')!.addEventListener('click', () => {
        page.opens++;
        dropdown.opened = true;
        page.fillMenu(page.menuFor(id));
      });
      contents.appendChild(row);
    },
  };
  dropdown.opened = false;
  dropdown.close = () => {
    page.closes++;
    dropdown.opened = false;
  };
  ids.forEach((id) => page.addRow(id));

  const listeners = new Set<(event: MessageEvent) => void>();
  const win = {
    location: { href: WL },
    scrollTo: vi.fn(),
    addEventListener: (_type: string, listener: (event: MessageEvent) => void) =>
      listeners.add(listener),
    removeEventListener: (_type: string, listener: (event: MessageEvent) => void) =>
      listeners.delete(listener),
    postMessage: (data: unknown): void => {
      setTimeout(() => {
        for (const l of [...listeners]) l({ source: win, data } as unknown as MessageEvent);
      }, 0);
    },
  };
  installMainWorldBridge(win as unknown as Window, document);

  const remove = (id: string, options: RemoveVideoOptions = {}) =>
    removeVideo(id, {
      doc: document,
      win: win as unknown as Window,
      menuOpenTimeoutMs: 60,
      pollIntervalMs: 5,
      verifyTimeoutMs: 40,
      settleMs: 15,
      menuCloseMs: 0,
      scrollLoadAttempts: 3,
      scrollWaitMs: 0,
      ...options,
    });
  return Object.assign(page, { win, remove });
}

describe('The removal entry of a menu', () => {
  const [queue, removal, share, top, bottom] = menuData('set-a');
  const changed = (change: (edit: any) => void) => {
    const copy = structuredClone(removal) as any;
    change(copy.serviceEndpoint.playlistEditEndpoint);
    return copy;
  };

  it('is the only one accepted from the real menu', () => {
    expect(removalTarget(removal)).toBe('set-a');
    for (const other of [queue, share, top, bottom]) expect(removalTarget(other)).toBeNull();
    expect(removalTarget(undefined)).toBeNull();
  });

  it('is refused when anything about it is not as expected', () => {
    expect(removalTarget({ ...removal, icon: { iconType: 'SHARE' } })).toBeNull();
    expect(removalTarget({ ...bottom, icon: { iconType: 'DELETE' } })).toBeNull();
    expect(removalTarget(changed((e) => (e.playlistId = 'PL123')))).toBeNull();
    expect(removalTarget(changed((e) => delete e.actions[0].setVideoId))).toBeNull();
    expect(removalTarget(changed((e) => e.actions.push({ action: 'ACTION_ADD_VIDEO' })))).toBeNull();
  });

  it('is not clicked when the popup shows the menu of another video', () => {
    const page = fakePage(['a', 'b']);
    page.fillMenu(menuData('set-b'));
    expect(clickRemoveMenuItem('a')).toBe(false);
    expect(page.clicks).toEqual([]);
    expect(clickRemoveMenuItem('b')).toBe(true);
    expect(page.clicks).toEqual(['DELETE b']);
  });

  it('is not clicked when neither the row nor the entry has an identifier', () => {
    const page = fakePage(['a']);
    delete page.row('a')!.data!.setVideoId;
    page.fillMenu([changed((e) => delete e.actions[0].setVideoId)]);
    expect(clickRemoveMenuItem('a')).toBe(false);
    expect(page.clicks).toEqual([]);
  });
});

describe('Removing one video', () => {
  it('removes only that video, with one click', async () => {
    const page = fakePage(['a', 'b', 'c']);
    await page.remove('b');
    expect(page.ids()).toEqual(['a', 'c']);
    expect(page.clicks).toEqual(['DELETE b']);
  });

  it('closes a menu left open by another video before opening its own', async () => {
    const page = fakePage(['a', 'b']);
    page.row('a')!.querySelector('button')!.click();
    await page.remove('b');
    expect(page.closes).toBe(1);
    expect(page.ids()).toEqual(['a']);
  });

  it('waits for a popup that shows the previous menu for a moment', async () => {
    const page = fakePage(['a', 'b']);
    page.menuFor = (id) => {
      setTimeout(() => page.fillMenu(menuData(`set-${id}`)), 20);
      return menuData('set-a');
    };
    await page.remove('b');
    expect(page.clicks).toEqual(['DELETE b']);
  });

  it('removes nothing when the menu stays that of another video', async () => {
    const page = fakePage(['a', 'b']);
    page.menuFor = () => menuData('set-a');
    await expect(page.remove('b')).rejects.toBeInstanceOf(RemoveActionNotFoundError);
    expect(page.clicks).toEqual([]);
    expect(page.ids()).toEqual(['a', 'b']);
    expect(page.dropdown.opened).toBe(false);
  });

  it('clicks no other entry when the removal is missing', async () => {
    const page = fakePage(['a']);
    page.menuFor = (id) => menuData(`set-${id}`).filter((_, i) => i !== 1);
    await expect(page.remove('a')).rejects.toBeInstanceOf(RemoveActionNotFoundError);
    expect(page.clicks).toEqual([]);
  });

  it('tries once more when nothing happens, and then gives up', async () => {
    const page = fakePage(['a']);
    page.onRemove = () => undefined;
    await expect(page.remove('a')).rejects.toBeInstanceOf(RemoveNotAppliedError);
    expect(page.clicks).toEqual(['DELETE a', 'DELETE a']);
  });

  it('succeeds when the second try works', async () => {
    const page = fakePage(['a', 'b']);
    page.onRemove = (id) => (page.clicks.length === 2 ? page.row(id)?.remove() : undefined);
    await page.remove('a');
    expect(page.ids()).toEqual(['b']);
  });

  it('loads a video that is further down the list', async () => {
    const page = fakePage(['a']);
    page.win.scrollTo.mockImplementationOnce(() => page.addRow('z'));
    await page.remove('z');
    expect(page.ids()).toEqual(['a']);
  });

  it('reports a video that is not in the list', async () => {
    const page = fakePage(['a']);
    await expect(page.remove('z')).rejects.toBeInstanceOf(VideoNotFoundError);
    expect(page.opens).toBe(0);
  });

  it('does not count a row that disappears before the click as a removal', async () => {
    const page = fakePage(['a', 'b']);
    // Closing the open menu makes the page draw the list again, without the row.
    page.row('b')!.querySelector('button')!.click();
    page.dropdown.close = () => {
      page.dropdown.opened = false;
      page.row('a')?.remove();
    };
    await expect(page.remove('a')).rejects.toBeInstanceOf(VideoNotFoundError);
    expect(page.clicks).toEqual([]);
  });

  it('does not count a row that disappears with its menu open as a removal', async () => {
    const page = fakePage(['a', 'b']);
    page.menuFor = (id) => {
      page.row(id)?.remove();
      return [];
    };
    await expect(page.remove('a')).rejects.toBeInstanceOf(VideoNotFoundError);
    expect(page.clicks).toEqual([]);
  });

  it('does not count a row that comes back after the click as removed', async () => {
    const page = fakePage(['a', 'b']);
    page.onRemove = (id) => {
      page.row(id)?.remove();
      setTimeout(() => page.addRow(id), 8);
    };
    await expect(page.remove('a', { settleMs: 200 })).rejects.toBeInstanceOf(RemoveNotAppliedError);
    expect(page.ids()).toContain('a');
  });

  it('counts a row that leaves late, before the second try', async () => {
    const page = fakePage(['a', 'b']);
    page.onRemove = (id) => void setTimeout(() => page.row(id)?.remove(), 42);
    await page.remove('a');
    expect(page.ids()).toEqual(['b']);
  });

  /** Holds back the replies about a click, as a busy page does. Later replies wait behind them. */
  function holdReplies(page: ReturnType<typeof fakePage>, ms: number) {
    const post = page.win.postMessage;
    // One queue and one timer: real messages never overtake each other.
    let held: unknown[] | null = null;
    let started = false;
    page.win.postMessage = (data: unknown) => {
      const message = data as { type: string; clicked?: boolean };
      if (message.clicked && !started) {
        started = true;
        held = [];
        setTimeout(() => {
          const replies = held ?? [];
          held = null;
          replies.forEach((reply) => post(reply));
        }, ms);
      }
      if (held && message.type.endsWith('_DONE')) held.push(data);
      else post(data);
    };
  }

  it('counts a click whose reply comes after its request gave up', async () => {
    const page = fakePage(['a', 'b']);
    holdReplies(page, 340);
    await page.remove('a', { menuOpenTimeoutMs: 1000 });
    expect(page.clicks).toEqual(['DELETE a']);
    expect(page.ids()).toEqual(['b']);
  });

  it('waits for a late reply before it says that the video was not found', async () => {
    const page = fakePage(['a', 'b']);
    // Later than the request (300 ms) and an ordinary wait for the menus (300 ms) together.
    holdReplies(page, 1000);
    await page.remove('a');
    expect(page.clicks).toEqual(['DELETE a']);
    expect(page.ids()).toEqual(['b']);
  });

  it('does nothing on another playlist', async () => {
    const page = fakePage(['a']);
    page.win.location.href = OTHER;
    await expect(page.remove('a')).rejects.toBeInstanceOf(NotOnWatchLaterError);
    expect(page.opens).toBe(0);
  });

  it('does not take leaving the page for a removal', async () => {
    const page = fakePage(['a']);
    page.onRemove = () => {
      page.win.location.href = OTHER;
      document.querySelector('#contents')!.innerHTML = '';
    };
    await expect(page.remove('a')).rejects.toBeInstanceOf(NotOnWatchLaterError);
  });
});

describe('Apply with removals', () => {
  let log: string[];
  beforeEach(() => {
    log = [];
  });
  const run = (options: Partial<Parameters<typeof runApplyLoop>[0]>) =>
    runApplyLoop({
      queueVideoIds: [],
      pacing: 'Moderate',
      isWatchLater: () => true,
      isStillMarked: async () => true,
      removeVideoFn: async (id) => void log.push(`remove ${id}`),
      moveToTopFn: async (id) => void log.push(`move ${id}`),
      sleepFn: async () => void log.push('pause'),
      ...options,
    });

  it('removes first, then moves, with a pause between any two actions', async () => {
    const progress: Array<[number, number, string | undefined]> = [];
    const res = await run({
      removeVideoIds: ['x', 'y'],
      queueVideoIds: ['a', 'b'],
      onProgress: (p) =>
        progress.push([p.completedRemovals! + p.completedMoves, p.totalRemovals! + p.totalMoves, p.removedVideoId]),
    });
    expect(log).toEqual(['remove x', 'pause', 'remove y', 'pause', 'move b', 'pause', 'move a']);
    expect(progress).toEqual([[1, 4, 'x'], [2, 4, 'y'], [3, 4, undefined], [4, 4, undefined]]);
    expect(res).toMatchObject({
      removedVideoIds: ['x', 'y'],
      totalRemovals: 2,
      completedMoves: 2,
      totalMoves: 2,
      cancelled: false,
    });
    expect(res.error).toBeUndefined();
  });

  it('works with only removals', async () => {
    const res = await run({ removeVideoIds: ['x'] });
    expect(log).toEqual(['remove x']);
    expect(res).toMatchObject({ removedVideoIds: ['x'], completedMoves: 0, totalMoves: 0 });
  });

  it('stops after the current removal when cancelled', async () => {
    const res = await run({
      removeVideoIds: ['v', 'w', 'x', 'y', 'z'],
      queueVideoIds: ['a'],
      isCancelled: () => log.includes('remove w'),
    });
    expect(log).toEqual(['remove v', 'pause', 'remove w']);
    expect(res).toMatchObject({ cancelled: true, removedVideoIds: ['v', 'w'], completedMoves: 0 });
  });

  it('goes on after a failed and a missing removal', async () => {
    const res = await run({
      removeVideoIds: ['x', 'y', 'z'],
      queueVideoIds: ['a'],
      removeVideoFn: async (id) => {
        if (id === 'x') throw new RemoveNotAppliedError(id);
        if (id === 'y') throw new VideoNotFoundError(id);
      },
    });
    expect(res).toMatchObject({
      removedVideoIds: ['z'],
      failedVideoIds: ['x'],
      skippedVideoIds: ['y'],
      completedMoves: 1,
    });
  });

  it('stops before the moves when a removal cannot be confirmed', async () => {
    const res = await run({
      removeVideoIds: ['x', 'y'],
      queueVideoIds: ['a'],
      removeVideoFn: async (id) => {
        throw new RemoveActionNotFoundError(id);
      },
    });
    expect(log).toEqual([]);
    expect(res.error).toContain('Remove from Watch Later');
  });

  it('keeps the removals in the result when a move stops the apply', async () => {
    const res = await run({
      removeVideoIds: ['x'],
      queueVideoIds: ['a'],
      moveToTopFn: async (id) => {
        throw new MoveToTopActionNotFoundError(id);
      },
    });
    expect(res).toMatchObject({ removedVideoIds: ['x'], completedMoves: 0 });
    expect(res.error).toContain('Move to top');
  });

  it('leaves out a video undone in the meantime', async () => {
    const res = await run({
      removeVideoIds: ['x', 'y'],
      isStillMarked: async (id) => id !== 'x',
    });
    expect(log).toEqual(['remove y']);
    expect(res).toMatchObject({ removedVideoIds: ['y'], totalRemovals: 1, failedVideoIds: [] });
  });

  it('removes nothing without an answer about the mark', async () => {
    const noAnswer = async () => {
      throw new Error('no answer');
    };
    expect(await run({ removeVideoIds: ['x'], isStillMarked: noAnswer })).toMatchObject({
      removedVideoIds: [],
      failedVideoIds: ['x'],
    });
    await run({ removeVideoIds: ['x'], isStillMarked: undefined });
    expect(log).toEqual([]);
  });

  it('does nothing on a page other than Watch Later', async () => {
    const prepareFn = vi.fn(async () => {});
    const res = await run({
      removeVideoIds: ['x'],
      queueVideoIds: ['a'],
      isWatchLater: () => false,
      prepareFn,
    });
    expect(log).toEqual([]);
    expect(prepareFn).not.toHaveBeenCalled();
    expect(res.error).toContain('open the YouTube Watch Later page');
  });

  it('stops when the user leaves the page midway', async () => {
    const actions = () => log.filter((l) => l !== 'pause').length;
    const res = await run({
      removeVideoIds: ['x', 'y'],
      queueVideoIds: ['a', 'b', 'c', 'd'],
      isWatchLater: () => actions() < 3,
    });
    expect(actions()).toBe(3);
    expect(res).toMatchObject({ removedVideoIds: ['x', 'y'], completedMoves: 1, totalMoves: 4 });
    expect(res.error).toContain('open the YouTube Watch Later page');
  });
});
