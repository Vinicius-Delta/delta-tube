import { ApplyPacing, Video } from '../core';

export class NotOnWatchLaterError extends Error {
  constructor() {
    super('Please open the YouTube Watch Later page (https://www.youtube.com/playlist?list=WL).');
    this.name = 'NotOnWatchLaterError';
  }
}

export class VideoNotFoundError extends Error {
  constructor(public videoId: string) {
    super(`Video ${videoId} was not found in Watch Later.`);
    this.name = 'VideoNotFoundError';
  }
}

export class MoveToTopActionNotFoundError extends Error {
  constructor(public videoId: string) {
    super(`Could not locate the "Move to top" menu action for video ${videoId}.`);
    this.name = 'MoveToTopActionNotFoundError';
  }
}

/**
 * Checks whether a URL is the YouTube Watch Later playlist page (`list=WL`).
 */
export function isWatchLaterUrl(urlStr: string): boolean {
  try {
    const url = new URL(urlStr);
    if (
      !url.hostname.endsWith('youtube.com') ||
      url.pathname !== '/playlist'
    ) {
      return false;
    }
    return url.searchParams.get('list') === 'WL';
  } catch {
    return false;
  }
}

/**
 * Parses a YouTube duration text overlay (e.g. "12:34", "1:02:05", "0:45") into seconds.
 */
export function parseDurationText(rawText: string): number {
  const cleaned = rawText.trim().replace(/[^\d:]/g, '');
  if (!cleaned) return 0;
  const parts = cleaned.split(':').map((p) => parseInt(p, 10));
  if (parts.some((n) => Number.isNaN(n))) return 0;

  if (parts.length === 3) {
    return parts[0] * 3600 + parts[1] * 60 + parts[2];
  }
  if (parts.length === 2) {
    return parts[0] * 60 + parts[1];
  }
  if (parts.length === 1) {
    return parts[0];
  }
  return 0;
}

/**
 * Extracts the 11-character YouTube video id from a watch link href (`?v=...`).
 */
export function extractVideoIdFromHref(href: string | null): string | null {
  if (!href) return null;
  try {
    const u = new URL(href, 'https://www.youtube.com');
    const v = u.searchParams.get('v');
    if (v && v.trim()) return v.trim();
  } catch {
    // Fallback regex
  }
  const match = href.match(/[?&]v=([^&#]+)/);
  return match ? match[1].trim() : null;
}

/**
 * Parses currently rendered `ytd-playlist-video-renderer` elements from the DOM.
 */
export function parseRenderedPlaylistItems(
  root: Document | Element = document
): Video[] {
  const renderers = Array.from(
    root.querySelectorAll('ytd-playlist-video-renderer')
  );
  const videos: Video[] = [];

  for (let i = 0; i < renderers.length; i++) {
    const el = renderers[i];
    const titleAnchor =
      el.querySelector<HTMLAnchorElement>('a#video-title') ??
      el.querySelector<HTMLAnchorElement>('a#thumbnail[href*="watch?v="]') ??
      el.querySelector<HTMLAnchorElement>('a[href*="watch?v="]');

    const videoId =
      el.getAttribute('data-video-id') ??
      extractVideoIdFromHref(titleAnchor?.getAttribute('href') ?? null);

    if (!videoId) continue;

    const title =
      titleAnchor?.getAttribute('title')?.trim() ||
      titleAnchor?.textContent?.trim() ||
      'Untitled';

    const channelEl =
      el.querySelector('ytd-channel-name a') ??
      el.querySelector('ytd-channel-name #text') ??
      el.querySelector('#channel-name') ??
      el.querySelector('.ytd-channel-name');
    const channel = channelEl?.textContent?.trim() || 'Unknown Channel';

    const durationEl =
      el.querySelector('ytd-thumbnail-overlay-time-status-renderer #text') ??
      el.querySelector('span.ytd-thumbnail-overlay-time-status-renderer') ??
      el.querySelector('badge-shape .yt-badge-shape__text') ??
      el.querySelector('[id="text"].ytd-thumbnail-overlay-time-status-renderer');
    const durationSeconds = parseDurationText(durationEl?.textContent ?? '');

    const descriptionExcerpt =
      el.getAttribute('data-deltatube-description')?.trim() ?? '';

    videos.push({
      id: videoId,
      title,
      channel,
      durationSeconds,
      descriptionExcerpt,
      position: videos.length + 1,
    });
  }

  return videos;
}

export interface ScrollLoadOptions {
  doc?: Document;
  win?: Window;
  scrollStepWaitMs?: number;
  maxStableRounds?: number;
  maxTotalRounds?: number;
  onScrollStep?: () => Promise<void> | void;
  requestMainWorldDescriptions?: () => Promise<void>;
}

/**
 * Scrolls the Watch Later page until all continuation items are loaded (item count stops growing
 * and no active continuation spinner remains), then parses and returns the full Video list.
 */
export async function readFullWatchLaterList(
  options: ScrollLoadOptions = {}
): Promise<Video[]> {
  const doc = options.doc ?? document;
  const win = options.win ?? window;
  const waitMs = options.scrollStepWaitMs ?? 350;
  const maxStable = options.maxStableRounds ?? 3;
  const maxRounds = options.maxTotalRounds ?? 100;

  if (!isWatchLaterUrl(win.location.href)) {
    throw new NotOnWatchLaterError();
  }

  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

  let previousCount = doc.querySelectorAll('ytd-playlist-video-renderer').length;
  let stableRounds = 0;

  for (let round = 0; round < maxRounds; round++) {
    const hasContinuation = Boolean(
      doc.querySelector(
        'ytd-continuation-item-renderer, tp-yt-paper-spinner[active]'
      )
    );

    // Scroll to bottom
    const scrollHeight = Math.max(
      doc.documentElement?.scrollHeight ?? 0,
      doc.body?.scrollHeight ?? 0
    );
    win.scrollTo?.(0, scrollHeight);

    if (options.onScrollStep) {
      await options.onScrollStep();
    }
    if (waitMs > 0) {
      await sleep(waitMs);
    }

    const currentCount = doc.querySelectorAll(
      'ytd-playlist-video-renderer'
    ).length;

    if (currentCount > previousCount) {
      previousCount = currentCount;
      stableRounds = 0;
    } else {
      stableRounds++;
      if (!hasContinuation || stableRounds >= maxStable) {
        break;
      }
    }
  }

  // Request best-effort description annotations from MAIN world helper
  if (options.requestMainWorldDescriptions) {
    await options.requestMainWorldDescriptions();
  } else {
    await triggerMainWorldCommand(win, 'ANNOTATE_DESCRIPTIONS', 150);
  }

  return parseRenderedPlaylistItems(doc);
}

/**
 * Sends a postMessage command to the MAIN-world helper and waits briefly for its reply (or timeout).
 */
export function triggerMainWorldCommand(
  win: Window,
  type: 'ANNOTATE_DESCRIPTIONS' | 'ANNOTATE_MENU',
  timeoutMs = 150
): Promise<void> {
  return new Promise((resolve) => {
    const requestId = `${Date.now()}-${Math.random()}`;
    const expectedReply =
      type === 'ANNOTATE_DESCRIPTIONS'
        ? 'ANNOTATE_DESCRIPTIONS_DONE'
        : 'ANNOTATE_MENU_DONE';

    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      win.removeEventListener('message', onMsg);
      resolve();
    };

    const timer = setTimeout(finish, timeoutMs);

    const onMsg = (event: MessageEvent) => {
      if (
        event.data &&
        typeof event.data === 'object' &&
        event.data.source === 'deltatube-main' &&
        event.data.type === expectedReply &&
        event.data.requestId === requestId
      ) {
        clearTimeout(timer);
        finish();
      }
    };

    win.addEventListener('message', onMsg);
    win.postMessage(
      {
        source: 'deltatube-isolated',
        type,
        requestId,
      },
      '*'
    );
  });
}

/**
 * Localized fallback labels for "Move to top" (at least English and Portuguese, plus common locales).
 */
const MOVE_TO_TOP_LABELS = [
  'move to top',
  'mover para o início',
  'mover para o inicio',
  'mover para o topo',
  'mover al principio',
  'déplacer vers le haut',
  'nach oben verschieben',
];

/**
 * Finds the `ytd-playlist-video-renderer` element for a given `videoId` at the time of the move.
 */
export function findPlaylistItemElement(
  videoId: string,
  root: Document | Element = document
): HTMLElement | null {
  const renderers = Array.from(
    root.querySelectorAll<HTMLElement>('ytd-playlist-video-renderer')
  );
  for (const el of renderers) {
    if (el.getAttribute('data-video-id') === videoId) {
      return el;
    }
    const anchor =
      el.querySelector<HTMLAnchorElement>('a#video-title') ??
      el.querySelector<HTMLAnchorElement>('a#thumbnail[href*="watch?v="]') ??
      el.querySelector<HTMLAnchorElement>('a[href*="watch?v="]');
    const extracted = extractVideoIdFromHref(
      anchor?.getAttribute('href') ?? null
    );
    if (extracted === videoId) {
      return el;
    }
  }
  return null;
}

/**
 * Finds the "Move to top" menu item inside an open YouTube menu popup:
 * 1. First checks `data-deltatube-action="move-to-top"` annotated by the MAIN-world helper from item renderer data
 * 2. Next checks icon/path hints (`VERTICAL_ALIGN_TOP`)
 * 3. Falls back to localized label table (English, Portuguese, etc.)
 */
export function findMoveToTopMenuItem(
  root: Document | Element = document
): HTMLElement | null {
  // 1. Primary: MAIN-world renderer data annotation
  const byDataAttr = root.querySelector<HTMLElement>(
    'ytd-menu-popup-renderer [data-deltatube-action="move-to-top"], [data-deltatube-action="move-to-top"]'
  );
  if (byDataAttr) {
    return byDataAttr;
  }

  // 2. Fallback: localized labels inside open menu popup
  const menuItems = Array.from(
    root.querySelectorAll<HTMLElement>(
      'ytd-menu-popup-renderer ytd-menu-service-item-renderer, ytd-menu-popup-renderer tp-yt-paper-item, ytd-menu-service-item-renderer'
    )
  );

  for (const item of menuItems) {
    const text = item.textContent?.trim().toLowerCase() ?? '';
    if (!text) continue;
    if (MOVE_TO_TOP_LABELS.some((label) => text === label || text.includes(label))) {
      return item;
    }
  }

  return null;
}

export interface MoveToTopOptions {
  doc?: Document;
  win?: Window;
  menuOpenTimeoutMs?: number;
  rerenderTimeoutMs?: number;
  pollIntervalMs?: number;
  annotateMenuFn?: () => Promise<void>;
}

/**
 * Moves a single video to the top of the Watch Later playlist by driving its 3-dot action menu.
 * Throws `VideoNotFoundError` if the video is not in the DOM, or `MoveToTopActionNotFoundError`
 * if the "Move to top" menu item cannot be found.
 */
export async function moveToTop(
  videoId: string,
  options: MoveToTopOptions = {}
): Promise<void> {
  const doc = options.doc ?? document;
  const win = options.win ?? window;
  const menuTimeout = options.menuOpenTimeoutMs ?? 1500;
  const rerenderTimeout = options.rerenderTimeoutMs ?? 2000;
  const pollMs = options.pollIntervalMs ?? 30;

  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

  const itemEl = findPlaylistItemElement(videoId, doc);
  if (!itemEl) {
    throw new VideoNotFoundError(videoId);
  }

  // If the item is already the very first item in the list, clicking Move to top may still exist or be a no-op,
  // but we still invoke the menu action as specified.
  const menuBtn =
    itemEl.querySelector<HTMLElement>(
      'ytd-menu-renderer button, button#button, yt-icon-button#button, [aria-label]'
    ) ?? itemEl.querySelector<HTMLElement>('button');

  if (!menuBtn) {
    throw new MoveToTopActionNotFoundError(videoId);
  }

  // Clear any stale annotation attributes on existing popup items
  doc
    .querySelectorAll('[data-deltatube-action="move-to-top"]')
    .forEach((el) => el.removeAttribute('data-deltatube-action'));

  menuBtn.click();

  // Wait for popup menu items to appear and locate Move to top
  const start = Date.now();
  let moveItem: HTMLElement | null = null;

  while (Date.now() - start <= menuTimeout) {
    if (options.annotateMenuFn) {
      await options.annotateMenuFn();
    } else {
      await triggerMainWorldCommand(win, 'ANNOTATE_MENU', 40);
    }

    moveItem = findMoveToTopMenuItem(doc);
    if (moveItem) break;
    await sleep(pollMs);
  }

  if (!moveItem) {
    throw new MoveToTopActionNotFoundError(videoId);
  }

  // Observe list container for re-render or position change
  const listContainer =
    doc.querySelector('ytd-playlist-video-list-renderer #contents') ??
    doc.querySelector('ytd-playlist-video-list-renderer') ??
    doc.body;

  const waitForRerender = new Promise<void>((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      observer.disconnect();
      resolve();
    };
    const timer = setTimeout(finish, rerenderTimeout);
    const observer = new MutationObserver(() => {
      clearTimeout(timer);
      finish();
    });
    observer.observe(listContainer, { childList: true, subtree: true });
  });

  moveItem.click();
  await waitForRerender;
}

/**
 * Base pacing delay in ms for each preset:
 * Fast ~400ms, Moderate ~1000ms, Slow ~2500ms
 */
export function getBasePacingDelayMs(pacing: ApplyPacing): number {
  switch (pacing) {
    case 'Fast':
      return 400;
    case 'Slow':
      return 2500;
    case 'Moderate':
    default:
      return 1000;
  }
}

/**
 * Computes a jittered delay within +/-25% of the base pacing delay.
 * `randomFn` returns [0, 1) (defaults to Math.random).
 */
export function computeJitteredDelayMs(
  pacing: ApplyPacing,
  randomFn: () => number = Math.random
): number {
  const base = getBasePacingDelayMs(pacing);
  // Factor in [0.75, 1.25]
  const factor = 0.75 + randomFn() * 0.5;
  return Math.round(base * factor);
}

export interface ApplyProgressEvent {
  completedMoves: number;
  totalMoves: number;
  currentVideoId?: string;
  skippedVideoIds: string[];
}

export interface ApplyResult {
  completedMoves: number;
  totalMoves: number;
  skippedVideoIds: string[];
  cancelled: boolean;
  error?: string;
}

export interface ApplyLoopOptions {
  /** Queue video IDs in desired top-to-bottom order (1..K) */
  queueVideoIds: string[];
  pacing: ApplyPacing;
  moveToTopFn?: (videoId: string) => Promise<void>;
  sleepFn?: (ms: number) => Promise<void>;
  randomFn?: () => number;
  isCancelled?: () => boolean;
  onProgress?: (event: ApplyProgressEvent) => void;
}

/**
 * Applies the planned top-K queue by moving items to the top in REVERSE order
 * (from index K-1 down to 0) so that after completion the first K items match
 * `queueVideoIds` in exact order.
 *
 * - Pauses between consecutive moves with configured pacing +/-25% jitter
 * - Skips and reports missing videos (`VideoNotFoundError`) and continues
 * - Stops immediately and reports error if "Move to top" action is missing (`MoveToTopActionNotFoundError`)
 * - Checks `isCancelled()` after each move and stops cleanly if cancelled
 */
export async function runApplyLoop(
  options: ApplyLoopOptions
): Promise<ApplyResult> {
  const {
    queueVideoIds,
    pacing,
    moveToTopFn = (id) => moveToTop(id),
    sleepFn = (ms) => new Promise((r) => setTimeout(r, ms)),
    randomFn = Math.random,
    isCancelled = () => false,
    onProgress,
  } = options;

  const reversedIds = [...queueVideoIds].reverse();
  const totalMoves = reversedIds.length;
  let completedMoves = 0;
  const skippedVideoIds: string[] = [];

  for (let i = 0; i < reversedIds.length; i++) {
    if (isCancelled()) {
      return {
        completedMoves,
        totalMoves,
        skippedVideoIds,
        cancelled: true,
      };
    }

    const videoId = reversedIds[i];

    try {
      await moveToTopFn(videoId);
      completedMoves++;
    } catch (err) {
      if (err instanceof VideoNotFoundError) {
        skippedVideoIds.push(videoId);
      } else if (err instanceof MoveToTopActionNotFoundError) {
        return {
          completedMoves,
          totalMoves,
          skippedVideoIds,
          cancelled: false,
          error: err.message,
        };
      } else {
        return {
          completedMoves,
          totalMoves,
          skippedVideoIds,
          cancelled: false,
          error: err instanceof Error ? err.message : String(err),
        };
      }
    }

    onProgress?.({
      completedMoves,
      totalMoves,
      currentVideoId: videoId,
      skippedVideoIds: [...skippedVideoIds],
    });

    if (isCancelled()) {
      return {
        completedMoves,
        totalMoves,
        skippedVideoIds,
        cancelled: true,
      };
    }

    // Pause between consecutive moves (not needed after the very last move)
    if (i < reversedIds.length - 1) {
      const delayMs = computeJitteredDelayMs(pacing, randomFn);
      await sleepFn(delayMs);
    }
  }

  return {
    completedMoves,
    totalMoves,
    skippedVideoIds,
    cancelled: false,
  };
}

