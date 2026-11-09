# Design

## Context

See `proposal.md` for the motivation. Today the apply flow is split across two worlds:

- ISOLATED content script (`page-adapter.ts`): finds the video row, opens its 3-dot menu, finds the menu item, calls `.click()` on it, and waits for any DOM mutation or a timeout.
- MAIN world helper (`main-world-helper.ts`): reads YouTube's renderer `data` and annotates menu items with `data-deltatube-action="move-to-top"`.

Facts established against a real 100+ item list (menu data captured in the console):

| Menu item | `icon.iconType` | action |
|---|---|---|
| Move to top | `VERTICAL_ALIGN_TOP` | `ACTION_MOVE_VIDEO_AFTER` |
| Move to bottom | `VERTICAL_ALIGN_BOTTOM` | `ACTION_MOVE_VIDEO_BEFORE` |

- `isMoveToTopRendererData` matches `ACTION_MOVE_VIDEO_BEFORE` or `VERTICAL_ALIGN_TOP`, so it annotates both items.
- A bare `.click()` on the `VERTICAL_ALIGN_TOP` item from the MAIN world moves the video to the top. The same click from the isolated world (the extension's current path) moved nothing.
- `moveToTop` resolves on the first DOM mutation or a 2s timeout, and `runApplyLoop` increments `completedMoves` whenever it resolves, with no check of the outcome.
- With 100+ items, some queued videos were not in the DOM and were skipped. The side panel hides this behind "Successfully applied".

The root cause of the click failing from the isolated world is not fully understood. The design avoids depending on it by using the path observed to work.

## Goals / Non-Goals

**Goals:**
- Click exactly the "Move to top" item, never "Move to bottom".
- Perform the click through the path known to work.
- Never count a move that did not happen.

**Non-Goals:**
- Changing the reverse-order apply algorithm, pacing presets, or cancel behavior.
- Drag-and-drop reordering or calling YouTube's internal APIs directly.
- Diagnosing exactly why isolated-world clicks are ignored.

## Decisions

### Decision 1: Identify the item by icon type
- **Choice**: `isMoveToTopRendererData` returns true only when `data.icon.iconType === 'VERTICAL_ALIGN_TOP'`. Remove the `ACTION_MOVE_VIDEO_BEFORE` clause.
- **Rationale**: The icon is locale-independent and distinguishes top from bottom. `BEFORE` belongs to "Move to bottom".
- **Alternatives**: Match `ACTION_MOVE_VIDEO_AFTER`. Rejected: other menu entries (e.g. move after a given video) may use it, whereas the icon is specific.
- The DOM label fallback remains, but it must reject labels that mean "bottom" or "end" (e.g. "move to bottom", "mover para o fim"), and is only used when annotation is unavailable.

### Decision 2: Click from the MAIN world
- **Choice**: Add a bridge command (for example `CLICK_MOVE_TO_TOP`) handled in `main-world-helper.ts`. It locates the item in the open popup by icon, clicks it, and replies with `{ clicked: boolean }`. `moveToTop` sends this command instead of calling `.click()` on the annotated element.
- **Rationale**: A MAIN-world click on this item was observed to work.
- **Alternatives**: Dispatch a full pointer/mouse event sequence from the isolated world. Rejected as the first choice because it was not tested; it can be a later fallback if the MAIN-world click proves insufficient.

### Decision 3: Verify each move
- **Choice**: After the click, poll up to a short timeout until the target video row is the first `ytd-playlist-video-renderer`. If not, retry the menu flow once. If still not first, throw a `MoveNotAppliedError`.
- **Rationale**: This replaces "any mutation" as the success signal with the actual outcome required by the spec.
- `runApplyLoop` counts a move as completed only when `moveToTop` returns normally; `MoveNotAppliedError` increments a `failedVideoIds` list and the loop continues with the next video. `ApplyResult` gains `failedVideoIds`.
- **Alternatives**: Trust the click and verify once at the end. Rejected: failures would be discovered after ~25 wasted moves and the error could not be attributed to a video.

### Decision 4: Ensure targets are loaded before moving
- **Choice**: Before the apply loop starts, and when a queued video is not found in the DOM, scroll the list to load more items and look again before treating the video as missing.
- **Rationale**: With 100+ items, queued videos may not be mounted. This is a separate cause from the click problem and is bounded by a maximum number of scroll attempts.
- **Alternatives**: Reuse the list-reading scroll loop from `readFullWatchLaterList`. Preferred if it can be called without re-parsing every item.

### Decision 5: Honest apply summary
- **Choice**: The side panel message is built from `completedMoves`, `skippedVideoIds.length` and `failedVideoIds.length`. "Successfully applied" is used only when skipped and failed are both zero; otherwise it reads like "Moved 20 of 25. 3 skipped (not found), 2 failed."
- **Rationale**: Matches the spec requirement and the observed misleading message.

## Risks / Trade-offs

- **[Risk]** The MAIN-world click may behave differently during a rapid automated sequence than in a single manual test. → Mitigation: verification (Decision 3) turns a silent failure into a reported failure, and the retry covers timing.
- **[Risk]** Verification by "is first row" can be fooled by a stale row during re-render. → Mitigation: poll for a short window and compare by video id, not element identity.
- **[Risk]** Icon type naming may change in a YouTube update. → Mitigation: label fallback with the exclusion rule, and verification catches any wrong action, since a moved-to-bottom video is not first.
- **[Risk]** Scrolling to load videos increases apply time on large lists. → Mitigation: bound the number of scroll attempts.
- **[Trade-off]** Verification adds up to a few hundred ms per move on top of pacing.

