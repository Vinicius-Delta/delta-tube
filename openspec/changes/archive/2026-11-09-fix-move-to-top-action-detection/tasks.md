# Tasks

## 1. Accurate "Move to top" detection

- [x] 1.1 In `src/content/main-world-helper.ts`, change `isMoveToTopRendererData` to match only `icon.iconType === 'VERTICAL_ALIGN_TOP'` (drop the `ACTION_MOVE_VIDEO_BEFORE` clause). Verify with a unit test using the real 5-item menu fixture (add to-queue, remove, share, move to top, move to bottom): only the top item is annotated.
- [x] 1.2 In `src/content/page-adapter.ts`, make the label fallback in `findMoveToTopMenuItem` reject "bottom"/"end" labels (English and Portuguese, e.g. "move to bottom", "mover para o fim"). Verify with a test that a menu containing both labels returns the top item, and a menu containing only "Move to bottom" returns null.

## 2. MAIN-world click and move verification

- [x] 2.1 Add a `CLICK_MOVE_TO_TOP` bridge command to `installMainWorldBridge` that finds the item by icon in the open popup, clicks it, and replies with `{ clicked }`. Verify with a bridge test that posts the command against a fixture popup and asserts the top item received the click and the bottom item did not.
- [x] 2.2 Update `moveToTop` to use the bridge command instead of `.click()` on the annotated element. Verify with an updated `moveToTop` test using an injected bridge function.
- [x] 2.3 After the click, poll until the target video is the first playlist row (compare by video id); retry the menu flow once; otherwise throw a new `MoveNotAppliedError`. Verify with tests for: row becomes first (resolves), never becomes first (retries then throws), already first (no-op).
- [x] 2.4 Update `runApplyLoop` to record `MoveNotAppliedError` in a new `failedVideoIds` field of `ApplyResult`, continue with the next video, and count only verified moves in `completedMoves`. Verify with a loop test mixing moved, skipped, and failed videos.

## 3. Loading queued videos on large lists

- [x] 3.1 Before moving, and whenever a queued video is not found in the DOM, scroll to load more rows (bounded number of attempts) before treating it as skipped. Verify with a test where the target appears only after a simulated scroll, and a test where it never appears (skipped after the bound).

## 4. Honest apply summary

- [x] 4.1 In `src/sidepanel/index.ts`, build the summary from moved, skipped, and failed counts, using "Successfully applied" only when skipped and failed are both zero. Verify with sidepanel tests for the three scenarios in the spec (some skipped, nothing took effect, everything moved).

## 5. Integration check

- [x] 5.1 Run the full test suite and type check and verify they pass.
- [x] 5.2 Manually apply a queue of at least 5 videos on a real Watch Later list with 100+ items (Balanced mode, Moderate pacing) and verify the first items match the preview order and the summary matches what happened.

## Workflow follow-up

- Archive the change after the manual check on a real Watch Later list passes.

