# Spec Delta

## ADDED Requirements

### Requirement: Mark videos for removal in the side panel
The side panel SHALL let the user mark for removal any video of the queue, of the other scored videos and of the low-relevance candidates. Marking SHALL NOT change anything on YouTube. The side panel SHALL list the marked videos next to the apply control, each with a way to undo.

#### Scenario: Marking a queued video
- **WHEN** the user activates Remove on a video of the queue
- **THEN** the video leaves the queue, appears in the list of marked videos, and is still in Watch Later on YouTube

#### Scenario: Undoing
- **WHEN** the user undoes a marked video
- **THEN** it leaves the list of marked videos and can be queued again

#### Scenario: Marked on the map
- **WHEN** the user marks a video on the map while the side panel is open
- **THEN** the side panel shows it in the list of marked videos

### Requirement: Keep marks until they are applied
The system SHALL keep a video marked until it is removed, undone, or no longer in the list after a successful read. Closing the side panel, the map or the browser SHALL NOT lose marks.

#### Scenario: List read again before applying
- **WHEN** 3 videos are marked and the user reads the list again with all 3 still in it
- **THEN** the 3 videos are still marked

#### Scenario: Marked video removed on YouTube by hand
- **WHEN** the user removes a marked video on YouTube and reads the list again
- **THEN** it is no longer marked, and would not be marked if it were added again later

#### Scenario: Incomplete read
- **WHEN** a list read returns no videos, or ends while the page still has videos to load
- **THEN** every mark is kept

#### Scenario: Removal not completed
- **WHEN** an apply fails to remove a marked video or is cancelled before reaching it
- **THEN** the video stays marked

#### Scenario: Interrupted apply
- **WHEN** an apply is interrupted after removing 4 of 10 marked videos
- **THEN** those 4 are no longer shown by the extension and the other 6 stay marked

### Requirement: Remove only what was confirmed
An apply SHALL remove only videos that were listed in its confirmation and are still marked when their turn comes.

#### Scenario: Undone during the apply
- **WHEN** the user undoes a marked video while the apply is running and before its turn
- **THEN** that video is not removed

#### Scenario: Marked during the apply
- **WHEN** the user marks another video while the apply is running
- **THEN** that video is not removed by this apply and stays marked

#### Scenario: Marks change while the confirmation is open
- **WHEN** the confirmation is open and a video is marked or undone elsewhere
- **THEN** the confirmation closes, and the user has to open it again to apply

### Requirement: One apply at a time
The system SHALL run one apply at a time, and SHALL NOT read the list during an apply or start an apply during a read. A side panel opened while an apply runs SHALL show its progress and its cancel control.

#### Scenario: Side panel reopened
- **WHEN** the user closes and reopens the side panel during an apply
- **THEN** it shows the progress and the cancel control, offers no second apply, and shows the result at the end

#### Scenario: Reading during an apply
- **WHEN** an apply is running
- **THEN** the list cannot be read, and videos already removed do not come back

## MODIFIED Requirements

### Requirement: Explicit apply
The system SHALL reorder Watch Later and remove marked videos only when the user explicitly confirms Apply in the side panel, and SHALL show apply progress with a cancel control. One apply SHALL carry out both the removals and the reorder. The confirmation SHALL state how many videos will be removed and moved, list the titles to be removed, and say that removals cannot be undone.

#### Scenario: Preview without apply
- **WHEN** the user views a preview and closes it without applying
- **THEN** the Watch Later order is unchanged

#### Scenario: Confirming removals and moves
- **WHEN** 2 videos are marked, 25 are queued and the user activates Apply
- **THEN** one confirmation shows 2 removals with their titles and 25 moves, and nothing changes on YouTube until the user confirms

#### Scenario: Only removals
- **WHEN** videos are marked and there is no queue, or no goals are configured
- **THEN** the user can still apply, and the confirmation mentions only removals

#### Scenario: No marked videos
- **WHEN** no video is marked and the user activates Apply
- **THEN** the confirmation mentions only the moves

#### Scenario: Confirmation dismissed
- **WHEN** the user cancels the confirmation
- **THEN** nothing is removed or moved and the videos stay marked
