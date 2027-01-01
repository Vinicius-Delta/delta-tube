# Watch Later Access Specification

## Purpose

Gives the extension a complete, accurate view of the user's YouTube Watch Later list and the ability to reorder it using only the actions the YouTube page itself exposes to the user.

## Requirements

### Requirement: Read the full Watch Later list
The system SHALL read every item in the signed-in user's Watch Later list from the Watch Later page, including items that are only rendered after scrolling, capturing for each item its video id, title, channel name, duration, current position, published date, added date, and view count when available.

#### Scenario: List longer than the initial render
- **WHEN** the Watch Later list has more items than the page renders initially (e.g. 150 items)
- **THEN** the system loads the remaining items and returns all 150 with their video id, title, channel, duration, position, published date, added date, and view count when available

#### Scenario: Not on the Watch Later page
- **WHEN** the user triggers a read while the active tab is not the YouTube Watch Later page
- **THEN** the system does not read anything and tells the user to open the Watch Later page

#### Scenario: Video with relative published date and view count
- **WHEN** a rendered playlist item displays "2 weeks ago" and "1.5M views"
- **THEN** the returned video item captures the normalized publication timestamp or relative age and numeric view count 1500000

#### Scenario: Missing or unparseable metadata fallback
- **WHEN** a video's published date, added date, or view count cannot be parsed from the DOM or element data
- **THEN** the video is still returned with undefined metadata fields and uses its playlist position as the fallback for added order

### Requirement: Capture description excerpts for scoring
The system SHALL obtain a short description excerpt for each video from the YouTube Data API when the user has configured a YouTube API key, and otherwise from the page when available. It SHALL proceed without an excerpt when none can be obtained.

#### Scenario: Description unavailable
- **WHEN** a video's description cannot be obtained
- **THEN** the video is still returned with an empty description excerpt and remains eligible for scoring

#### Scenario: Key configured
- **WHEN** the user reads a list of 139 videos with a valid YouTube API key and no saved excerpts
- **THEN** the system requests the details in groups of up to 50 videos and each public video with a description gets an excerpt

#### Scenario: No key configured
- **WHEN** the user reads the list without a YouTube API key
- **THEN** no request is sent to the YouTube Data API and the list is read as before

#### Scenario: Private or deleted video
- **WHEN** the YouTube Data API returns nothing for a requested video
- **THEN** that video keeps an empty excerpt and is not reported as an error

### Requirement: Apply a queue by moving items to the top
The system SHALL apply a planned top-K queue by invoking the page's per-item "Move to top" action for each queued video in reverse queue order, so that after completion the first K items of Watch Later match the queue order exactly. If a video to be moved is already at position 1 (the top of the playlist), the system SHALL treat the move as already completed without attempting to open the menu or invoke "Move to top". A move SHALL count as completed only when the video is confirmed to be at the top of the playlist after the action; an action that has no effect SHALL be retried once and then counted as failed.

#### Scenario: Successful apply
- **WHEN** the user applies a queue of 25 videos
- **THEN** the system moves each of the 25 videos to the top in reverse order and the first 25 Watch Later items appear in queue order

#### Scenario: Items outside the queue are untouched
- **WHEN** a queue of K videos is applied to a list of N > K videos
- **THEN** the remaining N - K videos keep their previous relative order below the queue

#### Scenario: Target item already at the top of the playlist
- **WHEN** a queued video to be moved to top is already the first item in the playlist
- **THEN** the system marks the move completed without opening the menu and proceeds to the next queued video

#### Scenario: Action has no effect
- **WHEN** the "Move to top" action is invoked for a video but the video is not at the top afterwards, even after one retry
- **THEN** the system does not count that move as completed and reports it as failed

#### Scenario: Large list
- **WHEN** the Watch Later list has more than 100 items and a queued video is not yet loaded on the page
- **THEN** the system loads it before moving it, rather than skipping it

### Requirement: Locate items by video id, not position
The system SHALL locate each item to move by its video id at the time of the move, since positions change after each move.

#### Scenario: List re-renders between moves
- **WHEN** the page re-renders the list after a move
- **THEN** the next move still targets the correct video by its id

### Requirement: Language-independent page interaction
The system SHALL identify the "Move to top" action independently of the YouTube interface language, and SHALL NOT invoke any other menu action (including "Move to bottom") in its place.

#### Scenario: Non-English interface
- **WHEN** the YouTube interface is in Portuguese
- **THEN** the system still finds and invokes the "Move to top" action

#### Scenario: Menu contains both move actions
- **WHEN** a video's menu offers both "Move to top" and "Move to bottom"
- **THEN** the system invokes only "Move to top"

### Requirement: Paced apply with progress and cancel
The system SHALL pause between consecutive actions, whether removals or moves, using the user's configured pacing, report progress (actions done out of total), and allow the user to cancel; on cancel it SHALL stop after the current action, whichever tab is in front. If the cancel does not reach the page, the system SHALL say so.

#### Scenario: User cancels midway
- **WHEN** the user cancels after 10 of 25 moves
- **THEN** the system performs no further moves and reports that 10 of 25 were applied

#### Scenario: Cancel from another tab
- **WHEN** the user cancels while a tab other than Watch Later is in front
- **THEN** the apply stops after the current action

#### Scenario: User cancels during the removals
- **WHEN** the user cancels after 2 of 5 removals, with a queue of 25 still to move
- **THEN** no further video is removed or moved, and the other 3 videos stay marked

#### Scenario: Progress of a mixed apply
- **WHEN** an apply has 5 removals and 25 moves
- **THEN** progress is shown out of 30

### Requirement: Fail safely when the page changes
The system SHALL never guess or act on a different item: a video to move or remove that is no longer present SHALL be skipped and reported, and if the needed action cannot be found for a present video, the system SHALL stop applying and report an error. A queued video that is already at the top needs no action.

#### Scenario: Video removed from Watch Later during apply
- **WHEN** a queued video is no longer present in the list during apply
- **THEN** the system skips it, reports it as missing, and continues with the remaining videos

#### Scenario: Marked video already gone
- **WHEN** a video to remove is no longer in the list
- **THEN** the system skips it, reports it as missing, and continues

#### Scenario: Menu action not found
- **WHEN** the "Move to top" action cannot be located for a present video that is not already at the top
- **THEN** the system stops applying and reports how many moves were completed

### Requirement: Report apply results accurately
The system SHALL report the outcome of an apply as separate counts of videos removed, moved, skipped (not present), and failed (action had no effect), and SHALL describe the apply as fully successful only when every planned removal and move was completed. Counts of removals SHALL be shown only when the apply included removals.

#### Scenario: Some videos skipped
- **WHEN** an apply of 25 videos moves 20 and skips 5 as missing
- **THEN** the summary shows 20 moved and 5 skipped and does not claim full success

#### Scenario: Nothing took effect
- **WHEN** every invoked action fails to move its video
- **THEN** the summary shows 0 moved and the failed count, and does not claim success

#### Scenario: Everything moved
- **WHEN** all queued videos are confirmed at the top in queue order
- **THEN** the summary states the apply succeeded

#### Scenario: One removal failed
- **WHEN** an apply removes 2 of 3 marked videos and moves all 25 queued videos
- **THEN** the summary shows 2 removed, 25 moved and 1 failed, and does not claim full success

### Requirement: Reuse saved video details
The system SHALL save the details obtained from the YouTube Data API and SHALL request only videos that have no saved details or whose details are older than 30 days. Videos that returned nothing count as saved.

#### Scenario: Reading the list again
- **WHEN** the user reads the list again the next day with 3 new videos
- **THEN** only the 3 new videos are requested and the other excerpts are kept

#### Scenario: Refresh fails
- **WHEN** details older than 30 days cannot be refreshed
- **THEN** the system keeps the saved details and tries again on the next read

### Requirement: Keep only meaningful description text
The system SHALL remove links and lines that only promote sponsors, discount codes, subscriptions or social profiles before taking the excerpt, which SHALL be at most 300 characters.

#### Scenario: Description opens with a sponsor
- **WHEN** a description starts with a sponsor line and a link, followed by a summary of the video
- **THEN** the excerpt starts with the summary and contains no link

#### Scenario: Text that introduces a link
- **WHEN** a line only introduces a link, on the same line or the next one
- **THEN** neither the line nor the link is in the excerpt

#### Scenario: Cleaning improves
- **WHEN** a saved excerpt was made by an older version of the cleaning
- **THEN** the next list read requests that video again

#### Scenario: Only promotional text
- **WHEN** every line of a description is a link or promotion
- **THEN** the excerpt is empty

### Requirement: Fill missing duration from the YouTube Data API
The system SHALL use the duration returned by the YouTube Data API for a video whose duration could not be read from the page.

#### Scenario: Page gives no duration
- **WHEN** the page yields a duration of 0 and the API reports 15 minutes 51 seconds
- **THEN** the video is saved with a duration of 951 seconds

#### Scenario: Page gives a duration
- **WHEN** the page yields a duration greater than 0
- **THEN** that duration is kept

### Requirement: Read the list even when details fail
The system SHALL complete a list read when the YouTube Data API fails, and SHALL tell the user why descriptions are missing.

#### Scenario: Rejected key or quota used up
- **WHEN** the YouTube Data API rejects the key or reports that the quota is used up
- **THEN** the list is saved, details obtained before the failure are kept, and the user sees the reason

#### Scenario: No answer
- **WHEN** the YouTube Data API does not answer in time
- **THEN** the list is saved and the user is told that descriptions could not be fetched

### Requirement: Remove marked videos during apply
When an apply includes videos to remove, the system SHALL remove each one through the page's own "Remove from Watch Later" action before making any move. A removal SHALL count as completed only when its action was invoked and the video is then confirmed to be gone from the list, and not just for a moment; an action that has no effect SHALL be retried once and then counted as failed.

#### Scenario: Removals and a queue
- **WHEN** the user applies 2 removals and a queue of 25 videos
- **THEN** the 2 videos are removed first, and then the 25 queued videos are moved to the top in queue order

#### Scenario: Only removals
- **WHEN** the user applies 3 removals with an empty queue
- **THEN** the 3 videos are removed and no video is moved

#### Scenario: Removal has no effect
- **WHEN** the removal action is invoked for a video and the video is still in the list, even after one retry
- **THEN** the removal is counted as failed and the apply continues

#### Scenario: Video missing before the action
- **WHEN** the video is not on the page before the removal action is invoked
- **THEN** it is reported as missing and not as removed

#### Scenario: Video not loaded yet
- **WHEN** a video to remove is in the list but not yet loaded on the page
- **THEN** the system loads it before removing it, rather than skipping it

### Requirement: Remove only the intended video
The system SHALL invoke a removal only when the menu entry is identified as the removal action, independently of the interface language, and is confirmed to belong to the intended video. When either cannot be confirmed, the system SHALL NOT invoke any action and SHALL stop applying with an error.

#### Scenario: Non-English interface
- **WHEN** the YouTube interface is in Portuguese
- **THEN** the system still finds and invokes the removal action

#### Scenario: Menu of another video
- **WHEN** the open menu belongs to a video other than the intended one
- **THEN** nothing is removed and the apply stops with an error

#### Scenario: Removal action not found
- **WHEN** the removal action cannot be identified in the menu of a present video
- **THEN** no other menu entry is invoked and the apply stops, reporting what was completed

### Requirement: Apply only on the Watch Later page
The system SHALL apply only while the page is the user's Watch Later playlist, and SHALL check this before every removal and every move.

#### Scenario: Another playlist is open
- **WHEN** the user confirms an apply while the active tab shows a different YouTube playlist
- **THEN** nothing is removed or moved and the user is told to open Watch Later

#### Scenario: User leaves the page during apply
- **WHEN** the tab navigates away from Watch Later after 3 of 10 actions
- **THEN** no further action is performed and the system reports that 3 of 10 were completed
