# Spec Delta

## MODIFIED Requirements

### Requirement: Apply a queue by moving items to the top
The system SHALL apply a planned top-K queue by invoking the page's per-item "Move to top" action for each queued video in reverse queue order, so that after completion the first K items of Watch Later match the queue order exactly. If a video to be moved is already at position 1 (the top of the playlist), the system SHALL treat the move as already completed without attempting to open the menu or invoke "Move to top".

#### Scenario: Successful apply
- **WHEN** the user applies a queue of 25 videos
- **THEN** the system moves each of the 25 videos to the top in reverse order and the first 25 Watch Later items appear in queue order

#### Scenario: Items outside the queue are untouched
- **WHEN** a queue of K videos is applied to a list of N > K videos
- **THEN** the remaining N - K videos keep their previous relative order below the queue

#### Scenario: Target item already at the top of the playlist
- **WHEN** a queued video to be moved to top is already the first item in the playlist
- **THEN** the system marks the move completed without opening the menu and proceeds to the next queued video

### Requirement: Fail safely when the page changes
The system SHALL never guess or move a different item: a queued video that is no longer present SHALL be skipped and reported, and if the "Move to top" action cannot be found for a present video that is not already at the top, the system SHALL stop applying and report an error.

#### Scenario: Video removed from Watch Later during apply
- **WHEN** a queued video is no longer present in the list during apply
- **THEN** the system skips it, reports it as missing, and continues with the remaining videos

#### Scenario: Menu action not found
- **WHEN** the "Move to top" action cannot be located for a present video that is not already at the top
- **THEN** the system stops applying and reports how many moves were completed

