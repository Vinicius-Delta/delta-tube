# Tasks

## 1. Sky and constellations

- [x] 1.1 Add the constellation lines as a pure function of the layout, and verify with tests that every line is a real link, that 20 connected videos give 19 lines, that separate parts stay separate and that the result is the same on a second run
- [x] 1.2 Replace the terrain with the nebula in `src/map/draw.ts`, leaving out videos without a match, and verify that the map page tests still pass without a canvas context
- [x] 1.3 Draw the background stars from a fixed seed, and verify in the browser that they move less than the map when panning and never open the hover card
- [x] 1.4 Draw videos as stars with halo and rays, and verify with a test that only the longest one or two videos of each island get rays
- [x] 1.5 Show videos without a match as loose, dimmer stars without the dashed box, and verify with a test that their offsets are stable and that they can still be clicked

## 2. Search, filters and titles

- [x] 2.1 Dim the nebula and the lines of videos left out by a search or a filter, and verify in the browser with the Fun filter on and then off
- [x] 2.2 Restyle the island titles, including the smaller size below scale 1, and verify hover, keyboard focus and that the existing title tests pass unchanged

## 3. Documentation

- [x] 3.1 Add the map nebula exception to `DESIGN.md`, and verify that it names the map canvas as the only place where it applies
- [x] 3.2 Update the map section of the README (sky, lines, loose stars), and verify each sentence against the page

## 4. Integration check

- [x] 4.1 Run the full test suite, the type check and the build, and verify that all pass
- [x] 4.2 Compare the page with the values in `design.md` using invented lists of about 140 and 500 videos, and verify that panning stays smooth
- [x] 4.3 With the user, reload the extension, open the map with the real list and adjust glow or titles if needed, recording any new value in `design.md`
