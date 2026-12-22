# Spec Delta

## MODIFIED Requirements

### Requirement: Produce a score record per video
For each video the system SHALL produce a score record containing: a short theme label, a relevance score from 0 to 10 for every configured goal, an inspiring score from 0 to 10, and a fun score from 0 to 10.

#### Scenario: Video relevant to one goal
- **WHEN** the user has goals "backend/Rust", "Japanese", and "fitness" and a video is a Rust async tutorial
- **THEN** its record has a theme label, relevance near the top of the scale for "backend/Rust", low relevance for the other goals, an inspiring score, and a fun score

#### Scenario: Video relevant to several goals
- **WHEN** a video relates to two goals
- **THEN** its record carries a meaningful relevance score for each of those goals

#### Scenario: Inspiring video unrelated to specific goals
- **WHEN** a video is a documentary or creative essay that sparks awe or motivation without matching a specific goal
- **THEN** its record carries a high inspiring score alongside its theme, goal relevance scores, and fun score

### Requirement: Cache scores per video
The system SHALL persist score records locally keyed by video id and SHALL only score videos without a valid cached record containing numeric relevance, inspiring, and fun scores. Cached records SHALL be invalidated when the user's goal set or goal descriptions change, or when a cached record lacks an inspiring score.

#### Scenario: Rescoring after adding videos
- **WHEN** 100 videos are cached and 3 new videos were added to Watch Later
- **THEN** only the 3 new videos are sent for scoring

#### Scenario: Goals edited
- **WHEN** the user adds a new goal
- **THEN** cached records are treated as stale and all videos are rescored on the next scoring run

#### Scenario: Legacy cached record without inspiring score
- **WHEN** a cached video record was created before the inspiring pillar existed and lacks a numeric inspiring score
- **THEN** the record is treated as pending and rescored on the next scoring run

### Requirement: Manual overrides take precedence
The system SHALL persist user overrides per video separately from model scores (covering theme, per-goal relevance, inspiring, and fun) and SHALL use an overridden value instead of the model value wherever scores are consumed. Overrides SHALL survive rescoring; a relevance override SHALL be dropped only when its goal is deleted.

#### Scenario: Rescoring after goal edit
- **WHEN** a video has a fun override of 9 and an inspiring override of 8 and goals are edited, causing rescoring
- **THEN** the new model scores are stored and the effective fun score remains 9 and effective inspiring score remains 8

#### Scenario: Goal deleted
- **WHEN** a video has a relevance override for goal G2 and G2 is deleted
- **THEN** that relevance override is removed and other overrides remain

