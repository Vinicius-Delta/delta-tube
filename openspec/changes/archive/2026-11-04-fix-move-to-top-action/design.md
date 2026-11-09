# Design

## Context

See `proposal.md` for the motivation and root causes of the "Move to top" action lookup failure.
DeltaTube operates inside YouTube's Watch Later DOM through a combination of an ISOLATED content script (`page-adapter.ts`) and a MAIN-world bridge (`main-world-helper.ts`). During queue application, each video must be moved to the top in reverse order.

## Goals / Non-Goals

**Goals:**
- Reliably find and click the video item's 3-dot action menu button without false matches on preceding links/titles.
- Scroll target video items into the viewport prior to interacting with their menus.
- Correctly detect when a video is already at the top of the playlist (position #1) and treat it as a successful move without attempting to invoke a non-existent "Move to top" action.
- Enhance menu popup item recognition to cover both standard Polymer elements and newer YouTube Web Components (`[role="menuitem"]`, `yt-list-item-view-model`).

**Non-Goals:**
- Altering the reverse-order apply algorithm or pacing delay logic.
- Supporting drag-and-drop playlist reordering.
- Overriding YouTube's playlist sort dropdown when manual reordering is locked (covered by existing error reporting).

## Decisions

### Decision 1: Scope Menu Button Selector Strictly to `ytd-menu-renderer`
- **Choice**: Change the selector from `ytd-menu-renderer button, button#button, yt-icon-button#button, [aria-label]` to:
  `itemEl.querySelector<HTMLElement>('ytd-menu-renderer yt-icon-button button, ytd-menu-renderer button, ytd-menu-renderer yt-icon-button, ytd-menu-renderer [aria-haspopup="true"]')`
- **Rationale**: Removes the bare `[aria-label]` branch that inadvertently matched `<a id="video-title" aria-label="...">` earlier in the DOM tree. All selectors are now rooted within `ytd-menu-renderer`.
- **Alternatives considered**: Querying `itemEl.querySelector('button')` — rejected because thumbnail overlays or other widgets may include button elements before the menu renderer.

### Decision 2: Pre-check if Video is Already at Position 1
- **Choice**: Before clicking the menu button in `moveToTop()`, inspect whether `itemEl` is already the first playlist video item:
  ```typescript
  const contents = itemEl.parentElement;
  const isFirstItem = contents?.firstElementChild === itemEl ||
    itemEl.closest('ytd-playlist-video-list-renderer')?.querySelector('ytd-playlist-video-renderer') === itemEl;
  if (isFirstItem) {
    return; // Already at the top, move succeeded as no-op
  }
  ```
- **Rationale**: YouTube's playlist UI deliberately omits "Move to top" on the first video. Attempting to open the menu and search for "Move to top" on the topmost item always times out and throws `MoveToTopActionNotFoundError`.
- **Alternatives considered**: Catching `MoveToTopActionNotFoundError` and checking if position is 1 — pre-checking is significantly faster, avoids opening/closing unnecessary UI popups, and prevents race conditions.

### Decision 3: Scroll Item Into View Before Clicking
- **Choice**: Invoke `itemEl.scrollIntoView({ block: 'nearest', behavior: 'instant' })` if `typeof itemEl.scrollIntoView === 'function'`.
- **Rationale**: Ensures off-screen elements in long playlists are mounted, rendered, and their event handlers attached by YouTube.

### Decision 4: Broaden Menu Popup Item Matching
- **Choice**: Include `[role="menuitem"]` and `yt-list-item-view-model` in `findMoveToTopMenuItem()` and `annotateMoveToTopMenuItems()`.
- **Rationale**: YouTube frequently iterates on component implementations (Polymer vs. Lit web components). Checking `role="menuitem"` adheres to accessibility standards and remains robust across UI variations.

## Risks / Trade-offs

- **[Risk]** `itemEl.parentElement.firstElementChild` might match a header or non-video element in some YouTube DOM layouts.
  → **Mitigation**: Verify against `itemEl.closest('ytd-playlist-video-list-renderer')?.querySelector('ytd-playlist-video-renderer') === itemEl` to ensure comparison is strictly against the first video item.
- **[Risk]** Pre-checking for position 1 might skip moving an item if previous re-render has not completed.
  → **Mitigation**: Position 1 check is performed dynamically at the start of each video's move, after previous moves have waited for their re-render observer.

