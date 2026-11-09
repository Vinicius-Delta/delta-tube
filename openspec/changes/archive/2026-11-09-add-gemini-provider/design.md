# Design: Google Gemini API Provider Support

## Context

DeltaTube currently uses `OpenRouterClient` in `src/background/openrouter.ts` to score videos in batches and power the Goal Copilot chat. All networking and settings assume an OpenRouter API key and OpenRouter model IDs. See `proposal.md` for user motivation.

## Goals / Non-Goals

**Goals:**
- Provide first-class support for Google Gemini API keys using Google's OpenAI-compatible endpoint (`https://generativelanguage.googleapis.com/v1beta/openai/chat/completions`).
- Enable seamless provider switching with independent key storage (`geminiApiKey` and `openRouterApiKey`).
- Smart key detection: auto-select provider and standard model defaults on key paste based on prefix.
- Enforce provider-appropriate request pacing (4100ms for Gemini to strictly respect the 15 RPM free-tier quota, 3100ms for OpenRouter).
- Adapt options UI, key testing endpoint, and sidepanel status labels to reflect the active provider.

**Non-Goals:**
- OAuth2/Google Identity authentication or Vertex AI service account tokens (API key-based usage is the standard for browser extension user-supplied credentials).
- Cross-provider fallback within a single scoring batch (model fallback continues to operate intra-provider to prevent unintended billing or routing).

## Decisions

### 1. Networking: Google's OpenAI-Compatible Endpoint vs Native REST
- **Decision**: Use `https://generativelanguage.googleapis.com/v1beta/openai/chat/completions` with `Authorization: Bearer <GEMINI_API_KEY>`.
- **Rationale**: Google officially supports standard OpenAI chat completions format, including `response_format: { type: "json_object" }` and system/user message arrays. This avoids maintaining two separate prompt serialization pipelines while communicating directly with Google.
- **Alternatives Considered**:
  - *Native REST (`/v1beta/models/...:generateContent`)*: Requires transforming messages to `contents[].parts[].text` and parsing nested candidates/parts. Unnecessary overhead when the OpenAI-compatible endpoint is available.

### 2. Storage & Provider State
- **Decision**: Update `Settings` in `src/core/types.ts` to include `provider: 'openrouter' | 'gemini'` (defaulting to `'openrouter'` or auto-detected). In `ScoreStore` (`src/background/storage.ts`), maintain separate storage keys `KEYS.OPENROUTER_API_KEY` and `KEYS.GEMINI_API_KEY`.
- **Rationale**: Retains the user's keys when switching back and forth between providers.
- **Alternatives Considered**:
  - *Single `apiKey` key in storage*: Would overwrite OpenRouter keys when experimenting with Gemini and vice versa.

### 3. Request Pacing & Rate Limit Management
- **Decision**: Dynamically select `minIntervalMs` based on active provider:
  - Gemini: 4100 ms (~14.6 req/min, comfortably under the 15 RPM free limit).
  - OpenRouter: 3100 ms (~19.3 req/min).
- **Rationale**: Prevents users hitting immediate 429 errors during 20-video batch scoring on Gemini free tier.

### 4. Smart Auto-Detection & Provider Defaults
- **Decision**:
  - Key starting with `AIzaSy` &rarr; sets `provider: 'gemini'`, defaults primary to `gemini-2.5-flash`, fallbacks to `['gemini-1.5-flash', 'gemini-2.5-flash-lite', 'gemini-2.5-pro']`.
  - Key starting with `sk-or-` &rarr; sets `provider: 'openrouter'`, defaults primary to `openrouter/free`, fallbacks to standard OpenRouter free list.
  - Manual dropdown in options page allows changing provider without altering keys.

### 5. Manifest Host Permissions
- **Decision**: Add `"https://generativelanguage.googleapis.com/*"` to `host_permissions` in `public/manifest.json`.

## Risks / Trade-offs

- **[Risk] Gemini OpenAI-compatible endpoint rate limit payloads**: Gemini might return 429 errors in either standard JSON or plain text.
  &rarr; *Mitigation*: The existing error handler in `chatCompletion` handles both structured JSON error objects and plain-text 429 bodies.
- **[Risk] Token context limits for large video batches**:
  &rarr; *Mitigation*: DeltaTube batches 20 video title/channel/description snippets (~2-4k tokens), which is well within Gemini's 1M+ context window.

