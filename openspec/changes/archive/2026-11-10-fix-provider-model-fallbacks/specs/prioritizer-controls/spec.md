# Spec Delta: Prioritizer Controls

## MODIFIED Requirements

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

