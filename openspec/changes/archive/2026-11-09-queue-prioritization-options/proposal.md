# Proposal: Queue Prioritization Options (Recency, Added Date, Popularity)

## Why

Currently, DeltaTube's sequencer selects candidates for useful and fun slots strictly by highest integer score, breaking ties arbitrarily by original playlist index. When users have deep backlogs (e.g. hundreds of videos matching a goal), fresh uploads from tech channels get buried behind years-old videos, newly saved videos get lost, and viral high-production videos cannot be surfaced intentionally.

Adding queue prioritization strategies allows users to align the Planned Queue with their immediate mood or learning need—catching up on the latest tech releases, working through what they saved today, or watching the most popular community picks—while keeping DeltaTube's core balance across learning goals, fun ratios, and anti-binge theme limits intact.

## What Changes

- Add a **Queue Prioritization** option with four selectable strategies:
  - `relevance` (Default): Pure score-based selection (highest relevance/fun score first).
  - `most_recent_published`: Prioritizes the most recently published YouTube videos.
  - `most_recent_added`: Prioritizes videos added most recently to the user's Watch Later list.
  - `most_popular`: Prioritizes videos with the highest view counts.
- Implement **Banded Tier Candidate Selection** in the sequencer:
  - Groups eligible candidates meeting thresholds into quality bands (High: 8–10, Medium: 5–7).
  - Selects from the highest available tier, sorting within that tier by the active prioritization metric.
  - Applies symmetrically to both Useful goal slots and Fun mood slots.
- Enhance Watch Later scraping in the content script and page adapter:
  - Extract publication timestamp / relative age (`publishedAt`).
  - Extract explicit "Added on" timestamp / relative age (`addedAt`), falling back to playlist index order.
  - Extract and normalize view counts (`viewCount`).
- Add user controls:
  - Add an instant **Priority** selector in the Sidepanel Planned Queue preview header next to the Mood selector, re-sequencing the preview in under 5ms without LLM API calls.
  - Add a **Default Queue Priority** setting in the Options page under sequencing configuration.

## Capabilities

### Modified Capabilities

- `queue-sequencing`: Extends candidate selection to support prioritization strategies (`relevance`, `most_recent_published`, `most_recent_added`, `most_popular`) using banded score tiers (High 8–10, Medium 5–7) for useful and fun slots.
- `watch-later-access`: Extends video scraping to capture publication date, added date (with playlist position fallback), and view counts from Watch Later video items.
- `prioritizer-controls`: Adds a priority dropdown control to the Sidepanel preview header and a persistent default queue priority configuration to the Options page.

## Impact

- **Core Engine**: `src/core/types.ts` (`Video` model extended with `publishedAt`, `addedAt`, `viewCount`; `Settings` and state extended with `QueuePriority`), `src/core/sequencer.ts` (banded tier sorting).
- **Content Scripts**: `src/content/page-adapter.ts` and `src/content/main-world-helper.ts` (scraping view count, publication date, and added date from `ytd-playlist-video-renderer` DOM & `element.data`).
- **UI**: `src/sidepanel/index.ts` / `src/sidepanel/index.html` (priority selector in queue preview), `src/options/index.ts` / `src/options/index.html` (default priority setting).
- **Tests**: Unit tests for sequencer banded tier sorting, metadata parsing (dates, view counts), and UI event bindings.

