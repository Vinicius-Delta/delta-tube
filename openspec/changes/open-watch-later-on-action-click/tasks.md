# Tasks

## 1. Action Launch Handler & Tests

- [x] 1.1 Implement `handleActionClick` in `src/background/action-launcher.ts` to open the side panel in `tab.windowId`, query existing tabs in that window for Watch Later (`isWatchLaterUrl`), and either activate the matching tab or create a new active tab navigated to `https://www.youtube.com/playlist?list=WL`. Verify with unit tests in `tests/action-launcher.test.ts`.
- [x] 1.2 Wire `handleActionClick` to `chrome.action.onClicked` and configure `chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: false })` in `src/background/index.ts`. Verify type-checking and bundling succeed with `npm run build`.

## 2. Integration & Full Test Suite

- [x] 2.1 Run full project test suite with `npm test` and verify all tests pass cleanly.

