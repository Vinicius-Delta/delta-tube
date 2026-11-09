# Tasks: Goal Copilot Chat Interface in Options

## 1. Copilot Service & Diff Logic

- [x] 1.1 Implement `generateGoalCopilotReply` in `src/background/openrouter.ts` (or `orchestrator.ts`) with system prompt, goal context, and structured JSON parsing, and verify with unit tests that valid JSON output parses into `{ reply, proposedGoals }`.
- [x] 1.2 Implement diff calculation and `goalsHash` invalidation detector in `src/options/index.ts` (or `src/core/scores.ts`), and verify with unit tests that weight-only changes report no rescoring while additions/edits report rescoring required.

## 2. Dual-View Layout & Copilot UI Components

- [x] 2.1 Update `src/options/index.html` with responsive dual-pane layout CSS (side-by-side on wide screens, stacked on narrow screens) and verify layout styling.
- [x] 2.2 Implement Goal Copilot thread, greeting message summarizing active goals, quick prompt chips, and API key presence warning in `src/options/index.ts`, verifying correct initialization on page mount.
- [x] 2.3 Implement interactive Proposal Diff Card in chat with `[ Apply Changes ]` and `[ Discard ]` controls, verifying that clicking Apply updates `draftSettings.goals` and re-renders manual cards while Discard preserves state.

## 3. Integration & Verification

- [x] 3.1 Connect copilot input submission to the background service with loading spinner, disabled input during request, and graceful error handling, verifying with controller test cases.
- [x] 3.2 Run test suite across options page controller and verify full flow: chat proposal -> apply diff -> manual card tweak -> save settings.

