# Proposal

## Why

My YouTube Watch Later list has grown past 100 videos and is ordered only by when things were added, so the videos that matter most for my (multiple, simultaneous) goals get buried, and long same-topic stretches make it tiring to work through. I want the top of the list to reflect what is most worth watching now, balanced across my goals, mixed with fun videos, and varied enough in theme to stay engaging.

## What Changes

- New Chrome (Manifest V3) extension, Chrome only.
- Reads the full Watch Later list (title, channel, duration, description excerpt, video id) from the YouTube Watch Later page, loading all lazily-rendered items.
- Scores each video with an LLM via OpenRouter's free models: a theme label, a relevance score per user goal, and a fun score. Scores are cached per video so only new videos are scored, and requests are batched to fit the free-tier rate limits.
- Builds a prioritized top-K queue (default K = 25) with:
  - a useful/fun rhythm whose ratio is set by a mood mode (Focus, Balanced, Chill);
  - fair-share allocation of useful slots across goals by watched minutes and goal weights;
  - a theme-run rule: at most 3 consecutive videos and at most 60 minutes on the same theme;
  - defined fallbacks when a lane or goal has no eligible video.
- Shows a preview of the planned queue (goal, theme, fun per item) in a Chrome side panel before anything changes, and flags low-relevance/low-fun videos as cleanup candidates.
- Lets the user manually override a video's theme, fun, or per-goal relevance in the preview; overrides persist and take precedence over model scores.
- Applies the queue to the real Watch Later list by simulating the per-item "Move to top" menu action in reverse order, top K only, with configurable pacing and progress.
- Options page for goals and weights, mood mode, OpenRouter API key, model and fallback models, K, thresholds, and apply pacing.

## Capabilities

### New Capabilities
- `watch-later-access`: Reading the complete Watch Later list from the YouTube page and reordering it by driving the page's own "Move to top" action.
- `video-scoring`: LLM-based classification of videos into theme, per-goal relevance, and fun, including OpenRouter integration, batching, response validation, per-video caching, and precedence of manual overrides.
- `queue-sequencing`: Turning scored videos into an ordered top-K queue using mood-mode rhythm, per-goal fair share, theme-run limits, and fallbacks.
- `prioritizer-controls`: User-facing configuration (goals, weights, mode, model, key, K, thresholds, apply pacing), queue preview with manual score overrides, cleanup suggestions, and the apply action.

### Modified Capabilities
<!-- None: this is the first change in the project. -->

## Impact

- New codebase: Chrome MV3 extension (content script on youtube.com, service worker, side panel, options page).
- External dependency: OpenRouter API (free `:free` models, user-provided API key); subject to free-tier rate limits and model availability.
- Relies on the YouTube Watch Later page DOM and menu structure, which is undocumented and may change; selectors must be isolated.
- Video metadata (titles, channels, description excerpts) and user goal text are sent to OpenRouter providers.

