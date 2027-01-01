# Design

## Context

See `proposal.md` for the motivation. What shapes the approach:

- Apply already drives each video's 3-dot menu. The content script opens the menu and the MAIN-world helper clicks the entry, identified by its icon. An earlier change found that the same click from the isolated world moved nothing.
- Menu data captured from a real list, kept in `tests/page-adapter.test.ts`, has the removal entry with icon `DELETE` and action `ACTION_REMOVE_VIDEO`. It was checked against the real page on 2027-01-01 (see Findings). Clicking it worked there for one video.
- YouTube may reuse one popup element for every row's menu. A popup left from another row could therefore offer to remove another video.
- `sendToActiveTab` accepts any `youtube.com/playlist` page. The content script checks for Watch Later while loading the list, but `runApplyLoop` ignores errors from that step. A move on the wrong playlist is a nuisance; a removal there is a loss.
- The apply block in the side panel exists only when there is a preview, which needs goals. `APPLY_QUEUE` fails when the queue is empty.
- `READ_LIST` replaces the saved videos. Overrides and scores live in their own storage entries and survive it.
- The map runs in its own tab, while apply needs the Watch Later tab to be active. The map reloads 1.5 s after the saved list changes.

The user chose on 2027-01-01, after a clickable mockup: marked videos greyed out on the map with undo, and removal embedded in the side panel's apply together with the reorder.

## Goals / Non-Goals

**Goals:**
- Never remove a video that the user did not see in the confirmation.
- Prefer leaving a marked video in the list over removing the wrong one.
- Reuse the pacing, progress and cancel that apply already has.

**Non-Goals:**
- Calling YouTube's internal API directly.
- A general queue of pending edits. Removal is the only pending action.

## Decisions

### 1. Marks are a separate list of ids
A new storage entry holds the ids of the marked videos. The background is the only writer, through one message that marks or undoes a video, and it runs these updates one after another so that two quick clicks do not lose one. After a successful list read, marks of videos no longer in the list are dropped. Otherwise a video removed by hand and added again months later would still be marked. A read with no videos, or one that stopped while the page still had more to load, drops no marks: it says nothing about the missing videos.

*Alternative:* a flag on each saved video. Every list read would erase it.

### 2. The queue is built without marked videos
The background filters marked videos out before building the queue, so the sequencer does not change. Low-relevance candidates still come from the whole list, so a marked one stays there with its undo.

### 3. One apply, removals first
The apply message carries the ids to remove and the queue. The content script runs the removals, then the moves, with the same pause between any two actions and one total for progress. Removing first means the last thing apply does is put the queue on top, and the order of the queue is unaffected by what was removed.

*Alternative:* two buttons. The user asked for one apply.

### 4. Only what was confirmed is removed
The side panel sends the ids it listed in the confirmation. The background keeps only those that are still marked. Before each removal, the content script asks the background again whether the video is still marked, and skips it if not or if there is no answer. This covers a video marked on the map after the confirmation opened, and an undo during the apply.

### 5. Four checks before a removal click
1. The page is Watch Later. This is checked when apply starts and before every action. If it fails, apply stops. Unlike today, it is not ignored.
2. The row is found by video id.
3. The menu entry has the icon `DELETE`, a single action `ACTION_REMOVE_VIDEO`, and targets the playlist `WL`. The address alone is not enough here: YouTube changes pages without reloading, and rows of the previous playlist could still be in the document.
4. The entry belongs to that row: the identifier in the entry's action equals the one in the row's own data. It is `setVideoId`, present in both (see Findings).

Checks 3 and 4 run in the MAIN world in the same step as the click. Before opening a row's menu, any open menu is closed through the dropdown's own `close()`, because Escape did not close it in the test. There is no fallback by label and no click from the isolated world: for a move they are acceptable, for a removal they are not.

### 6. A removal counts when the row is gone
After the click, the content script waits for the row with that id to leave the page and stay out for half a second, because YouTube may take a row out for a moment while it draws the list again. A row that is missing before any click is never a removal: the video is reported as not found. On a busy page the reply about the click can come after its request gave up, so late replies count too, and the script waits for them before it gives up on a video. If it is still there, the whole flow, with all four checks, is tried once more and then counted as failed. A video that is not on the page even after loading the list is reported as not found. In both cases the mark stays, and the next list read settles it.

### 7. Each removal is saved as it happens
Every confirmed removal is reported with the progress event, and the background then drops that video from the saved list and from the marks. Saving only at the end would lose track of removals if the background is stopped during a long apply. Scores and overrides stay in the cache, as for any video that leaves the list.

### 8. The running apply belongs to the background
The background keeps the tab and the progress of the running apply, and saves them, because Chrome may stop the background during a long apply. This is what lets:
- a cancel go to the tab of the apply, whichever tab is in front, and say so if it is not delivered;
- a side panel opened later show the progress, the cancel and the result;
- a second apply, and a list read, be refused while one runs. A read would save videos that the apply is removing. An apply is refused during a read for the same reason.

After a restart, the background asks the tab whether the apply is still running, and the page reports the end by itself. A tab that does not answer within 2 seconds counts as still applying, so the side panel never waits for it, and closing that tab ends the apply.

### 9. Side panel
- The apply block no longer depends on the preview. Without a preview it appears when there is a mark, an apply running or a summary to read. With a preview and nothing to do, its button stays disabled, as before.
- The button shows both counts, for example "Apply to Watch Later (2 removals, 25 moves)". A count of zero is left out.
- The list of marked videos sits under the button, each with **Undo**.
- If the marks change while the confirmation is open, the confirmation closes, so its list is never out of date.
- Opening the confirmation scrolls it into view. On a scrolled page its titles could stay out of view, with **Confirm Apply** under the pointer.
- **Remove** is a quiet button with an icon and text. Red stays reserved for the apply button.

### 10. Map
- The background sends the marks with the map data. Marking changes neither the videos nor the vectors, so the islands do not move.
- A marked thumbnail is grey with a dashed outline and a bin icon. In the sky, its star is a hollow grey ring. Dimming alone would not do, because the map already dims videos that are far from the chosen one or left out by a search.
- The details show a notice that the video leaves YouTube on the next apply, and **Undo removal** in place of **Remove from Watch Later**.
- The map updates at once when the user marks there, and follows the storage entry when the user marks in the side panel.
- During an apply the existing delay groups most list changes into one reload. With slow pacing the map may reload after each removal. Until it reloads, a removed video is shown as no longer in Watch Later, with nothing to undo.

## Findings

Read on 2027-01-01 from the user's signed-in Watch Later page, without clicking anything. The first 100 rows were loaded, all playable videos.

| Check | Rows |
|---|---|
| Exactly one menu entry with icon `DELETE` | 100 of 100 |
| That entry has a single action, `ACTION_REMOVE_VIDEO` | 100 of 100 |
| That entry targets the playlist `WL` | 100 of 100 |
| The action's `setVideoId` equals the row's `setVideoId` | 100 of 100 |
| The video id in the row's link equals the one in the row's data | 100 of 100 |

No `setVideoId` was repeated, so it identifies one row.

This is the menu as stored in each row's data.

One real removal, on the same day, of a video chosen and confirmed by the user:

- The entry in the open menu passed all the checks, `setVideoId` included.
- One click from the MAIN world removed it. YouTube asked for no confirmation, and no message was seen.
- The row left the page within 30 ms. That is probably before YouTube's server answered, so a row that is gone does not prove that the removal was saved.
- After a reload the video was still gone, the count went from 167 to 166, and the other 99 rows were all there in the same order.
- An Escape key press did not close an open menu. The dropdown's `close()` did.
- YouTube counts 166 videos but lists 141, and says that unavailable videos are hidden. Those cannot be marked or removed by the extension.

The final test, on the same day, was done by the user with the built extension: one video marked in the side panel, one on the map, a third undone, and one apply together with the queue. The user reported that it worked. The result was not read from the page by anyone else.

After the fixes from the code review, the user tested the built extension again on the real page and approved it. The steps were: cancel with another tab in front, reopen the side panel during an apply, look at the removed videos on the map, check the list on YouTube after a reload, and read the whole list after removing a marked video by hand. The user reported only the overall result.

Not tried: a long series of removals, and a removal that YouTube's server rejects.

## Risks / Trade-offs

- [YouTube changes the menu] → Apply stops at the first removal and says so. The reorder does not run either, but the user can undo the marks and apply again.
- [The wrong video is removed] → The four checks of decision 5, and a first real test with one video chosen by the user.
- [YouTube's server rejects a removal after the row is gone] → It would be reported as removed. The next list read brings the video back, unmarked, and the user can mark it again. Nothing is removed by mistake.
- [Removal cannot be undone] → The confirmation says so and lists the titles. Before it, undo is always available.
- [Apply takes longer] → With moderate pacing, 40 removals add about 40 s in pauses alone. Progress and cancel cover it.
- [Many marked videos clutter the map] → Accepted by the user. They disappear after the apply.
- [Islands move after an apply] → The map is laid out again without the removed videos. This is how it already reacts to a new list.
