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
The system SHALL let the user select between supported AI providers (OpenRouter or Google Gemini), enter a provider API key, choose a primary model id, an ordered list of fallback model ids, and a batch size. The system SHALL automatically detect the provider from known key prefixes (e.g. AIzaSy for Google Gemini, sk-or- for OpenRouter) when pasted, while allowing manual override. API keys SHALL be stored only in the extension's local storage and SHALL never be displayed in full after saving. Settings retrieval and provider switching SHALL maintain provider-isolated model defaults, preventing OpenRouter default fallbacks from leaking into Google Gemini configuration and vice-versa.

#### Scenario: Saved key display
- **WHEN** the user reopens the options page after saving a key
- **THEN** the key is shown masked

#### Scenario: Key prefix auto-detection
- **WHEN** the user enters an API key starting with "AIzaSy"
- **THEN** the active provider automatically switches to Google Gemini and sets standard Gemini default models

#### Scenario: Testing configured key
- **WHEN** the user clicks Test Key with Google Gemini active
- **THEN** the system verifies the key against Google's models endpoint and displays a status indication

#### Scenario: Switching providers resets default models cleanly
- **WHEN** the user switches between OpenRouter and Google Gemini in Options
- **THEN** the fallback models list is updated to the selected provider's supported presets without appending the opposing provider's defaults

#### Scenario: Settings retrieval defaults based on active provider
- **WHEN** settings are loaded from storage and provider is Google Gemini
- **THEN** unconfigured or default fallback models resolve to Gemini model presets rather than OpenRouter models

### Requirement: Disclose data sharing
The options page SHALL state that video titles, channels, description excerpts, and goal descriptions are sent to the active provider (OpenRouter or Google Gemini) and its model providers, which may log them according to their terms. It SHALL also state that, when a YouTube API key is configured, video ids are sent to the YouTube Data API with that key.

#### Scenario: Viewing provider settings
- **WHEN** the user opens the scoring provider settings
- **THEN** the data-sharing notice is visible reflecting the active provider

#### Scenario: Viewing the YouTube API notice
- **WHEN** the user opens Options
- **THEN** the data-sharing notice says that video ids are sent to the YouTube Data API when a key is configured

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

### Requirement: Configure apply pacing
The system SHALL let the user choose the delay between consecutive moves during apply from presets Fast (about 0.4 s), Moderate (about 1 s), and Slow (about 2.5 s), defaulting to Moderate.

#### Scenario: Default pacing
- **WHEN** the user has never changed the pacing setting
- **THEN** apply uses the Moderate delay between moves

#### Scenario: Slow pacing selected
- **WHEN** the user selects Slow and applies a queue
- **THEN** consecutive moves are separated by about 2.5 seconds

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

### Requirement: Goals and weights chat copilot
The options page SHALL provide a conversational Goal Copilot interface alongside the manual goal cards. When the user sends a message describing their viewing preferences or adjustments, the system SHALL invoke the active scoring provider (OpenRouter or Google Gemini) to generate a conversational explanation and an optional structured goal proposal.

#### Scenario: Copilot session initialization
- **WHEN** the user opens the options page
- **THEN** the copilot initializes a fresh chat session displaying a greeting that summarizes the currently active goals and weights, without loading previous chat logs.

#### Scenario: Copilot without configured API key
- **WHEN** the user accesses the copilot without an active API key configured
- **THEN** the copilot message area displays an alert informing the user to enter and test an API key before chatting, while leaving manual goal configuration available.

### Requirement: Goal proposal diff preview and staging
When the copilot proposes changes to goals or weights, the system SHALL render an interactive proposal card inside the chat message displaying the diff, rescoring implications, and explicit Apply and Discard controls.

#### Scenario: Weight-only rebalance proposal
- **WHEN** the copilot proposes changes that adjust only goal weights without altering goal identifiers or descriptions
- **THEN** the proposal card indicates that no video re-scoring is required and provides an Apply button.

#### Scenario: Goal modification or addition proposal
- **WHEN** the copilot proposes adding a new goal, removing a goal, or rewording a goal's description
- **THEN** the proposal card warns that applying the change will require re-scoring unscored videos.

#### Scenario: Applying a proposed diff
- **WHEN** the user clicks Apply on a proposed diff card
- **THEN** the proposed goals and weights replace the active draft goals, the manual goal list updates immediately in dual view, and the card marks itself as applied.

#### Scenario: Discarding a proposed diff
- **WHEN** the user clicks Discard on a proposed diff card
- **THEN** the active draft goals remain unchanged and the proposal card marks itself as discarded.

### Requirement: Extension action launch behavior
When the user clicks the extension toolbar action button, the system SHALL open the DeltaTube side panel in the current browser window and ensure a YouTube Watch Later playlist page (`https://www.youtube.com/playlist?list=WL`) is open and active in that same window. If a Watch Later tab is already open in the window, the system SHALL activate that tab; otherwise, it SHALL create a new active tab navigated to the Watch Later playlist URL.

#### Scenario: Watch Later tab already open in current window
- **WHEN** the user clicks the extension action button and the current window already contains at least one tab on the YouTube Watch Later playlist (`https://www.youtube.com/playlist?list=WL`)
- **THEN** the system opens the side panel in the current window and switches active focus to the existing Watch Later tab without creating a new tab

#### Scenario: Watch Later tab not open in current window
- **WHEN** the user clicks the extension action button and no tab in the current window is on the YouTube Watch Later playlist
- **THEN** the system opens the side panel in the current window and creates a new active tab navigated to `https://www.youtube.com/playlist?list=WL`

### Requirement: Configure YouTube API key
The options page SHALL let the user save, test, replace and remove an optional YouTube Data API key, separate from the scoring provider key. A saved key SHALL only be shown masked and SHALL never be exposed to the YouTube page or to exported files.

#### Scenario: Saving a key
- **WHEN** the user enters a YouTube API key and saves
- **THEN** the key is stored in the browser and shown masked as configured

#### Scenario: Testing a key
- **WHEN** the user tests a key
- **THEN** the system makes one small request to the YouTube Data API and shows whether it was accepted or why it was refused

#### Scenario: Removing a key
- **WHEN** the user removes the key
- **THEN** no further request is sent to the YouTube Data API and saved excerpts are kept

#### Scenario: No key
- **WHEN** no YouTube API key is configured
- **THEN** scoring, the queue and the map remain usable and Options explains what the key adds
