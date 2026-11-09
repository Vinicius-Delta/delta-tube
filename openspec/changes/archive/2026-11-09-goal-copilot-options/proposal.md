# Proposal: Goal Copilot Chat Interface in Options

## Why

Configuring learning and watch goals with descriptions and proportional weights through static forms can feel rigid, analytical, and difficult to tune. A conversational Goal Copilot allows users to articulate what they want to watch in natural language, ask for advice, and have the assistant propose structured goals and rebalanced weights automatically.

## What Changes

- Add a conversational **Goal Copilot** pane to Section 1 ("Goals & Weights") of the Options page in a dual-view layout alongside the manual goal cards.
- Each copilot message exchange produces a conversational reply and an optional structured **Goal Proposal Diff Card** with explicit `[ Apply Changes ]` and `[ Discard ]` controls.
- Provide real-time diff feedback indicating whether proposed changes require re-scoring cached videos (goal additions, deletions, or description changes) or are instant weight rebalances (preserving existing score hashes).
- Support a fresh conversational session on each Options page visit initialized with an active goals summary and quick prompt chips.
- Add OpenRouter API key checks that guide the user to configure credentials if the copilot is accessed without an active key.

### Out of Scope

- Modifying the sequencer algorithm or scoring prompt format (the underlying `Goal[]` data structure remains identical).
- Adding chat interfaces to the sidepanel or content scripts (this change focuses strictly on Options).
- Cross-session persistent chat history (sessions are intentionally ephemeral on each Options page open).

## Capabilities

### Modified Capabilities

- `prioritizer-controls`: Extends goal configuration to include the conversational Goal Copilot, proposed diff cards with explicit apply/discard controls, and live synchronization with the manual goal editor.

## Impact

- **UI**: `src/options/index.html` and `src/options/index.ts` (dual-pane layout for Goals & Weights, chat interface, proposal cards).
- **Background / Services**: `src/background/orchestrator.ts` or `src/background/openrouter.ts` (helper method for copilot completions returning `{ reply, proposedGoals }`).
- **Tests**: Unit and integration tests for copilot message handling, diff calculation, and dual-view state synchronization.

