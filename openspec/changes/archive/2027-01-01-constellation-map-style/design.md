# Design

## Context

See `proposal.md` for the motivation. What shapes the approach:

- The overview is one canvas. `paintTerrain` in `src/map/draw.ts` paints an image once per layout, and `drawFrame` draws everything else on every pan and zoom.
- `layout.neighbors` already holds only real links, up to 8 per video. Today up to two per video are drawn.
- Island titles are HTML buttons placed over the canvas.
- `DESIGN.md` requires neutral backgrounds (the Zero-Blue Ground Rule).
- The map tests run in jsdom, which has no canvas context, so every paint function must accept a missing one.

The look was approved by the user on 2027-01-01 in a clickable mockup, a modified copy of the map page with invented videos. It was checked with 139 and 514 videos. In an early version of it, drawing a frame with 514 videos took about 4 ms on the user's computer. In the implemented page, panning 514 invented videos took about 2 ms of script per frame and ran at 60 frames per second. The mockup lives outside the project, in a temporary folder, so the approved values are recorded here.

## Goals / Non-Goals

**Goals:**
- The approved look, with values that can be tuned in one place.
- No visible slowdown when panning a list of 500 videos.

**Non-Goals:**
- Changing `src/core/map.ts`: groups, positions and links stay as they are.
- A setting to choose the look or the amount of glow.

## Decisions

### 1. The nebula is painted once, like the terrain it replaces
`paintTerrain` becomes a soft density image: each video adds light with a 25-unit spread, its lane colour tints it, and smooth noise gives it the texture of a cloud. It is stored at one pixel per 3 map units and scaled by the canvas.

Approved values: maximum opacity 62 of 255 before the noise, density factor 0.34, and a colour that is 62% lane and 38% light grey. Two other levels were rejected: 82 hid the videos and 36 lost the effect.

*Alternative:* CSS blur or a filter on every frame. It costs more on each pan and gives less control.

### 2. Lines are a minimum spanning tree over real links
For each island, sort its links by drawn distance and keep a link only when it joins two parts that are still separate (Kruskal). Ties are settled by video id, so the result is stable. It is computed once per layout. Lines stop 3 pixels short of each star.

Some lines cross, because positions come from similarity and no line is invented to avoid it.

*Alternative:* the two closest links per video, as today. It gives triangles and clusters instead of a figure.
*Alternative:* lines chosen only for looks. Rejected, because a line must mean that two videos are alike.

Between islands, one dotted line per related pair replaces the up to three lines of today.

### 3. Star, halo and rays
- Radius: `max(2, (r - 1.2) × 0.78 × √scale)`, where `r` is today's `dotRadius`. The pointer area is 5 pixels wider than the disc, and at least 9. A solid disc in the lane colour with a white centre of 36% of the radius.
- Halo: 4.6 times the radius, with opacity 0.55 at the centre, 0.25 at 22%, 0.06 at 52% and 0 at the edge. Each lane's halo is painted once and reused.
- Rays: only the longest video of an island, or the two longest from 15 videos up. When many stars had rays, none stood out.
- Videos without a match get half the halo and no nebula. A fixed offset of 4 to 8 map units per video, derived from its id, breaks the visible grid of that area.

### 4. Background stars
About 1,700 points from a fixed seed, 1 to 1.5 pixels wide, with opacity from 0.06 to 0.46, most of them near the low end. They follow the camera at a fraction of its speed, which gives depth when panning.

### 5. Titles stay in HTML
Name: 0.8125rem, weight 400, capitals through CSS, letter spacing 0.2em, 86% white. Count: 0.625rem mono, `#8f8f8f`. Below scale 1, the name drops to 0.6875rem with 0.14em. Hover and focus turn the name white.

The text itself keeps its case, so the search, the tests and screen readers are not affected.

*Alternative:* light lowercase at 1.0625rem, closer to the rest of the interface. The user chose the capitals.

### 6. A narrow exception in `DESIGN.md`
The new rule allows a nebula tinted by lane colours on the map canvas only. The ground stays `#0a0a0a`, and panels, cards and the other pages keep the Zero-Blue Ground Rule.

## Risks / Trade-offs

- [Lane colour is the only sign of the lane on the map] → This is so today. The hover card still names the lane in text.
- [In long lists some titles touch stars of the island above] → Smaller titles when zoomed out reduce it. Moving islands apart would change the layout, which is out of scope.
- [A real list has less tidy groups than the invented one] → The last task is a review with the user's own list, and only the values above should need tuning.
- [Slower computers] → Nothing is animated, so a slow frame is felt only while panning.
