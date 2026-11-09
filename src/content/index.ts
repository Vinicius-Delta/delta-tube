import {
  isWatchLaterUrl,
  NotOnWatchLaterError,
  readFullWatchLaterList,
  runApplyLoop,
} from './page-adapter';
import { ApplyPacing } from '../core';

let currentApplyCancelled = false;

export function setupContentScriptMessaging(): void {
  if (typeof chrome === 'undefined' || !chrome.runtime?.onMessage) return;

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (!message || typeof message !== 'object') return false;

    if (message.type === 'CONTENT_CHECK_PAGE') {
      sendResponse({
        ok: true,
        isWatchLater: isWatchLaterUrl(window.location.href),
        url: window.location.href,
      });
      return false;
    }

    if (message.type === 'CONTENT_READ_LIST') {
      (async () => {
        try {
          const videos = await readFullWatchLaterList();
          sendResponse({ ok: true, videos });
        } catch (err) {
          sendResponse({
            ok: false,
            notOnWatchLater: err instanceof NotOnWatchLaterError,
            error: err instanceof Error ? err.message : String(err),
          });
        }
      })();
      return true;
    }

    if (message.type === 'CONTENT_APPLY_QUEUE') {
      currentApplyCancelled = false;
      const queueVideoIds: string[] = message.queueVideoIds ?? [];
      const pacing: ApplyPacing = message.pacing ?? 'Moderate';

      (async () => {
        try {
          const result = await runApplyLoop({
            queueVideoIds,
            pacing,
            // Load the whole list first so queued videos on long lists are mounted.
            prepareFn: async () => {
              await readFullWatchLaterList();
            },
            isCancelled: () => currentApplyCancelled,
            onProgress: (progress) => {
              chrome.runtime
                .sendMessage({
                  type: 'APPLY_PROGRESS_EVENT',
                  progress,
                })
                .catch(() => {});
            },
          });
          sendResponse({ ok: true, result });
        } catch (err) {
          sendResponse({
            ok: false,
            error: err instanceof Error ? err.message : String(err),
          });
        }
      })();
      return true;
    }

    if (message.type === 'CONTENT_CANCEL_APPLY') {
      currentApplyCancelled = true;
      sendResponse({ ok: true });
      return false;
    }

    return false;
  });
}

setupContentScriptMessaging();
