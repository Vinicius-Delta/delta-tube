# Proposal: Add Google Gemini API Provider Support

## Why

Currently, DeltaTube only supports OpenRouter for video scoring and Goal Copilot. While OpenRouter provides access to multiple models, many users prefer directly using their Google Gemini API keys (e.g. `gemini-2.5-flash`), taking advantage of generous free-tier limits, lower latency, and Google's official OpenAI-compatible endpoint without third-party proxy intermediaries.

Adding native compatibility for Google Gemini via its OpenAI-compatible endpoint allows users to supply a Gemini API key alongside or in place of an OpenRouter key, with smart key auto-detection, provider-specific model defaults, and tailored request pacing.

## What Changes

- Add Google Gemini as a supported scoring provider using Google's OpenAI-compatible endpoint (`https://generativelanguage.googleapis.com/v1beta/openai/chat/completions`).
- Update `manifest.json` host permissions to include `https://generativelanguage.googleapis.com/*`.
- Support storing both `geminiApiKey` and `openRouterApiKey` in extension local storage, with an active `provider` setting (`'gemini' | 'openrouter'`).
- Implement smart key detection: pasting an `AIzaSy...` key auto-selects Google Gemini and configures standard Gemini models (`gemini-2.5-flash` primary with fallbacks), while `sk-or-...` auto-selects OpenRouter. Manual provider override is also available.
- Implement provider-aware request pacing: 4100ms interval for Gemini (to comfortably stay within the 15 RPM free-tier limit) vs 3100ms for OpenRouter.
- Update `TEST_API_KEY` to validate Gemini keys against `https://generativelanguage.googleapis.com/v1beta/models?key={key}` (or models endpoint).
- Update Goal Copilot to query the active provider and model.
- Generalize UI strings and data-sharing disclosures across the options page and sidepanel to reflect the active provider.

## Capabilities

### New Capabilities
<!-- None: uses existing capabilities with modified provider flexibility -->

### Modified Capabilities
- `video-scoring`: Generalize model scoring and rate limit handling from OpenRouter-only to multi-provider (OpenRouter and Google Gemini via OpenAI-compatible endpoint).
- `prioritizer-controls`: Update scoring provider configuration, data-sharing disclosures, key validation, and Goal Copilot to support provider selection and Google Gemini.

## Impact

- **Manifest**: `public/manifest.json` adds `https://generativelanguage.googleapis.com/*` to `host_permissions`.
- **Core Types & Storage**: `src/core/types.ts` adds provider type; `src/background/storage.ts` adds `geminiApiKey` and `provider` storage.
- **AI Client**: `src/background/openrouter.ts` (or generalized AI client) branches endpoint URL, headers, and request pacing by active provider.
- **Background Orchestrator**: `src/background/orchestrator.ts` tests and routes scoring and Copilot messages according to active provider.
- **UI**: Options page (`src/options/index.ts`) and Sidepanel (`src/sidepanel/index.ts`) adapt labels, key inputs, and notices dynamically.

