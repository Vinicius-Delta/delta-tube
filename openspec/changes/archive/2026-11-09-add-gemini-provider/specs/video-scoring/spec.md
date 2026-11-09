# Spec Delta: Video Scoring

## MODIFIED Requirements

### Requirement: Score using an OpenRouter model
The system SHALL obtain scores from an AI chat model (OpenRouter or Google Gemini) chosen by the user, using the user's configured provider API key, sending only video id, title, channel, duration, description excerpt, and the user's goal descriptions via an OpenAI-compatible chat completions interface.

#### Scenario: No API key configured
- **WHEN** the user requests scoring without an active API key configured
- **THEN** no request is sent and the user is directed to the options page to add a key

#### Scenario: Scoring with Google Gemini
- **WHEN** Google Gemini is the active provider and a valid Gemini key is configured
- **THEN** scoring requests are sent to the Google Generative Language OpenAI-compatible endpoint with the user's selected Gemini model

### Requirement: Respect rate limits
The system SHALL stay within provider rate limits by spacing requests appropriately for the active provider (e.g. 4100ms for Gemini, 3100ms for OpenRouter) and, on a rate-limit response, SHALL stop the run, keep all records already obtained, and report that scoring can resume later.

#### Scenario: Daily limit reached mid-run
- **WHEN** a rate-limit response is received after 3 of 5 batches
- **THEN** records from the 3 batches are kept, the run stops, and the user is told how many videos remain unscored

#### Scenario: Gemini free tier request spacing
- **WHEN** scoring batches using the Google Gemini provider
- **THEN** requests are dispatched with at least 4100ms between calls to avoid exceeding the 15 RPM free-tier limit

