---
name: DeltaTube Zen Curator
description: Minimalist distraction-free YouTube Dark companion and queue sequencer
colors:
  primary: "#cc0000"
  primary-hover: "#e50914"
  neutral-bg: "#0f0f0f"
  surface-panel: "#161616"
  surface-card: "#1e1e1e"
  surface-hover: "#272727"
  surface-inset: "#0a0a0a"
  border-subtle: "rgba(255, 255, 255, 0.08)"
  border-default: "#2e2e2e"
  border-focus: "rgba(204, 0, 0, 0.6)"
  text-primary: "#f1f1f1"
  text-secondary: "#aaaaaa"
  text-tertiary: "#717171"
  goal-useful: "#22c55e"
  goal-fun: "#c084fc"
  status-warn: "#f59e0b"
  status-danger: "#ef4444"
typography:
  headline:
    fontFamily: 'Roboto, "YouTube Sans", system-ui, -apple-system, sans-serif'
    fontSize: "1.05rem"
    fontWeight: 600
    lineHeight: 1.3
    letterSpacing: "-0.01em"
  title:
    fontFamily: 'Roboto, "YouTube Sans", system-ui, -apple-system, sans-serif'
    fontSize: "0.875rem"
    fontWeight: 500
    lineHeight: 1.4
    letterSpacing: "-0.005em"
  body:
    fontFamily: 'Roboto, "YouTube Sans", system-ui, -apple-system, sans-serif'
    fontSize: "0.8125rem"
    fontWeight: 400
    lineHeight: 1.45
    letterSpacing: "0em"
  mono:
    fontFamily: 'ui-monospace, "SF Mono", Menlo, Consolas, monospace'
    fontSize: "0.75rem"
    fontWeight: 500
    lineHeight: 1.2
    letterSpacing: "0.02em"
rounded:
  xs: "2px"
  sm: "4px"
  md: "8px"
  lg: "12px"
  full: "9999px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "12px"
  lg: "16px"
  xl: "24px"
components:
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "#ffffff"
    rounded: "{rounded.sm}"
    padding: "8px 16px"
  button-primary-hover:
    backgroundColor: "{colors.primary-hover}"
  button-secondary:
    backgroundColor: "{colors.surface-card}"
    textColor: "{colors.text-primary}"
    rounded: "{rounded.sm}"
    padding: "8px 14px"
  button-pill:
    backgroundColor: "{colors.surface-card}"
    textColor: "{colors.text-secondary}"
    rounded: "{rounded.full}"
    padding: "4px 12px"
  button-pill-active:
    backgroundColor: "{colors.text-primary}"
    textColor: "{colors.neutral-bg}"
    rounded: "{rounded.full}"
    padding: "4px 12px"
  video-card:
    backgroundColor: "{colors.surface-card}"
    textColor: "{colors.text-primary}"
    rounded: "{rounded.md}"
    padding: "8px 10px"
---

# DeltaTube Design System: Zen Curator

## Overview

DeltaTube is a focused Chrome Extension companion for YouTube Watch Later (`playlist?list=WL`). The **Zen Curator** design system harmonizes directly with YouTube's dark theme while deliberately avoiding the algorithmic noise, clutter, and distraction of the main feed.

### Core Metaphor: The Intentional Listening Room
DeltaTube sits beside YouTube like an audio engineer's clean cue monitor. It respects YouTube's native material conventions (pure dark backgrounds, 16:9 thumbnail previews, pill-chip selectors, and red playhead cues), but eliminates autoplay traps, decorative gradients, and attention-grabbing banners.

### Modes and Surfaces
DeltaTube operates across two first-class surfaces:
1. **Chrome Side Panel (`src/sidepanel/`):** A fixed-width (360px–420px) companion docked alongside the active YouTube tab. Prioritizes vertical efficiency, drag-and-drop reordering, instantaneous mood switching (`Focus`, `Balanced`, `Chill`), and safe visual preview before executing paced "Move to top" DOM actions.
2. **Options Page (`src/options/`):** A full-width (800px–1060px) setup console for defining learning goals, relative percentage weights, OpenRouter AI models, batch thresholds, and DOM delay jitter.

---

## Colors

### Surface & Neutral Architecture
The palette mirrors YouTube's dark theme optical standards, preventing visual dissonance when opened side-by-side with `youtube.com`:

* **`--dt-bg: #0f0f0f`** — YouTube pure dark foundation. Zero blue/purple hue cast.
* **`--dt-surface-panel: #161616`** — Outer shell and section grouping backdrop.
* **`--dt-surface-card: #1e1e1e`** — Card elevation for videos, settings blocks, and modal panels.
* **`--dt-surface-hover: #272727`** — Interactive hover wash for list rows, chips, and controls.
* **`--dt-surface-inset: #0a0a0a`** — Sunken container for input fields, logs, and progress wells.

### Ink & Text Hierarchy
* **`--dt-text-primary: #f1f1f1`** — High-contrast off-white for video titles, modal headers, and active buttons.
* **`--dt-text-secondary: #aaaaaa`** — YouTube channel labels, duration metadata, and field descriptions.
* **`--dt-text-tertiary: #717171`** — Placeholder copy, inactive icons, and timestamp separators.

### Brand & Functional Accents
* **`--dt-accent-red: #cc0000`** — Restrained YouTube Crimson. Reserved strictly for primary call-to-action buttons (Apply to Watch Later), active playback indicators, and destructive cancel boundaries. Hover expands to `#e50914`.
* **`--dt-accent-red-subtle: rgba(204, 0, 0, 0.15)`** — Soft background wash for warning states or active apply progress ribbons.
* **`--dt-goal-useful: #22c55e`** — Clean sage emerald for goal-relevance chips, quota completion, and high-utility indicators.
* **`--dt-goal-fun: #c084fc`** — Muted lilac for entertainment, restorative, and mental-reset videos.
* **`--dt-status-warn: #f59e0b`** — Warm amber for manual score overrides (`*`), token quota warnings, and safety delay notices.
* **`--dt-status-danger: #ef4444`** — Signal red for fatal errors and emergency apply stops.

---

## Typography

### Font Family
* **Interface & Headings:** `Roboto, "YouTube Sans", system-ui, -apple-system, "Segoe UI", sans-serif`. Matches the native YouTube font rendering stack across Windows, macOS, and Linux.
* **Data, Timecodes & Scores:** `ui-monospace, "SF Mono", Menlo, Consolas, monospace`. Enforces strict tabular alignment for video durations (`14:20`), sequence positions (`#01`), relevance percentiles (`92%`), and jitter timers (`1800ms`).

### Scale & Rhythm
* **Page / Section Header (`1.05rem` / `17px`, weight `600`, tracking `-0.01em`):** Used in the Side Panel header and Options section titles. Balanced text wrap.
* **Video Card Title (`0.875rem` / `14px`, weight `500`, line-height `1.35`):** Clamped strictly to 2 lines max with `-webkit-line-clamp: 2`. High contrast against card background.
* **Channel & Meta (`0.75rem` / `12px`, weight `400`, color `text-secondary`):** Single-line display with channel name, duration, and score indicators separated by middle dots (`·`).
* **Micro Badges (`0.6875rem` / `11px`, weight `500`, tracking `0.02em`):** Timecode chips and goal tags.

---

## Layout

### Side Panel Grid (Compact Operational Layout)
* **Total Width:** Constrained 360px–420px.
* **Outer Padding:** `12px` horizontal, `12px` top, `16px` bottom.
* **Vertical Flow:**
  1. *Header Deck:* Brand title + Options link + Refresh / Extract triggers.
  2. *Status & Horizon Bar:* Daily goal progress and queue quota indicator.
  3. *Mood Switcher Bar:* YouTube-style horizontal pill track (`Focus`, `Balanced`, `Chill`).
  4. *Scrollable Queue List:* Ranked top-$K$ video cards with drag handles and override triggers.
  5. *Sticky Action Footer:* Paced "Apply to Watch Later" execution trigger with stop safety button and delay counter.

### Options Page Grid (Command Center Layout)
* **Max Container:** `1060px` centered with `24px` horizontal padding.
* **Card Sections:** `18px` padding, `20px` vertical margin between sections.
* **Goal Rows:** 2-column flex rows with slider controls, numerical weights, and remove actions.

---

## Elevation & Depth

Zen Curator relies on **tonal contrast and subtle micro-borders** rather than heavy drop shadows:
* **Level 0 (Foundation):** `#0f0f0f` flat.
* **Level 1 (Panels & Sections):** `#161616` with `1px solid rgba(255, 255, 255, 0.08)`.
* **Level 2 (Cards & Active Elements):** `#1e1e1e` with `1px solid rgba(255, 255, 255, 0.08)`.
* **Hover State:** Background lifts to `#272727` with crisp boundary detection.
* **Active Focus:** `2px solid var(--dt-accent-red)` with `1px` outline-offset.

---

## Shapes

* **Video Thumbnails:** `rounded-sm` (4px radius), 16:9 fixed ratio (`width: 96px; height: 54px` in Side Panel).
* **Timecode Badge:** `rounded-xs` (2px radius), anchored bottom-right of thumbnail (`right: 4px; bottom: 4px`).
* **Category & Mood Pills:** `rounded-full` (9999px pill) mimicking YouTube's search and feed filter chips.
* **Buttons:** `rounded-sm` (4px radius) for standard buttons; `rounded-full` for toggle pills.
* **Cards & Containers:** `rounded-md` (8px radius) for video rows, input fields, and dialog wrappers.

---

## Components

### 1. Mood Switcher Pills
* Horizontal flex container with `gap: 6px`.
* Inactive pill: `#1e1e1e` background, `#aaaaaa` text, `border: 1px solid rgba(255, 255, 255, 0.08)`. Hover transitions to `#272727`.
* Active pill: `#f1f1f1` background, `#0f0f0f` text, `font-weight: 500`. Gives instant, recognizable state.

### 2. Video Queue Card
* Flex row layout:
  * Left: 6-dot drag grip handle (`cursor: grab`).
  * Center-Left: 16:9 thumbnail with bottom-right duration badge (`12:45`) and bottom 2px red progress bar if watched.
  * Center-Right: Title (2 lines max), channel name, and goal badge (e.g. `AI 85%`).
  * Right: Rank sequence number (`#01`) and inline override pencil icon.
* Hover: `#272727` background wash.
* Override active: Subtle amber dot indicator (`*`) showing custom score persisted.

### 3. The Goal Horizon Bar (Signature Move)
* A paper-thin (3px) multi-segment horizon bar pinned beneath the header:
  * Green segment: Accumulated intentional learning minutes.
  * Lilac segment: Entertainment/reset buffer minutes.
  * Empty track: Remaining quota to reach top-$K$ limit.
* Provides continuous feedback on playlist balance without cluttering the screen with charts.

### 4. Action Buttons
* **Primary (Apply to Watch Later):** Solid YouTube Crimson `#cc0000`, `#ffffff` text, uppercase tracking (`0.03em`), bold weight.
* **Secondary (Extract / Reset):** Solid `#1e1e1e`, `#f1f1f1` text, `border: 1px solid rgba(255,255,255,0.1)`.
* **Danger (Stop Apply):** `#ef4444` background with white text and active pulse animation.

---

## Do's and Don'ts

### Do:
* **Do** keep grounds strictly neutral dark (`#0f0f0f` to `#1e1e1e`). Zero blue tinting.
* **Do** reserve crimson `#cc0000` for decisive actions (Apply, Active mood, Destructive stop).
* **Do** use tabular monospaced figures for timecodes, durations, and ranks.
* **Do** clamp video titles to 2 lines to preserve predictable vertical scanning rhythm.
* **Do** show transparent progress when DOM actions are mutating YouTube in real time.

### Don'ts:
* **Don't** use neon cyan, cyber blue, or bright purple as primary button accents.
* **Don't** clutter video cards with unnecessary metrics; show channel, duration, and primary goal match only.
* **Don't** introduce heavy multi-color gradients or glassmorphism blurs that fight with YouTube's interface.
* **Don't** make the user guess what mood mode is active; the pill chip must immediately communicate `Focus`, `Balanced`, or `Chill`.
* **Don't** mutate YouTube without explicit user confirmation and visual preview.

