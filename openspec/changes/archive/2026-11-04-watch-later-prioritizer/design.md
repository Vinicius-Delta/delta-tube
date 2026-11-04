# Design

## Context

Greenfield project; no existing code. See proposal.md for motivation and specs/ for required behavior. Key constraints shaping the approach:

- The YouTube Data API does not expose Watch Later contents, so all reading and reordering must happen through the signed-in YouTube page.
- OpenRouter free models have tight rate limits (on the order of 20 requests/minute and a small daily request quota without purchased credits), and free model availability changes over time.
- Chrome only, Manifest V3.

## Goals / Non-Goals

**Goals:**
- Keep the sequencing algorithm a pure, deterministic, unit-testable module independent of Chrome and YouTube.
- Isolate all YouTube DOM knowledge in one module so page changes have a small blast radius.
- Make scoring cheap enough to run within the free tier for a 100+ video list.

**Non-Goals:**
- Firefox/Safari support, mobile.
- Reordering any playlist other than Watch Later.
- Using transcripts or watch history for scoring.
- Calling YouTube's internal APIs directly; the extension only drives the UI the user already has.
- Feeding overrides back into prompts or learning from feedback (thumbs up/down) - possible follow-up change. v1 supports manual overrides only.

## Decisions

### Architecture: three MV3 parts plus pure core

```
+---------------------------+   messages   +-----------------------------+
| content script            | <----------> | service worker              |
| (youtube.com, WL page)    |              | - scoring client (OpenRouter)|
| - page adapter: read list |              | - score cache               |
| - page adapter: move top  |              | - calls sequencer           |
+---------------------------+              +-----------------------------+
                                                     ^
                                                     |
                                   +-----------------------------------+
                                   | side panel: preview / apply       |
                                   | options page: goals, key, model   |
                                   +-----------------------------------+

core/ (pure TS, no chrome.*): sequencer, score validation, types
```

- Side panel (chrome.sidePanel) for preview/apply so the user can watch the Watch Later list update next to it. Alternative: popup - rejected because popups close on focus loss, which would cancel a long apply.
- Options page for configuration.
- Service worker owns network calls and storage so the API key never enters the youtube.com page context.

### Tooling: TypeScript + Vite + Vitest
TypeScript for shared types across content script, worker, and UI; Vite to bundle the MV3 entry points; Vitest for core tests. Alternative: plain JS without a build step - rejected because the sequencer and validation benefit heavily from types and tests. UI uses plain TS/DOM (no framework); the UI surface is small.

### Reading the list: scroll + parse rendered items
The page adapter scrolls the Watch Later page until the item count stops growing (continuation loaded), then parses each rendered playlist item for video id (from the watch link), title, channel, and duration (thumbnail time overlay). Alternative: parsing the page's embedded initial data and continuation responses - richer but couples us to internal JSON formats; kept as a possible source for description excerpts only.

### Description excerpts: best effort
Rendered Watch Later items do not show descriptions. v1 attempts to read a description snippet from the item's renderer data via a MAIN-world helper script if present, else sends an empty excerpt. Spec allows empty excerpts, so this can evolve without spec changes.

### Moving: drive the item menu, identify action by data, not text
For each video (reverse queue order): find the item by video id, open its menu button, wait for the popup, locate the "Move to top" entry, click it, then wait for the list to re-render (MutationObserver with timeout) and pause the configured pacing delay (Fast ~0.4 s, Moderate ~1 s default, Slow ~2.5 s, each with +/-25% jitter) before the next move. The entry is identified primarily by its underlying menu item data (a MAIN-world helper reads the menu renderer's endpoint/action type), falling back to a small table of localized labels (at least en and pt). Alternative: simulated drag-and-drop - rejected as far more fragile and position-dependent.

### Scoring: batched JSON prompt with strict validation
- One request per batch (default 20 videos). The prompt contains goal names + descriptions, a fixed scoring rubric with brief calibration examples, and the batch as compact JSON. The model must return a JSON array of `{ id, theme, relevance: {<goalId>: 0-10}, fun: 0-10 }`.
- Request JSON output mode when the model supports it; always validate in core regardless.
- Invalid/missing items are retried by halving the batch, down to single items.
- Theme labels are normalized (lowercase, trimmed) and the prompt passes the list of themes already in the cache so the model reuses existing labels instead of inventing near-duplicates.
- Requests are spaced to stay under the per-minute limit; a 429 aborts the run and keeps partial results.
- Model fallback: iterate configured models on model-unavailable errors.

### Cache: chrome.storage.local keyed by video id
Each record stores the score plus a `goalsHash` (hash of goal ids + descriptions). Records whose hash differs from the current goals are stale. Weight changes do not alter the hash, since weights only affect sequencing.

### Overrides: separate store, merged at read time
Overrides are stored per video id in their own storage entry (`{ theme?, fun?, relevance?: {<goalId>: n} }`), never inside the model score record, so rescoring cannot clobber them. A single `effectiveScore(score, override)` function in core merges them and is the only score the sequencer and preview see. Deleting a goal prunes that goal id from all overrides. Alternative: writing overrides into the cached score - rejected because stale-cache rescoring would silently discard them.

### Default model: chosen empirically at implementation time
The free model list changes often, so no model id is fixed in the design. During implementation, run the scoring prompt on a fixed sample of ~20 real videos against a few current `:free` models and pick the one with the most reliable valid JSON and sensible scores; the runners-up become the default fallback list.

### Sequencer: greedy single pass
Implements specs/queue-sequencing exactly as a pure function `(videos, scores, goals, settings) -> { queue, cleanup, shortBy }`. Greedy was chosen over global optimization (e.g. ILP) because the constraints are local (run limits, rhythm), the result must be explainable in the preview, and K is small. Fair share uses deficit tracking: for each goal, `target = weightShare * totalUsefulMinutes`, `deficit = target - credited`; the useful slot goes to the eligible goal with the largest deficit.

## Risks / Trade-offs

- [YouTube changes DOM or menu structure] -> All selectors in one page-adapter module; apply fails safely (spec) and reports progress; manual fallback is just the normal YouTube UI.
- [Simulated clicks too fast trigger flaky UI or throttling] -> Paced moves with jitter, wait-for-rerender, and only top K moves (about 25, not 100+).
- [Free models disappear or return poor JSON] -> Configurable model + fallback list, strict validation, batch splitting.
- [Daily free quota exhausted on first full scoring] -> Batching (about 5-6 requests for 100+ videos), caching, resumable runs.
- [Theme labels drift between batches ("rust" vs "rust programming")] -> Pass existing theme vocabulary in the prompt; normalize labels.
- [LLM fun scores do not match the user's taste] -> Manual overrides in the preview; prompt-level learning is a follow-up.
- [Prompt data sent to third-party providers] -> Disclosure in options; only minimal metadata sent; key stays in the service worker.
- [Description snippets not available in Watch Later renderer data] -> Scoring works on title + channel + duration; accepted lower accuracy, mitigated by overrides.

## Migration Plan

Not applicable (new extension). Install via "Load unpacked" during development. Rollback is uninstalling the extension; the Watch Later order it produced remains, which is equivalent to the user reordering manually.

