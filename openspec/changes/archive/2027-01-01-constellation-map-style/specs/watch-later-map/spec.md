# Spec Delta

## ADDED Requirements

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
Each video SHALL be a star with a clear edge in its lane colour, and its size SHALL show its length. Glow, nebula and background stars SHALL NOT hide the edge or the colour of a video. Background stars SHALL be smaller and fainter than any video that is not dimmed, and SHALL NOT react to the pointer.

#### Scenario: Neighbouring videos of different lanes
- **WHEN** two videos of different lanes are side by side in an island
- **THEN** each one is seen as a separate star in its own lane colour

#### Scenario: Pointer over a background star
- **WHEN** the pointer is over a background star and no video is near
- **THEN** no details appear

#### Scenario: Long list
- **WHEN** the map shows about 500 videos
- **THEN** the edge and the lane colour of each video can still be told apart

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
