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
 * Thrown when the "Move to top" action was invoked but the video did not end up at the
 * top of the playlist (even after one retry).
 */
export class MoveNotAppliedError extends Error {
  constructor(public videoId: string) {
    super(`The "Move to top" action had no effect for video ${videoId}.`);
    this.name = 'MoveNotAppliedError';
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
 * Parses a YouTube view count string (e.g. "1.2M", "500K", "150 mil", "1,500,000 views") into a number.
 */
export function parseViewCountText(rawText: string | null | undefined): number | undefined {
  if (!rawText || typeof rawText !== 'string') return undefined;
  const text = rawText.trim().toLowerCase();
  if (!text) return undefined;

  // Check for multiplier suffixes
  // Billions: b, bi, bilhões, billones, billion, billions
  // Millions: m, mi, milhões, millones, million, millions
  // Thousands: k, mil, thousand, thousands
  const suffixMatch = text.match(
    /([\d]+(?:[.,]\d+)?)\s*(billions?|bilhões|billones|bi|b|millions?|milhões|millones|mi|m|thousands?|mil|k)\b/i
  );
  if (suffixMatch) {
    const numStr = suffixMatch[1].replace(',', '.');
    const num = parseFloat(numStr);
    if (Number.isNaN(num)) return undefined;
    const unit = suffixMatch[2].toLowerCase();
    if (['b', 'bi', 'bilhões', 'billones', 'billion', 'billions'].includes(unit)) {
      return Math.round(num * 1_000_000_000);
    }
    if (['m', 'mi', 'milhões', 'millones', 'million', 'millions'].includes(unit)) {
      return Math.round(num * 1_000_000);
    }
    if (['k', 'mil', 'thousand', 'thousands'].includes(unit)) {
      return Math.round(num * 1_000);
    }
  }

  // Pure digits or thousands-separated
  const digitsOnlyMatch = text.match(/([\d]+(?:[\s.,]\d+)*)/);
  if (digitsOnlyMatch) {
    let cleaned = digitsOnlyMatch[1].replace(/\s+/g, '');
    if (cleaned.includes(',') && cleaned.includes('.')) {
      cleaned = cleaned.replace(/[,.]/g, '');
    } else if (cleaned.includes(',')) {
      cleaned = cleaned.replace(/,/g, '');
    } else if (cleaned.includes('.')) {
      cleaned = cleaned.replace(/\./g, '');
    }
    const val = parseInt(cleaned, 10);
    return Number.isNaN(val) ? undefined : val;
  }

  return undefined;
}

/**
 * Parses a YouTube date string or relative age (e.g. "3 days ago", "há 2 semanas", "2024-05-10") into a timestamp ms.
 */
export function parseDateTextOrRelativeAge(
  rawText: string | null | undefined,
  referenceDate: number = Date.now()
): number | undefined {
  if (!rawText || typeof rawText !== 'string') return undefined;
  const text = rawText.trim().toLowerCase();
  if (!text) return undefined;

  // Epoch timestamp string
  if (/^\d{10,13}$/.test(text)) {
    const ts = parseInt(text, 10);
    return ts < 1e11 ? ts * 1000 : ts;
  }

  // "just now", "agora", "moments ago"
  if (/^(just now|agora|moments ago|momentos atrás)$/i.test(text)) {
    return referenceDate;
  }
  // "yesterday", "ontem", "ayer"
  if (/\b(yesterday|ontem|ayer)\b/i.test(text)) {
    return referenceDate - 86400000;
  }

  // Relative number + unit
  const relMatch = text.match(
    /(\d+)\s*(seconds?|segundos?|minutes?|minutos?|hours?|horas?|days?|dias?|weeks?|semanas?|months?|mês|mes|meses|years?|anos?)\b/i
  );
  if (relMatch) {
    const amount = parseInt(relMatch[1], 10);
    const unit = relMatch[2].toLowerCase();
    if (!Number.isNaN(amount)) {
      let ms = 0;
      if (/second|segundo/.test(unit)) {
        ms = amount * 1000;
      } else if (/minute|minuto/.test(unit)) {
        ms = amount * 60 * 1000;
      } else if (/hour|hora/.test(unit)) {
        ms = amount * 3600 * 1000;
      } else if (/day|dia/.test(unit)) {
        ms = amount * 86400000;
      } else if (/week|semana/.test(unit)) {
        ms = amount * 7 * 86400000;
      } else if (/month|mês|mes/.test(unit)) {
        ms = amount * 30 * 86400000;
      } else if (/year|ano/.test(unit)) {
        ms = amount * 365 * 86400000;
      }
      return referenceDate - ms;
    }
  }

  // Fallback: Date.parse
  const parsed = Date.parse(rawText);
  if (!Number.isNaN(parsed) && parsed > 0) {
    return parsed;
  }

  return undefined;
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

    let publishedText = el.getAttribute('data-deltatube-published')?.trim();
    let addedText = el.getAttribute('data-deltatube-added')?.trim();
    let viewCountText = el.getAttribute('data-deltatube-views')?.trim();

    if (!publishedText || !viewCountText || !addedText) {
      const infoSpans = Array.from(
        el.querySelectorAll(
          '#video-info span, .ytd-video-meta-block span, #metadata-line span'
        )
      );
      const textPieces: string[] = [];
      if (infoSpans.length > 0) {
        for (const span of infoSpans) {
          const t = span.textContent?.trim();
          if (t && t !== '•' && t !== '·') {
            textPieces.push(t);
          }
        }
      } else {
        const rawInfo = el
          .querySelector('#video-info, .ytd-video-meta-block, #metadata-line')
          ?.textContent?.trim();
        if (rawInfo) {
          textPieces.push(
            ...rawInfo
              .split(/[•·]/)
              .map((s) => s.trim())
              .filter(Boolean)
          );
        }
      }

      for (const piece of textPieces) {
        const lower = piece.toLowerCase();
        if (!addedText && (lower.includes('added') || lower.includes('adicionad'))) {
          addedText = piece;
        } else if (
          !viewCountText &&
          (lower.includes('view') ||
            lower.includes('visualiza') ||
            /[\d]+(?:[.,]\d+)?\s*(k|m|b|mil|mi|bi)\b/i.test(piece))
        ) {
          viewCountText = piece;
        } else if (
          !publishedText &&
          (lower.includes('ago') ||
            lower.includes('há') ||
            lower.includes('hace') ||
            lower.includes('yesterday') ||
            lower.includes('ontem') ||
            /(?:days?|dias?|weeks?|semanas?|months?|meses?|years?|anos?)/i.test(piece))
        ) {
          publishedText = piece;
        }
      }
    }

    const publishedAt = parseDateTextOrRelativeAge(publishedText);
    const addedAt = parseDateTextOrRelativeAge(addedText);
    const viewCount = parseViewCountText(viewCountText);

    const video: Video = {
      id: videoId,
      title,
      channel,
      durationSeconds,
      descriptionExcerpt,
      position: videos.length + 1,
    };
    if (publishedAt !== undefined) video.publishedAt = publishedAt;
    if (addedAt !== undefined) video.addedAt = addedAt;
    if (viewCount !== undefined) video.viewCount = viewCount;

    videos.push(video);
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
 * Localized labels for "Move to bottom". Menu entries matching these must never be treated
 * as "Move to top" by the label fallback.
 */
const MOVE_TO_BOTTOM_LABELS = [
  'move to bottom',
  'mover para o fim',
  'mover para o final',
  'mover al final',
  'déplacer vers le bas',
  'nach unten verschieben',
];

/**
 * Extracts the video id of a `ytd-playlist-video-renderer` element.
 */
function getRendererVideoId(el: HTMLElement): string | null {
  const attr = el.getAttribute('data-video-id');
  if (attr) return attr;
  const anchor =
    el.querySelector<HTMLAnchorElement>('a#video-title') ??
    el.querySelector<HTMLAnchorElement>('a#thumbnail[href*="watch?v="]') ??
    el.querySelector<HTMLAnchorElement>('a[href*="watch?v="]');
  return extractVideoIdFromHref(anchor?.getAttribute('href') ?? null);
}

/**
 * Returns the video id of the first `ytd-playlist-video-renderer` currently in the DOM.
 */
export function getFirstPlaylistVideoId(
  root: Document | Element = document
): string | null {
  const first = root.querySelector<HTMLElement>('ytd-playlist-video-renderer');
  return first ? getRendererVideoId(first) : null;
}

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
    if (getRendererVideoId(el) === videoId) {
      return el;
    }
  }
  return null;
}

/**
 * Finds the "Move to top" menu item inside an open YouTube menu popup:
 * 1. First checks `data-deltatube-action="move-to-top"` annotated by the MAIN-world helper from
 *    item renderer data (icon `VERTICAL_ALIGN_TOP`)
 * 2. Falls back to localized label table (English, Portuguese, etc.), ignoring any entry whose
 *    text is a "Move to bottom" label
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
      'ytd-menu-popup-renderer ytd-menu-service-item-renderer, ytd-menu-popup-renderer tp-yt-paper-item, ytd-menu-popup-renderer [role="menuitem"], ytd-menu-popup-renderer yt-list-item-view-model, ytd-menu-service-item-renderer, tp-yt-paper-item, [role="menuitem"], yt-list-item-view-model'
    )
  );

  for (const item of menuItems) {
    const text = item.textContent?.trim().toLowerCase() ?? '';
    if (!text) continue;
    if (MOVE_TO_BOTTOM_LABELS.some((label) => text.includes(label))) continue;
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
  /**
   * Performs the "Move to top" click from the MAIN world and resolves to whether an entry
   * was clicked. Defaults to the MAIN-world bridge command `CLICK_MOVE_TO_TOP`.
   */
  clickMoveToTopFn?: () => Promise<boolean>;
  /** How long to wait after the click for the video to become the first item. */
  verifyTimeoutMs?: number;
  /** Number of extra scroll-to-load attempts when the video is not in the DOM. */
  scrollLoadAttempts?: number;
  scrollWaitMs?: number;
}

/**
 * Asks the MAIN-world helper to click the "Move to top" menu entry (identified by icon) and
 * resolves to whether it clicked one. Resolves `false` if the helper does not reply in time.
 */
export function requestMainWorldMoveToTopClick(
  win: Window,
  timeoutMs = 300
): Promise<boolean> {
  return new Promise((resolve) => {
    const requestId = `${Date.now()}-${Math.random()}`;
    let settled = false;

    const finish = (value: boolean) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      win.removeEventListener('message', onMsg);
      resolve(value);
    };

    const timer = setTimeout(() => finish(false), timeoutMs);

    const onMsg = (event: MessageEvent) => {
      if (
        event.data &&
        typeof event.data === 'object' &&
        event.data.source === 'deltatube-main' &&
        event.data.type === 'CLICK_MOVE_TO_TOP_DONE' &&
        event.data.requestId === requestId
      ) {
        finish(Boolean(event.data.clicked));
      }
    };

    win.addEventListener('message', onMsg);
    win.postMessage(
      {
        source: 'deltatube-isolated',
        type: 'CLICK_MOVE_TO_TOP',
        requestId,
      },
      '*'
    );
  });
}

/**
 * Locates the row for `videoId`, scrolling the page to load more rows when it is not
 * currently in the DOM (bounded number of attempts). Returns null if it never appears.
 */
async function ensureVideoRowLoaded(
  videoId: string,
  doc: Document,
  win: Window,
  attempts: number,
  waitMs: number
): Promise<HTMLElement | null> {
  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const scrollHeight = () =>
    Math.max(
      doc.documentElement?.scrollHeight ?? 0,
      doc.body?.scrollHeight ?? 0
    );

  let el = findPlaylistItemElement(videoId, doc);
  for (let i = 0; i < attempts && !el; i++) {
    win.scrollTo?.(0, scrollHeight());
    if (waitMs > 0) await sleep(waitMs);
    el = findPlaylistItemElement(videoId, doc);
  }
  if (!el) {
    // Rows above the viewport may have been recycled: look from the top too.
    win.scrollTo?.(0, 0);
    if (waitMs > 0) await sleep(waitMs);
    el = findPlaylistItemElement(videoId, doc);
  }
  return el;
}

/**
 * Moves a single video to the top of the Watch Later playlist by driving its 3-dot action menu,
 * then verifies that it is now the first item (retrying the whole menu flow once).
 * Throws `VideoNotFoundError` if the video is not in the DOM (even after scroll-loading),
 * `MoveToTopActionNotFoundError` if the "Move to top" menu item cannot be found, or
 * `MoveNotAppliedError` if the video is still not first after the action and one retry.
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
  const verifyTimeout = options.verifyTimeoutMs ?? 1500;
  const scrollAttempts = options.scrollLoadAttempts ?? 6;
  const scrollWaitMs = options.scrollWaitMs ?? 350;

  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const isFirst = () => getFirstPlaylistVideoId(doc) === videoId;

  const waitUntilFirst = async (): Promise<boolean> => {
    const start = Date.now();
    while (true) {
      if (isFirst()) return true;
      if (Date.now() - start >= verifyTimeout) return false;
      await sleep(pollMs);
    }
  };

  const attemptMove = async (): Promise<void> => {
    const itemEl = findPlaylistItemElement(videoId, doc);
    if (!itemEl) {
      throw new VideoNotFoundError(videoId);
    }

    if (typeof itemEl.scrollIntoView === 'function') {
      try {
        itemEl.scrollIntoView({ block: 'nearest', behavior: 'instant' });
      } catch {
        // jsdom or older browsers may not support scrollIntoView options
      }
    }

    const menuBtn = itemEl.querySelector<HTMLElement>(
      'ytd-menu-renderer yt-icon-button button, ytd-menu-renderer button, ytd-menu-renderer yt-icon-button, ytd-menu-renderer [aria-haspopup="true"]'
    );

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

    // Prefer the MAIN-world click (identifies the entry by icon); fall back to clicking the
    // located entry only if the MAIN-world helper did not click anything.
    const clickFn =
      options.clickMoveToTopFn ?? (() => requestMainWorldMoveToTopClick(win));
    const mainWorldClicked = await clickFn();
    if (!mainWorldClicked) {
      moveItem.click();
    }
    await waitForRerender;
  };

  // Make sure the row is mounted (long lists may not have rendered it yet).
  const initial = await ensureVideoRowLoaded(
    videoId,
    doc,
    win,
    scrollAttempts,
    scrollWaitMs
  );
  if (!initial) {
    throw new VideoNotFoundError(videoId);
  }

  // Already at the top: nothing to do (YouTube omits "Move to top" on the first item).
  if (isFirst()) {
    return;
  }

  await attemptMove();
  if (await waitUntilFirst()) return;

  // Retry the whole menu flow once.
  await attemptMove();
  if (await waitUntilFirst()) return;

  throw new MoveNotAppliedError(videoId);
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
  failedVideoIds?: string[];
}

export interface ApplyResult {
  completedMoves: number;
  totalMoves: number;
  skippedVideoIds: string[];
  /** Videos whose "Move to top" action was invoked but had no effect. */
  failedVideoIds?: string[];
  cancelled: boolean;
  error?: string;
}

export interface ApplyLoopOptions {
  /** Queue video IDs in desired top-to-bottom order (1..K) */
  queueVideoIds: string[];
  pacing: ApplyPacing;
  moveToTopFn?: (videoId: string) => Promise<void>;
  /** Optional step run once before the first move (e.g. loading the full list). */
  prepareFn?: () => Promise<void>;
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
 * - Records and reports moves that had no effect (`MoveNotAppliedError`) and continues;
 *   only verified moves are counted in `completedMoves`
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
    prepareFn,
    sleepFn = (ms) => new Promise((r) => setTimeout(r, ms)),
    randomFn = Math.random,
    isCancelled = () => false,
    onProgress,
  } = options;

  const reversedIds = [...queueVideoIds].reverse();
  const totalMoves = reversedIds.length;
  let completedMoves = 0;
  const skippedVideoIds: string[] = [];
  const failedVideoIds: string[] = [];

  if (prepareFn) {
    try {
      await prepareFn();
    } catch {
      // Best-effort: missing rows are still loaded on demand per move.
    }
  }

  for (let i = 0; i < reversedIds.length; i++) {
    if (isCancelled()) {
      return {
        completedMoves,
        totalMoves,
        skippedVideoIds,
        failedVideoIds,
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
      } else if (err instanceof MoveNotAppliedError) {
        failedVideoIds.push(videoId);
      } else if (err instanceof MoveToTopActionNotFoundError) {
        return {
          completedMoves,
          totalMoves,
          skippedVideoIds,
          failedVideoIds,
          cancelled: false,
          error: err.message,
        };
      } else {
        return {
          completedMoves,
          totalMoves,
          skippedVideoIds,
          failedVideoIds,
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
      failedVideoIds: [...failedVideoIds],
    });

    if (isCancelled()) {
      return {
        completedMoves,
        totalMoves,
        skippedVideoIds,
        failedVideoIds,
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
    failedVideoIds,
    cancelled: false,
  };
}

