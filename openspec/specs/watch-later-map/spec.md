# Watch Later Map Specification

## Purpose

Shows the user's Watch Later list as a map where a link or a shared island means that videos are actually alike, and where videos without a match are shown as such.

## Requirements

### Requirement: Link only clearly similar videos
The map SHALL link two videos only when their similarity clearly exceeds that of an ordinary pair of videos in the same list. The minimum SHALL adapt to the list and to the embedding model. It SHALL be lower for two videos with the same theme, but a shared theme alone SHALL NOT link them. The same videos, vectors and themes SHALL always produce the same links.

#### Scenario: Related videos
- **WHEN** a list has several videos on one topic among unrelated ones
- **THEN** the videos on that topic are linked to each other

#### Scenario: Unrelated video
- **WHEN** a video is no closer to any other than an ordinary pair in the list
- **THEN** it has no link on the map

#### Scenario: Somewhat alike with the same theme
- **WHEN** two videos have the same theme and a similarity between the lower and the general minimum
- **THEN** they are linked

#### Scenario: Same theme but unrelated
- **WHEN** two videos have the same theme and are no closer than an ordinary pair
- **THEN** they are not linked

#### Scenario: Videos without a score
- **WHEN** a video has no theme because it was not scored
- **THEN** the general minimum applies to it

#### Scenario: Very small list
- **WHEN** the map has too few videos to tell what an ordinary pair is
- **THEN** the map is still shown and uses a fixed minimum similarity

### Requirement: Show videos without a match separately
The map SHALL place videos that belong to no island in one separate area, labelled as having no close match. It SHALL NOT present that area as a topic or link it to islands, and its videos SHALL remain searchable, filterable and openable.

#### Scenario: Several unrelated videos
- **WHEN** 40 videos have no link to any other
- **THEN** they appear in the separate area and not as an island named after a theme

#### Scenario: Every video has a match
- **WHEN** every video belongs to an island
- **THEN** the separate area is not shown

### Requirement: Do not merge unrelated groups
The map SHALL merge a group too small to form an island only into an island it has a link to. A group of one or two videos with no such link SHALL go to the separate area and keep the link between its own videos. A group of three or more with no such link SHALL be its own island.

#### Scenario: Linked small group
- **WHEN** a group below the minimum island size has links to a larger island
- **THEN** it joins the island it is most linked to

#### Scenario: Isolated pair
- **WHEN** two videos are linked only to each other
- **THEN** they appear in the separate area with their link

#### Scenario: Small topic in a long list
- **WHEN** a list of 500 videos has 4 videos linked only to each other
- **THEN** they form their own island

### Requirement: List only real matches as closest videos
The details of a video SHALL list up to 8 closest videos, all above the minimum similarity, and SHALL say so when there are none. Related islands SHALL list only islands that share at least one link.

#### Scenario: Fewer than eight matches
- **WHEN** a video has 3 matches above the minimum similarity
- **THEN** only those 3 are listed

#### Scenario: No match
- **WHEN** a video has no match
- **THEN** its details say that the list has no close match for it

### Requirement: Renew vectors when the text changes
The system SHALL treat a video's vector as outdated when its title, channel or description excerpt changes, and SHALL NOT send it to the embedding model again until the user asks to build or update the map.

#### Scenario: Description arrives for a mapped video
- **WHEN** a video already on the map receives its first description excerpt
- **THEN** its vector is outdated, the video stays where it was and the map offers to update it

#### Scenario: Text unchanged
- **WHEN** the list is read again and a video's text is the same
- **THEN** its vector is reused and nothing is sent for it

### Requirement: Draw each island as a constellation
The map SHALL join the videos of an island with the fewest lines that keep its linked videos connected. Every line SHALL be a link between two similar videos, and the map SHALL NOT add a line only for appearance. The same videos, vectors and themes SHALL always give the same lines.

#### Scenario: Island with many links
- **WHEN** the 20 videos of an island are all connected to each other through their links
- **THEN** 19 lines join them, each one between two linked videos

#### Scenario: Island connected in two parts
- **WHEN** no link joins two parts of an island
- **THEN** no line is drawn between those parts

#### Scenario: Same data again
- **WHEN** the map is opened again with the same videos, vectors and themes
- **THEN** the same lines are drawn

### Requirement: Keep videos identifiable over the sky
Each video SHALL be a star with a clear edge in its lane colour, except that a video marked for removal SHALL be a grey ring, and its size SHALL show its length. Glow, nebula and background stars SHALL NOT hide the edge or the colour of a video. Background stars SHALL be smaller and fainter than any video that is not dimmed, and SHALL NOT react to the pointer.

#### Scenario: Neighbouring videos of different lanes
- **WHEN** two videos of different lanes are side by side in an island
- **THEN** each one is seen as a separate star in its own lane colour

#### Scenario: Pointer over a background star
- **WHEN** the pointer is over a background star and no video is near
- **THEN** no details appear

#### Scenario: Long list
- **WHEN** the map shows about 500 videos
- **THEN** the edge and the lane colour of each video can still be told apart

#### Scenario: Marked video in the sky
- **WHEN** a video is marked for removal and the whole sky is shown
- **THEN** it appears as a grey ring of the same size, in the same place

### Requirement: Show videos without a match as loose stars
Videos in the separate area SHALL look dimmer than those in islands and SHALL have no nebula behind them. Only links between two of those videos SHALL be drawn there.

#### Scenario: Unrelated videos
- **WHEN** 6 videos have no link to any other
- **THEN** they appear under the "No close match" title, without lines and without a nebula

#### Scenario: Isolated pair
- **WHEN** two videos of the separate area are linked to each other
- **THEN** one line joins them

### Requirement: Make the sky step back during a search or a filter
While a search or a lane filter leaves videos out, the map SHALL dim those videos, their lines and the nebula, and SHALL keep the matching videos at full strength.

#### Scenario: Filter by lane
- **WHEN** the user turns on the Fun filter
- **THEN** the Fun videos keep their strength, and the other videos and the nebula are dimmed

#### Scenario: Filter removed
- **WHEN** the user clears the search and the filters
- **THEN** the map looks as it did before

### Requirement: Keep island titles quieter than the videos
Each island title SHALL show the island name and, less prominently, its number of videos and total time. Titles SHALL get smaller when the map is zoomed out, and SHALL remain readable and usable with the pointer and the keyboard.

#### Scenario: Zoomed out
- **WHEN** a long list makes the whole map fit at a small scale
- **THEN** the titles are smaller than at the normal scale

#### Scenario: Title reached by keyboard
- **WHEN** the user moves the focus to an island title
- **THEN** the title is highlighted and can be activated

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

### Requirement: Mark a video for removal from its details
The details of a video on the map SHALL let the user mark it for removal and undo the mark. Marking SHALL NOT change anything on YouTube, and the details SHALL say that the video is removed by the next apply in the side panel. The map SHALL NOT offer an apply.

#### Scenario: Marking
- **WHEN** the user activates "Remove from Watch Later" in the details of a video
- **THEN** the video is shown as marked, its details stay open with a way to undo, and it is still in Watch Later on YouTube

#### Scenario: Undoing
- **WHEN** the user activates "Undo removal"
- **THEN** the video looks as it did before it was marked

#### Scenario: Marked in the side panel
- **WHEN** the user marks a video in the side panel while the map is open
- **THEN** the map shows it as marked

### Requirement: Show marked videos in their place
A video marked for removal SHALL stay in its place on the map, greyed out and with a sign that tells it apart from videos dimmed for any other reason. It SHALL remain selectable, and its name for screen readers SHALL say that it is marked. Marking or undoing SHALL NOT move any video or island, or the user's view.

#### Scenario: Marked inside a constellation
- **WHEN** a video is marked while its constellation is open
- **THEN** its thumbnail turns grey with the removal sign, and the other thumbnails and the view stay where they were

#### Scenario: Marked and dimmed videos together
- **WHEN** a constellation has a marked video and others dimmed because they are far from the chosen one
- **THEN** the marked video can be told apart from the dimmed ones without relying on colour alone

#### Scenario: After the apply
- **WHEN** an apply removes a marked video
- **THEN** the video is at once shown as no longer in Watch Later, with nothing to undo, and then leaves the map
