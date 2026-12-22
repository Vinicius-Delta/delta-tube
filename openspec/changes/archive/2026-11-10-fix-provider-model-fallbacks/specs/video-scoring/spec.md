# Spec Delta: Video Scoring

## MODIFIED Requirements

### Requirement: Fall back across configured models
The system SHALL try the user's configured fallback models in order when the primary model is unavailable or rejects the request. The system SHALL only query models compatible with the active scoring provider and SHALL NOT dispatch requests to foreign provider models (e.g., OpenRouter-specific free models shall never be queried against Google Gemini endpoints).

#### Scenario: Primary free model removed
- **WHEN** the primary model returns a model-unavailable error
- **THEN** the system retries the batch with the next configured model compatible with the active provider

#### Scenario: Foreign provider model excluded from fallback chain
- **WHEN** Google Gemini is the active provider and the configured fallback list contains OpenRouter model identifiers
- **THEN** the system skips or discards the OpenRouter model identifiers and does not send them to the Google Gemini API endpoint

