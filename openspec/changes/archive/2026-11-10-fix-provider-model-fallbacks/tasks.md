# Tasks

## 1. Core Model Presets and Storage Resolution

- [x] 1.1 Update `defaultGeminiSettings` in `src/core/types.ts` to provide stable, universally accessible Gemini models (primary: `gemini-3.8-flash`, fallbacks: `gemini-3.5-flash-lite`, `gemini-3.6-flash`, `gemini-3.1-pro-preview`, `gemini-2.5-flash-lite`) and verify TypeScript compilation with `npx tsc --noEmit`
- [x] 1.2 Update `ScoreStore.getSettings()` in `src/background/storage.ts` to branch default `primaryModel` and `fallbackModels` based on the active `provider` (`gemini` vs `openrouter`), preventing OpenRouter defaults from leaking into Gemini configurations, and verify with unit tests in `tests/storage.test.ts`

## 2. Runtime Model Compatibility Filtering

- [x] 2.1 Implement `isModelCompatibleWithProvider` and sanitize candidate models in `runScoringJob` (`src/background/openrouter.ts`) so OpenRouter-specific model strings (`:free` suffix, vendor prefixes like `liquid/`, `nvidia/`, `openrouter/`) are never dispatched to Google Gemini, and verify with unit tests in `tests/ai-client.test.ts`

## 3. Options UI Synchronization & Full Test Suite

- [x] 3.1 Update provider switching and key prefix auto-detection in `src/options/index.ts` to cleanly reset both primary and fallback model inputs to the target provider's presets, and verify with unit tests in `tests/options.test.ts`
- [x] 3.2 Run the full test suite (`npm test`) and production bundle build (`npm run build`) to ensure all unit and integration tests pass cleanly

