# Design: Queue Prioritization Options

## Context

DeltaTube constructs an ordered top-K queue from scored Watch Later videos using a mood rhythm (Useful vs Fun) and weighted goal minute deficits. Within an individual slot, candidate selection currently sorts strictly by integer score (`relevance` for useful slots, `fun` for fun slots) and breaks ties by list position (`position ASC`).

Videos scraped from YouTube currently capture only `id`, `title`, `channel`, `durationSeconds`, `descriptionExcerpt`, and `position`. YouTube's playlist item renderers (`ytd-playlist-video-renderer`) contain publication age ("2 days ago"), date added, and view counts ("1.2M views"), either in the DOM `#video-info` runs or in `element.data`.

See `proposal.md` for motivation.

## Goals / Non-Goals

**Goals:**
- Provide four distinct queue prioritization strategies: `relevance`, `most_recent_published`, `most_recent_added`, and `most_popular`.
- Implement banded tier candidate selection (High band: 8–10, Medium band: 5–7 for useful, 6–7 for fun) ensuring quality while surfacing fresh or popular content.
- Scrape `publishedAt`, `addedAt`, and `viewCount` during Watch Later page reads using DOM and main-world renderer data.
- Enable instant (<5ms) preview re-sequencing in the Sidepanel UI without LLM calls.
- Persist the user's default queue prioritization preference in settings.

**Non-Goals:**
- No YouTube Data v3 API integration or external network calls; all metadata is scraped client-side from the active Watch Later DOM.
- No modification to mood rhythms (`Focus`, `Balanced`, `Chill`), goal fair-share minute deficits, or theme-run anti-binge caps.
- No re-scoring or hash invalidation when changing priority.

## Decisions

### Decision 1: Banded Quality Tiers (High: 8–10, Medium: 5–7)
- **Rationale**: Strict score sorting (e.g. 10 > 9 > 8) prevents recency or popularity from having a meaningful effect on the queue because LLMs frequently distribute scores across 8, 9, and 10. Conversely, unconstrained sorting across all eligible videos (5–10) would allow a mediocre 5/10 video to displace a 10/10 masterpiece just because it was uploaded yesterday. Banding into High (8–10) and Medium (threshold–7) ensures high quality is strictly preserved while giving priority strategies visible impact.
- **Alternatives Considered**:
  - *Strict Integer Tier*: Only sort by priority among identical scores. (Rejected: too conservative, little queue variation).
  - *Pure Threshold Ranking*: Sort all videos with score >= 5 purely by priority. (Rejected: degrades queue quality by placing borderline videos ahead of top recommendations).

### Decision 2: Parsing Metadata via Main-World & DOM Helpers
- **Rationale**: `ytd-playlist-video-renderer` elements contain metadata in two places:
  1. DOM element `#video-info span` or `.ytd-video-meta-block` contains localized text runs (e.g., `"1.2M views • 2 weeks ago"` or `"Adicionado há 3 dias"`).
  2. Main-world `element.data` / `__data.data` contains `publishedTimeText`, `viewCountText`, or `videoInfo.runs`.
  `main-world-helper.ts` annotates items with `data-deltatube-published`, `data-deltatube-added`, and `data-deltatube-views`, and `page-adapter.ts` parses these into numeric values (`publishedAt` timestamp, `addedAt` timestamp, and `viewCount` number).
- **Alternatives Considered**:
  - *Scraping only playlist index*: Cannot distinguish upload recency or popularity.
  - *Fetching video page HTML (`/watch?v=...`)*: Rejected as slow, rate-limited, and unnecessary since playlist renderers already include these fields.

### Decision 3: Fallbacks for Missing or Unparseable Metadata
- **Rationale**: If YouTube changes DOM markup or a field is missing:
  - `addedAt`: Falls back to `position` (where higher playlist index reflects more recently added items in default YouTube sort).
  - `publishedAt`: Defaults to `0` (oldest).
  - `viewCount`: Defaults to `0`.
  - Tie-breakers always fall back to raw score, then original list position, then video id.

### Decision 4: Symmetric Behavior Across Useful and Fun Slots
- **Rationale**: When a user selects "Most Popular" or "Most Recent Uploads", they want both their learning picks and their leisure picks to reflect that mood (e.g. viral tech tutorials paired with viral comedy videos).

## Risks / Trade-offs

- **[Risk] Multilingual YouTube view count strings (e.g. "1.2M views", "150 mil visualizações", "12万回視聴")**
  → *Mitigation*: The parser checks `element.data` for unformatted/numeric counts first; regex parser handles Latin/Western abbreviation suffixes (`K`, `M`, `B`, `mil`, `mi`, `bi`). If unparseable, falls back to 0 without breaking the sequencer.
- **[Risk] Relative dates drifting (e.g. "3 days ago")**
  → *Mitigation*: Relative dates are converted to approximate epoch timestamps (`Date.now() - days * 86400000`) at read time and persisted in storage.
- **[Risk] YouTube changing playlist DOM layout**
  → *Mitigation*: Multi-selector queries with graceful degradation to list position.

