# Spec Delta: Prioritizer Controls

## MODIFIED Requirements

### Requirement: Configure scoring provider
The system SHALL let the user select between supported AI providers (OpenRouter or Google Gemini), enter a provider API key, choose a primary model id, an ordered list of fallback model ids, and a batch size. The system SHALL automatically detect the provider from known key prefixes (e.g. AIzaSy for Google Gemini, sk-or- for OpenRouter) when pasted, while allowing manual override. API keys SHALL be stored only in the extension's local storage and SHALL never be displayed in full after saving.

#### Scenario: Saved key display
- **WHEN** the user reopens the options page after saving a key
- **THEN** the key is shown masked

#### Scenario: Key prefix auto-detection
- **WHEN** the user enters an API key starting with "AIzaSy"
- **THEN** the active provider automatically switches to Google Gemini and sets standard Gemini default models

#### Scenario: Testing configured key
- **WHEN** the user clicks Test Key with Google Gemini active
- **THEN** the system verifies the key against Google's models endpoint and displays a status indication

### Requirement: Disclose data sharing
The options page SHALL state that video titles, channels, description excerpts, and goal descriptions are sent to the active provider (OpenRouter or Google Gemini) and its model providers, which may log them according to their terms.

#### Scenario: Viewing provider settings
- **WHEN** the user opens the scoring provider settings
- **THEN** the data-sharing notice is visible reflecting the active provider

### Requirement: Goals and weights chat copilot
The options page SHALL provide a conversational Goal Copilot interface alongside the manual goal cards. When the user sends a message describing their viewing preferences or adjustments, the system SHALL invoke the active scoring provider (OpenRouter or Google Gemini) to generate a conversational explanation and an optional structured goal proposal.

#### Scenario: Copilot session initialization
- **WHEN** the user opens the options page
- **THEN** the copilot initializes a fresh chat session displaying a greeting that summarizes the currently active goals and weights, without loading previous chat logs.

#### Scenario: Copilot without configured API key
- **WHEN** the user accesses the copilot without an active API key configured
- **THEN** the copilot message area displays an alert informing the user to enter and test an API key before chatting, while leaving manual goal configuration available.

