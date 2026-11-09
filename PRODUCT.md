# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Primary users are self-directed learners, knowledge workers, and technical professionals with large (100+ items) YouTube Watch Later playlists who struggle with playlist graveyard fatigue and want an intentional, balanced queue aligned with active learning goals.

## Product Purpose

DeltaTube transforms an unmanageable, chronologically buried YouTube Watch Later playlist into an engaging, balanced top-$K$ queue. It balances intentional learning time against restorative entertainment without requiring tedious manual reordering, turning a passive backlog into an actionable daily viewing stream. Success means the user feels in control of their watch time, steadily chips away at high-value goals, and never abandons their Watch Later queue due to cognitive overload.

## Positioning

Unlike generic playlist shufflers or passive bookmarking tools, DeltaTube combines multi-goal fair-share allocation by watched minutes, rhythm-based mood pacing (`Focus`, `Balanced`, `Chill`), theme-run fatigue limits (<= 3 consecutive videos, <= 60 minutes), and safe in-browser preview before driving paced, reverse-order native YouTube "Move to top" actions.

## Operating Context

- Operates as a Google Chrome (Manifest V3) extension directly inside the browser.
- Two equal first-class surfaces:
  - **Chrome Side Panel (`src/sidepanel/`):** The active queue companion while browsing YouTube (`https://www.youtube.com/playlist?list=WL`), providing Watch Later extraction, live scoring progress, instant mood switching, manual score overrides, interactive preview, and live progress for applying changes.
  - **Options Page (`src/options/`):** The command center for defining learning goals, relative weights, scoring provider settings (OpenRouter API keys, model fallbacks, batch sizes), queue thresholds, and paced apply delay presets.
- Relies on YouTube's web interface for video extraction and DOM-driven playlist reordering via content scripts and main-world helpers.

## Capabilities and Constraints

- **Non-destructive preview:** Reviewing, inspecting, and re-weighting in the Side Panel leaves the user's actual YouTube Watch Later playlist untouched until an explicit confirmation and paced "Apply to Watch Later" execution.
- **Paced DOM Apply:** Reorders the top-$K$ videos using paced, jittered "Move to top" actions in reverse order ($K$ down to 1), with stop/cancel safety.
- **Local Privacy & Key Security:** OpenRouter API keys are stored strictly in `chrome.storage.local` and masked in the UI. No custom external telemetry or third-party servers; only video metadata (IDs, titles, channels, durations) and goal descriptions are transmitted to the user-selected LLM provider.
- **Offline & Cache First:** Scored video attributes (themes, fun score, goal relevance) are cached in extension local storage per video ID. Changing mood modes or priorities recalculates queues instantly without network hits.
- **Manual Score Overrides:** Users can directly override theme labels, fun scores, or goal relevance directly from the queue preview with visual indicators (`*`), surviving future model rescoring runs.

## Brand Commitments

- **Name:** DeltaTube (Watch Later Prioritizer).
- **Voice:** Pragmatic, transparent, respectful of user attention, and focused on agency and momentum rather than guilt or forced productivity.

## Evidence on Hand

- Production Manifest V3 codebase in TypeScript, bundled via Vite (`public/manifest.json`, `src/`).
- Verified 20-video evaluation benchmarks and integration tests covering 120-video playlists (`scripts/evaluate-models.ts`, `tests/integration-and-models.test.ts`, `tests/sidepanel.test.ts`).
- OpenSpec requirements and delta changes documented under `openspec/`.

## Product Principles

1. **Safety First, Preview Always:** Never mutate the user's real YouTube playlist without explicit consent, visual preview, and clear cancellation affordances.
2. **First-Class Duality:** Both the Side Panel and Options Page are first-class, intentional surfaces that share unified visual standards, clear information hierarchy, and consistent mental models.
3. **Respect Energy & Attention:** Acknowledge human fatigue through mood rhythms and theme-run caps rather than assuming relentless, uninterrupted focus.
4. **Transparent & Controllable:** The user always understands why a video was ranked or assigned to a lane, and retains full power to override model judgments.

