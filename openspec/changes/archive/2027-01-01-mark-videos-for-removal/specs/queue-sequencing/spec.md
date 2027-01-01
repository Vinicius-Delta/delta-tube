# Spec Delta

## ADDED Requirements

### Requirement: Leave marked videos out of the queue
The system SHALL NOT place a video marked for removal in the queue, and SHALL fill its place with the next eligible video. Marking SHALL NOT change whether a video is a cleanup candidate.

#### Scenario: Queued video marked
- **WHEN** a queue has 25 videos, more are eligible, and the user marks the third one for removal
- **THEN** the rebuilt queue has 25 videos and does not contain the marked one

#### Scenario: Mark undone
- **WHEN** the user undoes the mark and nothing else changed
- **THEN** the queue is the same as before the video was marked

#### Scenario: Marked cleanup candidate
- **WHEN** a cleanup candidate is marked for removal
- **THEN** it is still listed as a cleanup candidate, shown as marked
