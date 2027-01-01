# Spec Delta

## ADDED Requirements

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

## MODIFIED Requirements

### Requirement: Disclose data sharing
The options page SHALL state that video titles, channels, description excerpts, and goal descriptions are sent to the active provider (OpenRouter or Google Gemini) and its model providers, which may log them according to their terms. It SHALL also state that, when a YouTube API key is configured, video ids are sent to the YouTube Data API with that key.

#### Scenario: Viewing provider settings
- **WHEN** the user opens the scoring provider settings
- **THEN** the data-sharing notice is visible reflecting the active provider

#### Scenario: Viewing the YouTube API notice
- **WHEN** the user opens Options
- **THEN** the data-sharing notice says that video ids are sent to the YouTube Data API when a key is configured
