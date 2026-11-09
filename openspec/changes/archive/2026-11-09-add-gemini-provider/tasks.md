# Tasks

## 1. Manifest & Core Types

- [x] 1.1 Add `"https://generativelanguage.googleapis.com/*"` to `host_permissions` in `public/manifest.json` and verify manifest is valid JSON.
- [x] 1.2 Update `src/core/types.ts` to define `ScoringProvider = 'openrouter' | 'gemini'`, add `provider: ScoringProvider` to `Settings`, and specify Gemini default models (`gemini-2.5-flash` primary, `gemini-1.5-flash`, `gemini-2.5-flash-lite`, `gemini-2.5-pro` fallbacks). Verify TypeScript compiles with `npx tsc --noEmit`.

## 2. Storage & Multi-Provider Keys

- [x] 2.1 Update `src/background/storage.ts` to store and retrieve `geminiApiKey` and `openRouterApiKey` separately, and provide `getActiveApiKey()` returning the key for the configured provider.
- [x] 2.2 Add unit tests in `tests/storage.test.ts` verifying independent storage and retrieval of Gemini and OpenRouter API keys, ensuring switching providers preserves both keys.

## 3. AI Client & Request Pacing

- [x] 3.1 Update `src/background/openrouter.ts` to dynamically route chat completion requests to `https://generativelanguage.googleapis.com/v1beta/openai/chat/completions` when the provider is Gemini, applying `minIntervalMs = 4100` for Gemini (to comfortably satisfy the 15 RPM free-tier limit) vs `3100` for OpenRouter.
- [x] 3.2 Add unit tests in `tests/openrouter.test.ts` (or `ai-client.test.ts`) covering endpoint selection, authorization headers, interval spacing, and JSON-mode response handling for Google Gemini.

## 4. Orchestrator & Key Validation

- [x] 4.1 Update `TEST_API_KEY` in `src/background/orchestrator.ts` to validate Gemini keys against `https://generativelanguage.googleapis.com/v1beta/models?key={key}` and OpenRouter keys against `https://openrouter.ai/api/v1/key`.
- [x] 4.2 Update `GOAL_COPILOT_MESSAGE` in `src/background/orchestrator.ts` to use the active provider's key and configured model.
- [x] 4.3 Add unit tests in `tests/orchestrator.test.ts` verifying `TEST_API_KEY` and `GOAL_COPILOT_MESSAGE` behavior for both Gemini and OpenRouter providers.

## 5. Options & Sidepanel UI

- [x] 5.1 Update `src/options/index.ts` to implement smart key auto-detection on paste (`AIzaSy...` &rarr; Gemini, `sk-or-...` &rarr; OpenRouter), manual provider selector, and provider-specific model defaults.
- [x] 5.2 Update `src/options/index.ts` and `src/sidepanel/index.ts` UI strings, placeholders, and privacy disclosures to reflect the active provider rather than hardcoded "OpenRouter".
- [x] 5.3 Run full test suite (`npm test`) and extension build (`npm run build`) to verify all unit tests pass and the bundle builds cleanly.

