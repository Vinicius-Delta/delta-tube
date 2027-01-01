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
import { maskApiKey, PrioritizerStatus } from '../background/orchestrator';
import { isModelCompatibleWithProvider } from '../background/openrouter';
import {
  GoalSuggestion,
  GoalSuggestionResult,
  MAX_SUGGESTION_VIDEOS,
} from '../background/goal-suggestions';

export interface CopilotSendParams {
  message: string;
  currentGoals: Goal[];
  history: Array<{ role: 'user' | 'assistant'; content: string }>;
  provider?: ScoringProvider;
  requireZdr?: boolean;
}

export interface SuggestGoalsParams {
  currentGoals: Goal[];
  exclude: string[];
  requireZdr?: boolean;
}

export interface OptionsState {
  settings: Settings;
  hasApiKey: boolean;
  maskedApiKey: string;
  /** Videos in the collected Watch Later list. */
  videoCount?: number;
  hasYouTubeKey?: boolean;
  maskedYouTubeKey?: string;
}

export interface OptionsControllerDeps {
  loadState: () => Promise<OptionsState>;
  saveState: (settings: Settings, newApiKey?: string) => Promise<OptionsState>;
  testApiKey?: (
    candidateKey?: string,
    provider?: ScoringProvider
  ) => Promise<{ ok: boolean; error?: string; info?: string; availableModels?: string[] }>;
  /** Saves the YouTube key; an empty one removes it. */
  saveYouTubeKey?: (apiKey: string) => Promise<OptionsState>;
  testYouTubeKey?: () => Promise<{ ok: boolean; error?: string }>;
  sendCopilotMessage?: (
    params: CopilotSendParams
  ) => Promise<{ ok: boolean; data?: { reply: string; proposedGoals?: Goal[] }; error?: string }>;
  suggestGoals?: (
    params: SuggestGoalsParams
  ) => Promise<{ ok: boolean; data?: GoalSuggestionResult; error?: string }>;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  diff?: GoalDiffResult;
  suggestions?: SuggestionCard;
  status?: 'pending' | 'applied' | 'discarded';
}

interface SuggestionCard {
  items: Array<GoalSuggestion & { selected: boolean; isNew: boolean }>;
  sent: number;
  total: number;
  loading: boolean;
  /** Set when "Suggest more" has nothing left or failed. */
  note: string;
  exhausted: boolean;
  added?: number;
}

const GOAL_ACCENTS = ['#22c55e', '#c084fc', '#f59e0b', '#38bdf8', '#f43f5e', '#14b8a6', '#a855f7'];
const accent = (idx: number) => GOAL_ACCENTS[idx % GOAL_ACCENTS.length];

const GREETING = 'Tell me what you want more of, and I will suggest goals and weights.';
const SUGGEST_LABEL = 'Suggest from my list';

/** USD per 1M tokens on OpenRouter, for the recommended embedding models. */
const EMBEDDING_PRICES: Record<string, string> = {
  'baai/bge-m3': '0.01',
  'qwen/qwen3-embedding-8b': '0.01',
  'openai/text-embedding-3-small': '0.02',
  'amazon/titan-embed-text-v2': '0.02',
};

const MOODS: Record<MoodMode, string> = {
  Focus: 'Focus: 60% useful, 20% inspiring, 20% fun',
  Balanced: 'Balanced: 50% useful, 25% inspiring, 25% fun',
  Chill: 'Chill: 25% useful, 25% inspiring, 50% fun',
};

const PACING: Record<ApplyPacing, string> = {
  Fast: 'About 0.4 s between moves',
  Moderate: 'About 1 s between moves',
  Slow: 'About 2.5 s between moves',
};

const PRIORITIES: Array<[QueuePriority, string]> = [
  ['relevance', 'Relevance'],
  ['most_recent_published', 'Most recent published'],
  ['most_recent_added', 'Recently added to Watch Later'],
  ['most_popular', 'Most popular (views)'],
];

const LIST_ICON = `<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><path d="M2 4h9M2 8h9M2 12h5M9.5 12h6M12.5 9v6"></path></svg>`;

function scoringHint(model: string, provider: ScoringProvider): string {
  if (provider === 'gemini') return 'Uses your Gemini quota';
  return model === 'openrouter/free' || model.endsWith(':free')
    ? 'Free'
    : 'Paid models use your OpenRouter credits';
}

function embeddingHint(model: string, provider: ScoringProvider): string {
  if (provider === 'gemini') return 'Free tier available';
  const price = EMBEDDING_PRICES[model];
  return price
    ? `Paid: US$ ${price} per 1M tokens, from your credits`
    : 'Paid models use your OpenRouter credits';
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

/** The goals as they would be after adding these suggestions; current weights stay. */
function withSuggestions(goals: Goal[], picks: GoalSuggestion[]): Goal[] {
  const { weight } = createDefaultGoal(goals);
  return [
    ...goals,
    ...picks.map((pick, i) => ({
      id: `goal_${Date.now()}_${i}_${Math.random().toString(36).slice(2, 6)}`,
      name: pick.name,
      description: pick.description,
      weight,
    })),
  ];
}

function cloneSettings(settings: Settings): Settings {
  const merged = { ...defaultSettings, ...settings };
  return {
    ...merged,
    goals: merged.goals.map((g) => ({ ...g })),
    fallbackModels: [...merged.fallbackModels],
    embeddingFallbackModels: [...merged.embeddingFallbackModels],
  };
}

const lines = (value: string) =>
  value
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean);

export async function mountOptionsPage(
  container: HTMLElement,
  deps: OptionsControllerDeps
): Promise<void> {
  let state = await deps.loadState();
  const draftSettings = cloneSettings(state.settings);
  let savedSnapshot = JSON.stringify(draftSettings);
  let savedNotice = '';
  let keyTestMessage = '';
  let keyTestError = false;
  let draftApiKey = '';
  let draftYouTubeKey = '';
  let youtubeMessage = '';
  let youtubeError = false;
  let autoDetectedProviderNote = '';
  let justAppliedFromCopilot = false;
  const open = { copilot: false, ai: false, queue: false };

  let messageSeq = 0;
  const nextId = () => `msg_${++messageSeq}`;
  const chatMessages: ChatMessage[] = [{ id: 'msg_init', role: 'assistant', content: GREETING }];
  let copilotLoading = false;
  let copilotInputText = '';

  const providerName = () =>
    draftSettings.provider === 'gemini' ? 'Google Gemini' : 'OpenRouter';

  const isDirty = () =>
    JSON.stringify(draftSettings) !== savedSnapshot ||
    draftApiKey.trim() !== '' ||
    draftYouTubeKey.trim() !== '';

  const suggestTip = (): { text: string; warn: boolean } => {
    const count = state.videoCount ?? 0;
    if (count === 0) {
      return {
        text: 'No videos collected yet. Press Read Watch Later List in the side panel',
        warn: true,
      };
    }
    if (!state.hasApiKey) {
      return { text: 'Add your API key under AI and models first', warn: true };
    }
    const videos =
      count > MAX_SUGGESTION_VIDEOS
        ? `${MAX_SUGGESTION_VIDEOS} of your ${count} videos`
        : `${count} ${count === 1 ? 'video' : 'videos'}`;
    return {
      text: `Sends the titles and channels of ${videos}, and your goals, to ${providerName()}`,
      warn: false,
    };
  };

  const suggestDisabled = () =>
    copilotLoading || !state.hasApiKey || !state.videoCount || !deps.suggestGoals;

  // ---------- rendering ----------

  const renderDiff = (msg: ChatMessage): string => {
    const d = msg.diff;
    if (!d || !d.hasChanges) return '';
    const badgeHtml = d.rescoringRequired
      ? `<span class="diff-badge-rescore" id="diff-badge-rescore-${msg.id}">Changes goals: your videos will need scoring again</span>`
      : `<span class="diff-badge-no-rescore" id="diff-badge-no-rescore-${msg.id}">Weight rebalance only, no re-scoring needed</span>`;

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
      .join('');

    let actionControls = `
      <button type="button" class="apply-diff-btn" data-msg-id="${msg.id}">Apply changes</button>
      <button type="button" class="ghost discard-diff-btn" data-msg-id="${msg.id}">Discard</button>`;
    if (msg.status === 'applied') {
      actionControls = `<span class="diff-status-applied">Changes applied to your goals</span>`;
    } else if (msg.status === 'discarded') {
      actionControls = `<span class="diff-status-discarded">Changes discarded</span>`;
    }

    return `
      <div class="diff-proposal-card" data-diff-for="${msg.id}">
        <div class="diff-proposal-header">Proposed goal changes</div>
        ${itemsHtml}
        <div>${badgeHtml}</div>
        <div class="diff-actions">${actionControls}</div>
      </div>
    `;
  };

  const sharesSentence = (picks: GoalSuggestion[]): string => {
    const goals = draftSettings.goals;
    if (picks.length === 0) {
      return goals.length > 0
        ? 'Current goals keep their weights. Select goals to see how the shares change.'
        : 'Select the goals you want.';
    }
    if (goals.length === 0) return 'The selected goals share the queue equally.';
    const before = normalizeGoalWeights(goals);
    const after = normalizeGoalWeights(withSuggestions(goals, picks));
    const changes = goals.slice(0, 3).map((goal, i) => {
      const from = before[i].percentage;
      return `${goal.name} ${i === 0 ? 'goes ' : ''}from ${from}% to ${after[i].percentage}%`;
    });
    const rest = goals.length > 3 ? `, and ${goals.length - 3} more shrink too` : '';
    const list =
      changes.length > 1
        ? `${changes.slice(0, -1).join(', ')} and ${changes[changes.length - 1]}`
        : changes[0];
    return `Current goals keep their weights. With ${picks.length} selected, ${list}${rest}.`;
  };

  const renderSuggestions = (msg: ChatMessage): string => {
    const card = msg.suggestions!;
    const picks = card.items.filter((i) => i.selected);
    const pending = msg.status === 'pending';
    const after = pending
      ? normalizeGoalWeights(withSuggestions(draftSettings.goals, picks))
      : [];
    let pickIndex = draftSettings.goals.length;

    const rows = card.items
      .map((item, idx) => {
        const share = pending && item.selected ? `${after[pickIndex++]?.percentage ?? 0}%` : '-';
        return `
          <label class="suggest-row${item.selected ? ' is-selected' : ''}">
            <input type="checkbox" class="suggest-check" data-msg-id="${msg.id}" data-idx="${idx}" data-focus="${msg.id}-${idx}" ${item.selected ? 'checked' : ''} ${pending ? '' : 'disabled'} />
            <span class="goal-color-dot" style="background: ${accent(draftSettings.goals.length + idx)};" aria-hidden="true"></span>
            <span class="suggest-main">
              <span class="suggest-name">${escapeHtml(item.name)}${item.isNew ? '<span class="suggest-new">new</span>' : ''}</span>
              <span class="suggest-desc">${escapeHtml(item.description)}</span>
              <span class="suggest-evidence">${item.videoCount} ${item.videoCount === 1 ? 'video' : 'videos'}, such as "${escapeHtml(item.exampleTitle)}"</span>
            </span>
            <span class="suggest-pct">${share}</span>
          </label>`;
      })
      .join('');

    let footer: string;
    if (msg.status === 'applied') {
      footer = `<div class="diff-actions"><span class="diff-status-applied">Added ${card.added} ${card.added === 1 ? 'goal' : 'goals'}. Save changes to keep ${card.added === 1 ? 'it' : 'them'}.</span></div>`;
    } else if (msg.status === 'discarded') {
      footer = `<div class="diff-actions"><span class="diff-status-discarded">Suggestions discarded</span></div>`;
    } else {
      const count = state.videoCount ?? card.total;
      footer = `
        <p class="suggest-shares">${escapeHtml(sharesSentence(picks))}</p>
        ${card.sent < card.total ? `<p class="suggest-shares">Counts come from ${card.sent} of your ${card.total} videos.</p>` : ''}
        <span class="diff-badge-rescore">Changes goals: all ${count} videos will need scoring again</span>
        <div class="diff-actions">
          <button type="button" class="suggest-apply-btn" data-msg-id="${msg.id}" data-focus="${msg.id}-apply" ${picks.length === 0 || card.loading ? 'disabled' : ''}>Add ${picks.length || ''} ${picks.length === 1 ? 'goal' : 'goals'}</button>
          <button type="button" class="secondary suggest-more-btn" data-msg-id="${msg.id}" data-focus="${msg.id}-more" ${copilotLoading || card.exhausted ? 'disabled' : ''}>${card.loading ? 'Looking…' : 'Suggest more'}</button>
          <button type="button" class="ghost suggest-discard-btn" data-msg-id="${msg.id}" ${card.loading ? 'disabled' : ''}>Discard</button>
        </div>
        ${card.note ? `<p class="suggest-note" role="status">${escapeHtml(card.note)}</p>` : ''}`;
    }

    return `
      <div class="suggest-card" data-suggest-for="${msg.id}">
        <div class="suggest-head"><span>Proposed new goals</span><span class="muted">Share after apply</span></div>
        ${rows}
        <div class="suggest-foot">${footer}</div>
      </div>`;
  };

  const renderChatMessage = (msg: ChatMessage): string =>
    msg.suggestions
      ? `
        <div class="copilot-msg ${msg.role} has-card" data-msg-id="${msg.id}">
          <div class="copilot-bubble">${escapeHtml(msg.content)}</div>
          ${renderSuggestions(msg)}
        </div>`
      : `
        <div class="copilot-msg ${msg.role}" data-msg-id="${msg.id}">
          <div>${escapeHtml(msg.content)}</div>
          ${renderDiff(msg)}
        </div>`;

  const disclosure = (key: keyof typeof open, title: string, summary: string) => `
    <button type="button" class="disclosure" data-disclosure="${key}" data-focus="disclosure-${key}" aria-expanded="${open[key]}" aria-controls="${key}-panel">
      <svg class="chevron" width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4.5 2.5 8 6l-3.5 3.5"></path></svg>
      <span class="disclosure-title">${title}</span>
      <span class="disclosure-summary">${summary}</span>
    </button>`;

  const section = (id: string, title: string, description: string, card: string) => `
    <section class="block" id="${id}">
      <div class="block-intro">
        <h2>${title}</h2>
        <p>${description}</p>
      </div>
      <div class="card">${card}</div>
    </section>`;

  const renderGoals = (pctMap: Map<string, number>): string => {
    const goals = draftSettings.goals;
    const shareBar = goals.length
      ? `<div class="options-share-bar" id="options-share-bar" aria-label="Share of the queue per goal">
          ${goals
            .map((g, idx) => {
              const pct = pctMap.get(g.id) ?? 0;
              return `<div class="options-share-seg" data-share-seg="${g.id}" style="width: ${pct}%; background: ${accent(idx)};" title="${escapeAttr(g.name)}: ${pct}%"></div>`;
            })
            .join('')}
        </div>`
      : '';

    const items = goals.length
      ? goals
          .map(
            (g, idx) => `
          <div class="goal-item${justAppliedFromCopilot ? ' is-copilot-applied' : ''}" data-goal-id="${g.id}">
            <div class="goal-header">
              <span class="goal-color-dot" style="background: ${accent(idx)};" aria-hidden="true"></span>
              <input type="text" class="goal-name-input" data-idx="${idx}" value="${escapeAttr(g.name)}" placeholder="Goal name" aria-label="Goal name" />
              <span class="goal-order">
                <button type="button" class="icon-btn move-up-btn" data-idx="${idx}" aria-label="Move ${escapeAttr(g.name)} up" title="Move up" ${idx === 0 ? 'disabled' : ''}>&uarr;</button>
                <button type="button" class="icon-btn move-down-btn" data-idx="${idx}" aria-label="Move ${escapeAttr(g.name)} down" title="Move down" ${idx === goals.length - 1 ? 'disabled' : ''}>&darr;</button>
              </span>
              <label class="goal-weight">Weight
                <input type="number" min="0.1" step="0.1" class="goal-weight-input" data-idx="${idx}" value="${g.weight}" />
              </label>
              <span class="pct-badge" data-goal-pct="${g.id}">${pctMap.get(g.id) ?? 0}%</span>
              <button type="button" class="icon-btn remove-goal-btn" data-idx="${idx}" aria-label="Remove ${escapeAttr(g.name)}" title="Remove goal">&times;</button>
            </div>
            <textarea rows="1" class="goal-desc-input" data-idx="${idx}" aria-label="Description, used to score videos" placeholder="Describe which videos count toward this goal">${escapeHtml(g.description)}</textarea>
          </div>`
          )
          .join('')
      : `<p id="no-goals-msg">No goals yet. Add at least one to build a prioritized queue.</p>`;

    const tip = suggestTip();
    const chat = `
      <div class="copilot-box">
        ${
          !state.hasApiKey
            ? `<div class="copilot-warning-banner" id="copilot-no-key-warning"><strong>${providerName()} Key Needed:</strong> add your API key under AI and models to chat. You can still edit goals above.</div>`
            : ''
        }
        <div class="copilot-messages" id="copilot-messages-container">
          ${chatMessages.map(renderChatMessage).join('')}
          ${copilotLoading && !chatMessages.some((m) => m.suggestions?.loading) ? `<div class="copilot-msg assistant" id="copilot-loading-msg"><em>Thinking…</em></div>` : ''}
        </div>
        <div class="copilot-chips" id="copilot-quick-chips">
          <span class="chip-wrap">
            <button type="button" class="copilot-chip suggest-chip" id="suggest-goals-btn" aria-describedby="suggest-tip" ${suggestDisabled() ? 'disabled' : ''}>${LIST_ICON}<span>${SUGGEST_LABEL}</span></button>
            <span class="chip-tip${tip.warn ? ' is-warn' : ''}" role="tooltip" id="suggest-tip">${escapeHtml(tip.text)}</span>
          </span>
          <button type="button" class="copilot-chip" data-prompt="Rebalance weights equally">Rebalance weights equally</button>
          <button type="button" class="copilot-chip" data-prompt="Focus 70% on technical learning and 30% on leisure">70% technical, 30% leisure</button>
          <button type="button" class="copilot-chip" data-prompt="Add a new goal for fitness and physical training">Add a fitness goal</button>
        </div>
        <form class="copilot-input-bar" id="copilot-form">
          <input type="text" id="copilot-user-input" data-focus="copilot-input" aria-label="Message to Goal Copilot" value="${escapeAttr(copilotInputText)}" placeholder="${state.hasApiKey ? 'e.g. I want more woodworking and less news' : 'Add your API key to chat'}" ${copilotLoading || !state.hasApiKey ? 'disabled' : ''} />
          <button type="submit" id="copilot-send-btn" ${copilotLoading || !state.hasApiKey ? 'disabled' : ''}>Send</button>
        </form>
      </div>`;

    return `
      ${shareBar}
      <div id="goals-list">${items}</div>
      <button type="button" id="add-goal-btn" class="secondary">+ Add goal</button>
      ${disclosure('copilot', 'Goal Copilot', 'Describe what you want and get a proposal')}
      <div class="disclosure-body" id="copilot-panel" ${open.copilot ? '' : 'hidden'}>${chat}</div>`;
  };

  const renderModels = (): string => {
    const provider = draftSettings.provider;
    const keyPlaceholder = state.hasApiKey
      ? 'Enter a new key to replace the saved one'
      : provider === 'gemini'
        ? 'AIzaSy...'
        : 'sk-or-v1-...';

    return `
      <div class="provider-row">
        <label>Provider
          <select id="provider-select">
            <option value="openrouter" ${provider === 'openrouter' ? 'selected' : ''}>OpenRouter</option>
            <option value="gemini" ${provider === 'gemini' ? 'selected' : ''}>Google Gemini</option>
          </select>
        </label>
        <label>${providerName()} API key
          <input type="password" id="api-key-input" data-focus="api-key" value="${escapeAttr(draftApiKey)}" placeholder="${keyPlaceholder}" autocomplete="off" />
        </label>
      </div>
      <div class="key-row">
        <span class="key-dot${state.hasApiKey ? ' is-on' : ''}" aria-hidden="true"></span>
        <span class="muted">${state.hasApiKey ? 'Saved' : 'No key'}</span>
        <code id="masked-key-display">${state.hasApiKey ? escapeHtml(state.maskedApiKey) : 'Not configured'}</code>
        ${autoDetectedProviderNote ? `<span class="provider-autodetect-pill" id="provider-autodetect-pill">${escapeHtml(autoDetectedProviderNote)}</span>` : ''}
        <button type="button" class="secondary" id="test-api-key-btn">Test key</button>
      </div>
      ${keyTestMessage ? `<div class="key-test-feedback ${keyTestError ? 'is-error' : 'is-ok'}" id="key-test-status" role="status">${escapeHtml(keyTestMessage)}</div>` : ''}
      <div class="divider"></div>
      <div class="two-col">
        <label>Scoring model
          <input type="text" class="mono" id="primary-model-input" value="${escapeAttr(draftSettings.primaryModel)}" spellcheck="false" />
          <small id="scoring-hint">${scoringHint(draftSettings.primaryModel, provider)}</small>
        </label>
        <label>Embedding model (map)
          <input type="text" class="mono" id="embedding-model-input" value="${escapeAttr(draftSettings.embeddingModel)}" spellcheck="false" />
          <small id="embedding-hint">${embeddingHint(draftSettings.embeddingModel, provider)}</small>
        </label>
      </div>
      <div class="reset-row">
        <button type="button" class="secondary" id="reset-models-btn" data-focus="reset-models">Reset to recommended models</button>
        <span class="muted">Keeps your saved key. Applies when you save.</span>
      </div>
      ${disclosure('ai', 'Advanced', 'Fallback models, batch size')}
      <div class="disclosure-body" id="ai-panel" ${open.ai ? '' : 'hidden'}>
        <div class="two-col">
          <label>Scoring fallbacks, one per line
            <textarea rows="5" class="mono" wrap="off" id="fallback-models-input" spellcheck="false">${escapeHtml(draftSettings.fallbackModels.join('\n'))}</textarea>
          </label>
          <label>Embedding fallbacks, one per line
            <textarea rows="5" class="mono" wrap="off" id="embedding-fallbacks-input" spellcheck="false">${escapeHtml(draftSettings.embeddingFallbackModels.join('\n'))}</textarea>
            <small>If one fails, the whole list is redone with the next. Vectors are never mixed.</small>
          </label>
        </div>
        <label class="narrow">Batch size (videos per request)
          <input type="number" id="batch-size-input" min="1" max="50" value="${draftSettings.batchSize}" />
        </label>
      </div>`;
  };

  const renderYouTube = (): string => `
      <label>YouTube Data API key
        <input type="password" id="youtube-key-input" data-focus="youtube-key" value="${escapeAttr(draftYouTubeKey)}" placeholder="${state.hasYouTubeKey ? 'Enter a new key to replace the saved one' : 'AIzaSy...'}" autocomplete="off" />
      </label>
      <div class="key-row">
        <span class="key-dot${state.hasYouTubeKey ? ' is-on' : ''}" aria-hidden="true"></span>
        <span class="muted">${state.hasYouTubeKey ? 'Saved' : 'No key'}</span>
        <code id="masked-youtube-key">${state.hasYouTubeKey ? escapeHtml(state.maskedYouTubeKey ?? '') : 'Not configured'}</code>
        <span class="key-actions">
          <button type="button" class="secondary" id="test-youtube-key-btn" data-focus="test-youtube">Test key</button>
          ${state.hasYouTubeKey ? '<button type="button" class="secondary" id="remove-youtube-key-btn">Remove</button>' : ''}
        </span>
      </div>
      <div class="key-test-feedback ${youtubeError ? 'is-error' : 'is-ok'}" id="youtube-key-status" role="status" ${youtubeMessage ? '' : 'hidden'}>${escapeHtml(youtubeMessage)}</div>
      <div class="divider"></div>
      <p class="notice-text">Free, up to 10,000 units a day. ${
        state.videoCount
          ? `Reading ${state.videoCount} new video${state.videoCount === 1 ? '' : 's'} uses ${Math.ceil(state.videoCount / 50)}.`
          : 'Every 50 new videos use 1.'
      } Video ids are sent to YouTube with this key. The key stays in this browser.</p>`;

  const renderPrivacy = (): string => {
    const gemini = draftSettings.provider === 'gemini';
    return `
      <label class="switch-row">
        <span>
          <strong>Require zero data retention (ZDR)</strong>
          <span class="muted">Only use providers that do not store your data. Applies to scoring, Goal Copilot and the map. Free models often have none, so requests may fail. OpenRouter only.</span>
        </span>
        <input type="checkbox" role="switch" class="switch" id="zdr-toggle" data-focus="zdr" ${draftSettings.requireZdr && !gemini ? 'checked' : ''} ${gemini ? 'disabled' : ''} />
      </label>
      <div class="divider"></div>
      <p class="notice-text" id="data-sharing-notice">Video titles, channels and description excerpts are sent to ${providerName()} for scoring and for the map; your goal descriptions are sent for scoring. Providers may log them under their terms. With a YouTube API key, video ids are also sent to the YouTube Data API with that key. Your keys stay in this browser.</p>`;
  };

  const renderQueue = (): string => {
    const segmented = (name: string, values: string[], current: string, label: string) => `
      <fieldset>
        <legend>${label}</legend>
        <div class="segmented">
          ${values
            .map(
              (v) =>
                `<label><input type="radio" name="${name}" value="${v}" data-focus="${name}-${v}" ${v === current ? 'checked' : ''} /><span>${v}</span></label>`
            )
            .join('')}
        </div>
      </fieldset>`;
    const number = (id: string, label: string, value: number) => `
      <label>${label}
        <input type="number" id="${id}" min="0" max="10" step="1" value="${value}" />
      </label>`;

    return `
      <div class="queue-row">
        ${segmented('mode', Object.keys(MOODS), draftSettings.mode, 'Mood')}
        <label>Priority
          <select id="priority-select">
            ${PRIORITIES.map(([value, label]) => `<option value="${value}" ${draftSettings.queuePriority === value ? 'selected' : ''}>${label}</option>`).join('')}
          </select>
        </label>
        <label>Queue size
          <input type="number" id="k-input" min="1" max="200" value="${draftSettings.k}" />
        </label>
      </div>
      <p class="hint" id="mood-hint">${MOODS[draftSettings.mode]}</p>
      ${disclosure('queue', 'Advanced', 'Score thresholds, apply pacing')}
      <div class="disclosure-body" id="queue-panel" ${open.queue ? '' : 'hidden'}>
        <div class="three-col">
          ${number('rel-threshold-input', 'Relevance threshold', draftSettings.relevanceThreshold)}
          ${number('inspiring-threshold-input', 'Inspiring threshold', draftSettings.inspiringThreshold)}
          ${number('fun-threshold-input', 'Fun threshold', draftSettings.funThreshold)}
        </div>
        <div class="pacing-row">
          ${segmented('pacing', Object.keys(PACING), draftSettings.pacing, 'Apply pacing')}
          <span class="hint" id="pacing-hint">${PACING[draftSettings.pacing]}</span>
        </div>
      </div>`;
  };

  const render = () => {
    const pctMap = new Map(
      normalizeGoalWeights(draftSettings.goals).map((w) => [w.id, w.percentage])
    );
    const doc = container.ownerDocument;
    const focusKey = (doc.activeElement as HTMLElement | null)?.dataset?.focus;

    container.innerHTML = `
      <header class="page-head">
        <span class="brand-mark" aria-hidden="true"></span>
        <h1>DeltaTube <span>Options</span></h1>
      </header>
      <main>
        ${section('goals-section', 'Goals', 'What you want to watch more of. Weights decide how the queue is shared.', renderGoals(pctMap))}
        ${section('models-section', 'AI and models', `One ${providerName()} key scores your videos and builds the map.`, renderModels())}
        ${section('youtube-section', 'YouTube details', 'Optional. Gets real descriptions and durations, so the map compares more than titles.', renderYouTube())}
        ${section('privacy-section', 'Privacy', 'What leaves your browser, and who may keep it.', renderPrivacy())}
        ${section('queue-section', 'Queue', 'How the next videos are picked and moved in Watch Later.', renderQueue())}
      </main>
      <div class="save-bar">
        <div class="save-bar-inner">
          <span class="status-toast" id="save-status" role="status"></span>
          <button type="button" id="save-options-btn">Save changes</button>
        </div>
      </div>
    `;

    justAppliedFromCopilot = false;
    syncInputsFromDOM();
    attachHandlers();
    syncStatus();
    if (focusKey) {
      const target = container.querySelector<HTMLInputElement>(`[data-focus="${focusKey}"]`);
      target?.focus();
      // Keep typing at the end of the field, not at the start of the new element.
      if (target && (target.type === 'text' || target.type === 'password')) {
        target.setSelectionRange(target.value.length, target.value.length);
      }
    }
  };

  // ---------- keeping the page in step without a re-render ----------

  const syncStatus = () => {
    const status = container.querySelector<HTMLElement>('#save-status');
    if (!status) return;
    const dirty = isDirty();
    status.textContent = dirty ? 'Unsaved changes' : savedNotice;
    status.classList.toggle('is-dirty', dirty);
  };

  const syncHints = () => {
    const set = (id: string, text: string) => {
      const node = container.querySelector(`#${id}`);
      if (node) node.textContent = text;
    };
    set('scoring-hint', scoringHint(draftSettings.primaryModel, draftSettings.provider));
    set('embedding-hint', embeddingHint(draftSettings.embeddingModel, draftSettings.provider));
    set('mood-hint', MOODS[draftSettings.mode]);
    set('pacing-hint', PACING[draftSettings.pacing]);
  };

  const syncSuggestChip = () => {
    const chip = container.querySelector<HTMLButtonElement>('#suggest-goals-btn');
    const tipEl = container.querySelector<HTMLElement>('#suggest-tip');
    if (!chip || !tipEl) return;
    const tip = suggestTip();
    chip.disabled = suggestDisabled();
    tipEl.textContent = tip.text;
    tipEl.classList.toggle('is-warn', tip.warn);
  };

  const syncLiveWeightShares = () => {
    for (const w of normalizeGoalWeights(draftSettings.goals)) {
      const badge = container.querySelector<HTMLElement>(`[data-goal-pct="${w.id}"]`);
      if (badge) badge.textContent = `${w.percentage}%`;
      const seg = container.querySelector<HTMLElement>(`[data-share-seg="${w.id}"]`);
      if (seg) seg.style.width = `${w.percentage}%`;
    }
  };

  const switchProvider = (provider: ScoringProvider) => {
    draftSettings.provider = provider;
    const defaults = provider === 'gemini' ? defaultGeminiSettings : defaultOpenRouterSettings;
    if (
      !draftSettings.primaryModel ||
      !isModelCompatibleWithProvider(draftSettings.primaryModel, provider)
    ) {
      draftSettings.primaryModel = defaults.primaryModel;
    }
    const fallbacks = draftSettings.fallbackModels.filter((m) =>
      isModelCompatibleWithProvider(m, provider)
    );
    draftSettings.fallbackModels =
      fallbacks.length > 0 ? fallbacks : [...defaults.fallbackModels];

    // OpenRouter ids are "vendor/model"; Gemini ids have no slash.
    const fits = (m: string) => m.includes('/') === (provider === 'openrouter');
    if (!fits(draftSettings.embeddingModel)) {
      draftSettings.embeddingModel = defaults.embeddingModel;
    }
    const embeddings = draftSettings.embeddingFallbackModels.filter(fits);
    draftSettings.embeddingFallbackModels =
      embeddings.length > 0 ? embeddings : [...defaults.embeddingFallbackModels];
  };

  const syncInputsFromDOM = () => {
    container.querySelectorAll<HTMLInputElement>('.goal-name-input').forEach((el) => {
      el.addEventListener('input', () => {
        const goal = draftSettings.goals[Number(el.dataset.idx)];
        if (goal) goal.name = el.value;
      });
    });

    container.querySelectorAll<HTMLTextAreaElement>('.goal-desc-input').forEach((el) => {
      el.addEventListener('input', () => {
        const goal = draftSettings.goals[Number(el.dataset.idx)];
        if (goal) goal.description = el.value;
      });
    });

    container.querySelectorAll<HTMLInputElement>('.goal-weight-input').forEach((el) => {
      const apply = () => {
        const goal = draftSettings.goals[Number(el.dataset.idx)];
        const val = parseFloat(el.value);
        if (!goal || Number.isNaN(val) || val <= 0) return false;
        goal.weight = val;
        return true;
      };
      el.addEventListener('input', () => {
        if (apply()) syncLiveWeightShares();
      });
      el.addEventListener('change', () => {
        // Open suggestion cards show shares that depend on the weights.
        if (apply() && chatMessages.some((m) => m.suggestions)) render();
      });
    });

    const providerEl = container.querySelector<HTMLSelectElement>('#provider-select');
    providerEl?.addEventListener('change', () => {
      const provider = providerEl.value as ScoringProvider;
      if (provider === draftSettings.provider) return;
      collectModelValues();
      autoDetectedProviderNote = '';
      switchProvider(provider);
      render();
    });

    const apiKeyEl = container.querySelector<HTMLInputElement>('#api-key-input');
    apiKeyEl?.addEventListener('input', () => {
      draftApiKey = apiKeyEl.value;
      const trimmed = draftApiKey.trim();
      const detected: ScoringProvider | null = trimmed.startsWith('AIzaSy')
        ? 'gemini'
        : trimmed.startsWith('sk-or-')
          ? 'openrouter'
          : null;
      if (detected && detected !== draftSettings.provider) {
        collectModelValues();
        autoDetectedProviderNote = `Auto-switched to ${detected === 'gemini' ? 'Google Gemini' : 'OpenRouter'}`;
        switchProvider(detected);
        render();
      }
    });

    const copilotInputEl = container.querySelector<HTMLInputElement>('#copilot-user-input');
    copilotInputEl?.addEventListener('input', () => {
      copilotInputText = copilotInputEl.value;
    });
  };

  const collectModelValues = () => {
    const value = (id: string) =>
      container.querySelector<HTMLInputElement | HTMLTextAreaElement>(`#${id}`)?.value;

    const primary = value('primary-model-input');
    if (primary !== undefined) draftSettings.primaryModel = primary.trim();
    const embedding = value('embedding-model-input');
    if (embedding !== undefined) draftSettings.embeddingModel = embedding.trim();
    const fallbacks = value('fallback-models-input');
    if (fallbacks !== undefined) draftSettings.fallbackModels = lines(fallbacks);
    const embeddings = value('embedding-fallbacks-input');
    if (embeddings !== undefined) draftSettings.embeddingFallbackModels = lines(embeddings);
  };

  const collectFormValues = () => {
    const el = <T extends Element = HTMLInputElement>(selector: string) =>
      container.querySelector<T & Element>(selector);

    const providerEl = el<HTMLSelectElement>('#provider-select');
    if (providerEl) draftSettings.provider = providerEl.value as ScoringProvider;
    const apiKeyEl = el('#api-key-input');
    if (apiKeyEl) draftApiKey = apiKeyEl.value;
    const youtubeKeyEl = el('#youtube-key-input');
    if (youtubeKeyEl) draftYouTubeKey = youtubeKeyEl.value;
    collectModelValues();

    const batchSizeEl = el('#batch-size-input');
    const modeEl = el('input[name="mode"]:checked');
    const priorityEl = el<HTMLSelectElement>('#priority-select');
    const kEl = el('#k-input');
    const relEl = el('#rel-threshold-input');
    const inspiringEl = el('#inspiring-threshold-input');
    const funEl = el('#fun-threshold-input');
    const pacingEl = el('input[name="pacing"]:checked');
    const zdrEl = el('#zdr-toggle');

    if (batchSizeEl) draftSettings.batchSize = Math.max(1, parseInt(batchSizeEl.value, 10) || 20);
    if (modeEl) draftSettings.mode = modeEl.value as MoodMode;
    if (priorityEl) draftSettings.queuePriority = priorityEl.value as QueuePriority;
    if (kEl) draftSettings.k = Math.max(1, parseInt(kEl.value, 10) || 25);
    if (relEl) draftSettings.relevanceThreshold = Number(relEl.value);
    if (inspiringEl) draftSettings.inspiringThreshold = Number(inspiringEl.value);
    if (funEl) draftSettings.funThreshold = Number(funEl.value);
    if (pacingEl) draftSettings.pacing = pacingEl.value as ApplyPacing;
    // Gemini shows the switch off and locked, without forgetting the OpenRouter choice.
    if (zdrEl && !zdrEl.disabled) draftSettings.requireZdr = zdrEl.checked;
  };

  // ---------- copilot ----------

  const scrollChatToEnd = () => {
    const msgs = container.querySelector('#copilot-messages-container');
    if (msgs) msgs.scrollTop = msgs.scrollHeight;
  };

  const handleCopilotSubmit = async (promptText: string) => {
    const text = promptText.trim();
    if (!text || copilotLoading) return;
    collectFormValues();

    chatMessages.push({ id: nextId(), role: 'user', content: text });
    copilotLoading = true;
    copilotInputText = '';
    render();

    try {
      const history = chatMessages
        .filter((m) => m.id !== 'msg_init')
        .map((m) => ({ role: m.role, content: m.content }));

      const res = deps.sendCopilotMessage
        ? await deps.sendCopilotMessage({
            message: text,
            currentGoals: draftSettings.goals,
            history,
            requireZdr: draftSettings.requireZdr,
          })
        : { ok: false as const, data: undefined, error: 'Goal Copilot service is not connected.' };

      if (res.ok && res.data) {
        const { reply, proposedGoals } = res.data;
        const diff = proposedGoals?.length
          ? diffGoals(draftSettings.goals, proposedGoals)
          : undefined;
        chatMessages.push({
          id: nextId(),
          role: 'assistant',
          content: reply,
          diff,
          status: diff?.hasChanges ? 'pending' : undefined,
        });
      } else {
        chatMessages.push({
          id: nextId(),
          role: 'assistant',
          content: res.error || 'Failed to get a response from Goal Copilot.',
        });
      }
    } catch (err) {
      chatMessages.push({
        id: nextId(),
        role: 'assistant',
        content: err instanceof Error ? err.message : String(err),
      });
    } finally {
      copilotLoading = false;
      collectFormValues();
      render();
      scrollChatToEnd();
    }
  };

  /** First round when `msg` is missing; "Suggest more" adds to that card otherwise. */
  const requestSuggestions = async (msg?: ChatMessage) => {
    if (copilotLoading || !deps.suggestGoals) return;
    collectFormValues();
    const card = msg?.suggestions;
    copilotLoading = true;
    if (card) {
      card.loading = true;
      card.note = '';
    } else {
      for (const m of chatMessages) {
        if (m.suggestions && m.status === 'pending') m.status = 'discarded';
      }
      chatMessages.push({ id: nextId(), role: 'user', content: SUGGEST_LABEL });
    }
    render();

    const say = (content: string) =>
      chatMessages.push({ id: nextId(), role: 'assistant', content });
    try {
      const res = await deps.suggestGoals({
        currentGoals: draftSettings.goals,
        exclude: card?.items.map((i) => i.name) ?? [],
        requireZdr: draftSettings.requireZdr,
      });
      if (!res.ok || !res.data) {
        const error = res.error || 'Could not get suggestions.';
        if (card) card.note = error;
        else say(error);
      } else {
        const { suggestions, sent, total } = res.data;
        const items = suggestions.map((s) => ({ ...s, selected: false, isNew: Boolean(card) }));
        if (card) {
          card.items.forEach((i) => (i.isNew = false));
          card.items.push(...items);
          if (items.length === 0) {
            card.exhausted = true;
            card.note = 'No other themes stand out in your list.';
          }
        } else if (items.length === 0) {
          say('Your goals already cover the themes that stand out in your list.');
        } else {
          chatMessages.push({
            id: nextId(),
            role: 'assistant',
            content: 'Pick the ones you want. Nothing changes until you add them.',
            status: 'pending',
            suggestions: { items, sent, total, loading: false, note: '', exhausted: false },
          });
        }
      }
    } catch (err) {
      const error = err instanceof Error ? err.message : String(err);
      if (card) card.note = error;
      else say(error);
    } finally {
      copilotLoading = false;
      if (card) card.loading = false;
      collectFormValues();
      render();
      if (!card) scrollChatToEnd();
    }
  };

  const findMessage = (el: HTMLElement) => chatMessages.find((m) => m.id === el.dataset.msgId);

  const attachHandlers = () => {
    const onClick = (selector: string, handler: (el: HTMLButtonElement) => void) =>
      container
        .querySelectorAll<HTMLButtonElement>(selector)
        .forEach((el) => el.addEventListener('click', () => handler(el)));

    onClick('[data-disclosure]', (el) => {
      const key = el.dataset.disclosure as keyof typeof open;
      open[key] = !open[key];
      el.setAttribute('aria-expanded', String(open[key]));
      const panel = container.querySelector<HTMLElement>(`#${key}-panel`);
      if (panel) panel.hidden = !open[key];
    });

    container.querySelector('#copilot-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const input = container.querySelector<HTMLInputElement>('#copilot-user-input');
      if (input) handleCopilotSubmit(input.value);
    });

    onClick('.copilot-chip[data-prompt]', (chip) => handleCopilotSubmit(chip.dataset.prompt!));
    onClick('#suggest-goals-btn', () => requestSuggestions());
    onClick('.suggest-more-btn', (el) => requestSuggestions(findMessage(el)));

    container.querySelectorAll<HTMLInputElement>('.suggest-check').forEach((box) => {
      box.addEventListener('change', () => {
        const item = findMessage(box)?.suggestions?.items[Number(box.dataset.idx)];
        if (!item) return;
        collectFormValues();
        item.selected = box.checked;
        render();
      });
    });

    onClick('.suggest-apply-btn', (el) => {
      const msg = findMessage(el);
      const picks = msg?.suggestions?.items.filter((i) => i.selected) ?? [];
      if (!msg?.suggestions || picks.length === 0) return;
      collectFormValues();
      draftSettings.goals = withSuggestions(draftSettings.goals, picks);
      msg.status = 'applied';
      msg.suggestions.added = picks.length;
      justAppliedFromCopilot = true;
      render();
    });

    onClick('.suggest-discard-btn, .discard-diff-btn', (el) => {
      const msg = findMessage(el);
      if (!msg) return;
      collectFormValues();
      msg.status = 'discarded';
      render();
    });

    onClick('.apply-diff-btn', (el) => {
      const msg = findMessage(el);
      if (!msg?.diff?.proposedGoals) return;
      collectFormValues();
      draftSettings.goals = msg.diff.proposedGoals.map((g) => ({ ...g }));
      msg.status = 'applied';
      justAppliedFromCopilot = true;
      render();
    });

    onClick('#add-goal-btn', () => {
      collectFormValues();
      draftSettings.goals.push(createDefaultGoal(draftSettings.goals));
      render();
    });

    onClick('.remove-goal-btn', (el) => {
      collectFormValues();
      draftSettings.goals.splice(Number(el.dataset.idx), 1);
      render();
    });

    const move = (el: HTMLButtonElement, step: number) => {
      collectFormValues();
      const idx = Number(el.dataset.idx);
      const goals = draftSettings.goals;
      if (!goals[idx + step]) return;
      [goals[idx], goals[idx + step]] = [goals[idx + step], goals[idx]];
      render();
    };
    onClick('.move-up-btn', (el) => move(el, -1));
    onClick('.move-down-btn', (el) => move(el, 1));

    onClick('#reset-models-btn', () => {
      collectFormValues();
      const defaults =
        draftSettings.provider === 'gemini' ? defaultGeminiSettings : defaultOpenRouterSettings;
      draftSettings.primaryModel = defaults.primaryModel;
      draftSettings.fallbackModels = [...defaults.fallbackModels];
      draftSettings.embeddingModel = defaults.embeddingModel;
      draftSettings.embeddingFallbackModels = [...defaults.embeddingFallbackModels];
      render();
    });

    onClick('#test-api-key-btn', async () => {
      if (!deps.testApiKey) return;
      collectFormValues();
      const typedKey = draftApiKey.trim() || undefined;
      if (typedKey) {
        state = await deps.saveState(draftSettings, typedKey);
        draftApiKey = '';
        savedSnapshot = JSON.stringify(draftSettings);
      }
      const label = providerName();
      keyTestMessage = `Testing connection to ${label}...`;
      keyTestError = false;
      render();
      const res = await deps.testApiKey(typedKey, draftSettings.provider);
      collectFormValues();
      if (res.ok) {
        keyTestError = false;
        keyTestMessage = `Key verified with ${label}! ${res.info ?? ''}`;
        const available = res.availableModels ?? [];
        if (draftSettings.provider === 'gemini' && available.length > 0) {
          if (!available.includes(draftSettings.primaryModel)) {
            draftSettings.primaryModel = available[0];
          }
          const fallbacks = draftSettings.fallbackModels.filter((m) => available.includes(m));
          draftSettings.fallbackModels =
            fallbacks.length > 0 ? fallbacks : available.slice(1, 4);
        }
      } else {
        keyTestError = true;
        keyTestMessage = res.error ?? 'Key verification failed.';
      }
      render();
    });

    const saveYouTubeKey = async (apiKey: string) => {
      if (!deps.saveYouTubeKey) return;
      const { hasYouTubeKey, maskedYouTubeKey } = await deps.saveYouTubeKey(apiKey);
      state = { ...state, hasYouTubeKey, maskedYouTubeKey };
      draftYouTubeKey = '';
    };
    const testYouTubeKey = async () => {
      if (!deps.testYouTubeKey) return;
      const res = await deps.testYouTubeKey();
      youtubeError = !res.ok;
      youtubeMessage = res.ok
        ? 'Key accepted by YouTube. Read your Watch Later list again to get descriptions.'
        : (res.error ?? 'The key could not be tested.');
    };

    onClick('#test-youtube-key-btn', async () => {
      collectFormValues();
      const typedKey = draftYouTubeKey.trim();
      if (typedKey) await saveYouTubeKey(typedKey);
      youtubeError = false;
      youtubeMessage = 'Asking YouTube...';
      render();
      await testYouTubeKey();
      collectFormValues();
      render();
    });

    onClick('#remove-youtube-key-btn', async () => {
      collectFormValues();
      await saveYouTubeKey('');
      youtubeError = false;
      youtubeMessage = 'Key removed. Descriptions you already have are kept.';
      render();
    });

    onClick('#save-options-btn', async () => {
      collectFormValues();
      const newKey = draftApiKey.trim() || undefined;
      const newYouTubeKey = draftYouTubeKey.trim();
      state = await deps.saveState(draftSettings, newKey);
      if (newYouTubeKey) {
        await saveYouTubeKey(newYouTubeKey);
        await testYouTubeKey();
      }
      draftApiKey = '';
      savedSnapshot = JSON.stringify(draftSettings);
      savedNotice = 'Settings saved!';
      if (newKey && deps.testApiKey) {
        const label = providerName();
        const res = await deps.testApiKey(newKey, draftSettings.provider);
        keyTestError = !res.ok;
        keyTestMessage = res.ok
          ? `Key verified with ${label}! ${res.info ?? ''}`
          : (res.error ?? 'Key verification failed.');
      }
      render();
    });
  };

  // Fields report changes here, after their own listeners have run.
  const onEdit = () => {
    collectFormValues();
    syncHints();
    syncStatus();
  };
  container.addEventListener('input', onEdit);
  container.addEventListener('change', onEdit);

  // The list is read in the side panel while this tab stays open.
  const view = container.ownerDocument.defaultView;
  view?.addEventListener('focus', async () => {
    try {
      state.videoCount = (await deps.loadState()).videoCount;
      syncSuggestChip();
    } catch {
      // The background is restarting; the next focus tries again.
    }
  });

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
    const toState = (res?: { state?: PrioritizerStatus }): OptionsState => {
      const st = res?.state;
      return {
        settings: st?.settings ?? defaultSettings,
        hasApiKey: Boolean(st?.hasApiKey),
        maskedApiKey: st?.maskedApiKey ?? '',
        videoCount: st?.videos?.length ?? 0,
        hasYouTubeKey: Boolean(st?.hasYouTubeKey),
        maskedYouTubeKey: st?.maskedYouTubeKey ?? '',
      };
    };
    mountOptionsPage(appEl, {
      async loadState() {
        return toState(await chrome.runtime.sendMessage({ type: 'GET_STATE' }));
      },
      async saveState(settings, newApiKey) {
        const res = await chrome.runtime.sendMessage({
          type: 'SAVE_SETTINGS',
          settings,
          newApiKey,
        });
        const st = res?.state;
        return {
          ...toState(res),
          settings: st?.settings ?? settings,
          maskedApiKey: st?.maskedApiKey ?? (newApiKey ? maskApiKey(newApiKey) : ''),
        };
      },
      async saveYouTubeKey(apiKey) {
        return toState(await chrome.runtime.sendMessage({ type: 'SAVE_YOUTUBE_KEY', apiKey }));
      },
      async testYouTubeKey() {
        return chrome.runtime.sendMessage({ type: 'TEST_YOUTUBE_KEY' });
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
          requireZdr: params.requireZdr,
        });
      },
      async suggestGoals(params) {
        return chrome.runtime.sendMessage({ type: 'GOAL_SUGGEST_MESSAGE', ...params });
      },
    });
  }
}
