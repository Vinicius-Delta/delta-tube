# Spec Delta

## ADDED Requirements

### Requirement: Inspiring lane ordering
For each inspiring slot, the system SHALL pick an eligible video using the active queue prioritization strategy across banded quality tiers, breaking ties by highest inspiring score, then highest relevance across goals, then highest fun score.

#### Scenario: Inspiring slot pick
- **WHEN** an inspiring slot is filled and eligible videos have inspiring scores 9, 8, and 7
- **THEN** a video from the top quality band is chosen according to the active prioritization strategy, provided it passes the theme-run rule

## MODIFIED Requirements

### Requirement: Useful and fun lanes
The system SHALL treat a video as eligible for a goal's useful sub-lane when its relevance for that goal is at least the relevance threshold (default 5), eligible for the inspiring lane when its inspiring score is at least the inspiring threshold (default 6), and eligible for the fun lane when its fun score is at least the fun threshold (default 6). A video MAY be eligible for several lanes and is removed from all lanes once queued.

#### Scenario: Video eligible for both lanes
- **WHEN** a video has relevance 7 for a goal, inspiring 8, and fun 8
- **THEN** it can be picked by that goal's useful slot, an inspiring slot, or a fun slot, whichever reaches it first, and appears in the queue once

#### Scenario: Video below both thresholds
- **WHEN** a video has relevance below 5 for all goals, inspiring below 6, and fun below 6
- **THEN** it is not placed in the queue

### Requirement: Mood-mode rhythm
The system SHALL assign each queue slot to the useful (U), inspiring (I), or fun (F) lane by repeating the active mood mode's pattern: Focus = U U U I F, Balanced = U U I F, Chill = U I F F.

#### Scenario: Balanced mode slots
- **WHEN** the mode is Balanced and lanes have enough eligible videos
- **THEN** slots 1-8 are drawn from lanes U, U, I, F, U, U, I, F in that order

#### Scenario: Focus mode slots
- **WHEN** the mode is Focus and lanes have enough eligible videos
- **THEN** slots 1-5 are drawn from lanes U, U, U, I, F in that order

#### Scenario: Chill mode slots
- **WHEN** the mode is Chill and lanes have enough eligible videos
- **THEN** slots 1-4 are drawn from lanes U, I, F, F in that order

### Requirement: Fun lane ordering
For each fun slot, the system SHALL pick an eligible video using the active queue prioritization strategy across banded quality tiers, breaking ties by highest fun score, then highest inspiring score, then highest relevance across goals.

#### Scenario: Fun slot pick
- **WHEN** a fun slot is filled and eligible videos have fun scores 9, 8, and 7
- **THEN** a video from the top quality band is chosen according to the active prioritization strategy, provided it passes the theme-run rule

### Requirement: Fallback order
When a slot has no eligible video that passes the theme-run limit, the system SHALL try fallback lanes with the theme-run limit enforced (U -> I -> F for useful slots, I -> U -> F for inspiring slots, and F -> I -> U for fun slots, where trying U evaluates all goals by deficit order), and finally repeat the same lane order ignoring the theme-run limit.

#### Scenario: Goal sub-lane exhausted
- **WHEN** a useful slot selects G2 but G2 has no eligible video left
- **THEN** the slot is filled from the next goal furthest below its share

#### Scenario: Useful lane exhausted falls back to inspiring then fun
- **WHEN** a useful slot has no eligible video across any goal that passes the theme-run limit
- **THEN** the system tries the inspiring lane with the theme-run limit, then the fun lane with the theme-run limit

#### Scenario: Only one theme remains
- **WHEN** all remaining eligible videos share the current run's theme
- **THEN** the slot is filled ignoring the theme-run limit following the slot's lane order

### Requirement: Cleanup candidates
The system SHALL flag as cleanup candidates the videos whose highest goal relevance is below 3, whose inspiring score is below 3, and whose fun score is below 3.

#### Scenario: Low-value video
- **WHEN** a video has maximum relevance 2, inspiring 2, and fun 1
- **THEN** it is listed as a cleanup candidate

#### Scenario: High-inspiring video is not flagged
- **WHEN** a video has maximum relevance 1, fun 2, and inspiring 8
- **THEN** it is not listed as a cleanup candidate
