# Queue Sequencing Specification

## Purpose

Turns scored Watch Later videos into an ordered top-K queue that prioritizes the user's goals fairly, mixes in fun videos at a mood-dependent rhythm, and keeps theme runs short for variety.

## Requirements

### Requirement: Build a top-K queue
The system SHALL produce an ordered queue of at most K videos (default 25) from scored videos, using each video at most once and excluding unscored videos. The result SHALL be deterministic for the same inputs.

#### Scenario: Enough eligible videos
- **WHEN** 120 videos are scored and K is 25
- **THEN** the queue contains exactly 25 distinct videos

#### Scenario: Fewer eligible videos than K
- **WHEN** only 18 videos are eligible for any lane
- **THEN** the queue contains those 18 videos and reports that it is shorter than K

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

### Requirement: Fair share across goals by minutes
For each useful slot, the system SHALL select the goal furthest below its weighted target share of useful minutes queued so far, and pick that goal's eligible video using the active queue prioritization strategy across banded quality tiers. Ties SHALL be broken by higher goal weight, then by goal order.

#### Scenario: Large backlog in one goal
- **WHEN** goals G1, G2, G3 have equal weights and G1 has 60 eligible videos while G2 and G3 have 10 each
- **THEN** useful minutes in the queue are distributed roughly equally across G1, G2, and G3 rather than dominated by G1

#### Scenario: Weighted goals
- **WHEN** weights are G1 50%, G2 30%, G3 20%
- **THEN** useful minutes in the queue approach a 50/30/20 split as the queue grows

### Requirement: Proportional minute credit for multi-goal videos
When a queued video is eligible for several goals, the system SHALL credit its duration to those goals in proportion to their relevance scores.

#### Scenario: Video serving two goals
- **WHEN** a 20-minute video with relevance 6 for G1 and 5 for G3 is queued
- **THEN** about 11 minutes are credited to G1 and about 9 minutes to G3

### Requirement: Fun lane ordering
For each fun slot, the system SHALL pick an eligible video using the active queue prioritization strategy across banded quality tiers, breaking ties by highest fun score, then highest inspiring score, then highest relevance across goals.

#### Scenario: Fun slot pick
- **WHEN** a fun slot is filled and eligible videos have fun scores 9, 8, and 7
- **THEN** a video from the top quality band is chosen according to the active prioritization strategy, provided it passes the theme-run rule

### Requirement: Theme-run limit
The system SHALL NOT place a video that would make the current consecutive same-theme run exceed 3 videos or 60 minutes. A single video longer than 60 minutes SHALL be allowed only as a run of its own.

#### Scenario: Fourth video of the same theme
- **WHEN** the last 3 queued videos share theme "Rust"
- **THEN** the next video is not a "Rust" video

#### Scenario: Minute cap reached before 3 videos
- **WHEN** the last 2 queued videos are "Rust" totaling 50 minutes and the best candidate is a 15-minute "Rust" video
- **THEN** that candidate is skipped for this slot

#### Scenario: Long video
- **WHEN** the best candidate is a 90-minute video and the previous video has a different theme
- **THEN** the video may be placed, and the following video must have a different theme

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

### Requirement: Queue prioritization strategies and banded tiers
The system SHALL support queue prioritization strategies ('relevance', 'most_recent_published', 'most_recent_added', 'most_popular'). Eligible candidates for a slot SHALL be grouped into High (score 8-10) and Medium (threshold to 7) bands. The candidate selected from the highest non-empty band SHALL be chosen according to the active strategy.

#### Scenario: Most recent published prioritizes newer videos in high band
- **WHEN** strategy is 'most_recent_published' and candidate A (relevance 9, published 2 days ago) and candidate B (relevance 10, published 2 years ago) are eligible
- **THEN** candidate A is selected because both are in the High band and candidate A is more recently published

#### Scenario: High band beats medium band regardless of strategy
- **WHEN** candidate A has relevance 9 (published 1 year ago) and candidate B has relevance 6 (published 1 hour ago)
- **THEN** candidate A is selected because High band takes precedence over Medium band

#### Scenario: Most popular prioritizes higher view counts
- **WHEN** strategy is 'most_popular' and candidates in the same band have 1,500,000 views and 20,000 views
- **THEN** the candidate with 1,500,000 views is selected

### Requirement: Inspiring lane ordering
For each inspiring slot, the system SHALL pick an eligible video using the active queue prioritization strategy across banded quality tiers, breaking ties by highest inspiring score, then highest relevance across goals, then highest fun score.

#### Scenario: Inspiring slot pick
- **WHEN** an inspiring slot is filled and eligible videos have inspiring scores 9, 8, and 7
- **THEN** a video from the top quality band is chosen according to the active prioritization strategy, provided it passes the theme-run rule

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
