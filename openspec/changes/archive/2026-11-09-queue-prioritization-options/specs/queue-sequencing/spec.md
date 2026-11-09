# Spec Delta: Queue Sequencing

## MODIFIED Requirements

### Requirement: Fair share across goals by minutes
For each useful slot, the system SHALL select the goal furthest below its weighted target share of useful minutes queued so far, and pick that goal's eligible video using the active queue prioritization strategy across banded quality tiers. Ties SHALL be broken by higher goal weight, then by goal order.

#### Scenario: Large backlog in one goal
- **WHEN** goals G1, G2, G3 have equal weights and G1 has 60 eligible videos while G2 and G3 have 10 each
- **THEN** useful minutes in the queue are distributed roughly equally across G1, G2, and G3 rather than dominated by G1

#### Scenario: Weighted goals
- **WHEN** weights are G1 50%, G2 30%, G3 20%
- **THEN** useful minutes in the queue approach a 50/30/20 split as the queue grows

### Requirement: Fun lane ordering
For each fun slot, the system SHALL pick an eligible video using the active queue prioritization strategy across banded quality tiers, breaking ties by highest fun score, then highest relevance across goals.

#### Scenario: Fun slot pick
- **WHEN** a fun slot is filled and eligible videos have fun scores 9, 8, and 7
- **THEN** a video from the top quality band is chosen according to the active prioritization strategy, provided it passes the theme-run rule

## ADDED Requirements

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

