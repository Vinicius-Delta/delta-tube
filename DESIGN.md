---
name: DeltaTube Zen Curator
description: Minimalist distraction-free YouTube Dark companion and queue sequencer
colors:
  primary: "#cc0000"
  primary-hover: "#e50914"
  primary-subtle: "rgba(204, 0, 0, 0.15)"
  goal-useful: "#22c55e"
  goal-useful-subtle: "rgba(34, 197, 94, 0.15)"
  goal-useful-border: "rgba(34, 197, 94, 0.3)"
  goal-fun: "#c084fc"
  goal-fun-subtle: "rgba(192, 132, 252, 0.15)"
  goal-fun-border: "rgba(192, 132, 252, 0.3)"
  status-warn: "#f59e0b"
  status-warn-subtle: "rgba(245, 158, 11, 0.15)"
  status-warn-border: "rgba(245, 158, 11, 0.3)"
  status-danger: "#ef4444"
  status-danger-hover: "#dc2626"
  status-danger-subtle: "rgba(239, 68, 68, 0.15)"
  status-danger-border: "rgba(239, 68, 68, 0.3)"
  neutral-bg: "#0f0f0f"
  surface-inset: "#0a0a0a"
  surface-panel: "#161616"
  surface-queue-card: "#181818"
  surface-card: "#1e1e1e"
  surface-elevated: "#212121"
  surface-hover: "#272727"
  border-subtle: "rgba(255, 255, 255, 0.08)"
  border-default: "#2e2e2e"
  border-hover: "#3f3f3f"
  border-focus: "rgba(204, 0, 0, 0.65)"
  text-primary: "#f1f1f1"
  text-secondary: "#aaaaaa"
  text-tertiary: "#717171"
typography:
  display:
    fontFamily: 'Roboto, "YouTube Sans", system-ui, -apple-system, "Segoe UI", sans-serif'
    fontSize: "1.45rem"
    fontWeight: 600
    lineHeight: 1.3
    letterSpacing: "-0.015em"
  headline:
    fontFamily: 'Roboto, "YouTube Sans", system-ui, -apple-system, "Segoe UI", sans-serif'
    fontSize: "1.05rem"
    fontWeight: 600
    lineHeight: 1.3
    letterSpacing: "-0.01em"
  title:
    fontFamily: 'Roboto, "YouTube Sans", system-ui, -apple-system, "Segoe UI", sans-serif'
    fontSize: "0.8125rem"
    fontWeight: 600
    lineHeight: 1.34
    letterSpacing: "-0.01em"
  body:
    fontFamily: 'Roboto, "YouTube Sans", system-ui, -apple-system, "Segoe UI", sans-serif'
    fontSize: "0.8125rem"
    fontWeight: 400
    lineHeight: 1.45
    letterSpacing: "0em"
  label:
    fontFamily: 'Roboto, "YouTube Sans", system-ui, -apple-system, "Segoe UI", sans-serif'
    fontSize: "0.6875rem"
    fontWeight: 600
    lineHeight: 1.3
    letterSpacing: "0.03em"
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
    padding: "7px 14px"
  button-primary-hover:
    backgroundColor: "{colors.primary-hover}"
  button-secondary:
    backgroundColor: "{colors.surface-hover}"
    textColor: "{colors.text-primary}"
    rounded: "{rounded.sm}"
    padding: "7px 14px"
  button-secondary-hover:
    backgroundColor: "#383838"
  button-danger:
    backgroundColor: "{colors.status-danger}"
    textColor: "#ffffff"
    rounded: "{rounded.sm}"
    padding: "7px 14px"
  button-danger-hover:
    backgroundColor: "{colors.status-danger-hover}"
  input-field:
    backgroundColor: "{colors.surface-inset}"
    textColor: "{colors.text-primary}"
    rounded: "{rounded.sm}"
    padding: "7px 10px"
  preview-select:
    backgroundColor: "{colors.surface-inset}"
    textColor: "{colors.text-primary}"
    rounded: "{rounded.sm}"
    padding: "4px 6px"
  stat-pill:
    backgroundColor: "{colors.surface-inset}"
    textColor: "{colors.text-secondary}"
    rounded: "{rounded.sm}"
    padding: "2px 7px"
  copilot-chip:
    backgroundColor: "{colors.surface-card}"
    textColor: "{colors.text-primary}"
    rounded: "{rounded.full}"
    padding: "3px 9px"
  copilot-chip-hover:
    backgroundColor: "{colors.surface-hover}"
  queue-card:
    backgroundColor: "{colors.surface-queue-card}"
    textColor: "{colors.text-primary}"
    rounded: "{rounded.md}"
    padding: "8px 10px"
  queue-card-hover:
    backgroundColor: "#202020"
  goal-card:
    backgroundColor: "{colors.surface-card}"
    textColor: "{colors.text-primary}"
    rounded: "{rounded.md}"
    padding: "12px 14px"
  copilot-panel:
    backgroundColor: "{colors.surface-card}"
    textColor: "{colors.text-primary}"
    rounded: "{rounded.md}"
    height: "520px"
---

# Design System: DeltaTube Zen Curator

## Overview

**Creative North Star: "The Intentional Listening Room"**

DeltaTube is a focused Chrome Extension companion for YouTube Watch Later (`playlist?list=WL`). The **Zen Curator** design system harmonizes optically with YouTube's native dark theme while deliberately rejecting the algorithmic noise, promotional banners, and attention traps of the main feed. Sitting beside YouTube like an audio engineer's cue monitor, it prioritizes agency, transparent scoring, and non-destructive preview before any DOM mutation occurs.

Across both first-class surfaces—the compact **Chrome Side Panel** (`360px–420px`) and the full-width **Options Command Center** (`max-width: 1060px`)—the interface relies on neutral carbon grounds, crisp hairlines, tabular monospaced figures, and semantic lane badges. Complexity is tucked into progressive-disclosure drawers and structured diff cards so the default scan path stays calm and decisive.

**Key Characteristics:**
- **Zero-Cast Carbon Neutrality:** Pure achromatic dark surfaces match YouTube Dark side-by-side without blue, slate, or purple tinting.
- **Restrained Crimson Authority:** Primary crimson is reserved strictly for high-commitment actions, active progress bars, and focus rings.
- **Dual-Lane Semantic Clarity:** Intentional learning (Sage Emerald) and restorative fun (Muted Lilac) remain visually distinct across horizon bars, lane pills, and score drawers.
- **Tabular Precision:** Timecodes, queue positions, goal percentages, view counts, and pacing intervals always render in monospaced tabular numerals.
- **Progressive Disclosure:** Video cards show only essential scan metadata at rest, expanding via an inline `<details>` drawer for per-goal score breakdowns and manual overrides.

## Colors

The palette mirrors YouTube's dark-mode luminance steps while introducing disciplined semantic accents for learning goals, restorative entertainment, and manual override states.

### Primary
- **Restrained YouTube Crimson** (`--dt-accent-red`, `{colors.primary}`): Reserved for primary call-to-action buttons (`Apply Queue to Watch Later`, `Read Watch Later List`, `Send`), active scoring/apply progress fills, links, and focus outlines.
- **Crimson Hover Signal** (`--dt-accent-red-hover`, `{colors.primary-hover}`): Interactive hover lift for primary buttons.
- **Crimson Subtle Wash** (`--dt-accent-red-subtle`, `{colors.primary-subtle}`): Soft background tint and text-selection highlight (`rgba(204, 0, 0, 0.35)`).

### Secondary
- **Sage Emerald (Useful / Learning Lane)** (`--dt-goal-useful`, `{colors.goal-useful}`): Identifies goal-aligned learning videos, positive diff additions (`+ [NEW]`), and no-rescore badges, paired with `--dt-goal-useful-subtle` (`{colors.goal-useful-subtle}`) fills and `--dt-goal-useful-border` (`{colors.goal-useful-border}`) strokes.
- **Muted Lilac (Fun / Restorative Lane)** (`--dt-goal-fun`, `{colors.goal-fun}`): Identifies restorative entertainment videos and fun-score pills inside the queue preview and score drawer, paired with `--dt-goal-fun-subtle` (`{colors.goal-fun-subtle}`) and `--dt-goal-fun-border` (`{colors.goal-fun-border}`).

### Tertiary
- **Override Amber** (`--dt-status-warn`, `{colors.status-warn}`): Signals manual score overrides (`*`), rate-limit prompts, API key notices, and rescore-required badges in Goal Copilot, paired with `--dt-status-warn-subtle` (`{colors.status-warn-subtle}`) and `--dt-status-warn-border` (`{colors.status-warn-border}`).
- **Signal Stop Red** (`--dt-status-danger`, `{colors.status-danger}`): Dedicated to emergency cancellation (`Stop Scoring`, `Cancel Apply`), goal removal actions, and error banners, lifting to `--dt-status-danger-hover` (`{colors.status-danger-hover}`) on hover.

### Neutral
- **YouTube Dark Foundation** (`--dt-bg`, `{colors.neutral-bg}`): Root page canvas across both the Side Panel and Options Page.
- **Sunken Inset Well** (`--dt-surface-inset`, `{colors.surface-inset}`): Deepest recessed plane for text inputs, selects, stat pills, Copilot message streams, and diff proposal cards.
- **Section Panel Surface** (`--dt-surface-panel`, `{colors.surface-panel}`): Grouping shell for Options sections, the Side Panel preview toolbar, goal allocation container, and expanded drawer bodies.
- **Queue Card Surface** (`{colors.surface-queue-card}`): Dedicated resting surface for ranked video cards inside the Side Panel preview list, lifting to `#202020` on hover.
- **Elevated Card Surface** (`--dt-surface-card`, `{colors.surface-card}`): Standard card elevation for Side Panel status cards, Options goal rows, and the Goal Copilot container.
- **Interactive Hover Wash** (`--dt-surface-hover`, `{colors.surface-hover}`): Secondary button rest surface and interactive hover state for chips and controls.
- **Hairline & Border Ramp** (`--dt-border-subtle` `{colors.border-subtle}`, `--dt-border-default` `{colors.border-default}`, `--dt-border-hover` `{colors.border-hover}`, `--dt-border-focus` `{colors.border-focus}`): Structural 1px boundaries that separate tonal planes without drop shadows.
- **Three-Tier Ink Hierarchy** (`--dt-text-primary` `{colors.text-primary}`, `--dt-text-secondary` `{colors.text-secondary}`, `--dt-text-tertiary` `{colors.text-tertiary}`): Off-white primary copy (`#f1f1f1`), muted silver metadata (`#aaaaaa`), and dim zinc separators (`#717171`).

### Named Rules
**The Zero-Blue Ground Rule.** Neutral backgrounds and elevated cards must stay strictly achromatic (`#0a0a0a` through `#272727`); never introduce slate, navy, or purple casts into structural surfaces.

**The Map Nebula Exception.** The Watch Later map canvas (`src/map/`) is the only place where a background may carry colour: a faint nebula behind each island, tinted by the lane colours of its videos. The ground under it stays `#0a0a0a`, and the nebula must never hide the edge or the colour of a video. Panels, cards and every other page keep the Zero-Blue Ground Rule.

**The Crimson Scarcity Rule.** Primary crimson (`#cc0000`) is reserved for decisive user commitments, active progress bars, and focus rings—never for passive badges, decorative borders, or static containers.

## Typography

**Display & Interface Font:** `Roboto, "YouTube Sans", system-ui, -apple-system, "Segoe UI", sans-serif` (`--dt-font-sans`)
**Label / Mono Font:** `ui-monospace, "SF Mono", Menlo, Consolas, monospace` (`--dt-font-mono`)

**Character:** Familiar, utilitarian, and native to YouTube's typographic voice, pairing compact humanist sans-serif prose with strict tabular monospace for every numeric metric and duration badge.

### Hierarchy
- **Display** (`600`, `1.45rem`, `line-height: 1.3`, `letter-spacing: -0.015em`): Top-level Options Page header (`h1`).
- **Headline** (`600`, `1.05rem` in Options `h2` / `0.9375rem` in Side Panel `h1`, `line-height: 1.3`, `letter-spacing: -0.01em`): Major surface and section titles with `text-wrap: balance`.
- **Title** (`500–600`, `0.8125rem` / `13px`, `line-height: 1.34`, `letter-spacing: -0.01em`): Side Panel card headers (`h2`), `.preview-title`, and `.queue-card-title` (clamped to 2 lines via `-webkit-line-clamp: 2`).
- **Body** (`400`, `0.8125rem` / `13px`, `line-height: 1.45`): Default interface copy, form labels, Copilot chat messages, and alert descriptions.
- **Label** (`600`, `0.625rem–0.6875rem` / `10px–11px`, `letter-spacing: 0.03em–0.04em`, uppercase on `.control-label` and `.drawer-goals-header`): Micro section headers, lane badges (`.lane-badge`), theme pills (`.theme-pill`), and manual override markers (`.manual-marker`).
- **Mono** (`500–700`, `0.625rem–0.75rem`, `line-height: 1.2`, `font-variant-numeric: tabular-nums`): Queue position badges (`#1`), thumbnail durations (`14:20`), goal allocation stats, view counts, and percentage pills.

### Named Rules
**The Tabular Metric Rule.** Every number that can change or align vertically—durations, ranks, percentages, view counts, and batch counters—must use `--dt-font-mono` with `font-variant-numeric: tabular-nums`.

**The Two-Line Title Ceiling Rule.** Video titles in the Side Panel must clamp at 2 lines (`-webkit-line-clamp: 2`) so no verbose YouTube title can break vertical scanning rhythm.

## Layout

DeltaTube adapts its spatial density to two distinct operational contexts while sharing a unified 4px base spacing rhythm (`4px`, `8px`, `12px`, `16px`, `24px`):

- **Side Panel Surface (`src/sidepanel/`):**
  - Constrained width (`360px–420px`) with `12px` outer body padding.
  - Cards (`.card`) use `10px 12px` internal padding and `10px` vertical stacking gaps.
  - **Preview Toolbar (`.preview-toolbar`):** 2-column CSS grid (`grid-template-columns: 1fr 1fr`, `gap: 8px`, `padding: 6px 8px`) housing compact Priority and Mood `<select>` controls side by side.
  - **Queue Card List (`.queue-card-list`):** Vertical flex stack (`gap: 8px`) where each card pairs a fixed `96px × 54px` (16:9) thumbnail on the left with a flexible metadata column (`min-width: 0`) on the right and a full-bleed expandable drawer below.
- **Options Page Surface (`src/options/`):**
  - Centered `.container` (`max-width: 1060px`) with `24px` body padding.
  - Sections (`section`) use `18px 20px` padding and `20px` bottom margin.
  - **Dual-View Goals Layout (`.goals-dual-container`):** 2-column grid (`grid-template-columns: 1fr 1fr`, `gap: 20px`, `align-items: start`) placing the `520px`-tall **Goal Copilot** conversational panel on the left and the **Active Goals** list on the right. Collapses cleanly to a single column (`grid-template-columns: 1fr`) at `@media (max-width: 860px)`.

## Elevation & Depth

Zen Curator is **tonally layered and flat at rest**, conveying hierarchy through calibrated background luminance steps (`#0a0a0a` inset → `#0f0f0f` canvas → `#161616` panel → `#181818` queue row → `#1e1e1e` card → `#272727` interactive control) and `1px solid` micro-borders rather than ambient drop shadows.

### Shadow Vocabulary
- **Floating Tooltip Shadow** (`box-shadow: 0 4px 12px rgba(0, 0, 0, 0.6)`): Used exclusively on `.goal-alloc-tooltip` so the floating goal-minute breakdown separates cleanly over the dark bar.
- **Focus Ring Glow** (`box-shadow: 0 0 0 1px var(--dt-border-focus)`): Paired with `border-color: var(--dt-border-focus)` on focused `<input>`, `<select>`, and `<textarea>` controls.

### Named Rules
**The Tonal Plane Rule.** Depth between resting containers is achieved by stepping surface lightness (`#0f0f0f` → `#161616` → `#1e1e1e`) and framing with `1px solid rgba(255, 255, 255, 0.08)`—never by adding box shadows to cards.

## Shapes

The form language balances YouTube's crisp rectangular video geometry with pill-shaped status tags:

- **Micro Radius (`2px`, `--dt-radius-xs`):** Thumbnail overlays (`.queue-card-pos`, `.queue-card-duration`), inline `<code>` tags, diff rescore badges, and the asymmetric speech-bubble corner (`border-bottom-right-radius: 2px` / `border-bottom-left-radius: 2px`) on Goal Copilot chat messages.
- **Control Radius (`4px`, `--dt-radius-sm`):** Standard buttons, text inputs, selects, `96px × 54px` video thumbnails, stat pills, theme pills, and manual override badges.
- **Container Radius (`8px`, `--dt-radius-md`):** Primary cards (`.card`), queue cards (`.queue-card`), Options sections, Goal Copilot panel, alert banners, and override editor blocks.
- **Pill Radius (`9999px`, `--dt-radius-full`):** Lane badges (`.lane-badge`), Goal Copilot quick-prompt chips (`.copilot-chip`), percentage badges (`.pct-badge`), and progress/allocation bar tracks.
- **Structural Dividers:** `1px solid rgba(255, 255, 255, 0.08)` for card and drawer borders; `1px dashed` dividers inside score breakdown drawers and Goal Copilot diff proposals.

## Components

Components feel **pragmatic, compact, and responsive**, providing immediate state feedback (`0.12s–0.15s ease`) and subtle tactile press scaling (`transform: scale(0.98)`).

### Buttons
- **Shape:** Standard control radius (`4px`, `--dt-radius-sm`), `font-weight: 500`, `letter-spacing: 0.01em`, `padding: 5px 11px` in the Side Panel (`0.75rem`) and `7px 14px` in Options (`0.8125rem`).Full-width `.apply-queue-btn` uses `8px` radius (`--dt-radius-md`), `8px 12px` padding, and `font-weight: 600`.
- **Primary:** Solid crimson (`{colors.primary}`) with `#ffffff` text.
- **Hover / Focus:** Lifts to `{colors.primary-hover}` on hover; presses to `scale(0.98)` (`scale(0.99)` on `.apply-queue-btn`); `2px solid var(--dt-border-focus)` outline on `:focus-visible`. Disabled state drops to `opacity: 0.45` with `cursor: not-allowed`.
- **Secondary / Danger:** `.secondary` uses `#272727` background, `#f1f1f1` text, and `1px solid rgba(255, 255, 255, 0.08)` border, lifting to `#383838` with `rgba(255, 255, 255, 0.15)` border on hover. `.danger` uses `#ef4444` background and lifts to `#dc2626` on hover.

### Chips
- **Style:** Three distinct chip patterns serve different density roles:
  - **Stat Pills (`.stat-pill`):** Sunken `#0a0a0a` background, `1px solid rgba(255, 255, 255, 0.08)` border, `4px` radius, `2px 7px` padding, monospaced tabular count (`#f1f1f1` strong value inside `#aaaaaa` label).
  - **Semantic Lane & Override Badges (`.lane-badge`, `.theme-pill`, `.manual-marker`):** Compact `0.625rem` (`10px`) badges inside video cards. `.lane-useful` uses emerald tint (`rgba(34, 197, 94, 0.15)`) and pill radius (`9999px`); `.lane-fun` uses lilac tint (`rgba(192, 132, 252, 0.15)`) and pill radius; `.theme-pill` uses neutral `rgba(255, 255, 255, 0.08)` with `4px` radius; `.manual-marker` uses amber tint (`rgba(245, 158, 11, 0.15)`) with `4px` radius.
  - **Copilot Quick-Prompt Chips (`.copilot-chip`):** Interactive pill buttons (`9999px` radius, `3px 9px` padding, `0.75rem`) in `#1e1e1e` with `1px solid rgba(255, 255, 255, 0.08)` border.
- **State:** `.copilot-chip` lifts to `#272727` background and `#3f3f3f` border on hover.

### Cards / Containers
- **Corner Style:** `8px` radius (`--dt-radius-md`).
- **Background:** `#1e1e1e` for status and goal cards; `#161616` for Options sections and preview sub-panels; `#181818` for queue video cards.
- **Shadow Strategy:** Flat tonal layering with zero drop shadows (see Elevation & Depth).
- **Border:** `1px solid rgba(255, 255, 255, 0.08)` at rest, brightening to `#3f3f3f` on `.queue-card:hover` and `.goal-item:hover`, or `rgba(245, 158, 11, 0.4)` when `.queue-card.has-override` is active.
- **Internal Padding:** `10px 12px` in Side Panel `.card`, `8px 10px` in `.queue-card-main`, `12px 14px` in `.goal-item`, and `18px 20px` in Options `section`.

### Inputs / Fields
- **Style:** Sunken `#0a0a0a` (`--dt-surface-inset`) background, `1px solid #2e2e2e` (`--dt-border-default`) stroke, `#f1f1f1` text, `4px` radius (`--dt-radius-sm`), `4px 8px` padding in Side Panel and `7px 10px` in Options.
- **Focus:** Border shifts to `rgba(204, 0, 0, 0.65)` (`--dt-border-focus`) with `box-shadow: 0 0 0 1px var(--dt-border-focus)` and crimson caret (`caret-color: var(--dt-accent-red)`).
- **Error / Disabled:** Alert banners use `.alert-warn` (amber tint `#fde68a` text) and `.alert-error` (danger tint `#fecaca` text); disabled inputs mute while preserving layout stability.

### Navigation
- **Cross-Surface Header & Preview Toolbar:** Top-level navigation between surfaces is anchored in the Side Panel `h1` header flex bar (`DeltaTube Prioritizer` title on the left, secondary `Options` button on the right). Inside the queue preview, the 2-column `.preview-toolbar` pairs uppercase `0.625rem` labels (`Priority`, `Mood`) with full-width `.preview-select` dropdowns (`#0a0a0a` background, `#2e2e2e` border, `#3f3f3f` hover border) for zero-latency re-ranking.

### Goal Horizon Allocation Bar
- **Signature Multi-Segment Meter (`.goal-distribution-card` / `.goal-alloc-bar`):** A `6px`-tall pill-rounded (`9999px`) horizontal bar inside a `#161616` panel card that visualizes watched-minute distribution across active goals (`#22c55e`, `#c084fc`, `#f59e0b`, `#38bdf8`, etc.). Hovering dims sibling segments to `opacity: 0.75`, brightens the active segment (`filter: brightness(1.2)`), and reveals `.goal-alloc-tooltip`—a floating `#141414` monospaced pill positioned `calc(100% + 6px)` above the bar with a color dot, goal name, and allocated minutes/percentage.

### Video Queue Card & Score Breakdown Drawer
- **Compact Row + Progressive Drawer (`.queue-card` + `.queue-drawer`):** Each ranked video card combines:
  1. **Thumbnail Box (`96px × 54px`):** Pure `#000000` letterbox frame with top-left rank badge (`.queue-card-pos` in `rgba(15, 15, 15, 0.92)`) and bottom-right duration badge (`.queue-card-duration` in `rgba(0, 0, 0, 0.88)`).
  2. **Metadata Stack:** 2-line clamped title link, single-line channel/published/views row separated by middle dots (`·`), and semantic badge strip (`.lane-badge`, `.theme-pill`, `.manual-marker`).
  3. **Expandable `<details class="queue-drawer">`:** Full-width footer bar (`rgba(15, 15, 15, 0.6)`) with a rotating chevron (`cubic-bezier(0.16, 1, 0.3, 1)`). Opening reveals `.queue-drawer-body` (`#161616`) with tabular score rows, a responsive per-goal score grid (`repeat(auto-fill, minmax(120px, 1fr))`), and an inline `.override-editor` for overriding theme, fun score, and goal relevance.

### Goal Copilot & Diff Proposal Panel
- **Conversational Advisor (`.copilot-panel` + `.diff-proposal-card`):** A `520px`-tall flex column in Options pairing a `#161616` header, `#0a0a0a` scrollable message stream, quick-prompt chip strip (`.copilot-chips`), and bottom input bar. Assistant messages that propose goal changes embed a `.diff-proposal-card` (`#0a0a0a` inset card with dashed item rows, `+ [NEW]` in `#22c55e`, `- [REMOVED]` in `#ef4444`, `~` weight shifts in `#cc0000`, a rescore-impact badge, and `Apply Changes` / `Discard` actions).

## Do's and Don'ts

### Do:
- **Do** keep all structural surfaces strictly neutral (`#0a0a0a` to `#272727`) so the Side Panel feels native beside YouTube Dark.
- **Do** use `--dt-font-mono` with `font-variant-numeric: tabular-nums` for every duration, rank position, percentage, and counter.
- **Do** clamp video titles to 2 lines (`-webkit-line-clamp: 2`) and channel names to a single truncated line (`max-width: 130px`) to protect Side Panel scan rhythm.
- **Do** indicate manual score overrides with both the `.has-override` amber card border (`rgba(245, 158, 11, 0.4)`) and the `.manual-marker` (`*`) badge.
- **Do** require explicit user confirmation before executing DOM-mutating Watch Later reordering or applying Goal Copilot diff proposals.

### Don't:
- **Don't** use neon cyan, electric blue, or multi-stop gradients as primary accents or card backgrounds.
- **Don't** place heavy drop shadows on resting cards; use tonal steps and `1px solid rgba(255, 255, 255, 0.08)` borders instead.
- **Don't** expose raw per-goal relevance matrices on the collapsed video card face; keep detailed scores inside `.queue-drawer`.
- **Don't** let Side Panel horizontal layouts overflow `360px` width; use `min-width: 0` and text ellipsis on flex/grid children.
