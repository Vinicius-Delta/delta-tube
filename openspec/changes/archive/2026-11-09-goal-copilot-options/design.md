# Design: Goal Copilot Chat Interface in Options

## Context

The Options page currently configures goals and weights via manual input fields in `src/options/index.ts`. Goal definitions directly affect the video scoring prompt and the playlist sequencer. The system computes a 32-bit hash (`goalsHash`) from sorted goal IDs and trimmed descriptions; changing weights does not invalidate cached scores, whereas editing descriptions or adding/removing goals changes the hash and invalidates the score cache.

## Goals / Non-Goals

**Goals:**
- Provide a responsive dual-view in the Options page: a conversational Goal Copilot on the left and live manual goal cards on the right.
- Ensure the Copilot returns structured goal proposals that can be reviewed, applied, or discarded by the user.
- Visually indicate whether a proposed diff is a zero-invalidation weight rebalance or requires re-scoring unscored videos.
- Keep the underlying `Goal[]` data model, sequencer, and storage formats 100% backward compatible.

**Non-Goals:**
- Persisting chat messages in `chrome.storage.local` across sessions.
- Embedding chat in the sidepanel or content scripts.
- Changing the sequencer or scoring algorithm.

## Decisions

### 1. Dual-View Layout in Options

**Decision:** Organize Section 1 of the Options page into a CSS grid with two side-by-side columns on screens >= 800px (stacked on smaller viewports):
- Left column: Goal Copilot (message thread, suggestion chips, input bar).
- Right column: Active goals list (existing card components with Up/Down, Remove, weights, and manual Add Goal).

**Rationale:** Users can interact through natural conversation while keeping visual confidence in the exact underlying values. Manual fine-tuning remains accessible at all times.

**Alternatives considered:**
- *Chat-only with hidden cards:* Too opaque; users couldn't easily verify exact descriptions without asking the LLM.
- *Modal popup for chat:* Disconnects the conversation from the active state.

### 2. Copilot Prompt & Structured JSON Protocol

**Decision:** Create a helper function (e.g. `generateGoalCopilotReply`) in `src/background/openrouter.ts` that prompts OpenRouter with:
- System prompt defining the persona of an expert YouTube learning & watch prioritizer advisor.
- Context containing the current active `Goal[]` array.
- User prompt and conversation history for the current session.
- Instruction to respond strictly with valid JSON:
  ```json
  {
    "reply": "Conversational explanation...",
    "proposedGoals": [
      { "id": "goal_1", "name": "...", "description": "...", "weight": 1.5 }
    ]
  }
  ```
- Crucial instruction: reuse existing goal IDs for matching goals so weight changes don't unnecessarily generate new IDs.

**Rationale:** Structured JSON allows predictable client-side diff computation and zero risk of misparsing goals.

### 3. Diff Calculation & Invalidation Detection

**Decision:** When a proposed `Goal[]` is returned, compute a diff against the current `draftSettings.goals`:
- Added goals (IDs not in current).
- Removed goals (current IDs not in proposed).
- Modified weights / descriptions.
- Compare `goalsHash(currentGoals)` vs `goalsHash(proposedGoals)`.
  - If equal: display badge `"(i) Weight rebalance only — no re-scoring needed"`.
  - If unequal: display badge `"(!) Goals modified — unscored videos will be scored against new goals"`.

**Rationale:** Gives users transparent feedback about the performance and API cost implications before applying changes.

### 4. Diff & Staging Interaction (Apply / Discard)

**Decision:** Proposed changes render as an interactive card in the assistant's chat bubble:
- `[ Apply Changes ]`: Deep-copies `proposedGoals` into `draftSettings.goals`, triggers a re-render of the right-hand manual cards and badges, and marks the card as `[✓ Applied]`.
- `[ Discard ]`: Disables the card and leaves active goals untouched.
- The user must still click the master "Save All Settings" button in Options to commit changes to `chrome.storage.local`.

### 5. Ephemeral Session Lifecycle

**Decision:** The chat starts fresh each time Options is opened:
- Initialized with a system greeting summarizing the currently loaded goals and normalized percentages.
- Suggestion chips provided for common actions (e.g. "Rebalance weights equally", "Shift focus to coding", "Add a hobby goal").
- If no OpenRouter key is present, the chat area displays an inline notice pointing to Section 2.

## Risks / Trade-offs

- **[Risk]** Model hallucinates malformed JSON or drops goal IDs.  
  → **Mitigation:** Wrap response parsing with Zod or a strict JSON validation guard; fallback to displaying the conversational text with a friendly error if parsing fails, without corrupting state.
- **[Risk]** User sends requests without an OpenRouter key configured.  
  → **Mitigation:** Check `hasApiKey` before enabling the Send button; show a helpful prompt to configure Section 2.
- **[Risk]** Large conversation history exceeding context window or wasting tokens.  
  → **Mitigation:** Since sessions are ephemeral and goal configuration typically takes 2-4 turns, we truncate history to the last 6 turns.

