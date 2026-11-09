# Proposal

## Why

Applying a queue reports "Successfully applied 20 of 25 videos to the top of Watch Later!" while the playlist order is unchanged. The extension finds a menu item and clicks it from the isolated content-script world, but the move never happens. Nothing checks the outcome, so every click counts as a completed move. Skipped videos are also hidden behind the word "Successfully".

Investigation on a real 100+ item Watch Later list showed:
- A bare click on the correct item from the page (MAIN) world does move the video to the top.
- The "Move to top" menu item is `icon=VERTICAL_ALIGN_TOP`, `action=ACTION_MOVE_VIDEO_AFTER`. "Move to bottom" is `icon=VERTICAL_ALIGN_BOTTOM`, `action=ACTION_MOVE_VIDEO_BEFORE`.
- The current detection matches `ACTION_MOVE_VIDEO_BEFORE` or `VERTICAL_ALIGN_TOP`, so it also matches "Move to bottom" and can click the wrong item.

## What Changes

- Identify the "Move to top" item strictly by its icon (`VERTICAL_ALIGN_TOP`); stop matching `ACTION_MOVE_VIDEO_BEFORE`. The label fallback must explicitly exclude "Move to bottom" labels.
- Perform the menu-item click in the MAIN world through the bridge, which replies with success or failure.
- Verify each move: after the click, confirm the video is now first; retry once, then count it as failed.
- Report results honestly: moved / skipped / failed counts, and no unconditional "Successfully" message.
- Add a regression fixture using the real 5-item menu data.
- Make sure target videos are loaded in the DOM before moving, so the 100+ list does not cause silent skips.

## Capabilities

### New Capabilities

None.

### Modified Capabilities
- `watch-later-access`: "Apply a queue by moving items to the top" gains verification of each move and honest result reporting. "Language-independent page interaction" is tightened to identify the action by icon and to never match "Move to bottom". "Fail safely when the page changes" now covers moves that do not take effect.

## Impact

- `src/content/main-world-helper.ts`: item detection, new MAIN-world click command.
- `src/content/page-adapter.ts`: `moveToTop`, `runApplyLoop`, result types, list loading before apply.
- `src/sidepanel/index.ts`: apply summary message.
- `tests/`: new fixtures and tests for detection, verification, and summary.

