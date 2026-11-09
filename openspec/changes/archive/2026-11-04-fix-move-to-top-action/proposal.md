# Proposal

## Why

When applying a prioritized queue to the YouTube Watch Later playlist, the apply process fails immediately on the very first video move with the error `Apply stopped after 0 of 25 moves: Could not locate the "Move to top" menu action for video <id>`.

This occurs because:
1. The DOM query selecting the video item's 3-dot action button included an un-scoped `[aria-label]` selector branch, which unintentionally matched the preceding `<a id="video-title">` element instead of the 3-dot menu button in `ytd-menu-renderer`. Clicking the video title navigates to or opens the video rather than opening the action popup menu.
2. If a video is already at position #1 (top of the playlist), YouTube does not render a "Move to top" option in its popup menu, causing the apply loop to fail erroneously rather than treating an already-top item as a successful no-op.
3. Items rendered outside the immediate viewport are not scrolled into view before clicking, which can prevent the menu trigger from activating.

## What Changes

- Scope the playlist item menu button selector strictly within `ytd-menu-renderer` (e.g., `ytd-menu-renderer yt-icon-button button, ytd-menu-renderer button, ytd-menu-renderer yt-icon-button`).
- Ensure the playlist item element is scrolled into view prior to interacting with its menu button.
- Treat videos that are already at position #1 (the first child in the playlist contents container) as successfully positioned at the top without attempting to click a non-existent "Move to top" menu action.
- Broaden menu item detection in both the isolated content script and the MAIN-world helper to recognize modern YouTube list items (`[role="menuitem"]`, `yt-list-item-view-model`) in addition to legacy `ytd-menu-service-item-renderer` and `tp-yt-paper-item`.

## Capabilities

### New Capabilities
<!-- None -->

### Modified Capabilities
- `watch-later-access`: Updates the "Apply a queue by moving items to the top" and "Fail safely when the page changes" requirements to explicitly handle items already at position #1 as no-ops and ensure reliable menu button interaction.

## Impact

- `src/content/page-adapter.ts`: Update `moveToTop()` menu button selection, viewport scrolling, top-of-list detection, and menu item query selectors.
- `src/content/main-world-helper.ts`: Update `annotateMoveToTopMenuItems()` to support additional modern YouTube menu item selectors (`[role="menuitem"]`, `yt-list-item-view-model`).
- `tests/page-adapter.test.ts`: Add test cases for realistic YouTube DOM structures where `a#video-title` has `aria-label`, videos already at position 1, and modern menu item containers.

