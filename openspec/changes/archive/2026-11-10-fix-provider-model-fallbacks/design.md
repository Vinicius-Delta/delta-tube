# Design: Provider Model Fallback Isolation

## Context

DeltaTube supports two AI providers for video scoring: **Google Gemini** (via its OpenAI-compatible endpoint at `generativelanguage.googleapis.com`) and **OpenRouter** (via `openrouter.ai`).

Currently, `ScoreStore.getSettings()` in `src/background/storage.ts` unconditionally merges `defaultSettings.fallbackModels` (an array of OpenRouter free models including `liquid/lfm-2.5-2.6b:free`) into the returned `fallbackModels` array, regardless of whether `provider` is `'gemini'` or `'openrouter'`. Furthermore, `runScoringJob` does not validate or sanitize candidate models against the active provider's endpoint before querying. When a Gemini scoring call fails, the fallback loop attempts every model in sequence, ultimately querying Google's API with `liquid/lfm-2.5-2.6b:free` and failing with a 404 error from Google's `ModelService`.

See `proposal.md` for motivation and background.

## Goals / Non-Goals

**Goals:**
- Guarantee that model fallback lists are strictly isolated per provider at both the storage/settings layer and the execution layer.
- Ensure `ScoreStore.getSettings()` defaults `primaryModel` and `fallbackModels` according to the active provider (`defaultGeminiSettings` for Gemini, `defaultOpenRouterSettings` for OpenRouter).
- Add runtime model filtering in `runScoringJob` so foreign provider models are stripped before dispatching API requests.
- Update `defaultGeminiSettings` with active, stable Gemini model identifiers.
- Ensure the Options UI cleanly synchronizes model inputs when switching providers.

**Non-Goals:**
- Creating a separate storage key structure for all settings per provider (maintaining current `Settings` shape with `provider` discriminator).
- Introducing dynamic model list fetching from remote provider APIs during runtime scoring.

## Decisions

### Decision 1: Branch Default Model Resolution in `ScoreStore.getSettings`

- **Choice**: In `src/background/storage.ts`, determine `provider = saved?.provider ?? defaultSettings.provider` first.
  - If `provider === 'gemini'`, resolve default primary to `defaultGeminiSettings.primaryModel` and merge saved fallbacks with `defaultGeminiSettings.fallbackModels`.
  - If `provider === 'openrouter'`, resolve default primary to `defaultOpenRouterSettings.primaryModel` and merge saved fallbacks with `defaultOpenRouterSettings.fallbackModels`.
- **Rationale**: Keeps `storage.ts` backward compatible while preventing OpenRouter models from ever entering `getSettings()` when Gemini is selected.
- **Alternatives Considered**:
  - *Hardcoding fallbacks only in `types.ts`*: Leaves saved contaminated arrays in users' `storage.local` unaddressed.
  - *Per-provider settings trees*: Breaking change to `Settings` interface and storage format.

### Decision 2: Runtime Provider Model Compatibility Filter

- **Choice**: Introduce `isModelCompatibleWithProvider(model: string, provider: ScoringProvider): boolean` in `src/background/openrouter.ts`.
  - For `gemini`: Exclude models containing OpenRouter vendor prefixes (`liquid/`, `nvidia/`, `openrouter/`) or `:free` suffixes.
  - For `openrouter`: Exclude bare Gemini models that lack the `google/` vendor prefix (e.g. `gemini-1.5-flash` instead of `google/gemini-1.5-flash`).
  - In `runScoringJob`, filter `models = models.filter(m => isModelCompatibleWithProvider(m, provider))`. If empty, fallback to the provider's default models list.
- **Rationale**: Defense-in-depth: even if a user has legacy corrupted storage or manually types an OpenRouter model into Gemini fallback settings, DeltaTube will not attempt to send it to Google Gemini.
- **Alternatives Considered**:
  - *Rely solely on UI validation*: Does not protect existing installations or background orchestrator calls.

### Decision 3: Update Default Gemini Models

- **Choice**: Update `defaultGeminiSettings` in `src/core/types.ts`:
  - `primaryModel: 'gemini-3.8-flash'`
  - `fallbackModels: ['gemini-3.5-flash-lite', 'gemini-3.6-flash', 'gemini-3.1-pro-preview', 'gemini-2.5-flash-lite']`
  - Added retired models (`gemini-1.5-flash`, `gemini-1.5-pro`, `gemini-1.5-flash-8b`, `gemini-2.0-flash`, `gemini-2.5-flash`) to `LEGACY_REMOVED_MODELS` in `storage.ts`.
  - Added live model validation in `runScoringJob` via `ModelService.ListModels` (`fetchGeminiAvailableModels`) so only active models with `generateContent` support in the user's project are queried.
- **Rationale**: Google retired the Gemini 1.5 and 2.0 families, resulting in 404 errors for projects attempting to use `gemini-1.5-pro` or `gemini-1.5-flash`. The active lineup is spearheaded by `gemini-3.8-flash` and `gemini-3.5-flash-lite`. Dynamic discovery cross-references the live API catalog directly.

### Decision 4: Synchronize Model Inputs on Provider Switch in Options

- **Choice**: In `src/options/index.ts`, when switching between OpenRouter and Gemini (via `#provider-select` or key prefix auto-detection), update `draftSettings.primaryModel` and `draftSettings.fallbackModels` to the target provider's presets, stripping any foreign models from the textarea.
- **Rationale**: Prevents users from accidentally carrying over OpenRouter free models into Gemini configuration when saving options.

## Risks / Trade-offs

- **[Risk] User has custom tuned Gemini models (e.g. `tunedModels/my-model`)**
  &rarr; *Mitigation*: The compatibility filter specifically blacklists known OpenRouter patterns (`:free`, `liquid/`, `nvidia/`, `openrouter/`, `meta-llama/`) rather than requiring a strict `^gemini-` prefix.
- **[Risk] Existing installations have OpenRouter models saved in their Gemini settings**
  &rarr; *Mitigation*: The runtime filter in `runScoringJob` and provider-aware filter in `ScoreStore.getSettings` automatically sanitize the fallback list on load.

