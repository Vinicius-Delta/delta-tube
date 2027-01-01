# Proposal

## Why

Currently, clicking the DeltaTube extension action button opens the side panel, but leaves the user to manually find and navigate to their YouTube Watch Later playlist. If the active tab is anything other than Watch Later, the side panel displays an error banner requesting the user to open the Watch Later page before they can read or prioritize videos.

Automatically opening or focusing the Watch Later tab when clicking the extension icon provides a seamless one-click launch experience.

## What Changes

- Modify extension action behavior so clicking the toolbar icon simultaneously opens the DeltaTube side panel in the current window and ensures the active tab in that window is the YouTube Watch Later playlist (`https://www.youtube.com/playlist?list=WL`).
- If a Watch Later tab is already open in the current window, switch to and activate that tab.
- If no Watch Later tab is open in the current window, create and open a new tab navigated to `https://www.youtube.com/playlist?list=WL`.
- Disable `openPanelOnActionClick` in favor of handling `chrome.action.onClicked`, programmatically opening `chrome.sidePanel.open` with user-gesture authorization.

## Capabilities

### Modified Capabilities
- `prioritizer-controls`: Add requirement for toolbar action click behavior to open the side panel and focus or create a YouTube Watch Later tab in the current window.

## Impact

- `src/background/index.ts`: Update side panel behavior configuration and register `chrome.action.onClicked` listener.
- Background helper functions for window tab discovery and navigation.
- Unit tests verifying tab queries, tab activation, and tab creation logic on action click.

