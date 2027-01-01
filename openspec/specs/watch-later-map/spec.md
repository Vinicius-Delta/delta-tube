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
