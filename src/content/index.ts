import {
  isListFullyLoaded,
  isWatchLaterUrl,
  NotOnWatchLaterError,
  readFullWatchLaterList,
  runApplyLoop,
} from './page-adapter';
import { ApplyPacing } from '../core';

let currentApplyCancelled = false;
let applying = false;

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
          sendResponse({ ok: true, videos, complete: isListFullyLoaded() });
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
      if (applying) {
        sendResponse({ ok: false, error: 'An apply is already running on this page.' });
        return false;
      }
      applying = true;
      currentApplyCancelled = false;
      // The background may have been restarted and no longer wait for the response.
      const end = (response: Record<string, unknown>) => {
        applying = false;
        sendResponse(response);
        chrome.runtime.sendMessage({ type: 'APPLY_ENDED', response }).catch(() => {});
      };
      const queueVideoIds: string[] = message.queueVideoIds ?? [];
      const removeVideoIds: string[] = message.removeVideoIds ?? [];
      const pacing: ApplyPacing = message.pacing ?? 'Moderate';

      (async () => {
        try {
          const result = await runApplyLoop({
            removeVideoIds,
            queueVideoIds,
            pacing,
            isWatchLater: () => isWatchLaterUrl(window.location.href),
            isStillMarked: async (videoId) => {
              const res = await chrome.runtime.sendMessage({ type: 'IS_MARKED', videoId });
              if (!res?.ok) throw new Error(res?.error ?? 'No answer from the extension.');
              return res.marked === true;
            },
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
          end({ ok: true, result });
        } catch (err) {
          end({
            ok: false,
            error: err instanceof Error ? err.message : String(err),
          });
        }
      })();
      return true;
    }

    if (message.type === 'CONTENT_IS_APPLYING') {
      sendResponse({ ok: true, applying });
      return false;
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
