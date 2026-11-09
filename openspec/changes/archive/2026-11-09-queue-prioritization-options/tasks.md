# Tasks

## 1. Data Types & Metadata Scraping

- [x] 1.1 Extend `Video` interface in `src/core/types.ts` with `publishedAt?: number`, `addedAt?: number`, and `viewCount?: number`; define `QueuePriority = 'relevance' | 'most_recent_published' | 'most_recent_added' | 'most_popular'`; extend `Settings` with `queuePriority: QueuePriority` (default `'relevance'`); verify type checks pass.
- [x] 1.2 Implement view count parser (`parseViewCountText`) and date parser (`parseDateTextOrRelativeAge`) in `src/content/page-adapter.ts`; verify with unit tests covering numbers ("1.2M", "500K", "150 mil") and relative dates ("3 days ago", "há 2 semanas").
- [x] 1.3 Update `src/content/main-world-helper.ts` and `src/content/page-adapter.ts:parseRenderedPlaylistItems()` to extract `publishedAt`, `addedAt`, and `viewCount` from `ytd-playlist-video-renderer` DOM metadata and `element.data`; verify with unit tests mocking playlist video elements.

## 2. Sequencer Banded Tier Candidate Selection

- [x] 2.1 Update `pickBestForGoal()` and `pickBestForFun()` in `src/core/sequencer.ts` to partition eligible candidates into High (8–10) and Medium (threshold–7) quality bands and sort within the highest non-empty band by active `QueuePriority`.
- [x] 2.2 Update `buildQueue()` in `src/core/sequencer.ts` to accept `queuePriority` (defaulting to settings value) and pass it to candidate selection.
- [x] 2.3 Add unit tests in `tests/sequencer.test.ts` verifying banded tier selection for each strategy (`most_recent_published`, `most_recent_added`, `most_popular`, `relevance`) and confirming high-tier precedence over medium-tier across both useful and fun lanes.

## 3. Background Orchestration & Settings

- [x] 3.1 Update `src/background/storage.ts` to store and load `queuePriority` in settings with default `'relevance'`; verify through unit tests.
- [x] 3.2 Add `changePriority(priority: QueuePriority)` to `src/background/orchestrator.ts` to rebuild the preview immediately without re-scoring or calling LLM APIs; verify through unit tests.

## 4. UI Controls & End-to-End Verification

- [x] 4.1 Update `src/sidepanel/index.html` and `src/sidepanel/index.ts` to render the Priority dropdown in the preview header beside the Mood selector, wire its change event to `changePriority`, and display publish date / view badges in the preview table; verify through sidepanel unit tests.
- [x] 4.2 Update `src/options/index.html` and `src/options/index.ts` to add a Default Queue Priority selector in the Queue Parameters section and verify saving updates settings; verify through options unit tests.
- [x] 4.3 Run full test suite (`npm test`) and extension build (`npm run build`) to ensure all unit tests pass cleanly and bundle artifacts are generated.

