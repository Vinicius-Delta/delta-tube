# Spec Delta

## MODIFIED Requirements

### Requirement: Configure queue parameters
The system SHALL let the user select the mood mode (Focus, Balanced, Chill), the default queue prioritization strategy ('relevance', 'most_recent_published', 'most_recent_added', 'most_popular'), and set K, the relevance threshold, the inspiring threshold, and the fun threshold, with defaults Balanced, 'relevance', 25, 5, 6, and 6.

#### Scenario: Changing mode
- **WHEN** the user switches from Balanced to Chill
- **THEN** the next preview is built with the Chill rhythm

#### Scenario: Changing default queue priority
- **WHEN** the user selects 'most_recent_published' as the default queue priority in settings
- **THEN** new sessions and initial previews default to the 'most_recent_published' strategy

#### Scenario: Changing inspiring threshold
- **WHEN** the user changes the inspiring threshold from 6 to 7 in settings
- **THEN** only videos with an effective inspiring score of at least 7 are eligible for inspiring slots

### Requirement: Manually override scores in the preview
The system SHALL let the user edit a previewed video's inspiring score, fun score, its relevance score for any goal, and its theme label. Saving an edit SHALL rebuild the preview using the overridden values.

#### Scenario: Raising a fun score
- **WHEN** the user changes a video's fun score from 4 to 9 in the preview
- **THEN** the preview is rebuilt and the video becomes eligible for fun slots

#### Scenario: Raising an inspiring score
- **WHEN** the user changes a video's inspiring score from 3 to 9 in the preview
- **THEN** the preview is rebuilt and the video becomes eligible for inspiring slots

#### Scenario: Reverting an override
- **WHEN** the user clears an override on a video
- **THEN** the model-produced value is used again and the preview is rebuilt

#### Scenario: Overridden values are visible
- **WHEN** a video in the preview has an overridden score
- **THEN** the preview marks that value as manually set

### Requirement: Preview before apply
The system SHALL show the planned queue before applying it, listing for each item its position, title, duration, lane (useful goal, inspiring, or fun), theme, and scores, together with the per-goal minute totals, and SHALL provide interactive controls to switch mood mode and queue prioritization strategy directly within the preview header.

#### Scenario: Preview contents
- **WHEN** the user requests a preview
- **THEN** each queued video is shown with its lane (useful goal, inspiring, or fun), theme, and scores (including inspiring and fun), and the per-goal minute totals are shown

#### Scenario: Rebuild after change
- **WHEN** the user changes the mood mode while viewing a preview
- **THEN** the preview is rebuilt without re-scoring cached videos

#### Scenario: Rebuild after priority change
- **WHEN** the user switches queue priority from 'relevance' to 'most_popular' in the preview header
- **THEN** the preview immediately rebuilds using banded tier popularity sorting without re-scoring cached videos

