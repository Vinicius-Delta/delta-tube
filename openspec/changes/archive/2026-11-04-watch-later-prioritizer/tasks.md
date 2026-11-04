# Tasks

## 1. Project scaffolding

- [x] 1.1 Initialize the npm project with TypeScript, Vite (MV3 multi-entry build), and Vitest; add `build`, `dev`, and `test` scripts; verify `npm run build` and `npm test` (with an empty placeholder test) both succeed
- [x] 1.2 Create the MV3 `manifest.json` (permissions: `storage`, `sidePanel`; host permissions: `https://www.youtube.com/*`, `https://openrouter.ai/*`) with stub entry points for the service worker, content script (youtube.com), MAIN-world helper, side panel, and options page; verify `dist/` loads via "Load unpacked" in Chrome without manifest errors and the side panel and options page open
- [x] 1.3 Create the source layout (`src/core`, `src/background`, `src/content`, `src/sidepanel`, `src/options`) and enforce that `src/core` imports no `chrome.*` APIs (lint rule or test that scans imports); verify the check fails when a `chrome` reference is added to core

## 2. Core types, settings, and overrides

- [x] 2.1 Define shared types in `src/core` (Video, Goal, ScoreRecord, Override, Settings, QueueItem, QueueResult) and a `defaultSettings` (mode Balanced, K 25, relevance threshold 5, fun threshold 6, batch size 20, pacing Moderate); verify with a unit test asserting the defaults
- [x] 2.2 Implement `goalsHash` over goal ids and descriptions (weights excluded); verify unit tests: changing a description or adding a goal changes the hash, changing a weight does not
- [x] 2.3 Implement `effectiveScore(score, override)` and `pruneOverridesForGoal(overrides, goalId)`; verify unit tests for override precedence on fun/theme/per-goal relevance, revert when an override field is cleared, and pruning removes only the deleted goal's relevance override (spec scenarios "Rescoring after goal edit", "Goal deleted")
- [x] 2.4 Implement goal weight normalization to percentages; verify a unit test that three equal-weight goals report about 33% each

## 3. Queue sequencer (pure core)

- [x] 3.1 Implement lane eligibility (goal sub-lanes by relevance threshold, fun lane by fun threshold, removal from all lanes once queued); verify unit tests for "Video eligible for both lanes" and "Video below both thresholds"
- [x] 3.2 Implement the mood-mode slot pattern (Focus UUUF, Balanced UUF, Chill UFF); verify a unit test that Balanced yields U,U,F,U,U,F for six slots with ample candidates
- [x] 3.3 Implement fair-share goal selection by minute deficit with weight then goal-order tie-breaks, and proportional minute credit for multi-goal videos; verify unit tests for "Large backlog in one goal", "Weighted goals" (50/30/20 split within tolerance), and "Video serving two goals" (about 11/9 minutes)
- [x] 3.4 Implement fun-slot selection (highest fun, ties by highest relevance); verify the "Fun slot pick" unit test
- [x] 3.5 Implement the theme-run limit (max 3 videos, max 60 minutes, videos over 60 minutes only as their own run); verify unit tests for "Fourth video of the same theme", "Minute cap reached before 3 videos", and "Long video"
- [x] 3.6 Implement the fallback chain (other goals, then other lane, then ignore the theme rule) and the short-queue result; verify unit tests for "Goal sub-lane exhausted", "Only one theme remains", "Enough eligible videos", and "Fewer eligible videos than K"
- [x] 3.7 Implement cleanup-candidate detection (max relevance < 3 and fun < 3) and confirm determinism; verify unit tests for "Low-value video" and that two runs on identical inputs produce identical queues

## 4. Scoring prompt and validation (pure core)

- [x] 4.1 Implement the batch prompt builder (goal names and descriptions, rubric with calibration examples, existing theme vocabulary, compact batch JSON with id/title/channel/duration/description excerpt); verify a snapshot test and a test that no fields beyond those listed are included
- [x] 4.2 Implement the response validator and theme normalization (structure, 0-10 ranges, a relevance entry for every goal, ids matching the batch, lowercase/trimmed themes); verify unit tests where malformed and partial responses yield only valid records plus the list of missing ids

## 5. Scoring client and cache (service worker)

- [x] 5.1 Implement the score cache and override store in `chrome.storage.local`, keyed by video id, with stale detection via `goalsHash` and override pruning on goal deletion; verify unit tests with a mocked storage that only new or stale videos are selected for scoring ("Rescoring after adding videos", "Goals edited")
- [x] 5.2 Implement the OpenRouter client (user key, JSON output mode when available, request spacing under the per-minute limit) and refuse to send without a key; verify a mocked-fetch unit test for "No API key configured" and that request headers and body contain only the expected fields
- [x] 5.3 Implement the batched scoring run: batches by configured size, halving retries for invalid or missing items down to single videos, unscored marking, and model fallback on model-unavailable errors; verify mocked-fetch tests for "Initial scoring of a large list" (5 requests for 100 videos), "Malformed response for a batch", "Persistently unscorable video", and "Primary free model removed"
- [x] 5.4 Implement rate-limit handling (a 429 stops the run, keeps partial records, and reports the remaining count); verify the mocked-fetch test "Daily limit reached mid-run"

## 6. Watch Later page adapter (content script)

- [x] 6.1 Implement Watch Later page detection and full-list reading (scroll until the item count stops growing; parse video id, title, channel, duration, position); verify jsdom tests against a saved Watch Later HTML fixture, and manually on the real page that a 100+ item list returns every item ("List longer than the initial render", "Not on the Watch Later page")
- [x] 6.2 Implement the MAIN-world helper for best-effort description excerpts from item renderer data, falling back to empty; verify a fixture test for both cases and manually check which case occurs on the real page ("Description unavailable")
- [x] 6.3 Implement `moveToTop(videoId)`: locate the item by id, open its menu, identify "Move to top" by menu item data via the MAIN-world helper with an en/pt label fallback, click it, and wait for the re-render with a timeout; verify manually on the real page with the YouTube UI in English and in Portuguese ("Non-English interface", "List re-renders between moves")
- [x] 6.4 Implement the apply loop: reverse-order moves for the top K, pacing per setting with +/-25% jitter, progress events, cancel after the current move, skip-and-report missing videos, stop on a missing menu action; verify unit tests with a fake adapter for "User cancels midway", "Video removed from Watch Later during apply", and "Menu action not found", then a manual apply of 5 videos on the real page confirming "Successful apply" and "Items outside the queue are untouched"

## 7. Background orchestration

- [x] 7.1 Implement service-worker message handlers that connect the side panel and content script: read list, score pending, build preview (effective scores into the sequencer), save or clear an override, apply, cancel, with progress and status events; verify with unit tests using mocked `chrome.runtime` messaging and a manual end-to-end run from the side panel

## 8. Options page

- [x] 8.1 Build goals management (add, edit, reorder, remove; name, description, weight shown as %) with override pruning on delete; verify manually that settings persist across reloads and that the "New goal defaults" scenario holds
- [x] 8.2 Build scoring provider settings (API key masked after save, primary model, ordered fallback models, batch size) with the data-sharing notice; verify manually "Saved key display" and "Viewing provider settings"
- [x] 8.3 Build queue and apply settings (mood mode, K, relevance and fun thresholds, pacing Fast/Moderate/Slow); verify manually that the defaults display on first run and that changes are reflected in the next preview ("Changing mode", "Default pacing")
- [x] 8.4 Write the README sections on installation (build, Load unpacked), getting an OpenRouter key, configuring goals, and the privacy note; verify by following the README from a clean checkout to a loaded extension

## 9. Side panel: preview, overrides, apply

- [x] 9.1 Build the scoring status view (scored, unscored, and pending counts; errors; rate-limit stop with a resume action) and handle "no goals" and "not on the Watch Later page" prompts; verify manually including a simulated rate-limit stop ("Rate limit stop", "No goals configured")
- [x] 9.2 Build the preview table (position, title, duration, lane/goal, theme, scores) with per-goal minute totals and a mode switch that rebuilds without rescoring; verify manually "Preview contents" and "Rebuild after change" (no OpenRouter requests during the rebuild)
- [x] 9.3 Add inline override editing for theme, fun, and per-goal relevance, with manual-value markers and a revert action, rebuilding the preview on save; verify manually "Raising a fun score", "Reverting an override", and "Overridden values are visible"
- [x] 9.4 Add the explicit Apply button with confirmation, progress bar, and cancel, and a cleanup-candidates list with video links; verify manually "Preview without apply" leaves Watch Later unchanged and a full apply of K = 25 succeeds
- [x] 9.5 Document usage (scoring, preview, overrides, apply, cleanup) in the README; verify the documented steps match the UI

## 10. Default model selection

- [x] 10.1 Assemble a fixed sample of about 20 real Watch Later videos and a small script that runs the scoring prompt against several current OpenRouter `:free` models, reporting valid-JSON rate and score sanity; set the best model as the default and the runners-up as default fallbacks; verify the script output is recorded in the README with the chosen model ids

## 11. Integration check

- [x] 11.1 Run the full flow on the real 100+ item Watch Later list: first full scoring stays within free-tier limits, the preview respects the theme-run rule and the mood rhythm, overrides survive a goal-description edit and rescore, and apply produces the previewed top 25; record the results in the change notes or README

## Workflow follow-up

- Archive the change with `/opsx-archive` after review, so the four capabilities become main specs.

