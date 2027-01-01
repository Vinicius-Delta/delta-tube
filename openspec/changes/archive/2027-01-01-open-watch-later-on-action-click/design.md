# Design

## Context

DeltaTube is a Chrome Manifest V3 extension. In `src/background/index.ts`, `chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true })` currently configures Chrome to open the side panel natively when the toolbar icon is clicked. Under this configuration, Chrome does not dispatch `chrome.action.onClicked`.

The extension's `manifest.json` already includes `"sidePanel"` and `"tabs"` permissions, as well as host permissions for `"https://www.youtube.com/*"`.

## Goals / Non-Goals

**Goals:**
- Open the DeltaTube side panel in the active browser window when the toolbar action icon is clicked.
- Inspect the current window's tabs for an existing YouTube Watch Later playlist tab (`https://www.youtube.com/playlist?list=WL`).
- If an existing Watch Later tab is present in the current window, activate it (`active: true`).
- If no Watch Later tab is present in the current window, create a new active tab navigated to `https://www.youtube.com/playlist?list=WL`.
- Structure the action handler logic to be unit-testable in isolation with mock Chrome APIs.

**Non-Goals:**
- Cross-window tab searching or switching window focus across different browser windows.
- Overwriting existing arbitrary YouTube pages (e.g., standard video pages or channels) with Watch Later.
- Modifying the existing background-to-content script communication or sidepanel fallback messages.

## Decisions

### 1. Disable `openPanelOnActionClick` and use `chrome.action.onClicked`
- **Choice**: Call `chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: false })` (or omit/reset) and register `chrome.action.onClicked.addListener(...)`.
- **Rationale**: When `openPanelOnActionClick` is `true`, Chrome consumes the toolbar click natively and never triggers `chrome.action.onClicked`. MV3 permits calling `chrome.sidePanel.open({ windowId: tab.windowId })` inside the `chrome.action.onClicked` handler because the click provides a trusted user gesture.
- **Alternatives Considered**: Keeping `openPanelOnActionClick: true` and having the side panel script detect whether Watch Later is open upon load. Rejected because side panel mounts can happen during browser launch, window restores, or dev reloads, which could trigger unintended tab creations.

### 2. Extract action click handler into a testable function
- **Choice**: Implement an exported function `handleActionClick(tab: chrome.tabs.Tab, api = chrome)` in a dedicated module (or `src/background/action-launcher.ts`).
- **Rationale**: Keeps `src/background/index.ts` minimal and allows unit tests to verify both branches (existing tab vs new tab creation, and side panel opening) with simple mocks without requiring a running browser.

### 3. Current-window tab lookup using `isWatchLaterUrl`
- **Choice**: Query tabs filtered by `windowId: tab.windowId`, then find the first tab satisfying `isWatchLaterUrl(tab.url)`.
- **Rationale**: Reuses the validated URL matching from `src/content/page-adapter.ts`, correctly handling search params like `list=WL` on YouTube playlist URLs.

## Risks / Trade-offs

- **[Risk] User gesture expiration on async operations** → Call `chrome.sidePanel.open({ windowId: tab.windowId })` immediately upon action click before awaiting tab queries, ensuring side panel opening remains in the synchronous user-gesture window.
- **[Risk] Undefined `tab.windowId` or `tab.id`** → Default to querying the current window via `chrome.windows.getCurrent()` or `chrome.tabs.query({ active: true, currentWindow: true })` if `tab.windowId` is not populated.

