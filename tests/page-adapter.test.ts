// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import {
  computeJitteredDelayMs,
  findMoveToTopMenuItem,
  isWatchLaterUrl,
  moveToTop,
  MoveNotAppliedError,
  MoveToTopActionNotFoundError,
  NotOnWatchLaterError,
  parseDateTextOrRelativeAge,
  parseDurationText,
  parseRenderedPlaylistItems,
  parseViewCountText,
  readFullWatchLaterList,
  runApplyLoop,
  VideoNotFoundError,
} from '../src/content/page-adapter';
import {
  annotateMoveToTopMenuItems,
  annotateWatchLaterDescriptions,
  annotateWatchLaterMetadata,
  clickMoveToTopMenuItem,
  extractMetadataFromRendererData,
  installMainWorldBridge,
  isMoveToTopRendererData,
  RendererElement,
} from '../src/content/main-world-helper';

const fixtureHtml = readFileSync(
  resolve(__dirname, './fixtures/watch-later.html'),
  'utf-8'
);

/**
 * Real renderer data captured from a YouTube Watch Later item menu (Portuguese UI):
 * icon type and action per entry.
 */
const REAL_MENU_DATA: Array<{
  label: string;
  iconType: string;
  action: string | null;
}> = [
  { label: 'Adicionar à fila', iconType: 'ADD_TO_QUEUE_TAIL', action: null },
  { label: 'Remover de Assistir mais tarde', iconType: 'DELETE', action: 'ACTION_REMOVE_VIDEO' },
  { label: 'Compartilhar', iconType: 'SHARE', action: null },
  { label: 'Mover para o início', iconType: 'VERTICAL_ALIGN_TOP', action: 'ACTION_MOVE_VIDEO_AFTER' },
  { label: 'Mover para o fim', iconType: 'VERTICAL_ALIGN_BOTTOM', action: 'ACTION_MOVE_VIDEO_BEFORE' },
];

function buildRealMenuEntries(): Array<{ el: RendererElement; iconType: string }> {
  return REAL_MENU_DATA.map((d) => {
    const el = document.createElement('ytd-menu-service-item-renderer') as RendererElement;
    el.textContent = d.label;
    el.data = {
      icon: { iconType: d.iconType },
      serviceEndpoint: d.action
        ? { playlistEditEndpoint: { actions: [{ action: d.action }] } }
        : {},
    };
    return { el, iconType: d.iconType };
  });
}

function appendPlaylistItem(
  container: Element,
  id: string,
  title: string,
  channel: string,
  durationText: string
): HTMLElement {
  const item = document.createElement('ytd-playlist-video-renderer');
  item.innerHTML = `
    <div id="content">
      <a id="video-title" href="/watch?v=${id}&list=WL" title="${title}">${title}</a>
      <ytd-channel-name><a>${channel}</a></ytd-channel-name>
      <ytd-thumbnail-overlay-time-status-renderer>
        <span id="text">${durationText}</span>
      </ytd-thumbnail-overlay-time-status-renderer>
    </div>
    <ytd-menu-renderer>
      <button id="button" aria-label="Action menu"></button>
    </ytd-menu-renderer>
  `;
  container.appendChild(item);
  return item;
}

describe('6.1 Watch Later page detection and full-list reading', () => {
  it('detects Watch Later URLs accurately and rejects non-Watch-Later URLs ("Not on the Watch Later page")', async () => {
    expect(isWatchLaterUrl('https://www.youtube.com/playlist?list=WL')).toBe(
      true
    );
    expect(
      isWatchLaterUrl('https://www.youtube.com/playlist?list=PL12345')
    ).toBe(false);
    expect(isWatchLaterUrl('https://www.youtube.com/watch?v=abc')).toBe(false);

    const fakeWin = {
      location: { href: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' },
    } as unknown as Window;

    await expect(
      readFullWatchLaterList({ doc: document, win: fakeWin })
    ).rejects.toThrow(NotOnWatchLaterError);
  });

  it('parses Watch Later HTML fixture items with video id, title, channel, duration, and position', () => {
    document.body.innerHTML = fixtureHtml;
    const videos = parseRenderedPlaylistItems(document);

    expect(videos).toHaveLength(2);
    expect(videos[0]).toEqual({
      id: 'dQw4w9WgXcQ',
      title: 'Async Rust in Practice',
      channel: 'Jon Gjengset',
      durationSeconds: 42 * 60 + 15,
      descriptionExcerpt: '',
      position: 1,
    });
    expect(videos[1]).toEqual({
      id: 'abc123XYZ89',
      title: 'JLPT N3 Grammar Complete Guide',
      channel: 'Nihongoの森',
      durationSeconds: 3600 + 5 * 60 + 30,
      descriptionExcerpt: '',
      position: 2,
    });
    expect(parseDurationText('0:45')).toBe(45);
  });

  it('List longer than the initial render: scrolls until continuation finishes and returns all 150 items', async () => {
    document.body.innerHTML = `
      <ytd-playlist-video-list-renderer>
        <div id="contents"></div>
        <ytd-continuation-item-renderer></ytd-continuation-item-renderer>
      </ytd-playlist-video-list-renderer>
    `;
    const contents = document.querySelector('#contents')!;
    for (let i = 1; i <= 100; i++) {
      appendPlaylistItem(contents, `vid-${i}`, `Video ${i}`, `Ch ${i}`, '10:00');
    }

    let scrollStep = 0;
    const fakeWin = {
      location: { href: 'https://www.youtube.com/playlist?list=WL' },
      scrollTo: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      postMessage: vi.fn(),
    } as unknown as Window;

    const videos = await readFullWatchLaterList({
      doc: document,
      win: fakeWin,
      scrollStepWaitMs: 0,
      requestMainWorldDescriptions: async () => {},
      onScrollStep: () => {
        scrollStep++;
        if (scrollStep === 1) {
          for (let i = 101; i <= 150; i++) {
            appendPlaylistItem(
              contents,
              `vid-${i}`,
              `Video ${i}`,
              `Ch ${i}`,
              '05:30'
            );
          }
          document
            .querySelector('ytd-continuation-item-renderer')
            ?.remove();
        }
      },
    });

    expect(videos).toHaveLength(150);
    expect(videos[0].id).toBe('vid-1');
    expect(videos[0].position).toBe(1);
    expect(videos[149].id).toBe('vid-150');
    expect(videos[149].position).toBe(150);
  });
});

describe('6.2 MAIN-world helper for best-effort description excerpts', () => {
  it('extracts description excerpt when renderer data is present and falls back to empty when unavailable ("Description unavailable")', () => {
    document.body.innerHTML = fixtureHtml;
    const renderers = document.querySelectorAll<RendererElement>(
      'ytd-playlist-video-renderer'
    );

    // Attach renderer data to first item; leave second item without description data
    renderers[0].data = {
      descriptionSnippet: {
        runs: [{ text: 'Deep dive into Pin, Future, and Waker in Rust.' }],
      },
    };

    annotateWatchLaterDescriptions(document);
    const videos = parseRenderedPlaylistItems(document);

    expect(videos[0].descriptionExcerpt).toBe(
      'Deep dive into Pin, Future, and Waker in Rust.'
    );
    expect(videos[1].descriptionExcerpt).toBe('');
  });
});

describe('6.3 moveToTop(videoId) with renderer data and localized label fallback', () => {
  it('identifies Move to top by MAIN-world renderer data regardless of UI language and moves the targeted video to the top', async () => {
    document.body.innerHTML = `
      <ytd-playlist-video-list-renderer>
        <div id="contents"></div>
      </ytd-playlist-video-list-renderer>
      <ytd-menu-popup-renderer></ytd-menu-popup-renderer>
    `;
    const contents = document.querySelector('#contents')!;
    const popup = document.querySelector('ytd-menu-popup-renderer')!;

    const item1 = appendPlaylistItem(contents, 'v1', 'One', 'C1', '5:00');
    const item2 = appendPlaylistItem(contents, 'v2', 'Two', 'C2', '5:00');

    // Real YouTube menu (Portuguese UI): the "Move to top" entry has icon VERTICAL_ALIGN_TOP,
    // while "Move to bottom" (VERTICAL_ALIGN_BOTTOM) uses ACTION_MOVE_VIDEO_BEFORE.
    let bottomClicked = false;
    item2.querySelector('button')!.addEventListener('click', () => {
      popup.innerHTML = '';
      const entries = buildRealMenuEntries();
      for (const e of entries) popup.appendChild(e.el);
      entries.find((e) => e.iconType === 'VERTICAL_ALIGN_TOP')!.el.addEventListener('click', () => {
        contents.insertBefore(item2, item1);
      });
      entries.find((e) => e.iconType === 'VERTICAL_ALIGN_BOTTOM')!.el.addEventListener('click', () => {
        bottomClicked = true;
        contents.appendChild(item2);
      });
    });

    await moveToTop('v2', {
      doc: document,
      menuOpenTimeoutMs: 200,
      rerenderTimeoutMs: 200,
      pollIntervalMs: 5,
      annotateMenuFn: async () => {
        annotateMoveToTopMenuItems(document);
      },
      // Simulates the MAIN-world bridge click (identifies the entry by icon)
      clickMoveToTopFn: async () => clickMoveToTopMenuItem(document),
    });

    expect(bottomClicked).toBe(false);
    const after = parseRenderedPlaylistItems(document);
    expect(after.map((v) => v.id)).toEqual(['v2', 'v1']);
  });

  it('Non-English interface: falls back to Portuguese label ("Mover para o início") when renderer data is absent', async () => {
    document.body.innerHTML = `
      <ytd-playlist-video-list-renderer>
        <div id="contents"></div>
      </ytd-playlist-video-list-renderer>
      <ytd-menu-popup-renderer></ytd-menu-popup-renderer>
    `;
    const contents = document.querySelector('#contents')!;
    const popup = document.querySelector('ytd-menu-popup-renderer')!;

    const item1 = appendPlaylistItem(contents, 'v1', 'One', 'C1', '5:00');
    const item2 = appendPlaylistItem(contents, 'v2', 'Two', 'C2', '5:00');

    item2.querySelector('button')!.addEventListener('click', () => {
      popup.innerHTML = `
        <ytd-menu-service-item-renderer>Remover de Assistir mais tarde</ytd-menu-service-item-renderer>
        <ytd-menu-service-item-renderer id="pt-top">Mover para o início</ytd-menu-service-item-renderer>
      `;
      popup.querySelector('#pt-top')!.addEventListener('click', () => {
        contents.insertBefore(item2, item1);
      });
    });

    await moveToTop('v2', {
      doc: document,
      menuOpenTimeoutMs: 200,
      rerenderTimeoutMs: 200,
      pollIntervalMs: 5,
      annotateMenuFn: async () => {},
    });

    const after = parseRenderedPlaylistItems(document);
    expect(after.map((v) => v.id)).toEqual(['v2', 'v1']);
  });

  it('Realistic YouTube DOM: targets ytd-menu-renderer button when a#video-title has aria-label', async () => {
    document.body.innerHTML = `
      <ytd-playlist-video-list-renderer>
        <div id="contents"></div>
      </ytd-playlist-video-list-renderer>
      <ytd-menu-popup-renderer></ytd-menu-popup-renderer>
    `;
    const contents = document.querySelector('#contents')!;
    const popup = document.querySelector('ytd-menu-popup-renderer')!;

    const item1 = appendPlaylistItem(contents, 'v1', 'One', 'C1', '5:00');
    const item2 = appendPlaylistItem(contents, 'v2', 'Two', 'C2', '5:00');

    // Add aria-label to title anchor
    const titleAnchor = item2.querySelector<HTMLAnchorElement>('a#video-title')!;
    titleAnchor.setAttribute('aria-label', 'Two by C2 5 minutes - play video');
    let titleClicked = false;
    titleAnchor.addEventListener('click', () => {
      titleClicked = true;
    });

    let menuBtnClicked = false;
    const menuBtn = item2.querySelector<HTMLButtonElement>('ytd-menu-renderer button')!;
    menuBtn.addEventListener('click', () => {
      menuBtnClicked = true;
      popup.innerHTML = `
        <ytd-menu-service-item-renderer id="move-top">Move to top</ytd-menu-service-item-renderer>
      `;
      popup.querySelector('#move-top')!.addEventListener('click', () => {
        contents.insertBefore(item2, item1);
      });
    });

    await moveToTop('v2', {
      doc: document,
      menuOpenTimeoutMs: 200,
      rerenderTimeoutMs: 200,
      pollIntervalMs: 5,
      annotateMenuFn: async () => {},
    });

    expect(titleClicked).toBe(false);
    expect(menuBtnClicked).toBe(true);
    const after = parseRenderedPlaylistItems(document);
    expect(after.map((v) => v.id)).toEqual(['v2', 'v1']);
  });

  it('Video already at the top of the playlist (position 1): completes without opening menu or throwing error', async () => {
    document.body.innerHTML = `
      <ytd-playlist-video-list-renderer>
        <div id="contents"></div>
      </ytd-playlist-video-list-renderer>
      <ytd-menu-popup-renderer></ytd-menu-popup-renderer>
    `;
    const contents = document.querySelector('#contents')!;

    const item1 = appendPlaylistItem(contents, 'v1', 'One', 'C1', '5:00');
    appendPlaylistItem(contents, 'v2', 'Two', 'C2', '5:00');

    let menuBtnClicked = false;
    const menuBtn = item1.querySelector<HTMLButtonElement>('ytd-menu-renderer button')!;
    menuBtn.addEventListener('click', () => {
      menuBtnClicked = true;
    });

    await expect(
      moveToTop('v1', {
        doc: document,
        menuOpenTimeoutMs: 200,
        rerenderTimeoutMs: 200,
        pollIntervalMs: 5,
      })
    ).resolves.toBeUndefined();

    expect(menuBtnClicked).toBe(false);
  });

  it('recognizes modern YouTube menu items ([role="menuitem"], yt-list-item-view-model)', async () => {
    document.body.innerHTML = `
      <ytd-playlist-video-list-renderer>
        <div id="contents"></div>
      </ytd-playlist-video-list-renderer>
      <ytd-menu-popup-renderer></ytd-menu-popup-renderer>
    `;
    const contents = document.querySelector('#contents')!;
    const popup = document.querySelector('ytd-menu-popup-renderer')!;

    const item1 = appendPlaylistItem(contents, 'v1', 'One', 'C1', '5:00');
    const item2 = appendPlaylistItem(contents, 'v2', 'Two', 'C2', '5:00');

    item2.querySelector('button')!.addEventListener('click', () => {
      popup.innerHTML = `
        <div role="menuitem" id="modern-top">
          <yt-list-item-view-model>Move to top</yt-list-item-view-model>
        </div>
      `;
      popup.querySelector('#modern-top')!.addEventListener('click', () => {
        contents.insertBefore(item2, item1);
      });
    });

    await moveToTop('v2', {
      doc: document,
      menuOpenTimeoutMs: 200,
      rerenderTimeoutMs: 200,
      pollIntervalMs: 5,
      annotateMenuFn: async () => {},
    });

    const after = parseRenderedPlaylistItems(document);
    expect(after.map((v) => v.id)).toEqual(['v2', 'v1']);
  });
});

describe('6.4 Apply loop: reverse order, pacing jitter, cancel, missing video, and missing menu action', () => {
  it('Successful apply & Items outside the queue are untouched: moves queued items in reverse order so top K match queue and remaining N-K stay in relative order', async () => {
    const playlist = ['v1', 'v2', 'v3', 'v4', 'v5', 'v6', 'v7'];
    const plannedQueue = ['v5', 'v2', 'v7']; // K = 3

    const moveToTopFake = vi.fn(async (videoId: string) => {
      const idx = playlist.indexOf(videoId);
      if (idx === -1) throw new VideoNotFoundError(videoId);
      playlist.splice(idx, 1);
      playlist.unshift(videoId);
    });

    const delays: number[] = [];
    const res = await runApplyLoop({
      isWatchLater: () => true,
      queueVideoIds: plannedQueue,
      pacing: 'Moderate',
      moveToTopFn: moveToTopFake,
      sleepFn: async (ms) => {
        delays.push(ms);
      },
      randomFn: () => 0.5, // factor 1.0 -> 1000ms
    });

    expect(res.completedMoves).toBe(3);
    expect(res.cancelled).toBe(false);
    expect(res.error).toBeUndefined();
    // Reverse order invoked: v7, then v2, then v5
    expect(moveToTopFake.mock.calls.map((c) => c[0])).toEqual([
      'v7',
      'v2',
      'v5',
    ]);
    // Resulting list has plannedQueue at top, and untouched items ['v1', 'v3', 'v4', 'v6'] below in relative order
    expect(playlist).toEqual(['v5', 'v2', 'v7', 'v1', 'v3', 'v4', 'v6']);
    expect(delays).toEqual([1000, 1000]);
  });

  it('User cancels midway: stops after the 10th move of 25 and reports 10 of 25 applied', async () => {
    const queue25 = Array.from({ length: 25 }, (_, i) => `v${i + 1}`);
    let movesDone = 0;
    let cancelled = false;

    const res = await runApplyLoop({
      isWatchLater: () => true,
      queueVideoIds: queue25,
      pacing: 'Fast',
      moveToTopFn: async () => {
        movesDone++;
        if (movesDone === 10) {
          cancelled = true;
        }
      },
      sleepFn: async () => {},
      isCancelled: () => cancelled,
    });

    expect(res.cancelled).toBe(true);
    expect(res.completedMoves).toBe(10);
    expect(res.totalMoves).toBe(25);
  });

  it('Video removed from Watch Later during apply: skips missing video, reports it, and continues with remaining videos', async () => {
    const queue = ['v1', 'v-missing', 'v3'];
    const moved: string[] = [];

    const res = await runApplyLoop({
      isWatchLater: () => true,
      queueVideoIds: queue,
      pacing: 'Fast',
      moveToTopFn: async (id) => {
        if (id === 'v-missing') {
          throw new VideoNotFoundError(id);
        }
        moved.push(id);
      },
      sleepFn: async () => {},
    });

    expect(res.cancelled).toBe(false);
    expect(res.error).toBeUndefined();
    expect(res.completedMoves).toBe(2);
    expect(res.skippedVideoIds).toEqual(['v-missing']);
    expect(moved).toEqual(['v3', 'v1']);
  });

  it('Menu action not found: stops applying immediately and reports how many moves were completed', async () => {
    const queue = ['v1', 'v2', 'v3', 'v4'];
    let count = 0;

    const res = await runApplyLoop({
      isWatchLater: () => true,
      queueVideoIds: queue,
      pacing: 'Fast',
      moveToTopFn: async (id) => {
        count++;
        if (count === 3) {
          throw new MoveToTopActionNotFoundError(id);
        }
      },
      sleepFn: async () => {},
    });

    expect(res.completedMoves).toBe(2);
    expect(res.totalMoves).toBe(4);
    expect(res.error).toContain('Move to top');
  });

  it('computes pacing delay within +/-25% jitter bounds for Fast, Moderate, and Slow', () => {
    expect(computeJitteredDelayMs('Fast', () => 0)).toBe(300);
    expect(computeJitteredDelayMs('Fast', () => 1)).toBe(500);
    expect(computeJitteredDelayMs('Moderate', () => 0.5)).toBe(1000);
    expect(computeJitteredDelayMs('Slow', () => 0.5)).toBe(2500);
  });
});

describe('fix-move-to-top-action-detection: detection by icon, MAIN-world click, verification, honest results', () => {
  function setupList(ids: string[]) {
    document.body.innerHTML = `
      <ytd-playlist-video-list-renderer>
        <div id="contents"></div>
      </ytd-playlist-video-list-renderer>
      <ytd-menu-popup-renderer></ytd-menu-popup-renderer>
    `;
    const contents = document.querySelector('#contents')!;
    const popup = document.querySelector('ytd-menu-popup-renderer')!;
    const items = ids.map((id) => appendPlaylistItem(contents, id, id, 'C', '5:00'));
    return { contents, popup, items };
  }

  it('1.1 only the "Move to top" entry (icon VERTICAL_ALIGN_TOP) is identified/annotated from the real 5-item menu', () => {
    const popup = document.createElement('ytd-menu-popup-renderer');
    document.body.innerHTML = '';
    document.body.appendChild(popup);
    const entries = buildRealMenuEntries();
    for (const e of entries) popup.appendChild(e.el);

    expect(entries.map((e) => isMoveToTopRendererData(e.el.data))).toEqual([
      false,
      false,
      false,
      true,
      false,
    ]);

    const count = annotateMoveToTopMenuItems(document);
    expect(count).toBe(1);
    const annotated = Array.from(
      document.querySelectorAll('[data-deltatube-action="move-to-top"]')
    );
    expect(annotated).toHaveLength(1);
    expect(annotated[0].textContent).toBe('Mover para o início');
    // "Move to bottom" (ACTION_MOVE_VIDEO_BEFORE) must not be matched by its action
    expect(
      isMoveToTopRendererData({
        serviceEndpoint: {
          playlistEditEndpoint: { actions: [{ action: 'ACTION_MOVE_VIDEO_BEFORE' }] },
        },
      })
    ).toBe(false);
  });

  it('1.2 label fallback ignores "Move to bottom" labels: both labels -> top item; only bottom -> null', () => {
    document.body.innerHTML = `
      <ytd-menu-popup-renderer>
        <ytd-menu-service-item-renderer id="bottom">Mover para o fim</ytd-menu-service-item-renderer>
        <ytd-menu-service-item-renderer id="top">Mover para o início</ytd-menu-service-item-renderer>
      </ytd-menu-popup-renderer>
    `;
    expect(findMoveToTopMenuItem(document)?.id).toBe('top');

    document.body.innerHTML = `
      <ytd-menu-popup-renderer>
        <ytd-menu-service-item-renderer>Move to bottom</ytd-menu-service-item-renderer>
        <ytd-menu-service-item-renderer>Mover para o fim</ytd-menu-service-item-renderer>
      </ytd-menu-popup-renderer>
    `;
    expect(findMoveToTopMenuItem(document)).toBeNull();

    // A wrapper whose text contains both labels is not a "Move to top" entry
    document.body.innerHTML = `
      <ytd-menu-popup-renderer>
        <div role="menuitem">Move to top Move to bottom</div>
      </ytd-menu-popup-renderer>
    `;
    expect(findMoveToTopMenuItem(document)).toBeNull();
  });

  it('2.1 MAIN-world bridge CLICK_MOVE_TO_TOP clicks only the top entry and replies { clicked }', () => {
    const popup = document.createElement('ytd-menu-popup-renderer');
    document.body.innerHTML = '';
    document.body.appendChild(popup);
    const entries = buildRealMenuEntries();
    const clicks: string[] = [];
    for (const e of entries) {
      e.el.addEventListener('click', () => clicks.push(e.iconType));
      popup.appendChild(e.el);
    }

    const listeners: Array<(ev: MessageEvent) => void> = [];
    const posted: unknown[] = [];
    const fakeWin = {
      addEventListener: (_t: string, cb: (ev: MessageEvent) => void) => listeners.push(cb),
      postMessage: (m: unknown) => posted.push(m),
    } as unknown as Window;
    installMainWorldBridge(fakeWin, document);

    listeners[0]({
      source: fakeWin,
      data: { source: 'deltatube-isolated', type: 'CLICK_MOVE_TO_TOP', requestId: 'r1' },
    } as unknown as MessageEvent);

    expect(clicks).toEqual(['VERTICAL_ALIGN_TOP']);
    expect(posted).toEqual([
      {
        source: 'deltatube-main',
        type: 'CLICK_MOVE_TO_TOP_DONE',
        requestId: 'r1',
        clicked: true,
      },
    ]);

    // No top entry in the menu -> replies clicked: false and clicks nothing
    popup.innerHTML = '';
    clicks.length = 0;
    posted.length = 0;
    const bottomOnly = buildRealMenuEntries().filter(
      (e) => e.iconType === 'VERTICAL_ALIGN_BOTTOM'
    );
    bottomOnly[0].el.addEventListener('click', () => clicks.push('bottom'));
    popup.appendChild(bottomOnly[0].el);
    listeners[0]({
      source: fakeWin,
      data: { source: 'deltatube-isolated', type: 'CLICK_MOVE_TO_TOP', requestId: 'r2' },
    } as unknown as MessageEvent);
    expect(clicks).toEqual([]);
    expect((posted[0] as { clicked: boolean }).clicked).toBe(false);
  });

  it('2.2 moveToTop uses the MAIN-world click function and does not click the located entry itself', async () => {
    const { contents, popup, items } = setupList(['v1', 'v2']);
    let directClicks = 0;
    items[1].querySelector('button')!.addEventListener('click', () => {
      popup.innerHTML = '<ytd-menu-service-item-renderer id="t">Move to top</ytd-menu-service-item-renderer>';
      popup.querySelector('#t')!.addEventListener('click', () => {
        directClicks++;
      });
    });
    const clickFn = vi.fn(async () => {
      contents.insertBefore(items[1], items[0]);
      return true;
    });

    await moveToTop('v2', {
      doc: document,
      menuOpenTimeoutMs: 200,
      rerenderTimeoutMs: 50,
      pollIntervalMs: 5,
      annotateMenuFn: async () => {},
      clickMoveToTopFn: clickFn,
    });

    expect(clickFn).toHaveBeenCalledTimes(1);
    expect(directClicks).toBe(0);
  });

  it('2.3 verification: resolves when the row becomes first; retries once then throws MoveNotAppliedError when it never does', async () => {
    const { contents, popup, items } = setupList(['v1', 'v2']);
    let menuOpens = 0;
    items[1].querySelector('button')!.addEventListener('click', () => {
      menuOpens++;
      popup.innerHTML = '<ytd-menu-service-item-renderer>Move to top</ytd-menu-service-item-renderer>';
    });

    // Click that does nothing (YouTube ignores it)
    await expect(
      moveToTop('v2', {
        doc: document,
        menuOpenTimeoutMs: 100,
        rerenderTimeoutMs: 20,
        verifyTimeoutMs: 40,
        pollIntervalMs: 5,
        annotateMenuFn: async () => {},
        clickMoveToTopFn: async () => true,
      })
    ).rejects.toBeInstanceOf(MoveNotAppliedError);
    expect(menuOpens).toBe(2); // original attempt + one retry

    // Retry succeeds: first click is ignored, second one moves the row
    menuOpens = 0;
    let calls = 0;
    await expect(
      moveToTop('v2', {
        doc: document,
        menuOpenTimeoutMs: 100,
        rerenderTimeoutMs: 20,
        verifyTimeoutMs: 40,
        pollIntervalMs: 5,
        annotateMenuFn: async () => {},
        clickMoveToTopFn: async () => {
          calls++;
          if (calls === 2) contents.insertBefore(items[1], items[0]);
          return true;
        },
      })
    ).resolves.toBeUndefined();
    expect(menuOpens).toBe(2);

    // Already first: no-op, menu never opened
    menuOpens = 0;
    await expect(
      moveToTop('v2', {
        doc: document,
        menuOpenTimeoutMs: 100,
        rerenderTimeoutMs: 20,
        verifyTimeoutMs: 40,
        pollIntervalMs: 5,
      })
    ).resolves.toBeUndefined();
    expect(menuOpens).toBe(0);
  });

  it('2.4 apply loop counts only verified moves and reports skipped and failed videos separately', async () => {
    const res = await runApplyLoop({
      isWatchLater: () => true,
      queueVideoIds: ['a', 'b', 'c', 'd', 'e'],
      pacing: 'Fast',
      sleepFn: async () => {},
      moveToTopFn: async (id) => {
        if (id === 'e') throw new VideoNotFoundError(id);
        if (id === 'c') throw new MoveNotAppliedError(id);
      },
    });

    expect(res.cancelled).toBe(false);
    expect(res.error).toBeUndefined();
    expect(res.totalMoves).toBe(5);
    expect(res.completedMoves).toBe(3);
    expect(res.skippedVideoIds).toEqual(['e']);
    expect(res.failedVideoIds).toEqual(['c']);
  });

  it('3.1 loads the queued video by scrolling when it is not in the DOM; skips it after the bounded attempts if it never appears', async () => {
    // Appears after the second scroll
    const { contents, popup, items } = setupList(['v1']);
    let scrolls = 0;
    let v2: HTMLElement | null = null;
    const fakeWin = {
      scrollTo: () => {
        scrolls++;
        if (scrolls === 2 && !v2) {
          v2 = appendPlaylistItem(contents, 'v2', 'v2', 'C', '5:00');
          v2.querySelector('button')!.addEventListener('click', () => {
            popup.innerHTML = '<ytd-menu-service-item-renderer>Move to top</ytd-menu-service-item-renderer>';
          });
        }
      },
    } as unknown as Window;

    await moveToTop('v2', {
      doc: document,
      win: fakeWin,
      scrollLoadAttempts: 5,
      scrollWaitMs: 0,
      menuOpenTimeoutMs: 100,
      rerenderTimeoutMs: 20,
      pollIntervalMs: 5,
      annotateMenuFn: async () => {},
      clickMoveToTopFn: async () => {
        contents.insertBefore(v2!, items[0]);
        return true;
      },
    });
    expect(scrolls).toBe(2);
    expect(parseRenderedPlaylistItems(document).map((v) => v.id)).toEqual(['v2', 'v1']);

    // Never appears: bounded number of scroll attempts (+1 look from the top), then skipped
    setupList(['v1']);
    let neverScrolls = 0;
    const neverWin = {
      scrollTo: () => {
        neverScrolls++;
      },
    } as unknown as Window;
    await expect(
      moveToTop('ghost', {
        doc: document,
        win: neverWin,
        scrollLoadAttempts: 3,
        scrollWaitMs: 0,
      })
    ).rejects.toBeInstanceOf(VideoNotFoundError);
    expect(neverScrolls).toBe(4);
  });

  it('3.1 apply loop runs the prepare step once before the first move', async () => {
    const order: string[] = [];
    await runApplyLoop({
      isWatchLater: () => true,
      queueVideoIds: ['a', 'b'],
      pacing: 'Fast',
      sleepFn: async () => {},
      prepareFn: async () => {
        order.push('prepare');
      },
      moveToTopFn: async (id) => {
        order.push(id);
      },
    });
    expect(order).toEqual(['prepare', 'b', 'a']);
  });
});

describe('View count and date parsers', () => {
  it('parses view counts with suffixes, thousands separators, and localized abbreviations', () => {
    expect(parseViewCountText('1.2M')).toBe(1_200_000);
    expect(parseViewCountText('500K')).toBe(500_000);
    expect(parseViewCountText('150 mil')).toBe(150_000);
    expect(parseViewCountText('1.5M views')).toBe(1_500_000);
    expect(parseViewCountText('2,3 mi visualizações')).toBe(2_300_000);
    expect(parseViewCountText('1,500,000')).toBe(1_500_000);
    expect(parseViewCountText('1500000')).toBe(1_500_000);
    expect(parseViewCountText('3.5B views')).toBe(3_500_000_000);
    expect(parseViewCountText('42 views')).toBe(42);
    expect(parseViewCountText('')).toBeUndefined();
    expect(parseViewCountText('No views')).toBeUndefined();
  });

  it('parses relative dates and handles English and Portuguese formats', () => {
    const fixedNow = 1_700_000_000_000;
    expect(parseDateTextOrRelativeAge('3 days ago', fixedNow)).toBe(
      fixedNow - 3 * 86_400_000
    );
    expect(parseDateTextOrRelativeAge('há 2 semanas', fixedNow)).toBe(
      fixedNow - 2 * 7 * 86_400_000
    );
    expect(parseDateTextOrRelativeAge('1 hour ago', fixedNow)).toBe(
      fixedNow - 3_600_000
    );
    expect(parseDateTextOrRelativeAge('há 5 meses', fixedNow)).toBe(
      fixedNow - 5 * 30 * 86_400_000
    );
    expect(parseDateTextOrRelativeAge('yesterday', fixedNow)).toBe(
      fixedNow - 86_400_000
    );
    expect(parseDateTextOrRelativeAge('just now', fixedNow)).toBe(fixedNow);
    expect(parseDateTextOrRelativeAge('2024-05-10T00:00:00Z', fixedNow)).toBe(
      Date.parse('2024-05-10T00:00:00Z')
    );
    expect(parseDateTextOrRelativeAge('', fixedNow)).toBeUndefined();
    expect(parseDateTextOrRelativeAge('not a date', fixedNow)).toBeUndefined();
  });

  it('extracts publishedAt, addedAt, and viewCount from DOM metadata', () => {
    const container = document.createElement('div');
    const item = document.createElement('ytd-playlist-video-renderer');
    item.innerHTML = `
      <div id="content">
        <a id="video-title" href="/watch?v=mockVideo1" title="Test Video">Test Video</a>
        <ytd-channel-name><a>Test Channel</a></ytd-channel-name>
        <ytd-thumbnail-overlay-time-status-renderer>
          <span id="text">10:00</span>
        </ytd-thumbnail-overlay-time-status-renderer>
        <div id="video-info">
          <span>1.5M views</span>
          <span>•</span>
          <span>2 weeks ago</span>
          <span>•</span>
          <span>Adicionado há 3 dias</span>
        </div>
      </div>
    `;
    container.appendChild(item);

    const [video] = parseRenderedPlaylistItems(container);
    expect(video.id).toBe('mockVideo1');
    expect(video.viewCount).toBe(1_500_000);
    expect(typeof video.publishedAt).toBe('number');
    expect(typeof video.addedAt).toBe('number');
  });

  it('extracts publishedAt, addedAt, and viewCount from element.data via main world helper', () => {
    const container = document.createElement('div');
    const item = document.createElement('ytd-playlist-video-renderer') as RendererElement;
    item.innerHTML = `
      <div id="content">
        <a id="video-title" href="/watch?v=mockDataVideo" title="Data Video">Data Video</a>
        <ytd-channel-name><a>Data Channel</a></ytd-channel-name>
        <ytd-thumbnail-overlay-time-status-renderer>
          <span id="text">05:00</span>
        </ytd-thumbnail-overlay-time-status-renderer>
      </div>
    `;
    item.data = {
      publishedTimeText: { simpleText: '1 month ago' },
      viewCountText: { simpleText: '500K views' },
      addedTimeText: { simpleText: 'Added 5 days ago' },
    };
    container.appendChild(item);

    annotateWatchLaterMetadata(container);
    expect(item.getAttribute('data-deltatube-published')).toBe('1 month ago');
    expect(item.getAttribute('data-deltatube-views')).toBe('500K views');
    expect(item.getAttribute('data-deltatube-added')).toBe('Added 5 days ago');

    const [video] = parseRenderedPlaylistItems(container);
    expect(video.id).toBe('mockDataVideo');
    expect(video.viewCount).toBe(500_000);
    expect(typeof video.publishedAt).toBe('number');
    expect(typeof video.addedAt).toBe('number');
  });

  it('gracefully keeps metadata fields undefined when absent', () => {
    const container = document.createElement('div');
    const item = document.createElement('ytd-playlist-video-renderer');
    item.innerHTML = `
      <div id="content">
        <a id="video-title" href="/watch?v=bareVideo" title="Bare Video">Bare Video</a>
      </div>
    `;
    container.appendChild(item);

    const [video] = parseRenderedPlaylistItems(container);
    expect(video.id).toBe('bareVideo');
    expect(video.publishedAt).toBeUndefined();
    expect(video.addedAt).toBeUndefined();
    expect(video.viewCount).toBeUndefined();
    expect(video.position).toBe(1);
  });
});


