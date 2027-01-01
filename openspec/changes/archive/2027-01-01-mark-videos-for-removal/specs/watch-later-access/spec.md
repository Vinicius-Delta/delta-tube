# Spec Delta

## ADDED Requirements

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

## MODIFIED Requirements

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
