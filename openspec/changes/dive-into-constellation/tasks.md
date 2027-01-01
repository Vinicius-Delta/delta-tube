# Tasks

Start only after `constellation-map-style` is implemented.

## 1. Camera and places

- [x] 1.1 Keep home positions apart from drawn positions, and spread thumbnails at the arrival scale as a pure function, and verify with tests that no two thumbnails overlap in islands of 8, 33 and 120 videos
- [x] 1.2 Add the single camera move with its times, cancelling and reduced motion, and verify with tests that it ends at the exact target, that a new move replaces the old one and that reduced motion ends in the same state at once
- [x] 1.3 Stretch the background stars while the scale changes, and verify in the browser that they are points again when the move ends

## 2. Dive and details

- [x] 2.1 Add the thumbnail layer for the current island, with the chosen, close and dimmed states, and verify with tests that only that island has thumbnails and that each one has the video title as its label
- [x] 2.2 Make a click on a video dive and show the panel, with the island name and a close button, and verify with tests that no tab opens, that "Watch on YouTube" opens the right address and that a video without a score or a match works
- [x] 2.3 Make a click on another video slide, including from the closest videos list and the search, and verify with tests that the panel and the largest thumbnail change
- [x] 2.4 Make titles and the sky inside an island show the whole constellation, with shortcuts to related islands, and verify with tests that closing the details leads to the same view
- [x] 2.5 Change the hover hint to "Click for details" and update the map section of the README, and verify that neither still says that a click opens the video

## 3. Return and keyboard

- [x] 3.1 Return to the saved view by Escape, empty sky, "Back to map" and zooming out, and verify with tests for a panned sky, several constellations and a resized window
- [x] 3.2 Add the arrow keys and the visible focus, and verify with tests that filtered videos are skipped and that nothing changes when there is no video in that direction
- [x] 3.3 Keep the selected video when scores or the list change, and verify with tests for a video that stays and one that is removed

## 4. Remove the island screen

- [x] 4.1 Delete the island screen code and styles and move its tests to the new behaviour, and verify that no reference to it is left and that the map page tests pass

## 5. Integration check

- [x] 5.1 Run the full test suite, the type check and the build, and verify that all pass
- [x] 5.2 Measure a dive with invented lists of about 140 and 500 videos and an island of 100 or more, and record the result in `design.md`
- [ ] 5.3 With the user, reload the extension and try the dive with the real list and real thumbnails, and with reduced motion on, adjusting the times if needed
