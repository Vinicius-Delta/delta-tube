export const WATCH_LATER_URL = 'https://www.youtube.com/playlist?list=WL';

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

export interface ActionLauncherChromeApi {
  sidePanel?: {
    open?: (options: { windowId?: number; tabId?: number }) => Promise<void> | void;
  };
  tabs?: {
    query: (queryInfo: { windowId?: number; currentWindow?: boolean }) => Promise<chrome.tabs.Tab[]>;
    update: (tabId: number, updateProperties: { active?: boolean }) => Promise<chrome.tabs.Tab | undefined>;
    create: (createProperties: { windowId?: number; url?: string; active?: boolean }) => Promise<chrome.tabs.Tab>;
  };
}

export async function handleActionClick(
  tab: { id?: number; windowId?: number } = {},
  api: ActionLauncherChromeApi = (typeof chrome !== 'undefined' ? (chrome as unknown as ActionLauncherChromeApi) : {})
): Promise<{ sidePanelOpened: boolean; tabAction: 'activated' | 'created'; tabId?: number }> {
  let sidePanelOpened = false;

  // 1. Open side panel in the active window if supported
  if (tab.windowId != null && api.sidePanel?.open) {
    try {
      await api.sidePanel.open({ windowId: tab.windowId });
      sidePanelOpened = true;
    } catch {
      // Ignore errors (e.g. if already open or not supported)
    }
  }

  if (!api.tabs?.query) {
    return { sidePanelOpened, tabAction: 'created' };
  }

  // 2. Query tabs in the same window
  const windowId = tab.windowId;
  const tabs = await api.tabs.query(
    windowId != null ? { windowId } : { currentWindow: true }
  );

  const existingTab = tabs.find((t) => t.url && isWatchLaterUrl(t.url));

  if (existingTab && existingTab.id != null) {
    if (api.tabs.update) {
      await api.tabs.update(existingTab.id, { active: true });
    }
    return { sidePanelOpened, tabAction: 'activated', tabId: existingTab.id };
  }

  // 3. Create a new active Watch Later tab
  let createdTabId: number | undefined;
  if (api.tabs.create) {
    const created = await api.tabs.create({
      ...(windowId != null ? { windowId } : {}),
      url: WATCH_LATER_URL,
      active: true,
    });
    createdTabId = created?.id;
  }

  return { sidePanelOpened, tabAction: 'created', tabId: createdTabId };
}
