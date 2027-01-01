# Spec Delta

## MODIFIED Requirements

### Requirement: Capture description excerpts for scoring
The system SHALL obtain a short description excerpt for each video from the YouTube Data API when the user has configured a YouTube API key, and otherwise from the page when available. It SHALL proceed without an excerpt when none can be obtained.

#### Scenario: Description unavailable
- **WHEN** a video's description cannot be obtained
- **THEN** the video is still returned with an empty description excerpt and remains eligible for scoring

#### Scenario: Key configured
- **WHEN** the user reads a list of 139 videos with a valid YouTube API key and no saved excerpts
- **THEN** the system requests the details in groups of up to 50 videos and each public video with a description gets an excerpt

#### Scenario: No key configured
- **WHEN** the user reads the list without a YouTube API key
- **THEN** no request is sent to the YouTube Data API and the list is read as before

#### Scenario: Private or deleted video
- **WHEN** the YouTube Data API returns nothing for a requested video
- **THEN** that video keeps an empty excerpt and is not reported as an error

## ADDED Requirements

### Requirement: Reuse saved video details
The system SHALL save the details obtained from the YouTube Data API and SHALL request only videos that have no saved details or whose details are older than 30 days. Videos that returned nothing count as saved.

#### Scenario: Reading the list again
- **WHEN** the user reads the list again the next day with 3 new videos
- **THEN** only the 3 new videos are requested and the other excerpts are kept

#### Scenario: Refresh fails
- **WHEN** details older than 30 days cannot be refreshed
- **THEN** the system keeps the saved details and tries again on the next read

### Requirement: Keep only meaningful description text
The system SHALL remove links and lines that only promote sponsors, discount codes, subscriptions or social profiles before taking the excerpt, which SHALL be at most 300 characters.

#### Scenario: Description opens with a sponsor
- **WHEN** a description starts with a sponsor line and a link, followed by a summary of the video
- **THEN** the excerpt starts with the summary and contains no link

#### Scenario: Text that introduces a link
- **WHEN** a line only introduces a link, on the same line or the next one
- **THEN** neither the line nor the link is in the excerpt

#### Scenario: Cleaning improves
- **WHEN** a saved excerpt was made by an older version of the cleaning
- **THEN** the next list read requests that video again

#### Scenario: Only promotional text
- **WHEN** every line of a description is a link or promotion
- **THEN** the excerpt is empty

### Requirement: Fill missing duration from the YouTube Data API
The system SHALL use the duration returned by the YouTube Data API for a video whose duration could not be read from the page.

#### Scenario: Page gives no duration
- **WHEN** the page yields a duration of 0 and the API reports 15 minutes 51 seconds
- **THEN** the video is saved with a duration of 951 seconds

#### Scenario: Page gives a duration
- **WHEN** the page yields a duration greater than 0
- **THEN** that duration is kept

### Requirement: Read the list even when details fail
The system SHALL complete a list read when the YouTube Data API fails, and SHALL tell the user why descriptions are missing.

#### Scenario: Rejected key or quota used up
- **WHEN** the YouTube Data API rejects the key or reports that the quota is used up
- **THEN** the list is saved, details obtained before the failure are kept, and the user sees the reason

#### Scenario: No answer
- **WHEN** the YouTube Data API does not answer in time
- **THEN** the list is saved and the user is told that descriptions could not be fetched
