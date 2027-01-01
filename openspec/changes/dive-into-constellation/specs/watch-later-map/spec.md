# Spec Delta

## ADDED Requirements

### Requirement: Show a video's details when it is clicked
Clicking a video on the map SHALL show its details beside the map and SHALL NOT open YouTube. The details SHALL include its picture, title, channel, length, lane, scores when it has them, and closest videos. YouTube SHALL open only when the user asks for it from the details or double-clicks a thumbnail.

#### Scenario: Click on a star
- **WHEN** the user clicks a video on the map
- **THEN** its details appear beside the map and no tab is opened

#### Scenario: Watch the video
- **WHEN** the details are shown and the user activates "Watch on YouTube"
- **THEN** the video opens on YouTube

#### Scenario: Video without a score
- **WHEN** the user clicks a video that was not scored
- **THEN** its details appear without scores

#### Scenario: Video chosen in the search
- **WHEN** the user presses Enter in the search and a video matches
- **THEN** the map goes to the first match and shows its details, as a click would

### Requirement: Dive into the constellation of a video
When a video is clicked from the sky, the map SHALL move in one continuous motion towards it, and the videos of its island SHALL become thumbnails that do not overlap. The clicked video SHALL be the largest and its closest videos SHALL stand out from the rest. The map SHALL NOT switch to a separate screen.

#### Scenario: Arrival
- **WHEN** the movement ends
- **THEN** the clicked video is fully visible, larger than the others, and its closest videos are brighter than the remaining ones

#### Scenario: Large island
- **WHEN** the island has more videos than fit on the screen
- **THEN** its thumbnails still do not overlap, and the user can drag the map to see the rest

#### Scenario: Video without a match
- **WHEN** the user clicks a video in the "No close match" area
- **THEN** the map dives into that area and the details say that there is no close match

### Requirement: Move between videos without diving again
While the user is inside a constellation, choosing another of its videos SHALL slide the map to it at the same depth, in less time than a dive. Choosing a video or a related island elsewhere SHALL take the user straight there, without going back to the sky first.

#### Scenario: Another video of the same constellation
- **WHEN** the user clicks another thumbnail, or one of the closest videos listed in the details
- **THEN** the map slides to it, it becomes the largest and the details change to it

#### Scenario: Related island
- **WHEN** the user activates the shortcut to a related island
- **THEN** the map goes to that constellation and shows its thumbnails

### Requirement: Show a whole constellation
Activating an island title, or clicking the sky inside an island, SHALL dive to a view that shows all its videos as thumbnails, without details. Closing the details SHALL lead to this same view.

#### Scenario: Island title
- **WHEN** the user activates the title of an island
- **THEN** all its videos appear as thumbnails within the map and no details are shown

#### Scenario: Details closed
- **WHEN** the user closes the details inside a constellation
- **THEN** the whole constellation is shown

### Requirement: Return to the same place in the sky
Escape, a click on empty sky, "Back to map" and zooming out far enough SHALL leave the constellation and restore the position and the zoom that the user had before diving. If the window was resized meanwhile, the map SHALL show the whole sky instead.

#### Scenario: Back after panning
- **WHEN** the user had panned and zoomed the sky, dived into a video and pressed Escape
- **THEN** the sky returns to that position and zoom, without thumbnails or details

#### Scenario: Back after several videos
- **WHEN** the user visited three constellations before leaving
- **THEN** the sky returns to the view from before the first dive

#### Scenario: Window resized
- **WHEN** the window changed size while the user was inside a constellation
- **THEN** leaving it shows the whole sky

### Requirement: Reach videos by keyboard
With the focus on the map, the arrow keys SHALL go to the nearest video in that direction and show its details, skipping videos left out by a search or a filter. The focus SHALL be visible, and returning to the sky SHALL leave it on the map.

#### Scenario: Arrow key inside a constellation
- **WHEN** a video is selected and the user presses the right arrow
- **THEN** the nearest video to its right is selected

#### Scenario: No video in that direction
- **WHEN** there is no video in the direction of the arrow
- **THEN** the selection does not change

### Requirement: Respect reduced motion
When the system asks for reduced motion, every change of view on the map SHALL happen at once, without camera movement or star streaks, and SHALL end in the same state as the animated one.

#### Scenario: Dive with reduced motion
- **WHEN** reduced motion is on and the user clicks a video
- **THEN** the constellation, the thumbnails and the details appear at once

### Requirement: Keep the user's place when the data changes
When new scores or a new list reach the map while the user is inside a constellation, the map SHALL update without moving the user to the sky, as long as the selected video is still on the map.

#### Scenario: Score arrives during a visit
- **WHEN** a video is selected and new scores are saved
- **THEN** the same video stays selected, with its details updated

#### Scenario: Selected video removed
- **WHEN** the selected video is no longer in the list
- **THEN** the map shows the sky
