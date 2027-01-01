# Spec Delta

## ADDED Requirements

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

## MODIFIED Requirements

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
