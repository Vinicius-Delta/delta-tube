# Prioritizer Controls Specification

## Purpose

Gives the user control over how their Watch Later list is prioritized and a safe preview-then-apply flow before the real list is reordered.

## Requirements

### Requirement: Configure goals and weights
The system SHALL let the user add, edit, reorder, and remove goals, each with a name, a free-text description, and a weight. Weights SHALL default to equal and SHALL be shown as percentages of the total.

#### Scenario: New goal defaults
- **WHEN** the user has two goals with equal weights and adds a third
- **THEN** all three goals are shown at about 33% each

#### Scenario: No goals configured
- **WHEN** the user tries to build a queue with no goals
- **THEN** the system does not build a queue and asks the user to add at least one goal

### Requirement: Configure scoring provider
The system SHALL let the user enter an OpenRouter API key, a primary model id, an ordered list of fallback model ids, and a batch size. The API key SHALL be stored only in the extension's local storage and SHALL never be displayed in full after saving.

#### Scenario: Saved key display
- **WHEN** the user reopens the options page after saving a key
- **THEN** the key is shown masked

### Requirement: Disclose data sharing
The options page SHALL state that video titles, channels, description excerpts, and goal descriptions are sent to OpenRouter and its model providers, which may log them.

#### Scenario: Viewing provider settings
- **WHEN** the user opens the scoring provider settings
- **THEN** the data-sharing notice is visible

### Requirement: Configure queue parameters
The system SHALL let the user select the mood mode (Focus, Balanced, Chill) and set K, the relevance threshold, and the fun threshold, with defaults Balanced, 25, 5, and 6.

#### Scenario: Changing mode
- **WHEN** the user switches from Balanced to Chill
- **THEN** the next preview is built with the Chill rhythm

### Requirement: Configure apply pacing
The system SHALL let the user choose the delay between consecutive moves during apply from presets Fast (about 0.4 s), Moderate (about 1 s), and Slow (about 2.5 s), defaulting to Moderate.

#### Scenario: Default pacing
- **WHEN** the user has never changed the pacing setting
- **THEN** apply uses the Moderate delay between moves

#### Scenario: Slow pacing selected
- **WHEN** the user selects Slow and applies a queue
- **THEN** consecutive moves are separated by about 2.5 seconds

### Requirement: Manually override scores in the preview
The system SHALL let the user edit a previewed video's fun score, its relevance score for any goal, and its theme label. Saving an edit SHALL rebuild the preview using the overridden values.

#### Scenario: Raising a fun score
- **WHEN** the user changes a video's fun score from 4 to 9 in the preview
- **THEN** the preview is rebuilt and the video becomes eligible for fun slots

#### Scenario: Reverting an override
- **WHEN** the user clears an override on a video
- **THEN** the model-produced value is used again and the preview is rebuilt

#### Scenario: Overridden values are visible
- **WHEN** a video in the preview has an overridden score
- **THEN** the preview marks that value as manually set

### Requirement: Preview before apply
The system SHALL show the planned queue before applying it, listing for each item its position, title, duration, lane (useful goal or fun), theme, and scores, together with the per-goal minute totals.

#### Scenario: Preview contents
- **WHEN** the user requests a preview
- **THEN** each queued video is shown with its lane, theme, and scores, and the per-goal minute totals are shown

#### Scenario: Rebuild after change
- **WHEN** the user changes the mood mode while viewing a preview
- **THEN** the preview is rebuilt without re-scoring cached videos

### Requirement: Explicit apply
The system SHALL reorder Watch Later only when the user explicitly confirms Apply from a displayed preview, and SHALL show apply progress with a cancel control.

#### Scenario: Preview without apply
- **WHEN** the user views a preview and closes it without applying
- **THEN** the Watch Later order is unchanged

### Requirement: Show scoring status and stop control
The system SHALL show how many videos are scored, unscored, and pending, any scoring errors or rate-limit stops, an interactive control to stop an in-progress scoring run, and the list of cleanup candidates with links to each video.

#### Scenario: Rate limit stop
- **WHEN** a scoring run stopped due to a rate limit
- **THEN** the user sees how many videos remain unscored and can resume scoring later

#### Scenario: Stopping an active scoring run
- **WHEN** scoring is active and the user clicks Stop Scoring
- **THEN** the in-flight scoring run halts immediately, already-scored videos remain saved, and the stop control disappears

