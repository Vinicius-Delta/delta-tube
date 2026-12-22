# Video Scoring Specification

## Purpose

Judges each Watch Later video against the user's goals and taste, producing a theme label, per-goal relevance, and a fun score that the sequencer can rank on.

## Requirements

### Requirement: Produce a score record per video
For each video the system SHALL produce a score record containing: a short theme label, a relevance score from 0 to 10 for every configured goal, an inspiring score from 0 to 10, and a fun score from 0 to 10.

#### Scenario: Video relevant to one goal
- **WHEN** the user has goals "backend/Rust", "Japanese", and "fitness" and a video is a Rust async tutorial
- **THEN** its record has a theme label, relevance near the top of the scale for "backend/Rust", low relevance for the other goals, an inspiring score, and a fun score

#### Scenario: Video relevant to several goals
- **WHEN** a video relates to two goals
- **THEN** its record carries a meaningful relevance score for each of those goals

#### Scenario: Inspiring video unrelated to specific goals
- **WHEN** a video is a documentary or creative essay that sparks awe or motivation without matching a specific goal
- **THEN** its record carries a high inspiring score alongside its theme, goal relevance scores, and fun score

### Requirement: Score using an OpenRouter model
The system SHALL obtain scores from an AI chat model (OpenRouter or Google Gemini) chosen by the user, using the user's configured provider API key, sending only video id, title, channel, duration, description excerpt, and the user's goal descriptions via an OpenAI-compatible chat completions interface.

#### Scenario: No API key configured
- **WHEN** the user requests scoring without an active API key configured
- **THEN** no request is sent and the user is directed to the options page to add a key

#### Scenario: Scoring with Google Gemini
- **WHEN** Google Gemini is the active provider and a valid Gemini key is configured
- **THEN** scoring requests are sent to the Google Generative Language OpenAI-compatible endpoint with the user's selected Gemini model

### Requirement: Batch videos per request
The system SHALL score multiple videos per request, with a configurable batch size (default 20), so that scoring 100 new videos requires on the order of 5 requests.

#### Scenario: Initial scoring of a large list
- **WHEN** 100 unscored videos are scored with batch size 20
- **THEN** the system sends 5 scoring requests

### Requirement: Cache scores per video
The system SHALL persist score records locally keyed by video id and SHALL only score videos without a valid cached record containing numeric relevance, inspiring, and fun scores. Cached records SHALL be invalidated when the user's goal set or goal descriptions change, or when a cached record lacks an inspiring score.

#### Scenario: Rescoring after adding videos
- **WHEN** 100 videos are cached and 3 new videos were added to Watch Later
- **THEN** only the 3 new videos are sent for scoring

#### Scenario: Goals edited
- **WHEN** the user adds a new goal
- **THEN** cached records are treated as stale and all videos are rescored on the next scoring run

#### Scenario: Legacy cached record without inspiring score
- **WHEN** a cached video record was created before the inspiring pillar existed and lacks a numeric inspiring score
- **THEN** the record is treated as pending and rescored on the next scoring run

### Requirement: Manual overrides take precedence
The system SHALL persist user overrides per video separately from model scores (covering theme, per-goal relevance, inspiring, and fun) and SHALL use an overridden value instead of the model value wherever scores are consumed. Overrides SHALL survive rescoring; a relevance override SHALL be dropped only when its goal is deleted.

#### Scenario: Rescoring after goal edit
- **WHEN** a video has a fun override of 9 and an inspiring override of 8 and goals are edited, causing rescoring
- **THEN** the new model scores are stored and the effective fun score remains 9 and effective inspiring score remains 8

#### Scenario: Goal deleted
- **WHEN** a video has a relevance override for goal G2 and G2 is deleted
- **THEN** that relevance override is removed and other overrides remain

### Requirement: Validate model output
The system SHALL validate every model response against the expected record structure and value ranges and SHALL never store an invalid record.

#### Scenario: Malformed response for a batch
- **WHEN** a batch response is not valid or omits some videos
- **THEN** the valid records are stored and the remaining videos are retried in smaller batches, down to single videos

#### Scenario: Persistently unscorable video
- **WHEN** a single video still cannot be scored after retries
- **THEN** the video is marked unscored, excluded from the queue, and listed to the user as unscored

### Requirement: Fall back across configured models
The system SHALL try the user's configured fallback models in order when the primary model is unavailable or rejects the request. The system SHALL only query models compatible with the active scoring provider and SHALL NOT dispatch requests to foreign provider models (e.g., OpenRouter-specific free models shall never be queried against Google Gemini endpoints).

#### Scenario: Primary free model removed
- **WHEN** the primary model returns a model-unavailable error
- **THEN** the system retries the batch with the next configured model compatible with the active provider

#### Scenario: Foreign provider model excluded from fallback chain
- **WHEN** Google Gemini is the active provider and the configured fallback list contains OpenRouter model identifiers
- **THEN** the system skips or discards the OpenRouter model identifiers and does not send them to the Google Gemini API endpoint

### Requirement: Respect rate limits
The system SHALL stay within provider rate limits by spacing requests appropriately for the active provider (e.g. 4100ms for Gemini, 3100ms for OpenRouter) and, on a rate-limit response, SHALL stop the run, keep all records already obtained, and report that scoring can resume later.

#### Scenario: Daily limit reached mid-run
- **WHEN** a rate-limit response is received after 3 of 5 batches
- **THEN** records from the 3 batches are kept, the run stops, and the user is told how many videos remain unscored

#### Scenario: Gemini free tier request spacing
- **WHEN** scoring batches using the Google Gemini provider
- **THEN** requests are dispatched with at least 4100ms between calls to avoid exceeding the 15 RPM free-tier limit

### Requirement: Abortable scoring run with request timeout
The system SHALL support cancelling an active scoring run via an abort signal, preserving all scores saved before cancellation, and SHALL enforce a per-request network timeout on model calls.

#### Scenario: Cancellation mid-run
- **WHEN** an abort signal is triggered during a multi-batch scoring run
- **THEN** the active request aborts, no subsequent batches are dispatched, and saved scores are preserved
