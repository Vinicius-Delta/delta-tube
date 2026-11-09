/**
 * MAIN-world helper script on https://www.youtube.com/*
 * Reads YouTube custom element renderer data (`element.data`) that is only accessible
 * in the page's MAIN execution world:
 * 1. Best-effort description excerpt for `ytd-playlist-video-renderer` items.
 * 2. Identifying and clicking the "Move to top" (icon `VERTICAL_ALIGN_TOP`) entry in an
 *    open `ytd-menu-popup-renderer` independent of interface language.
 */

export interface RendererElement extends HTMLElement {
  data?: Record<string, unknown>;
  __data?: { data?: Record<string, unknown> };
}

export function extractDescriptionFromRendererData(
  data: Record<string, unknown> | undefined
): string {
  if (!data || typeof data !== 'object') return '';

  // Direct snippet text or runs
  const candidates = [
    data.descriptionSnippet,
    data.detailedMetadataSnippets,
    data.snippetText,
    data.description,
  ];

  for (const c of candidates) {
    if (!c) continue;
    if (typeof c === 'string' && c.trim()) {
      return c.trim().slice(0, 300);
    }
    if (Array.isArray(c) && c.length > 0) {
      const first = c[0] as Record<string, unknown>;
      const snippetText = first?.snippetText as Record<string, unknown> | undefined;
      if (snippetText) {
        const text = extractTextFromRunsOrSimpleText(snippetText);
        if (text) return text.slice(0, 300);
      }
    }
    if (typeof c === 'object') {
      const text = extractTextFromRunsOrSimpleText(c as Record<string, unknown>);
      if (text) return text.slice(0, 300);
    }
  }

  return '';
}

function extractTextFromRunsOrSimpleText(
  obj: Record<string, unknown>
): string {
  if (typeof obj.simpleText === 'string' && obj.simpleText.trim()) {
    return obj.simpleText.trim();
  }
  if (Array.isArray(obj.runs)) {
    const joined = obj.runs
      .map((r) =>
        r && typeof r === 'object' && typeof (r as { text?: unknown }).text === 'string'
          ? (r as { text: string }).text
          : ''
      )
      .join('')
      .trim();
    if (joined) return joined;
  }
  return '';
}

export function extractMetadataFromRendererData(
  data: Record<string, unknown> | undefined
): { publishedText?: string; addedText?: string; viewCountText?: string } {
  if (!data || typeof data !== 'object') return {};
  const root =
    (data.playlistVideoRenderer as Record<string, unknown> | undefined) ?? data;

  let publishedText: string | undefined;
  let addedText: string | undefined;
  let viewCountText: string | undefined;

  // Added date candidates
  const addedCandidates = [
    root.addedTimeText,
    root.dateAddedText,
    root.addedOnText,
  ];
  for (const c of addedCandidates) {
    if (!c) continue;
    if (typeof c === 'string' && c.trim()) {
      addedText = c.trim();
      break;
    }
    if (typeof c === 'object') {
      const t = extractTextFromRunsOrSimpleText(c as Record<string, unknown>);
      if (t) {
        addedText = t;
        break;
      }
    }
  }

  // Published time candidates
  const pubCandidates = [root.publishedTimeText, root.publishedTime];
  for (const c of pubCandidates) {
    if (!c) continue;
    if (typeof c === 'string' && c.trim()) {
      publishedText = c.trim();
      break;
    }
    if (typeof c === 'object') {
      const t = extractTextFromRunsOrSimpleText(c as Record<string, unknown>);
      if (t) {
        publishedText = t;
        break;
      }
    }
  }

  // View count candidates
  const viewCandidates = [
    root.viewCountText,
    root.shortViewCountText,
    root.views,
  ];
  for (const c of viewCandidates) {
    if (!c) continue;
    if (typeof c === 'string' && c.trim()) {
      viewCountText = c.trim();
      break;
    }
    if (typeof c === 'object') {
      const t = extractTextFromRunsOrSimpleText(c as Record<string, unknown>);
      if (t) {
        viewCountText = t;
        break;
      }
    }
  }

  // Fallback to videoInfo runs if published or views still missing
  if ((!publishedText || !viewCountText) && root.videoInfo && typeof root.videoInfo === 'object') {
    const vi = root.videoInfo as Record<string, unknown>;
    if (Array.isArray(vi.runs)) {
      for (const run of vi.runs) {
        if (run && typeof run === 'object' && typeof (run as { text?: unknown }).text === 'string') {
          const text = (run as { text: string }).text.trim();
          if (!text || text === '•' || text === '·') continue;
          const lower = text.toLowerCase();
          if (!viewCountText && (lower.includes('view') || lower.includes('visualiza') || /[\d]+(?:[.,]\d+)?\s*(k|m|b|mil|mi|bi)\b/i.test(lower))) {
            viewCountText = text;
          } else if (!publishedText && (lower.includes('ago') || lower.includes('há') || lower.includes('hace') || /(?:days?|dias?|weeks?|semanas?|months?|meses?|years?|anos?)/i.test(lower))) {
            publishedText = text;
          }
        }
      }
    }
  }

  return { publishedText, addedText, viewCountText };
}

/**
 * Identifies the "Move to top" menu entry by its icon type. The icon is
 * locale-independent and unambiguous: "Move to top" is `VERTICAL_ALIGN_TOP`
 * (action `ACTION_MOVE_VIDEO_AFTER`) while "Move to bottom" is
 * `VERTICAL_ALIGN_BOTTOM` (action `ACTION_MOVE_VIDEO_BEFORE`), so the action
 * name must NOT be used to detect "Move to top".
 */
export function isMoveToTopRendererData(
  data: Record<string, unknown> | undefined
): boolean {
  if (!data || typeof data !== 'object') return false;
  const icon = (data as { icon?: { iconType?: unknown } }).icon;
  return Boolean(icon && icon.iconType === 'VERTICAL_ALIGN_TOP');
}

export function annotateWatchLaterMetadata(root: Document | Element = document): void {
  const items = root.querySelectorAll<RendererElement>(
    'ytd-playlist-video-renderer'
  );
  for (const item of Array.from(items)) {
    const rawData = item.data ?? item.__data?.data;
    const excerpt = extractDescriptionFromRendererData(rawData);
    if (excerpt) {
      item.setAttribute('data-deltatube-description', excerpt);
    }
    const meta = extractMetadataFromRendererData(rawData);
    if (meta.publishedText) {
      item.setAttribute('data-deltatube-published', meta.publishedText);
    }
    if (meta.addedText) {
      item.setAttribute('data-deltatube-added', meta.addedText);
    }
    if (meta.viewCountText) {
      item.setAttribute('data-deltatube-views', meta.viewCountText);
    }
  }
}

export function annotateWatchLaterDescriptions(root: Document | Element = document): void {
  annotateWatchLaterMetadata(root);
}

export function annotateMoveToTopMenuItems(root: Document | Element = document): number {
  let annotatedCount = 0;
  const menuItems = root.querySelectorAll<RendererElement>(
    'ytd-menu-popup-renderer ytd-menu-service-item-renderer, ytd-menu-popup-renderer tp-yt-paper-item, ytd-menu-popup-renderer [role="menuitem"], ytd-menu-popup-renderer yt-list-item-view-model, ytd-menu-service-item-renderer, tp-yt-paper-item, [role="menuitem"], yt-list-item-view-model'
  );
  for (const item of Array.from(menuItems)) {
    const rawData = item.data ?? item.__data?.data;
    if (isMoveToTopRendererData(rawData)) {
      item.setAttribute('data-deltatube-action', 'move-to-top');
      annotatedCount++;
    }
  }
  return annotatedCount;
}

/**
 * Finds the "Move to top" menu entry (by renderer data icon) and clicks it from the
 * MAIN world. Returns whether an entry was found and clicked. Never clicks any other
 * menu entry (e.g. "Move to bottom").
 */
export function clickMoveToTopMenuItem(root: Document | Element = document): boolean {
  const menuItems = root.querySelectorAll<RendererElement>(
    'ytd-menu-popup-renderer ytd-menu-service-item-renderer, ytd-menu-popup-renderer tp-yt-paper-item, ytd-menu-popup-renderer [role="menuitem"], ytd-menu-popup-renderer yt-list-item-view-model, ytd-menu-service-item-renderer, tp-yt-paper-item, [role="menuitem"], yt-list-item-view-model'
  );
  for (const item of Array.from(menuItems)) {
    const rawData = item.data ?? item.__data?.data;
    if (isMoveToTopRendererData(rawData)) {
      item.click();
      return true;
    }
  }
  return false;
}

export function installMainWorldBridge(win: Window = window, doc: Document = document): void {
  win.addEventListener('message', (event: MessageEvent) => {
    if (event.source !== win || !event.data || typeof event.data !== 'object') {
      return;
    }
    const msg = event.data as { source?: string; type?: string; requestId?: string };
    if (msg.source !== 'deltatube-isolated') return;

    if (msg.type === 'ANNOTATE_DESCRIPTIONS') {
      annotateWatchLaterDescriptions(doc);
      win.postMessage(
        {
          source: 'deltatube-main',
          type: 'ANNOTATE_DESCRIPTIONS_DONE',
          requestId: msg.requestId,
        },
        '*'
      );
    } else if (msg.type === 'ANNOTATE_MENU') {
      const count = annotateMoveToTopMenuItems(doc);
      win.postMessage(
        {
          source: 'deltatube-main',
          type: 'ANNOTATE_MENU_DONE',
          requestId: msg.requestId,
          count,
        },
        '*'
      );
    } else if (msg.type === 'CLICK_MOVE_TO_TOP') {
      const clicked = clickMoveToTopMenuItem(doc);
      win.postMessage(
        {
          source: 'deltatube-main',
          type: 'CLICK_MOVE_TO_TOP_DONE',
          requestId: msg.requestId,
          clicked,
        },
        '*'
      );
    }
  });
}

if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  installMainWorldBridge(window, document);
}
