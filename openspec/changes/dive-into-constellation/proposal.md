# Proposal

## Why

Clicking a video on the map opens YouTube at once, so there is no way to look at it first. The details already exist, but only on a separate island screen that replaces the map and loses the user's place. The user wants a click to dive into the video, inside the same sky.

## What Changes

- Clicking a video moves the camera into its constellation and shows its details in a panel beside the map. It no longer opens YouTube.
- YouTube opens only from the panel (button or picture) or from a double click on a thumbnail.
- On arrival, the stars of that constellation become thumbnails. The chosen video is larger, its closest videos stay bright and the others are dimmed.
- Clicking another video of the same constellation slides the camera instead of diving again.
- Clicking an island title, or the sky inside an island, dives to show the whole constellation, without a panel.
- Escape, a click on empty sky, "Back to map" or zooming out far enough returns to the view the user left.
- Arrow keys move from star to star. Today a video on the overview cannot be reached by keyboard.
- Remove the separate island screen. Its thumbnails, details and shortcuts to related islands move into the sky.
- Skip the camera movement when the system asks for reduced motion.

Out of scope: entering a constellation only by zooming in, the description text in the panel, other actions on a video from the map, and any change to grouping or positions.

This change depends on `constellation-map-style`, which must be implemented first.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `watch-later-map`: adds what a click on a video or an island does, how the user moves inside a constellation and returns, keyboard use, and reduced motion.

## Impact

- **Code:** `src/map/index.ts` (most of the work), `src/map/draw.ts`, `src/map/index.html`. The island screen code and its styles are deleted.
- **Tests:** `tests/map-page.test.ts` has tests that open an island and read its details. They must be updated.
- **Behaviour:** a click that used to open YouTube no longer does. The hover hint and the README say what it does now.
- **Data, permissions, cost:** no change.
- **Dependencies:** none added.
