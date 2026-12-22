# Tasks

## 1. Core Types, Scoring Prompt, and Overrides

- [x] 1.1 Update `ScoreRecord`, `Override`, `Settings`, `QueueLane`, and `defaultSettings` in `src/core/types.ts` to include `inspiring: number`, `inspiring?: number`, `inspiringThreshold: 6`, and `'inspiring'` lane, and verify TypeScript compilation check
- [x] 1.2 Update `effectiveScore` and `pruneOverridesForGoal` in `src/core/scores.ts` to merge and preserve `inspiring` overrides, and verify with unit tests in `tests/scores.test.ts`
- [x] 1.3 Update `buildScoringPrompt` and `validateScoringResponse` in `src/core/scoring-prompt.ts` to define the `inspiring` (0–10) rubric, calibration examples, output schema, and validation, and verify with unit tests in `tests/scoring-prompt.test.ts`

## 2. Score Cache and Storage Compatibility

- [x] 2.1 Update `ScoreStore.getValidScores`, `ScoreStore.getPendingVideos`, `ScoreStore.getSettings`, and `ScoreStore.setOverride` in `src/background/storage.ts` to require a numeric `inspiring` score on valid cached records, default `inspiringThreshold`, and persist `inspiring` overrides, and verify with unit tests in `tests/storage.test.ts`

## 3. 3-Pillar Queue Sequencer

- [x] 3.1 Update `getMoodPattern`, `isEligibleForInspiring`, `pickBestForInspiring`, `compareCandidates`, `detectCleanupCandidates`, and `buildQueue` in `src/core/sequencer.ts` for the 3-pillar rhythms (`U U U I F`, `U U I F`, `U I F F`), banded `inspiring` selection, 3-lane fallback chains (`U -> I -> F`, `I -> U -> F`, `F -> I -> U`), and cleanup threshold (`maxRel < 3 && inspiring < 3 && fun < 3`), and verify with unit tests in `tests/sequencer.test.ts`

## 4. Sidepanel and Options UI

- [x] 4.1 Update `src/sidepanel/index.ts` (and sidepanel styles if needed) to render the `Inspiring` lane badge, `Inspiring` score summary and breakdown, `Inspiring (0–10)` override input, and updated Mood Mode labels, and verify with unit tests in `tests/sidepanel.test.ts`
- [x] 4.2 Update `src/options/index.ts` to add the `Inspiring Threshold (0–10)` input and updated Mood Mode descriptions, and verify with unit tests in `tests/options.test.ts` and full test suite run (`npm test`)

