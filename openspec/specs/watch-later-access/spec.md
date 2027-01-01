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
The system SHALL pause between consecutive moves using the user's configured pacing, report progress (moves done out of total), and allow the user to cancel; on cancel it SHALL stop after the current move.

#### Scenario: User cancels midway
- **WHEN** the user cancels after 10 of 25 moves
- **THEN** the system performs no further moves and reports that 10 of 25 were applied

### Requirement: Fail safely when the page changes
The system SHALL never guess or move a different item: a queued video that is no longer present SHALL be skipped and reported, and if the "Move to top" action cannot be found for a present video that is not already at the top, the system SHALL stop applying and report an error.

#### Scenario: Video removed from Watch Later during apply
- **WHEN** a queued video is no longer present in the list during apply
- **THEN** the system skips it, reports it as missing, and continues with the remaining videos

#### Scenario: Menu action not found
- **WHEN** the "Move to top" action cannot be located for a present video that is not already at the top
- **THEN** the system stops applying and reports how many moves were completed

### Requirement: Report apply results accurately
The system SHALL report the outcome of an apply as separate counts of videos moved, skipped (not present), and failed (action had no effect), and SHALL describe the apply as fully successful only when every queued video was moved.

#### Scenario: Some videos skipped
- **WHEN** an apply of 25 videos moves 20 and skips 5 as missing
- **THEN** the summary shows 20 moved and 5 skipped and does not claim full success

#### Scenario: Nothing took effect
- **WHEN** every invoked action fails to move its video
- **THEN** the summary shows 0 moved and the failed count, and does not claim success

#### Scenario: Everything moved
- **WHEN** all queued videos are confirmed at the top in queue order
- **THEN** the summary states the apply succeeded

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
