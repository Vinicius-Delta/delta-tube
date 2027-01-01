# Proposal

## Why

The map works, but it looks like a contour chart: grey terrain, heavy island titles and glossy dots. The user wants it to be more interesting to look at, like the constellations in Skyrim, without making a video harder to find.

## What Changes

- Replace the terrain and its contour lines with a dark sky: small background stars and a soft nebula behind each island, tinted by the lanes of the videos there.
- Draw each video as a star with a crisp edge in its lane colour. Size still shows its length, and only the longest video or two of each island get rays.
- Join the videos of an island with few lines, like a constellation. Every line is a real link between two similar videos.
- Show videos without a close match as loose, dimmer stars without a nebula, and drop the dashed box around them.
- Turn island titles into quiet star chart lettering: thin, spaced capitals with a small video count below.
- Dim the sky when a search or a filter is on, so that the matching videos stand out.
- Add a rule to `DESIGN.md` that allows the tinted nebula on the map only.

Out of scope: drawings of figures behind the islands, a blue background, animation, how videos are grouped or placed, and what a click does. The click changes in `dive-into-constellation`, which builds on this change.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `watch-later-map`: adds how islands, lines and videos without a match are shown, and how the sky steps back during a search or a filter.

## Impact

- **Code:** `src/map/draw.ts` (most of the work), `src/map/index.html` (titles), and small parts of `src/map/index.ts`.
- **Docs:** `DESIGN.md` and the map section of the README.
- **Data, permissions, cost:** no change. Nothing new is stored or sent, and the map does not need to be built again.
- **Dependencies:** none added.
