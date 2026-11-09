# Spec Delta: Prioritizer Controls

## MODIFIED Requirements

### Requirement: Configure queue parameters
The system SHALL let the user select the mood mode (Focus, Balanced, Chill), the default queue prioritization strategy ('relevance', 'most_recent_published', 'most_recent_added', 'most_popular'), and set K, the relevance threshold, and the fun threshold, with defaults Balanced, 'relevance', 25, 5, and 6.

#### Scenario: Changing mode
- **WHEN** the user switches from Balanced to Chill
- **THEN** the next preview is built with the Chill rhythm

#### Scenario: Changing default queue priority
- **WHEN** the user selects 'most_recent_published' as the default queue priority in settings
- **THEN** new sessions and initial previews default to the 'most_recent_published' strategy

### Requirement: Preview before apply
The system SHALL show the planned queue before applying it, listing for each item its position, title, duration, lane (useful goal or fun), theme, and scores, together with the per-goal minute totals, and SHALL provide interactive controls to switch mood mode and queue prioritization strategy directly within the preview header.

#### Scenario: Preview contents
- **WHEN** the user requests a preview
- **THEN** each queued video is shown with its lane, theme, and scores, and the per-goal minute totals are shown

#### Scenario: Rebuild after change
- **WHEN** the user changes the mood mode while viewing a preview
- **THEN** the preview is rebuilt without re-scoring cached videos

#### Scenario: Rebuild after priority change
- **WHEN** the user switches queue priority from 'relevance' to 'most_popular' in the preview header
- **THEN** the preview immediately rebuilds using banded tier popularity sorting without re-scoring cached videos

