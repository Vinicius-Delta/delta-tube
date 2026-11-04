import {
  ApplyPacing,
  defaultSettings,
  Goal,
  MoodMode,
  normalizeGoalWeights,
  Settings,
} from '../core';
import { maskApiKey } from '../background/orchestrator';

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
    candidateKey?: string
  ) => Promise<{ ok: boolean; error?: string; info?: string }>;
}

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

  const render = () => {
    const weightNormalized = normalizeGoalWeights(draftSettings.goals);
    const pctMap = new Map<string, number>();
    for (const w of weightNormalized) {
      pctMap.set(w.id, w.percentage);
    }

    container.innerHTML = `
      <h1>DeltaTube Prioritizer — Options</h1>

      <section id="goals-section">
        <h2>1. Goals & Weights</h2>
        <p style="color: var(--muted); font-size: 0.88rem; margin-top: 0;">
          Add your active learning or interest goals. Weights default to equal and determine each goal's target share of useful watch time.
        </p>
        <div id="goals-list">
          ${
            draftSettings.goals.length === 0
              ? `<p id="no-goals-msg" style="color: var(--muted);">No goals configured yet. Add at least one goal to build a prioritized queue.</p>`
              : draftSettings.goals
                  .map(
                    (g, idx) => `
                <div class="goal-item" data-goal-id="${g.id}">
                  <div class="goal-header">
                    <strong>#${idx + 1}</strong>
                    <span class="pct-badge" data-goal-pct="${g.id}">${pctMap.get(g.id) ?? 0}% share</span>
                    <div style="display: flex; gap: 6px;">
                      <button type="button" class="secondary move-up-btn" data-idx="${idx}" ${idx === 0 ? 'disabled' : ''}>↑ Up</button>
                      <button type="button" class="secondary move-down-btn" data-idx="${idx}" ${idx === draftSettings.goals.length - 1 ? 'disabled' : ''}>↓ Down</button>
                      <button type="button" class="danger remove-goal-btn" data-idx="${idx}">Remove</button>
                    </div>
                  </div>
                  <div class="field-row">
                    <label>
                      Goal Name
                      <input type="text" class="goal-name-input" data-idx="${idx}" value="${escapeAttr(g.name)}" placeholder="e.g., Backend / Rust" />
                    </label>
                    <label style="max-width: 150px;">
                      Weight (${pctMap.get(g.id) ?? 0}%)
                      <input type="number" min="0.1" step="0.1" class="goal-weight-input" data-idx="${idx}" value="${g.weight}" />
                    </label>
                  </div>
                  <label>
                    Description (used by the LLM to score relevance 0–10)
                    <textarea rows="2" class="goal-desc-input" data-idx="${idx}" placeholder="Describe what videos count toward this goal...">${escapeHtml(g.description)}</textarea>
                  </label>
                </div>
              `
                  )
                  .join('')
          }
        </div>
        <button type="button" id="add-goal-btn" class="secondary">+ Add Goal</button>
      </section>

      <section id="provider-section">
        <h2>2. Scoring Provider (OpenRouter)</h2>
        <div class="privacy-notice" id="data-sharing-notice">
          <strong>Data-Sharing & Privacy Notice:</strong> When scoring videos, video titles, channels, description excerpts, and your goal descriptions are sent to <strong>OpenRouter</strong> and its configured model providers, which may log them according to their terms. Your API key is stored only in this extension's local storage and is never exposed to YouTube pages.
        </div>
        <div class="field-row">
          <label>
            OpenRouter API Key
            <input type="password" id="api-key-input" value="${escapeAttr(draftApiKey)}" placeholder="${state.hasApiKey ? 'Enter a new key to replace saved key' : 'sk-or-v1-...'}" autocomplete="off" />
          </label>
          <div style="min-width: 220px; font-size: 0.85rem; display: flex; flex-direction: column; gap: 6px;">
            <div>Saved Key: <code id="masked-key-display">${state.hasApiKey ? escapeHtml(state.maskedApiKey) : 'Not configured'}</code></div>
            <div>
              <button type="button" class="secondary" id="test-api-key-btn">Test Key Connection</button>
            </div>
          </div>
        </div>
        ${
          keyTestMessage
            ? `<div style="margin-bottom: 12px; font-size: 0.84rem; color: ${keyTestError ? 'var(--danger)' : 'var(--success)'};" id="key-test-status">${escapeHtml(keyTestMessage)}</div>`
            : ''
        }
        <div class="field-row">
          <label>
            Primary Model ID
            <input type="text" id="primary-model-input" value="${escapeAttr(draftSettings.primaryModel)}" />
          </label>
          <label style="max-width: 160px;">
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
            Mood Mode (Useful / Fun Rhythm)
            <select id="mode-select">
              <option value="Focus" ${draftSettings.mode === 'Focus' ? 'selected' : ''}>Focus (U U U F — 75% useful)</option>
              <option value="Balanced" ${draftSettings.mode === 'Balanced' ? 'selected' : ''}>Balanced (U U F — 67% useful)</option>
              <option value="Chill" ${draftSettings.mode === 'Chill' ? 'selected' : ''}>Chill (U F F — 33% useful)</option>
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

      <div style="display: flex; align-items: center;">
        <button type="button" id="save-options-btn">Save Options</button>
        <span class="status-toast" id="save-status">${escapeHtml(statusMessage)}</span>
      </div>
    `;

    syncInputsFromDOM();
    attachHandlers();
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
      el.addEventListener('change', () => {
        const idx = Number(el.dataset.idx);
        const val = parseFloat(el.value);
        if (draftSettings.goals[idx] && !Number.isNaN(val) && val > 0) {
          draftSettings.goals[idx].weight = val;
          render();
        }
      });
    });
    const apiKeyEl = container.querySelector<HTMLInputElement>('#api-key-input');
    if (apiKeyEl) {
      apiKeyEl.addEventListener('input', () => {
        draftApiKey = apiKeyEl.value;
      });
    }
  };

  const collectFormValues = () => {
    const apiKeyEl = container.querySelector<HTMLInputElement>('#api-key-input');
    if (apiKeyEl) {
      draftApiKey = apiKeyEl.value;
    }
    const primaryModelEl = container.querySelector<HTMLInputElement>('#primary-model-input');
    const batchSizeEl = container.querySelector<HTMLInputElement>('#batch-size-input');
    const fallbackEl = container.querySelector<HTMLTextAreaElement>('#fallback-models-input');
    const modeEl = container.querySelector<HTMLSelectElement>('#mode-select');
    const kEl = container.querySelector<HTMLInputElement>('#k-input');
    const relEl = container.querySelector<HTMLInputElement>('#rel-threshold-input');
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
    if (kEl) draftSettings.k = Math.max(1, parseInt(kEl.value, 10) || 25);
    if (relEl) draftSettings.relevanceThreshold = Number(relEl.value);
    if (funEl) draftSettings.funThreshold = Number(funEl.value);
    if (pacingEl) draftSettings.pacing = pacingEl.value as ApplyPacing;
  };

  const attachHandlers = () => {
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
      keyTestMessage = 'Testing connection to OpenRouter...';
      keyTestError = false;
      render();
      const res = await deps.testApiKey(typedKey);
      if (res.ok) {
        keyTestError = false;
        keyTestMessage = `Key verified with OpenRouter! ${res.info ?? ''}`;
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
        const res = await deps.testApiKey(newKey);
        if (res.ok) {
          keyTestError = false;
          keyTestMessage = `Key verified with OpenRouter! ${res.info ?? ''}`;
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
      async testApiKey(candidateKey) {
        return chrome.runtime.sendMessage({
          type: 'TEST_API_KEY',
          apiKey: candidateKey,
        });
      },
    });
  }
}
