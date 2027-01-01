# Tasks

## 1. Check the real page

- [x] 1.1 With the user, read the menu and row data of one Watch Later video without clicking anything, and verify that the removal entry has icon `DELETE`, action `ACTION_REMOVE_VIDEO` and an identifier that equals the one in the row's data. Record the result in `design.md`. If there is no such identifier, stop and review decision 5 with the user
- [x] 1.2 With a video chosen by the user and their explicit go-ahead, open its menu, verify that the removal entry there carries the same `setVideoId` as the row, and only then click it once from the MAIN world. Verify that only that row leaves the page and that the video is gone after a reload. Record in `design.md` whether YouTube shows a confirmation or keeps the row for a while

## 2. Marks and queue

- [x] 2.1 Store the marks and add the background message that marks or undoes a video, with updates one after another, and verify with tests that two updates at once keep both and that undoing an unmarked video changes nothing
- [x] 2.2 Drop marks of videos missing after a successful list read and keep the others, and verify with tests, including a failed read that must keep every mark
- [x] 2.3 Send the marks with the side panel state and the map data, and build the queue without marked videos, and verify with tests that the next eligible video enters, that undoing restores the same queue and that cleanup candidates do not change

## 3. Removal on the page

- [x] 3.1 Add the MAIN-world step that checks icon, action and owner of the entry and clicks it, and verify with tests on the real menu data that it refuses another video's menu, a missing identifier, "Move to bottom" and every other entry
- [x] 3.2 Add the removal of one video by id: loading its row, closing any open menu, clicking, waiting for the row to go and one retry, and verify with tests for success, no effect, video not found and removal entry not found
- [x] 3.3 Run removals before moves in the apply loop, with shared pacing, progress and cancel, and verify with tests for a mixed apply, only removals, cancel during the removals and a failed removal. The existing apply tests must still pass
- [x] 3.4 Check for Watch Later when apply starts and before every action, and verify with tests that another playlist and leaving the page midway stop it with nothing further done

## 4. Apply in the background

- [x] 4.1 Accept the confirmed ids, allow an empty queue when there are removals, and answer whether a video is still marked before each removal, and verify with tests for a video undone during the apply, one marked after the confirmation and no answer
- [x] 4.2 Save each confirmed removal from its progress event, and verify with tests that an apply interrupted after 4 of 10 leaves 6 marked and the 4 out of the saved list

## 5. Side panel

- [x] 5.1 Add Remove to the queue, the other scored videos and the low-relevance candidates, and the list of marked videos with Undo, and verify with tests that each place marks the right video and that titles are escaped
- [x] 5.2 Show both counts in the apply button and the confirmation, with the titles and the warning, and make the block appear without a preview, and verify with tests for removals and moves, only moves, only removals and no goals configured
- [x] 5.3 Close the confirmation when the marks change, and verify with a test that a mark made on the map closes it
- [x] 5.4 Include removals in the progress and the summary, and verify with tests that full success is claimed only when everything was done and that an apply without removals reads as it does today
- [x] 5.5 Update the apply and cleanup sections of `README.md`, and verify that they describe marking, undo, the single apply and what cannot be undone

## 6. Map

- [x] 6.1 Add Remove, Undo and the notice to the video details, and verify with tests that the details stay open, that the right message is sent and that there is no apply on the map
- [x] 6.2 Draw marked thumbnails and stars, with the label for screen readers, and verify with tests that no position or camera changes, and in the browser that marked and dimmed videos can be told apart with a list of about 500
- [x] 6.3 Follow marks made in the side panel, and verify with a test that the selected video and the view stay
- [x] 6.4 Update the map section of `README.md`, and verify that it says that removal happens on apply

## 7. Integration check

- [x] 7.1 Run the full test suite, the type check and the build, and verify that all pass
- [x] 7.2 With the user and on videos they choose, mark one in the side panel and one on the map, undo a third, apply together with the queue, and verify on YouTube after a reload that only the two are gone and that the queue is on top in order

## 8. Fixes from the code review

- [x] 8.1 Keep the running apply in the background, send the cancel to its tab, show it in a reopened side panel, and refuse a second apply or a list read meanwhile, and verify with tests, including a restart of the background
- [x] 8.2 Keep the marks after an empty or incomplete read, and verify with tests
- [x] 8.3 Count a removal only after a click and when the row stays out, and verify with tests for a row that is missing before the click and one that comes back
- [x] 8.4 Show a removed video on the map as gone at once, and refuse to mark or undo it, and verify with tests
- [x] 8.5 Count a removal click whose reply comes late, limit the wait for a tab that does not answer, and show the progress and the end of an apply while a score is being edited, without losing what was typed, and verify with tests
- [x] 8.6 With the user, test the fixes on the real page: cancel from another tab, a reopened side panel, the map during an apply, and the marks after a whole read
