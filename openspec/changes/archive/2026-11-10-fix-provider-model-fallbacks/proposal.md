# Proposal: Fix Provider Model Fallback Cross-Contamination

## Why

When scoring videos using the Google Gemini provider, the scoring job can fail with a 404 error from Google's Generative Language API (`models/liquid/lfm-2.5-2.6b:free is not found for API version v1main`). This occurs because OpenRouter fallback models (such as `liquid/lfm-2.5-2.6b:free`) leak into the active model fallback list when Google Gemini is selected as the scoring provider.

DeltaTube must isolate model defaults and fallback chains by provider so that Gemini requests only use valid Gemini model identifiers, and OpenRouter requests only use OpenRouter model identifiers.

## What Changes

- **Provider-Aware Settings Defaults**: Update `ScoreStore.getSettings()` in `src/background/storage.ts` to branch default `primaryModel` and `fallbackModels` based on the active `provider` (`gemini` vs `openrouter`), rather than unconditionally merging `defaultSettings.fallbackModels` (which contains OpenRouter free models).
- **Cross-Provider Model Filtering**: In `runScoringJob` (`src/background/openrouter.ts`), sanitize and filter the active `models` list against the active `provider` (e.g. discard models with `:free` suffixes or OpenRouter vendor prefixes when the provider is `gemini`).
- **Options UI Provider Switching**: Ensure switching providers in Options (`src/options/index.ts`) completely synchronizes primary and fallback model lists to the selected provider's presets without carrying over incompatible models from the previously selected provider.
- **Update Gemini Model Presets**: Update `defaultGeminiSettings` in `src/core/types.ts` to ensure the default primary and fallback models use currently supported Gemini model IDs (such as `gemini-1.5-flash`, `gemini-2.0-flash`, `gemini-2.5-flash-lite`, etc.).

## Capabilities

### Modified Capabilities
- `video-scoring`: Fallback model execution must only dispatch requests to models compatible with the active provider, never querying Google Gemini with OpenRouter model identifiers or vice versa.
- `prioritizer-controls`: Provider configuration and settings retrieval must maintain provider-isolated model defaults and fallback lists.

## Impact

- `src/background/storage.ts`: `ScoreStore.getSettings()` branches default model resolution on `provider`.
- `src/background/openrouter.ts`: `runScoringJob()` filters candidate models by provider before scoring attempts.
- `src/core/types.ts`: `defaultGeminiSettings` presets and type definitions.
- `src/options/index.ts`: UI provider change handlers and auto-detect logic clean fallback inputs.
- `tests/storage.test.ts`, `tests/ai-client.test.ts`, `tests/options.test.ts`: Updated unit and integration tests verifying provider model isolation.

