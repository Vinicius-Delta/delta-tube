import { BackgroundOrchestrator } from './orchestrator';
import { handleActionClick } from './action-launcher';

const orchestrator = new BackgroundOrchestrator();

if (typeof chrome !== 'undefined') {
  if (chrome.sidePanel?.setPanelBehavior) {
    chrome.sidePanel
      .setPanelBehavior({ openPanelOnActionClick: false })
      .catch(() => { });
  }

  if (chrome.action?.onClicked) {
    chrome.action.onClicked.addListener((tab) => {
      void handleActionClick(tab);
    });
  }

  chrome.runtime?.onMessage?.addListener((message, _sender, sendResponse) => {
    if (!message || typeof message !== 'object') return false;
    (async () => {
      try {
        const res = await orchestrator.handleMessage(
          message as Record<string, unknown>
        );
        sendResponse(res);
      } catch (err) {
        sendResponse({
          ok: false,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    })();
    return true;
  });
}

export { orchestrator };
