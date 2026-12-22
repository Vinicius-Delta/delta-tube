# Design

## Context

DeltaTube currently models Watch Later prioritization with two pillars:
- **Useful (`useful`)**: Goal-indexed relevance scores (`relevance: Record<goalId, number>`), distributed by weighted goal minute deficits.
- **Fun (`fun`)**: A single 0–10 entertainment score (`fun: number`).

Expanding to three pillars (`useful`, `inspiring`, `fun`) affects the core data structures (`src/core/types.ts`), LLM prompt generation and response validation (`src/core/scoring-prompt.ts`), score merging/caching (`src/core/scores.ts`, `src/background/storage.ts`), the deterministic sequencer (`src/core/sequencer.ts`), and both UI surfaces (`src/sidepanel/index.ts`, `src/options/index.ts`). See `proposal.md` for motivation.

## Goals / Non-Goals

**Goals:**
- Introduce `inspiring` as a standalone 0–10 score dimension with minimal friction (no extra setup required from the user beyond existing goals).
- Preserve deterministic, banded-tier sequencing and proportional goal minute crediting (any queued video—regardless of which lane picked it—continues to credit minutes to any goal where `relevance >= relevanceThreshold`).
- Ensure backward-compatible storage handling when existing 2-pillar score caches are encountered.

**Non-Goals:**
- Sub-goals or weighted sub-lanes inside `inspiring` or `fun`.
- Adding new mood modes beyond `Focus`, `Balanced`, and `Chill`.

## Decisions

### 1. Standalone 0–10 `inspiring` Score vs. Goal-Tagged Pillars
- **Decision**: Represent `inspiring` as a top-level integer `0..10` on `ScoreRecord` (`score.inspiring`), parallel to `score.fun`, with a configurable `inspiringThreshold` (default `6`) in `Settings` and `inspiring?: number` in `Override`.
- **Rationale**: Inspiring videos (creative craftsmanship, big ideas, philosophy, motivation, documentaries) often cut across or sit outside utilitarian skill goals. Scoring `inspiring` via a universal rubric in `buildScoringPrompt` keeps user onboarding simple while giving those videos a dedicated queue lane.
- **Alternatives Considered**: Tagging user goals as either "useful" or "inspiring" (rejected: forces users to author goals for serendipitous inspiration).

### 2. Mood Mode Slot Rhythms
- **Decision**:
  - `Focus`: `['useful', 'useful', 'useful', 'inspiring', 'fun']` (`U U U I F` — 3:1:1)
  - `Balanced`: `['useful', 'useful', 'inspiring', 'fun']` (`U U I F` — 2:1:1)
  - `Chill`: `['useful', 'inspiring', 'fun', 'fun']` (`U I F F` — 1:1:2)
- **Rationale**: Preserves the utility-led character of `Focus` and `Balanced` while guaranteeing an `inspiring` slot in every cycle before `fun`.

### 3. Sequencer Selection, Tie-Breakers, and Fallback Order
- **Decision**:
  - `pickBestForInspiring` mirrors `pickBestForFun`: filters by `score.inspiring >= inspiringThreshold` and `passesThemeRunLimit`, partitions into High (`8–10`) and Medium (`inspiringThreshold–7`) bands, and sorts within the highest non-empty band by active `QueuePriority`.
  - When `priority === 'relevance'` (or as tie-breaker after recency/popularity):
    - `useful` lane: `relevance[goalId]` DESC -> `inspiring` DESC -> `fun` DESC
    - `inspiring` lane: `inspiring` DESC -> `maxGoalRelevance` DESC -> `fun` DESC
    - `fun` lane: `fun` DESC -> `inspiring` DESC -> `maxGoalRelevance` DESC
  - Slot fallback order when a lane is empty or blocked by the theme-run rule places `inspiring` as the bridge between `useful` and `fun`:
    - Planned `useful`: `U -> I -> F` (with theme rule), then `U -> I -> F` (ignoring theme rule)
    - Planned `inspiring`: `I -> U -> F` (with theme rule), then `I -> U -> F` (ignoring theme rule)
    - Planned `fun`: `F -> I -> U` (with theme rule), then `F -> I -> U` (ignoring theme rule)
- **Rationale**: `inspiring` is closer in tone to both purposeful learning and engaging leisure than `useful` and `fun` are to each other, making it the natural second choice from either end.

### 4. Score Cache Invalidation for Legacy Records
- **Decision**: In `ScoreStore.getValidScores` and `ScoreStore.getPendingVideos`, require `typeof entry.score?.inspiring === 'number'` in addition to `entry.goalsHash === currentHash`.
- **Rationale**: Existing cached records from the 2-pillar schema lack `inspiring`. Treating them as pending lets users re-score seamlessly without corrupting overrides (which are stored separately in `overrides`).

## Risks / Trade-offs

- **[Risk] Existing cached videos require re-scoring** → Mitigation: Manual overrides (`overrides` storage key) are preserved across re-scoring, and `ScoreStore.getSettings` defaults `inspiringThreshold` to `6` when loading saved settings.
- **[Risk] LLM omits `inspiring` field on smaller free models** → Mitigation: `validateScoringResponse` strictly validates `inspiring` via `toValidScoreNumber(rec.inspiring)` and triggers the existing batch-splitting retry fallback if omitted.

