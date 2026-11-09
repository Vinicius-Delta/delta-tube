# Spec Delta: Watch Later Access

## MODIFIED Requirements

### Requirement: Read the full Watch Later list
The system SHALL read every item in the signed-in user's Watch Later list from the Watch Later page, including items that are only rendered after scrolling, capturing for each item its video id, title, channel name, duration, current position, published date, added date, and view count when available.

#### Scenario: List longer than the initial render
- **WHEN** the Watch Later list has more items than the page renders initially (e.g. 150 items)
- **THEN** the system loads the remaining items and returns all 150 with their video id, title, channel, duration, position, published date, added date, and view count when available

#### Scenario: Not on the Watch Later page
- **WHEN** the user triggers a read while the active tab is not the YouTube Watch Later page
- **THEN** the system does not read anything and tells the user to open the Watch Later page

#### Scenario: Video with relative published date and view count
- **WHEN** a rendered playlist item displays "2 weeks ago" and "1.5M views"
- **THEN** the returned video item captures the normalized publication timestamp or relative age and numeric view count 1500000

#### Scenario: Missing or unparseable metadata fallback
- **WHEN** a video's published date, added date, or view count cannot be parsed from the DOM or element data
- **THEN** the video is still returned with undefined metadata fields and uses its playlist position as the fallback for added order

