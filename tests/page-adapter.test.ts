// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import {
  computeJitteredDelayMs,
  isWatchLaterUrl,
  moveToTop,
  MoveToTopActionNotFoundError,
  NotOnWatchLaterError,
  parseDurationText,
  parseRenderedPlaylistItems,
  readFullWatchLaterList,
  runApplyLoop,
  VideoNotFoundError,
} from '../src/content/page-adapter';
import {
  annotateMoveToTopMenuItems,
  annotateWatchLaterDescriptions,
  RendererElement,
} from '../src/content/main-world-helper';

const fixtureHtml = readFileSync(
  resolve(__dirname, './fixtures/watch-later.html'),
  'utf-8'
);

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

    // When item2's menu button is clicked, render a menu with non-English/unknown label but renderer data `ACTION_MOVE_VIDEO_BEFORE`
    item2.querySelector('button')!.addEventListener('click', () => {
      popup.innerHTML = '';
      const menuEntry = document.createElement(
        'ytd-menu-service-item-renderer'
      ) as RendererElement;
      menuEntry.textContent = '先頭に移動'; // Japanese label not in fallback table
      menuEntry.data = {
        serviceEndpoint: {
          playlistEditEndpoint: {
            actions: [{ action: 'ACTION_MOVE_VIDEO_BEFORE' }],
          },
        },
      };
      menuEntry.addEventListener('click', () => {
        contents.insertBefore(item2, item1);
      });
      popup.appendChild(menuEntry);
    });

    await moveToTop('v2', {
      doc: document,
      menuOpenTimeoutMs: 200,
      rerenderTimeoutMs: 200,
      pollIntervalMs: 5,
      annotateMenuFn: async () => {
        annotateMoveToTopMenuItems(document);
      },
    });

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

