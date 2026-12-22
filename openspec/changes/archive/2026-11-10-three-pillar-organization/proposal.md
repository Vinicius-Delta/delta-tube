# Proposal

## Why

A binary split between "useful" (goal-driven learning) and "fun" (pure entertainment) misses a core category of YouTube Watch Later content: videos that spark awe, motivation, creative craftsmanship, and perspective shifts without tying to a utilitarian skill goal or pure leisure. Introducing "inspiring" as a third pillar gives these videos first-class scoring, thresholding, and dedicated slots in the mood rhythms.

## What Changes

- **3-Pillar Scoring Model**: Add an `inspiring` (0–10) integer score to `ScoreRecord` alongside per-goal `relevance` (`useful`) and `fun`, with an updated LLM scoring prompt rubric and response validation.
- **Cache Compatibility**: Treat cached score records missing a numeric `inspiring` score as stale/pending so existing Watch Later lists can be cleanly re-scored under the 3-pillar rubric.
- **3-Pillar Queue Sequencing**:
  - Expand `QueueLane` to `'useful' | 'inspiring' | 'fun'`.
  - Update Mood Mode rhythms to `Focus = U U U I F` (3:1:1), `Balanced = U U I F` (2:1:1), and `Chill = U I F F` (1:1:2).
  - Add `inspiring` lane selection with High (8–10) and Medium (`inspiringThreshold`–7) bands, queue priority sorting, and 3-pillar tie-breaking.
  - Update slot fallback chains (`U -> I -> F`, `I -> U -> F`, `F -> I -> U`) and cleanup candidate detection (`maxGoalRelevance < 3 && inspiring < 3 && fun < 3`).
- **Controls, Overrides, and Preview UI**:
  - Add `inspiringThreshold` (default `6`) to `Settings` and the Options page.
  - Add `inspiring?: number` to `Override` and support editing/reverting it in the Sidepanel override drawer.
  - Display the `Inspiring` lane badge and score summary in the Sidepanel preview cards and update mood selector labels.

## Capabilities

### New Capabilities
<!-- None; all changes extend existing capabilities -->

### Modified Capabilities
- `video-scoring`: Score records include an `inspiring` score (0–10), overrides support `inspiring`, and cached records require a valid `inspiring` score.
- `queue-sequencing`: Queue lanes, mood-mode rhythms, banded selection, fallback ordering, tie-breakers, and cleanup candidate detection incorporate the `inspiring` pillar.
- `prioritizer-controls`: Settings, options controls, preview cards, and manual override editors include the `inspiring` threshold, lane badge, and score overrides.

## Impact

- `src/core/types.ts`: `ScoreRecord`, `Override`, `Settings`, `QueueLane`, `defaultSettings`
- `src/core/scoring-prompt.ts`: Prompt rubric, calibration examples, schema, and `validateScoringResponse`
- `src/core/scores.ts`: `effectiveScore` and `pruneOverridesForGoal`
- `src/core/sequencer.ts`: `getMoodPattern`, `isEligibleForInspiring`, `pickBestForInspiring`, `compareCandidates`, `detectCleanupCandidates`, `buildQueue`
- `src/background/storage.ts`: `getValidScores`, `getPendingVideos`, `setOverride`
- `src/sidepanel/index.ts` and `src/options/index.ts`: Lane badges, score display, override editor inputs, mood labels, and threshold input
- Unit tests across `tests/`

