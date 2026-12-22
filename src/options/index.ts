import {
  ApplyPacing,
  defaultGeminiSettings,
  defaultOpenRouterSettings,
  defaultSettings,
  diffGoals,
  Goal,
  GoalDiffResult,
  MoodMode,
  normalizeGoalWeights,
  QueuePriority,
  ScoringProvider,
  Settings,
} from '../core';
import { maskApiKey } from '../background/orchestrator';
import { isModelCompatibleWithProvider } from '../background/openrouter';

export interface CopilotSendParams {
  message: string;
  currentGoals: Goal[];
  history: Array<{ role: 'user' | 'assistant'; content: string }>;
  provider?: ScoringProvider;
}

export interface OptionsControllerDeps {
  loadState: () => Promise<{
    settings: Settings;
    hasApiKey: boolean;
    maskedApiKey: string;
  }>;
  saveState: (
    settings: Settings,
    newApiKey?: string
  ) => Promise<{
    settings: Settings;
    hasApiKey: boolean;
    maskedApiKey: string;
  }>;
  testApiKey?: (
    candidateKey?: string,
    provider?: ScoringProvider
  ) => Promise<{ ok: boolean; error?: string; info?: string; availableModels?: string[] }>;
  sendCopilotMessage?: (
    params: CopilotSendParams
  ) => Promise<{ ok: boolean; data?: { reply: string; proposedGoals?: Goal[] }; error?: string }>;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  diff?: GoalDiffResult;
  status?: 'pending' | 'applied' | 'discarded';
}

const GOAL_ACCENTS = ['#22c55e', '#c084fc', '#f59e0b', '#38bdf8', '#f43f5e', '#14b8a6', '#a855f7'];

export function createDefaultGoal(existingGoals: Goal[]): Goal {
  const equalWeight =
    existingGoals.length > 0
      ? existingGoals.reduce((sum, g) => sum + (g.weight > 0 ? g.weight : 1), 0) /
      existingGoals.length
      : 1;
  return {
    id: `goal_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    name: `Goal ${existingGoals.length + 1}`,
    description: '',
    weight: Math.round(equalWeight * 100) / 100 || 1,
  };
}

export async function mountOptionsPage(
  container: HTMLElement,
  deps: OptionsControllerDeps
): Promise<void> {
  let state = await deps.loadState();
  let draftSettings: Settings = {
    ...defaultSettings,
    ...state.settings,
    goals: state.settings.goals.map((g) => ({ ...g })),
    fallbackModels: [...state.settings.fallbackModels],
  };
  let statusMessage = '';
  let keyTestMessage = '';
  let keyTestError = false;
  let draftApiKey = '';
  let autoDetectedProviderNote = '';
  let justAppliedFromCopilot = false;

  const initialWeightNormalized = normalizeGoalWeights(draftSettings.goals);
  const initialPctMap = new Map<string, number>();
  for (const w of initialWeightNormalized) {
    initialPctMap.set(w.id, w.percentage);
  }

  const initialGreeting =
    draftSettings.goals.length === 0
      ? "Hi! You don't have any goals configured yet. Tell me what topics, hobbies, or skills you want to prioritize in your Watch Later queue!"
      : `Hi! You currently have ${draftSettings.goals.length} active goal(s): ${draftSettings.goals
        .map((g) => {
          const pct = initialPctMap.get(g.id) ?? 0;
          return `${g.name} (${pct}%)`;
        })
        .join(', ')}. What would you like to adjust or add today?`;

  let chatMessages: ChatMessage[] = [
    {
      id: 'msg_init',
      role: 'assistant',
      content: initialGreeting,
    },
  ];
  let copilotLoading = false;
  let copilotInputText = '';

  const renderChatMessage = (msg: ChatMessage): string => {
    let diffHtml = '';
    if (msg.diff && msg.diff.hasChanges) {
      const d = msg.diff;
      const badgeHtml = d.rescoringRequired
        ? `<span class="diff-badge-rescore" id="diff-badge-rescore-${msg.id}">(!) Modifies goals — unscored videos will be scored against new goals</span>`
        : `<span class="diff-badge-no-rescore" id="diff-badge-no-rescore-${msg.id}">(i) Weight rebalance only — no re-scoring needed</span>`;

      const itemsHtml = d.items
        .map((item) => {
          if (item.type === 'added') {
            return `<div class="diff-proposal-item"><strong class="diff-item-added">+ [NEW]</strong> ${escapeHtml(item.name)} (${item.newPercentage ?? 0}%)</div>`;
          }
          if (item.type === 'removed') {
            return `<div class="diff-proposal-item"><strong class="diff-item-removed">- [REMOVED]</strong> ${escapeHtml(item.name)}</div>`;
          }
          if (item.type === 'modified') {
            const pctChange =
              item.oldPercentage !== undefined && item.newPercentage !== undefined
                ? `${item.oldPercentage}% &rarr; ${item.newPercentage}%`
                : `${item.newWeight}`;
            const descNote = item.descriptionChanged
              ? `<div class="diff-item-desc-note">Description updated</div>`
              : '';
            return `<div class="diff-proposal-item"><strong class="diff-item-modified">~</strong> ${escapeHtml(item.name)} (${pctChange})${descNote}</div>`;
          }
          return '';
        })
        .filter(Boolean)
        .join('');

      let actionControls = '';
      if (msg.status === 'applied') {
        actionControls = `<div class="diff-actions"><span class="diff-status-applied"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"></path><polyline points="22 4 12 14.01 9 11.01"></polyline></svg>Changes Applied to Active Goals</span></div>`;
      } else if (msg.status === 'discarded') {
        actionControls = `<div class="diff-actions"><span class="diff-status-discarded">Changes Discarded</span></div>`;
      } else {
        actionControls = `
          <div class="diff-actions">
            <button type="button" class="apply-diff-btn" data-msg-id="${msg.id}">Apply Changes</button>
            <button type="button" class="secondary discard-diff-btn" data-msg-id="${msg.id}">Discard</button>
          </div>
        `;
      }

      diffHtml = `
        <div class="diff-proposal-card" data-diff-for="${msg.id}">
          <div class="diff-proposal-header">
            <span>Proposed Goal Changes</span>
          </div>
          ${itemsHtml}
          <div>${badgeHtml}</div>
          ${actionControls}
        </div>
      `;
    }

    return `
      <div class="copilot-msg ${msg.role}" data-msg-id="${msg.id}">
        <div>${escapeHtml(msg.content)}</div>
        ${diffHtml}
      </div>
    `;
  };

  const render = () => {
    const weightNormalized = normalizeGoalWeights(draftSettings.goals);
    const pctMap = new Map<string, number>();
    for (const w of weightNormalized) {
      pctMap.set(w.id, w.percentage);
    }
    const providerLabel =
      draftSettings.provider === 'gemini' ? 'Google Gemini' : 'OpenRouter';
    const keyPlaceholder = state.hasApiKey
      ? 'Enter a new key to replace saved key'
      : draftSettings.provider === 'gemini'
        ? 'AIzaSy...'
        : 'sk-or-v1-...';

    container.innerHTML = `
      <h1>DeltaTube Prioritizer — Options</h1>

      <section id="goals-section">
        <h2>1. Goals & Weights</h2>
        <p class="section-description">
          Configure your learning and watch priorities using the Goal Copilot chat or fine-tune cards directly in the dual view.
        </p>

        <div class="goals-dual-container">
          <!-- Left Column: Goal Copilot -->
          <div class="copilot-panel" id="copilot-panel">
            <div class="copilot-header">
              <span class="copilot-header-title">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"></path>
                </svg>
                <span>Goal Copilot</span>
              </span>
              <span class="copilot-subtitle">Conversational Advisor</span>
            </div>

            ${!state.hasApiKey
        ? `
              <div class="copilot-warning-wrap">
                <div class="copilot-warning-banner" id="copilot-no-key-warning">
                  <strong>${providerLabel} Key Needed:</strong> Enter and test your API key in Section 2 to chat with Goal Copilot. You can still configure goals manually on the right.
                </div>
              </div>
            `
        : ''
      }

            <div class="copilot-messages" id="copilot-messages-container">
              ${chatMessages.map(renderChatMessage).join('')}
              ${copilotLoading
        ? `<div class="copilot-msg assistant" id="copilot-loading-msg"><p><em>Thinking and preparing goal recommendations...</em></p></div>`
        : ''
      }
            </div>

            <div class="copilot-chips" id="copilot-quick-chips">
              <button type="button" class="copilot-chip" data-prompt="Rebalance weights equally">
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <line x1="12" y1="3" x2="12" y2="21"></line>
                  <path d="M3 7h18"></path>
                  <path d="M5 7l-2 7h6l-2-7"></path>
                  <path d="M19 7l-2 7h6l-2-7"></path>
                </svg>
                <span>Equal weights</span>
              </button>
              <button type="button" class="copilot-chip" data-prompt="Focus 70% on technical learning and 30% on leisure">
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <polyline points="16 18 22 12 16 6"></polyline>
                  <polyline points="8 6 2 12 8 18"></polyline>
                </svg>
                <span>70% tech / 30% leisure</span>
              </button>
              <button type="button" class="copilot-chip" data-prompt="Add a new goal for fitness and physical training">
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <polyline points="22 12 18 12 15 21 9 3 6 12 2 12"></polyline>
                </svg>
                <span>Add fitness goal</span>
              </button>
            </div>

            <form class="copilot-input-bar" id="copilot-form">
              <input type="text" id="copilot-user-input" value="${escapeAttr(copilotInputText)}" placeholder="${state.hasApiKey
        ? 'Describe goals, adjust split, or ask for advice...'
        : 'Configure API key below to chat...'
      }" ${copilotLoading || !state.hasApiKey ? 'disabled' : ''} />
              <button type="submit" id="copilot-send-btn" ${copilotLoading || !state.hasApiKey ? 'disabled' : ''}>Send</button>
            </form>
          </div>

          <!-- Right Column: Active Goals List -->
          <div id="manual-goals-container">
            <div class="active-goals-header">
              <h3>Active Goals (${draftSettings.goals.length})</h3>
              <button type="button" id="add-goal-btn" class="secondary">+ Add Goal</button>
            </div>
            ${draftSettings.goals.length > 0
        ? `<div class="options-share-bar" id="options-share-bar" aria-label="Target Goal Share Distribution">
                    ${draftSettings.goals
          .map((g, idx) => {
            const pct = pctMap.get(g.id) ?? 0;
            const color = GOAL_ACCENTS[idx % GOAL_ACCENTS.length];
            return `<div class="options-share-seg" data-share-seg="${g.id}" style="width: ${pct}%; background: ${color};" title="${escapeAttr(g.name)}: ${pct}% target share"></div>`;
          })
          .join('')}
                  </div>`
        : ''
      }
            <div id="goals-list">
              ${draftSettings.goals.length === 0
        ? `<p id="no-goals-msg">No goals configured yet. Add at least one goal to build a prioritized queue.</p>`
        : draftSettings.goals
          .map(
            (g, idx) => {
              const color = GOAL_ACCENTS[idx % GOAL_ACCENTS.length];
              return `
                    <div class="goal-item${justAppliedFromCopilot ? ' is-copilot-applied' : ''}" data-goal-id="${g.id}">
                      <div class="goal-header">
                        <strong class="goal-rank-badge">
                          <span class="goal-color-dot" style="background: ${color};" aria-hidden="true"></span>
                          <span>#${idx + 1}</span>
                        </strong>
                        <span class="pct-badge" data-goal-pct="${g.id}">${pctMap.get(g.id) ?? 0}% share</span>
                        <div class="goal-item-actions">
                          <button type="button" class="secondary move-up-btn inline-icon-btn" data-idx="${idx}" ${idx === 0 ? 'disabled' : ''}>
                            <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="18 15 12 9 6 15"></polyline></svg>
                            <span>Up</span>
                          </button>
                          <button type="button" class="secondary move-down-btn inline-icon-btn" data-idx="${idx}" ${idx === draftSettings.goals.length - 1 ? 'disabled' : ''}>
                            <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="6 9 12 15 18 9"></polyline></svg>
                            <span>Down</span>
                          </button>
                          <button type="button" class="danger remove-goal-btn" data-idx="${idx}">Remove</button>
                        </div>
                      </div>
                      <div class="field-row">
                        <label>
                          Goal Name
                          <input type="text" class="goal-name-input" data-idx="${idx}" value="${escapeAttr(g.name)}" placeholder="e.g., Backend / Rust" />
                        </label>
                        <label class="field-compact-weight">
                          <span data-weight-label="${g.id}">Weight (${pctMap.get(g.id) ?? 0}%)</span>
                          <input type="number" min="0.1" step="0.1" class="goal-weight-input" data-idx="${idx}" value="${g.weight}" />
                        </label>
                      </div>
                      <label>
                        Description (used by the LLM to score relevance 0–10)
                        <textarea rows="2" class="goal-desc-input" data-idx="${idx}" placeholder="Describe what videos count toward this goal...">${escapeHtml(g.description)}</textarea>
                      </label>
                    </div>
                  `;
            }
          )
          .join('')
      }
            </div>
          </div>
        </div>
      </section>

      <section id="provider-section">
        <h2>2. Scoring Provider (${providerLabel})</h2>
        <div class="privacy-notice" id="data-sharing-notice">
          <strong>Data-Sharing & Privacy Notice:</strong> When scoring videos, video titles, channels, description excerpts, and your goal descriptions are sent to <strong>${providerLabel}</strong> and its configured model providers, which may log them according to their terms. Your API key is stored only in this extension's local storage and is never exposed to YouTube pages.
        </div>
        <div class="field-row">
          <label class="field-compact-provider">
            Provider
            <select id="provider-select">
              <option value="openrouter" ${draftSettings.provider === 'openrouter' ? 'selected' : ''}>OpenRouter</option>
              <option value="gemini" ${draftSettings.provider === 'gemini' ? 'selected' : ''}>Google Gemini</option>
            </select>
          </label>
          <label>
            ${providerLabel} API Key
            <input type="password" id="api-key-input" value="${escapeAttr(draftApiKey)}" placeholder="${keyPlaceholder}" autocomplete="off" />
          </label>
          <div class="key-status-col">
            <div>Saved Key: <code id="masked-key-display">${state.hasApiKey ? escapeHtml(state.maskedApiKey) : 'Not configured'}</code></div>
            <div class="key-actions-row">
              <button type="button" class="secondary" id="test-api-key-btn">Test Key Connection</button>
              ${autoDetectedProviderNote
        ? `<span class="provider-autodetect-pill" id="provider-autodetect-pill">
                      <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"></polyline></svg>
                      <span>${escapeHtml(autoDetectedProviderNote)}</span>
                    </span>`
        : ''
      }
            </div>
          </div>
        </div>
        ${keyTestMessage
        ? `<div class="key-test-feedback ${keyTestError ? 'is-error' : 'is-ok'}" id="key-test-status">${escapeHtml(keyTestMessage)}</div>`
        : ''
      }
        <div class="field-row">
          <label>
            Primary Model ID
            <input type="text" id="primary-model-input" value="${escapeAttr(draftSettings.primaryModel)}" />
          </label>
          <label class="field-compact-batch">
            Batch Size (videos/request)
            <input type="number" id="batch-size-input" min="1" max="50" value="${draftSettings.batchSize}" />
          </label>
        </div>
        <label>
          Ordered Fallback Model IDs (one per line)
          <textarea rows="3" id="fallback-models-input">${escapeHtml(draftSettings.fallbackModels.join('\n'))}</textarea>
        </label>
      </section>

      <section id="queue-section">
        <h2>3. Queue & Apply Parameters</h2>
        <div class="field-row">
          <label>
            Mood Mode (Useful / Inspiring / Fun Rhythm)
            <select id="mode-select">
              <option value="Focus" ${draftSettings.mode === 'Focus' ? 'selected' : ''}>Focus (U U U I F — 60% useful, 20% inspiring)</option>
              <option value="Balanced" ${draftSettings.mode === 'Balanced' ? 'selected' : ''}>Balanced (U U I F — 50% useful, 25% inspiring)</option>
              <option value="Chill" ${draftSettings.mode === 'Chill' ? 'selected' : ''}>Chill (U I F F — 25% useful, 25% inspiring)</option>
            </select>
          </label>
          <label>
            Default Queue Priority
            <select id="priority-select">
              <option value="relevance" ${draftSettings.queuePriority === 'relevance' ? 'selected' : ''}>Relevance (Score-based)</option>
              <option value="most_recent_published" ${draftSettings.queuePriority === 'most_recent_published' ? 'selected' : ''}>Most Recent Published</option>
              <option value="most_recent_added" ${draftSettings.queuePriority === 'most_recent_added' ? 'selected' : ''}>Recently Added to Watch Later</option>
              <option value="most_popular" ${draftSettings.queuePriority === 'most_popular' ? 'selected' : ''}>Most Popular (Views)</option>
            </select>
          </label>
          <label>
            Top-K Queue Size (K)
            <input type="number" id="k-input" min="1" max="200" value="${draftSettings.k}" />
          </label>
        </div>
        <div class="field-row">
          <label>
            Relevance Threshold (0–10)
            <input type="number" id="rel-threshold-input" min="0" max="10" step="1" value="${draftSettings.relevanceThreshold}" />
          </label>
          <label>
            Inspiring Threshold (0–10)
            <input type="number" id="inspiring-threshold-input" min="0" max="10" step="1" value="${draftSettings.inspiringThreshold}" />
          </label>
          <label>
            Fun Threshold (0–10)
            <input type="number" id="fun-threshold-input" min="0" max="10" step="1" value="${draftSettings.funThreshold}" />
          </label>
          <label>
            Apply Pacing Preset
            <select id="pacing-select">
              <option value="Fast" ${draftSettings.pacing === 'Fast' ? 'selected' : ''}>Fast (~0.4 s between moves)</option>
              <option value="Moderate" ${draftSettings.pacing === 'Moderate' ? 'selected' : ''}>Moderate (~1.0 s between moves)</option>
              <option value="Slow" ${draftSettings.pacing === 'Slow' ? 'selected' : ''}>Slow (~2.5 s between moves)</option>
            </select>
          </label>
        </div>
      </section>

      <div class="save-footer-bar">
        <button type="button" id="save-options-btn">Save Options</button>
        <span class="status-toast" id="save-status">${escapeHtml(statusMessage)}</span>
      </div>
    `;

    justAppliedFromCopilot = false;
    syncInputsFromDOM();
    attachHandlers();
  };

  const syncLiveWeightShares = () => {
    const normalized = normalizeGoalWeights(draftSettings.goals);
    for (const w of normalized) {
      const badge = container.querySelector<HTMLElement>(`[data-goal-pct="${w.id}"]`);
      if (badge) badge.textContent = `${w.percentage}% share`;
      const label = container.querySelector<HTMLElement>(`[data-weight-label="${w.id}"]`);
      if (label) label.textContent = `Weight (${w.percentage}%)`;
      const seg = container.querySelector<HTMLElement>(`[data-share-seg="${w.id}"]`);
      if (seg) seg.style.width = `${w.percentage}%`;
    }
  };

  const syncInputsFromDOM = () => {
    container.querySelectorAll<HTMLInputElement>('.goal-name-input').forEach((el) => {
      el.addEventListener('input', () => {
        const idx = Number(el.dataset.idx);
        if (draftSettings.goals[idx]) {
          draftSettings.goals[idx].name = el.value;
        }
      });
    });

    container.querySelectorAll<HTMLTextAreaElement>('.goal-desc-input').forEach((el) => {
      el.addEventListener('input', () => {
        const idx = Number(el.dataset.idx);
        if (draftSettings.goals[idx]) {
          draftSettings.goals[idx].description = el.value;
        }
      });
    });

    container.querySelectorAll<HTMLInputElement>('.goal-weight-input').forEach((el) => {
      el.addEventListener('input', () => {
        const idx = Number(el.dataset.idx);
        const val = parseFloat(el.value);
        if (draftSettings.goals[idx] && !Number.isNaN(val) && val > 0) {
          draftSettings.goals[idx].weight = val;
          syncLiveWeightShares();
        }
      });
      el.addEventListener('change', () => {
        const idx = Number(el.dataset.idx);
        const val = parseFloat(el.value);
        if (draftSettings.goals[idx] && !Number.isNaN(val) && val > 0) {
          draftSettings.goals[idx].weight = val;
          render();
        }
      });
    });
    const providerEl = container.querySelector<HTMLSelectElement>('#provider-select');
    if (providerEl) {
      providerEl.addEventListener('change', () => {
        const newProvider = providerEl.value as ScoringProvider;
        if (newProvider !== draftSettings.provider) {
          draftSettings.provider = newProvider;
          autoDetectedProviderNote = '';
          if (newProvider === 'gemini') {
            if (
              !draftSettings.primaryModel ||
              !isModelCompatibleWithProvider(draftSettings.primaryModel, 'gemini')
            ) {
              draftSettings.primaryModel = defaultGeminiSettings.primaryModel;
            }
            const validFallbacks = draftSettings.fallbackModels.filter((m) =>
              isModelCompatibleWithProvider(m, 'gemini')
            );
            draftSettings.fallbackModels =
              validFallbacks.length > 0
                ? validFallbacks
                : [...defaultGeminiSettings.fallbackModels];
          } else if (newProvider === 'openrouter') {
            if (
              !draftSettings.primaryModel ||
              !isModelCompatibleWithProvider(draftSettings.primaryModel, 'openrouter')
            ) {
              draftSettings.primaryModel = defaultOpenRouterSettings.primaryModel;
            }
            const validFallbacks = draftSettings.fallbackModels.filter((m) =>
              isModelCompatibleWithProvider(m, 'openrouter')
            );
            draftSettings.fallbackModels =
              validFallbacks.length > 0
                ? validFallbacks
                : [...defaultOpenRouterSettings.fallbackModels];
          }
          render();
        }
      });
    }

    const apiKeyEl = container.querySelector<HTMLInputElement>('#api-key-input');
    if (apiKeyEl) {
      apiKeyEl.addEventListener('input', () => {
        draftApiKey = apiKeyEl.value;
        const trimmed = draftApiKey.trim();
        if (trimmed.startsWith('AIzaSy') && draftSettings.provider !== 'gemini') {
          draftSettings.provider = 'gemini';
          autoDetectedProviderNote = 'Auto-switched to Google Gemini';
          if (
            !draftSettings.primaryModel ||
            !isModelCompatibleWithProvider(draftSettings.primaryModel, 'gemini')
          ) {
            draftSettings.primaryModel = defaultGeminiSettings.primaryModel;
          }
          const validFallbacks = draftSettings.fallbackModels.filter((m) =>
            isModelCompatibleWithProvider(m, 'gemini')
          );
          draftSettings.fallbackModels =
            validFallbacks.length > 0
              ? validFallbacks
              : [...defaultGeminiSettings.fallbackModels];
          render();
        } else if (trimmed.startsWith('sk-or-') && draftSettings.provider !== 'openrouter') {
          draftSettings.provider = 'openrouter';
          autoDetectedProviderNote = 'Auto-switched to OpenRouter';
          if (
            !draftSettings.primaryModel ||
            !isModelCompatibleWithProvider(draftSettings.primaryModel, 'openrouter')
          ) {
            draftSettings.primaryModel = defaultOpenRouterSettings.primaryModel;
          }
          const validFallbacks = draftSettings.fallbackModels.filter((m) =>
            isModelCompatibleWithProvider(m, 'openrouter')
          );
          draftSettings.fallbackModels =
            validFallbacks.length > 0
              ? validFallbacks
              : [...defaultOpenRouterSettings.fallbackModels];
          render();
        }
      });
    }

    const copilotInputEl = container.querySelector<HTMLInputElement>('#copilot-user-input');
    if (copilotInputEl) {
      copilotInputEl.addEventListener('input', () => {
        copilotInputText = copilotInputEl.value;
      });
    }
  };

  const collectFormValues = () => {
    const providerEl = container.querySelector<HTMLSelectElement>('#provider-select');
    if (providerEl) {
      draftSettings.provider = providerEl.value as ScoringProvider;
    }
    const apiKeyEl = container.querySelector<HTMLInputElement>('#api-key-input');
    if (apiKeyEl) {
      draftApiKey = apiKeyEl.value;
    }
    const primaryModelEl = container.querySelector<HTMLInputElement>('#primary-model-input');
    const batchSizeEl = container.querySelector<HTMLInputElement>('#batch-size-input');
    const fallbackEl = container.querySelector<HTMLTextAreaElement>('#fallback-models-input');
    const modeEl = container.querySelector<HTMLSelectElement>('#mode-select');
    const priorityEl = container.querySelector<HTMLSelectElement>('#priority-select');
    const kEl = container.querySelector<HTMLInputElement>('#k-input');
    const relEl = container.querySelector<HTMLInputElement>('#rel-threshold-input');
    const inspiringEl = container.querySelector<HTMLInputElement>('#inspiring-threshold-input');
    const funEl = container.querySelector<HTMLInputElement>('#fun-threshold-input');
    const pacingEl = container.querySelector<HTMLSelectElement>('#pacing-select');

    if (primaryModelEl) draftSettings.primaryModel = primaryModelEl.value.trim();
    if (batchSizeEl) draftSettings.batchSize = Math.max(1, parseInt(batchSizeEl.value, 10) || 20);
    if (fallbackEl) {
      draftSettings.fallbackModels = fallbackEl.value
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean);
    }
    if (modeEl) draftSettings.mode = modeEl.value as MoodMode;
    if (priorityEl) draftSettings.queuePriority = priorityEl.value as QueuePriority;
    if (kEl) draftSettings.k = Math.max(1, parseInt(kEl.value, 10) || 25);
    if (relEl) draftSettings.relevanceThreshold = Number(relEl.value);
    if (inspiringEl) draftSettings.inspiringThreshold = Number(inspiringEl.value);
    if (funEl) draftSettings.funThreshold = Number(funEl.value);
    if (pacingEl) draftSettings.pacing = pacingEl.value as ApplyPacing;
  };

  const attachHandlers = () => {
    const handleCopilotSubmit = async (promptText: string) => {
      const text = promptText.trim();
      if (!text || copilotLoading) return;
      collectFormValues();

      chatMessages.push({
        id: `msg_${Date.now()}_u`,
        role: 'user',
        content: text,
      });
      copilotLoading = true;
      copilotInputText = '';
      render();

      try {
        const history = chatMessages
          .filter((m) => m.id !== 'msg_init')
          .map((m) => ({ role: m.role, content: m.content }));

        let res: {
          ok: boolean;
          data?: { reply: string; proposedGoals?: Goal[] };
          error?: string;
        };
        if (deps.sendCopilotMessage) {
          res = await deps.sendCopilotMessage({
            message: text,
            currentGoals: draftSettings.goals,
            history,
          });
        } else if (
          typeof chrome !== 'undefined' &&
          chrome.runtime?.sendMessage
        ) {
          res = await chrome.runtime.sendMessage({
            type: 'GOAL_COPILOT_MESSAGE',
            message: text,
            currentGoals: draftSettings.goals,
            history,
          });
        } else {
          res = { ok: false, error: 'Goal Copilot service is not connected.' };
        }

        if (res.ok && res.data) {
          const { reply, proposedGoals } = res.data;
          let diff: GoalDiffResult | undefined = undefined;
          if (proposedGoals && proposedGoals.length > 0) {
            diff = diffGoals(draftSettings.goals, proposedGoals);
          }
          chatMessages.push({
            id: `msg_${Date.now()}_a`,
            role: 'assistant',
            content: reply,
            diff,
            status: diff && diff.hasChanges ? 'pending' : undefined,
          });
        } else {
          chatMessages.push({
            id: `msg_${Date.now()}_a`,
            role: 'assistant',
            content: res.error || 'Failed to get a response from Goal Copilot.',
          });
        }
      } catch (err) {
        chatMessages.push({
          id: `msg_${Date.now()}_a`,
          role: 'assistant',
          content: err instanceof Error ? err.message : String(err),
        });
      } finally {
        copilotLoading = false;
        render();
        const msgsEl = container.querySelector('#copilot-messages-container');
        if (msgsEl) msgsEl.scrollTop = msgsEl.scrollHeight;
      }
    };

    container.querySelector('#copilot-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const input = container.querySelector<HTMLInputElement>('#copilot-user-input');
      if (input) handleCopilotSubmit(input.value);
    });

    container.querySelectorAll<HTMLButtonElement>('.copilot-chip').forEach((chip) => {
      chip.addEventListener('click', () => {
        const prompt = chip.dataset.prompt;
        if (prompt) handleCopilotSubmit(prompt);
      });
    });

    container.querySelectorAll<HTMLButtonElement>('.apply-diff-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const msgId = btn.dataset.msgId;
        const msg = chatMessages.find((m) => m.id === msgId);
        if (msg && msg.diff && msg.diff.proposedGoals) {
          collectFormValues();
          draftSettings.goals = msg.diff.proposedGoals.map((g) => ({ ...g }));
          msg.status = 'applied';
          justAppliedFromCopilot = true;
          render();
        }
      });
    });

    container.querySelectorAll<HTMLButtonElement>('.discard-diff-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const msgId = btn.dataset.msgId;
        const msg = chatMessages.find((m) => m.id === msgId);
        if (msg) {
          msg.status = 'discarded';
          render();
        }
      });
    });

    container.querySelector('#add-goal-btn')?.addEventListener('click', () => {
      collectFormValues();
      draftSettings.goals.push(createDefaultGoal(draftSettings.goals));
      render();
    });

    container.querySelectorAll<HTMLButtonElement>('.remove-goal-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        collectFormValues();
        const idx = Number(btn.dataset.idx);
        draftSettings.goals.splice(idx, 1);
        render();
      });
    });

    container.querySelectorAll<HTMLButtonElement>('.move-up-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        collectFormValues();
        const idx = Number(btn.dataset.idx);
        if (idx > 0) {
          const tmp = draftSettings.goals[idx - 1];
          draftSettings.goals[idx - 1] = draftSettings.goals[idx];
          draftSettings.goals[idx] = tmp;
          render();
        }
      });
    });

    container.querySelectorAll<HTMLButtonElement>('.move-down-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        collectFormValues();
        const idx = Number(btn.dataset.idx);
        if (idx < draftSettings.goals.length - 1) {
          const tmp = draftSettings.goals[idx + 1];
          draftSettings.goals[idx + 1] = draftSettings.goals[idx];
          draftSettings.goals[idx] = tmp;
          render();
        }
      });
    });

    container.querySelector('#test-api-key-btn')?.addEventListener('click', async () => {
      if (!deps.testApiKey) return;
      collectFormValues();
      const typedKey = draftApiKey.trim() || undefined;
      if (typedKey) {
        state = await deps.saveState(draftSettings, typedKey);
        draftApiKey = '';
      }
      const providerLabel =
        draftSettings.provider === 'gemini' ? 'Google Gemini' : 'OpenRouter';
      keyTestMessage = `Testing connection to ${providerLabel}...`;
      keyTestError = false;
      render();
      const res = await deps.testApiKey(typedKey, draftSettings.provider);
      if (res.ok) {
        keyTestError = false;
        keyTestMessage = `Key verified with ${providerLabel}! ${res.info ?? ''}`;
        if (
          draftSettings.provider === 'gemini' &&
          Array.isArray(res.availableModels) &&
          res.availableModels.length > 0
        ) {
          const avail = res.availableModels;
          if (!avail.includes(draftSettings.primaryModel)) {
            draftSettings.primaryModel = avail[0];
          }
          const validFallbacks = draftSettings.fallbackModels.filter((m) =>
            avail.includes(m)
          );
          if (validFallbacks.length === 0) {
            draftSettings.fallbackModels = avail.slice(1, 4);
          } else {
            draftSettings.fallbackModels = validFallbacks;
          }
        }
      } else {
        keyTestError = true;
        keyTestMessage = res.error ?? 'Key verification failed.';
      }
      render();
    });

    container.querySelector('#save-options-btn')?.addEventListener('click', async () => {
      collectFormValues();
      const newKey = draftApiKey.trim() || undefined;
      state = await deps.saveState(draftSettings, newKey);
      draftApiKey = '';
      statusMessage = 'Settings saved!';
      if (newKey && deps.testApiKey) {
        const providerLabel =
          draftSettings.provider === 'gemini' ? 'Google Gemini' : 'OpenRouter';
        const res = await deps.testApiKey(newKey, draftSettings.provider);
        if (res.ok) {
          keyTestError = false;
          keyTestMessage = `Key verified with ${providerLabel}! ${res.info ?? ''}`;
        } else {
          keyTestError = true;
          keyTestMessage = res.error ?? 'Key verification failed.';
        }
      }
      render();
    });
  };

  render();
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function escapeAttr(str: string): string {
  return escapeHtml(str).replace(/"/g, '&quot;');
}

if (typeof document !== 'undefined') {
  const appEl = document.getElementById('app');
  if (appEl && typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
    mountOptionsPage(appEl, {
      async loadState() {
        const res = await chrome.runtime.sendMessage({ type: 'GET_STATE' });
        const st = res?.state;
        return {
          settings: st?.settings ?? defaultSettings,
          hasApiKey: Boolean(st?.hasApiKey),
          maskedApiKey: st?.maskedApiKey ?? '',
        };
      },
      async saveState(settings, newApiKey) {
        const res = await chrome.runtime.sendMessage({
          type: 'SAVE_SETTINGS',
          settings,
          newApiKey,
        });
        const st = res?.state;
        return {
          settings: st?.settings ?? settings,
          hasApiKey: Boolean(st?.hasApiKey),
          maskedApiKey: st?.maskedApiKey ?? (newApiKey ? maskApiKey(newApiKey) : ''),
        };
      },
      async testApiKey(candidateKey, provider) {
        return chrome.runtime.sendMessage({
          type: 'TEST_API_KEY',
          apiKey: candidateKey,
          provider,
        });
      },
      async sendCopilotMessage(params) {
        return chrome.runtime.sendMessage({
          type: 'GOAL_COPILOT_MESSAGE',
          message: params.message,
          currentGoals: params.currentGoals,
          history: params.history,
          provider: params.provider,
        });
      },
    });
  }
}
