# Spec Delta

## ADDED Requirements

### Requirement: Extension action launch behavior
When the user clicks the extension toolbar action button, the system SHALL open the DeltaTube side panel in the current browser window and ensure a YouTube Watch Later playlist page (`https://www.youtube.com/playlist?list=WL`) is open and active in that same window. If a Watch Later tab is already open in the window, the system SHALL activate that tab; otherwise, it SHALL create a new active tab navigated to the Watch Later playlist URL.

#### Scenario: Watch Later tab already open in current window
- **WHEN** the user clicks the extension action button and the current window already contains at least one tab on the YouTube Watch Later playlist (`https://www.youtube.com/playlist?list=WL`)
- **THEN** the system opens the side panel in the current window and switches active focus to the existing Watch Later tab without creating a new tab

#### Scenario: Watch Later tab not open in current window
- **WHEN** the user clicks the extension action button and no tab in the current window is on the YouTube Watch Later playlist
- **THEN** the system opens the side panel in the current window and creates a new active tab navigated to `https://www.youtube.com/playlist?list=WL`

