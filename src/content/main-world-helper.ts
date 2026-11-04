/**
 * MAIN-world helper script on https://www.youtube.com/*
 * Reads YouTube custom element renderer data (`element.data`) that is only accessible
 * in the page's MAIN execution world:
 * 1. Best-effort description excerpt for `ytd-playlist-video-renderer` items.
 * 2. Identifying the "Move to top" (`ACTION_MOVE_VIDEO_BEFORE`) entry in an open
 *    `ytd-menu-popup-renderer` independent of interface language.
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

export function isMoveToTopRendererData(
  data: Record<string, unknown> | undefined
): boolean {
  if (!data || typeof data !== 'object') return false;
  const serialized = JSON.stringify(data);
  if (
    serialized.includes('ACTION_MOVE_VIDEO_BEFORE') ||
    serialized.includes('VERTICAL_ALIGN_TOP')
  ) {
    return true;
  }
  return false;
}

export function annotateWatchLaterDescriptions(root: Document | Element = document): void {
  const items = root.querySelectorAll<RendererElement>(
    'ytd-playlist-video-renderer'
  );
  for (const item of Array.from(items)) {
    const rawData = item.data ?? item.__data?.data;
    const excerpt = extractDescriptionFromRendererData(rawData);
    if (excerpt) {
      item.setAttribute('data-deltatube-description', excerpt);
    }
  }
}

export function annotateMoveToTopMenuItems(root: Document | Element = document): number {
  let annotatedCount = 0;
  const menuItems = root.querySelectorAll<RendererElement>(
    'ytd-menu-popup-renderer ytd-menu-service-item-renderer, ytd-menu-service-item-renderer, tp-yt-paper-item'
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
    }
  });
}

if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  installMainWorldBridge(window, document);
}
