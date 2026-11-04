# Watch Later Access Specification

## Purpose

Gives the extension a complete, accurate view of the user's YouTube Watch Later list and the ability to reorder it using only the actions the YouTube page itself exposes to the user.

## Requirements

### Requirement: Read the full Watch Later list
The system SHALL read every item in the signed-in user's Watch Later list from the Watch Later page, including items that are only rendered after scrolling, capturing for each item its video id, title, channel name, duration, and current position.

#### Scenario: List longer than the initial render
- **WHEN** the Watch Later list has more items than the page renders initially (e.g. 150 items)
- **THEN** the system loads the remaining items and returns all 150 with their video id, title, channel, duration, and position

#### Scenario: Not on the Watch Later page
- **WHEN** the user triggers a read while the active tab is not the YouTube Watch Later page
- **THEN** the system does not read anything and tells the user to open the Watch Later page

### Requirement: Capture description excerpts for scoring
The system SHALL obtain a short description excerpt for each video when available, and SHALL proceed without it when it is not available.

#### Scenario: Description unavailable
- **WHEN** a video's description cannot be obtained
- **THEN** the video is still returned with an empty description excerpt and remains eligible for scoring

### Requirement: Apply a queue by moving items to the top
The system SHALL apply a planned top-K queue by invoking the page's per-item "Move to top" action for each queued video in reverse queue order, so that after completion the first K items of Watch Later match the queue order exactly.

#### Scenario: Successful apply
- **WHEN** the user applies a queue of 25 videos
- **THEN** the system moves each of the 25 videos to the top in reverse order and the first 25 Watch Later items appear in queue order

#### Scenario: Items outside the queue are untouched
- **WHEN** a queue of K videos is applied to a list of N > K videos
- **THEN** the remaining N - K videos keep their previous relative order below the queue

### Requirement: Locate items by video id, not position
The system SHALL locate each item to move by its video id at the time of the move, since positions change after each move.

#### Scenario: List re-renders between moves
- **WHEN** the page re-renders the list after a move
- **THEN** the next move still targets the correct video by its id

### Requirement: Language-independent page interaction
The system SHALL identify the "Move to top" action independently of the YouTube interface language.

#### Scenario: Non-English interface
- **WHEN** the YouTube interface is in Portuguese
- **THEN** the system still finds and invokes the "Move to top" action

### Requirement: Paced apply with progress and cancel
The system SHALL pause between consecutive moves using the user's configured pacing, report progress (moves done out of total), and allow the user to cancel; on cancel it SHALL stop after the current move.

#### Scenario: User cancels midway
- **WHEN** the user cancels after 10 of 25 moves
- **THEN** the system performs no further moves and reports that 10 of 25 were applied

### Requirement: Fail safely when the page changes
The system SHALL never guess or move a different item: a queued video that is no longer present SHALL be skipped and reported, and if the "Move to top" action cannot be found for a present video the system SHALL stop applying and report an error.

#### Scenario: Video removed from Watch Later during apply
- **WHEN** a queued video is no longer present in the list during apply
- **THEN** the system skips it, reports it as missing, and continues with the remaining videos

#### Scenario: Menu action not found
- **WHEN** the "Move to top" action cannot be located for a present video
- **THEN** the system stops applying and reports how many moves were completed

