# Design

## Context

See `proposal.md` for the motivation. What shapes the approach:

- `src/map/index.ts` has two views. The overview is a canvas with HTML titles. The island view is a separate scrolling area with one button per video, an SVG layer for links and the detail panel. Opening one hides the other.
- `renderPanel` already builds the whole detail panel, and `arrange` already spreads thumbnails without overlaps.
- `apply` rebuilds the layout when scores or the list change, and tries to keep the user where they were.
- After `constellation-map-style`, the canvas draws stars, constellation lines, nebula and background stars.

The behaviour was approved by the user on 2027-01-01 in a clickable mockup, a modified copy of the map page with invented videos. In a list of 514 videos, diving into an island of 33 ran at 60 frames per second on the user's computer. Not tried: the user's real list, real YouTube thumbnails, islands above 33 videos, reduced motion and slower computers.

## Goals / Non-Goals

**Goals:**
- One space and one camera, so the user never loses their place.
- Less code than two views: the island screen is deleted, not hidden.

**Non-Goals:**
- A general animation library.
- Thumbnails for more than one island at a time.

## Decisions

### 1. Thumbnails are HTML over the canvas
On a dive, one button per video of that island is placed in a group above the canvas. The group follows the camera through a single CSS transform. In a dive the thumbnails wait in their final places while the stars travel to them; in a slide they move with their stars. Moving each thumbnail on every frame, as the mockup did, made an island of 130 stutter. The canvas keeps drawing stars and lines. Only the current island has thumbnails. They can cover most of the view, so dragging the map may start on one.

*Alternative:* draw the pictures on the canvas. It would lose focus, labels for screen readers and lazy loading.
*Alternative:* keep the island screen and fake the zoom with a transition. The two layouts do not match, so the stars would jump.

### 2. Stars move to make room
Thumbnails are much wider than stars, so they would overlap at the stars' own positions. The existing spreading is run at the arrival scale, and the result is turned back into map coordinates. During the dive each star travels from its home to that place, and its lines follow. Home positions are kept apart and restored on the way back.

Arrival scale: enough room for all thumbnails of the island (116 × 65 px, 18 px apart), and at least 2.6 times the scale that fits the whole map. The chosen video is 216 × 122 px.

### 3. One function for every camera move
A single `fly` takes the target camera, the target places, the thumbnail opacity and an anchor star. It interpolates the scale logarithmically and the anchor's place on screen directly, so the clicked star stays the centre of the movement.

| Move | Time |
|---|---|
| Dive, or flight to another island | 1400 ms |
| Slide inside the constellation | 550 ms |
| Return to the sky | 1050 ms |

The mockup used 1050, 420 and 800 ms. After trying the real list, the user asked for it a little slower.

Ease in and out (quartic). Thumbnails appear in the second half. Flights between islands pull back a little midway. Background stars stretch into short streaks while the scale changes, and that is the only decorative effect.

Pointer, wheel and arrow input is ignored during a move. Time counts from the first frame, so creating the thumbnails does not eat the start of the movement. Starting a new move cancels the old one. With reduced motion the time is 0 and the same function goes straight to the end, so there is one path to test.

These times are longer than usual for a tool. The user asked for a dramatic zoom, and the short slide keeps repeated clicks quick.

*Alternative:* CSS transitions. They cannot keep the canvas and the thumbnails in step.

### 4. Where the camera lands
The chosen video is near the centre of the area left by the panel, moved up to 22% of the width and 20% of the height towards the middle of the island, so that less of it is cut off. Without a chosen video, the whole island is framed.

### 5. Leaving
The camera from before the first dive is saved once and kept through flights between islands. Zooming out below 45% of the arrival scale counts as leaving. A large island is framed from further away than that, so for it the limit is 70% of the scale that frames it. A resize inside a constellation replaces the saved camera with one that fits the whole map. New data keeps the saved camera if the same videos are on the map.

### 6. Dimmed thumbnails stay opaque
A dark film on top darkens them, instead of opacity. With opacity, the star behind showed through. The mockup used a brightness filter, which is slow on many thumbnails at once.

### 7. The panel is the one that exists
`renderPanel` is kept, with a header that names the island and has a close button. The panel takes its width from the map, as it does today on the island screen.

## Risks / Trade-offs

- [Removing a screen that works] → It is removed only after the dive passes its tests, in its own task, so it can be undone alone.
- [Large islands: spreading compares every pair, and every picture is an element] → Test with an island of 100 or more. If it is slow, limit the rounds of spreading first, as the code already does for large islands.
- [Real thumbnails load late and may make the movement stutter] → They load lazily over a neutral background. Check with the real list.
- [A move of over a second tires with use] → Only the first click dives. The times are constants in one place.
- [Users expect a click to open YouTube, as today] → The hover hint says "Click for details", and the panel's main button opens the video.
- [New data arriving during a move] → `apply` ends the move, rebuilds the layout and goes back to the same video without animation.

## Measurements

Measured in the built-in browser at 1440×860 with invented lists. A slow frame took more than 25 ms.

| Case | Dive to the island | Zoom to a video | Slide | Return |
| --- | --- | --- | --- | --- |
| 514 videos, island of 33 | 60 fps, 3 slow | 60 fps | 60 fps | 60 fps, 1 slow |
| Island of 130, JPEG thumbnails | 60 fps, 1 slow | 60 fps, 1 slow | 40–60 fps, 4–8 slow | 60 fps |

The first dive into the island of 130 took 274 ms to start. That includes drawing the invented JPEGs, which real thumbnails do not need. An island of 130 takes about 35 ms to prepare after that.

Not measured: real thumbnails coming from the network.
