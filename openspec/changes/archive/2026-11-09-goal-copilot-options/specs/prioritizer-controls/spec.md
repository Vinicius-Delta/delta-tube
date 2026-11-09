# Spec Delta: prioritizer-controls

## ADDED Requirements

### Requirement: Goals and weights chat copilot
The options page SHALL provide a conversational Goal Copilot interface alongside the manual goal cards. When the user sends a message describing their viewing preferences or adjustments, the system SHALL invoke the configured scoring provider to generate a conversational explanation and an optional structured goal proposal.

#### Scenario: Copilot session initialization
- **WHEN** the user opens the options page
- **THEN** the copilot initializes a fresh chat session displaying a greeting that summarizes the currently active goals and weights, without loading previous chat logs.

#### Scenario: Copilot without configured API key
- **WHEN** the user accesses the copilot without a saved OpenRouter API key
- **THEN** the copilot message area displays an alert informing the user to enter and test an API key before chatting, while leaving manual goal configuration available.

### Requirement: Goal proposal diff preview and staging
When the copilot proposes changes to goals or weights, the system SHALL render an interactive proposal card inside the chat message displaying the diff, rescoring implications, and explicit Apply and Discard controls.

#### Scenario: Weight-only rebalance proposal
- **WHEN** the copilot proposes changes that adjust only goal weights without altering goal identifiers or descriptions
- **THEN** the proposal card indicates that no video re-scoring is required and provides an Apply button.

#### Scenario: Goal modification or addition proposal
- **WHEN** the copilot proposes adding a new goal, removing a goal, or rewording a goal's description
- **THEN** the proposal card warns that applying the change will require re-scoring unscored videos.

#### Scenario: Applying a proposed diff
- **WHEN** the user clicks Apply on a proposed diff card
- **THEN** the proposed goals and weights replace the active draft goals, the manual goal list updates immediately in dual view, and the card marks itself as applied.

#### Scenario: Discarding a proposed diff
- **WHEN** the user clicks Discard on a proposed diff card
- **THEN** the active draft goals remain unchanged and the proposal card marks itself as discarded.

