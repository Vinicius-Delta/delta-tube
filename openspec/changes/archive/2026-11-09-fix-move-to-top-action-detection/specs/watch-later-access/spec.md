# Spec Delta

## MODIFIED Requirements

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

### Requirement: Language-independent page interaction
The system SHALL identify the "Move to top" action independently of the YouTube interface language, and SHALL NOT invoke any other menu action (including "Move to bottom") in its place.

#### Scenario: Non-English interface
- **WHEN** the YouTube interface is in Portuguese
- **THEN** the system still finds and invokes the "Move to top" action

#### Scenario: Menu contains both move actions
- **WHEN** a video's menu offers both "Move to top" and "Move to bottom"
- **THEN** the system invokes only "Move to top"

### Requirement: Fail safely when the page changes
The system SHALL never guess or move a different item: a queued video that is no longer present SHALL be skipped and reported, and if the "Move to top" action cannot be found for a present video that is not already at the top, the system SHALL stop applying and report an error.

#### Scenario: Video removed from Watch Later during apply
- **WHEN** a queued video is no longer present in the list during apply
- **THEN** the system skips it, reports it as missing, and continues with the remaining videos

#### Scenario: Menu action not found
- **WHEN** the "Move to top" action cannot be located for a present video that is not already at the top
- **THEN** the system stops applying and reports how many moves were completed

## ADDED Requirements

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

