import {
  buildScoringPrompt,
  defaultGeminiSettings,
  defaultOpenRouterSettings,
  Goal,
  ScoreRecord,
  ScoringProvider,
  validateScoringResponse,
  Video,
} from '../core';
import { ScoreStore } from './storage';

export class MissingApiKeyError extends Error {
  constructor(provider: ScoringProvider = 'openrouter') {
    const providerName = provider === 'gemini' ? 'Google Gemini' : 'OpenRouter';
    super(`${providerName} API key is not configured. Please add your key in Options.`);
    this.name = 'MissingApiKeyError';
  }
}

export class RateLimitError extends Error {
  constructor(
    message = 'API rate limit reached (HTTP 429).',
    public isUpstreamModelLimit = false
  ) {
    super(message);
    this.name = 'RateLimitError';
  }
}

export class ModelUnavailableError extends Error {
  constructor(public model: string, public status: number, message?: string) {
    super(message ?? `Model ${model} unavailable (status ${status})`);
    this.name = 'ModelUnavailableError';
  }
}

export type FetchLike = typeof fetch;

export const ZDR_HINT =
  'No model answered with zero data retention required. Turn it off in Options (Privacy) or pick a model that has a zero-retention provider.';

export interface OpenRouterClientOptions {
  fetchFn?: FetchLike;
  /** Minimum delay in ms between consecutive requests (default: 3100ms for OpenRouter, 4100ms for Gemini) */
  minIntervalMs?: number;
  sleepFn?: (ms: number) => Promise<void>;
}

export const OPENROUTER_URL = 'https://openrouter.ai/api/v1/chat/completions';
export const GEMINI_OPENAI_URL = 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions';

export function sanitizeApiKey(rawKey: string): string {
  let k = rawKey.trim();
  // Strip surrounding quotes if pasted with quotes
  if (
    (k.startsWith('"') && k.endsWith('"')) ||
    (k.startsWith("'") && k.endsWith("'"))
  ) {
    k = k.slice(1, -1).trim();
  }
  // Strip accidental "Bearer " prefix if user pasted "Bearer sk-or-v1-..."
  if (/^bearer\s+/i.test(k)) {
    k = k.replace(/^bearer\s+/i, '').trim();
  }
  // Remove any internal whitespace or zero-width characters
  k = k.replace(/[\s\u200B-\u200D\uFEFF]/g, '');
  return k;
}

export function isModelCompatibleWithProvider(
  model: string,
  provider: ScoringProvider
): boolean {
  const m = model.trim();
  if (!m) return false;
  if (provider === 'gemini') {
    // Discard OpenRouter free models, vendor-prefixed third-party models, etc.
    if (m.endsWith(':free') || m === 'openrouter/free') return false;
    if (
      /^(liquid|nvidia|openrouter|google\/|meta-llama\/|anthropic\/|mistralai\/|qwen\/)/i.test(
        m
      )
    ) {
      return false;
    }
    return true;
  }
  if (provider === 'openrouter') {
    // OpenRouter models should not be bare gemini- without vendor prefix
    if (/^gemini-/i.test(m)) {
      return false;
    }
    return true;
  }
  return true;
}

export async function fetchGeminiAvailableModels(
  apiKey: string,
  fetchFn: FetchLike = fetch
): Promise<string[]> {
  const trimmed = sanitizeApiKey(apiKey);
  if (!trimmed) return [];
  try {
    const url = `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(trimmed)}`;
    const res = await fetchFn(url, { method: 'GET', credentials: 'omit' });
    if (!res.ok) return [];
    const data = (await res.json()) as {
      models?: Array<{
        name?: string;
        supportedGenerationMethods?: string[];
      }>;
    };
    if (!Array.isArray(data.models)) return [];
    return data.models
      .filter((m) => m.supportedGenerationMethods?.includes('generateContent'))
      .map((m) => (m.name || '').replace(/^models\//, ''))
      .filter(Boolean);
  } catch {
    return [];
  }
}

export class OpenRouterClient {
  private fetchFn: FetchLike;
  private customMinIntervalMs?: number;
  private sleepFn: (ms: number) => Promise<void>;
  private lastRequestTime = 0;

  constructor(options: OpenRouterClientOptions = {}) {
    this.fetchFn = options.fetchFn ?? ((...args) => fetch(...args));
    this.customMinIntervalMs = options.minIntervalMs;
    this.sleepFn =
      options.sleepFn ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  }

  public getFetchFn(): FetchLike {
    return this.fetchFn;
  }

  /**
   * Sends a single chat completion request to OpenRouter or Google Gemini.
   * Refuses to send if apiKey is empty.
   */
  async chatCompletion(params: {
    apiKey: string;
    model: string;
    system: string;
    user: string;
    useJsonMode?: boolean;
    signal?: AbortSignal;
    timeoutMs?: number;
    provider?: ScoringProvider;
    endpointUrl?: string;
    minIntervalMs?: number;
    /** Route only to providers with zero data retention. Ignored for Gemini. */
    zdr?: boolean;
  }): Promise<string> {
    const trimmedKey = sanitizeApiKey(params.apiKey);
    const provider: ScoringProvider =
      params.provider ?? (trimmedKey.startsWith('AIzaSy') ? 'gemini' : 'openrouter');

    if (!trimmedKey) {
      throw new MissingApiKeyError(provider);
    }

    const defaultInterval = provider === 'gemini' ? 4100 : 3100;
    const interval =
      params.minIntervalMs ?? this.customMinIntervalMs ?? defaultInterval;

    const now = Date.now();
    const elapsed = now - this.lastRequestTime;
    if (this.lastRequestTime > 0 && elapsed < interval) {
      if (params.signal?.aborted) {
        throw new Error('Scoring cancelled');
      }
      await this.sleepFn(interval - elapsed);
      if (params.signal?.aborted) {
        throw new Error('Scoring cancelled');
      }
    }
    this.lastRequestTime = Date.now();

    const body: Record<string, unknown> = {
      model: params.model,
      messages: [
        { role: 'system', content: params.system },
        { role: 'user', content: params.user },
      ],
      temperature: 0.1,
    };

    if (params.useJsonMode !== false) {
      body.response_format = { type: 'json_object' };
    }

    if (params.zdr && provider === 'openrouter') {
      body.provider = { zdr: true };
    }

    const timeoutMs = params.timeoutMs ?? 60000;
    const controller = new AbortController();
    const timeoutId = setTimeout(() => {
      controller.abort(
        new Error(`Request to ${params.model} timed out after ${timeoutMs / 1000}s`)
      );
    }, timeoutMs);

    const onUserAbort = () => {
      controller.abort(params.signal?.reason ?? new Error('Scoring cancelled'));
    };
    if (params.signal) {
      if (params.signal.aborted) {
        clearTimeout(timeoutId);
        throw new Error('Scoring cancelled');
      }
      params.signal.addEventListener('abort', onUserAbort, { once: true });
    }

    const endpointUrl =
      params.endpointUrl ??
      (provider === 'gemini' ? GEMINI_OPENAI_URL : OPENROUTER_URL);
    const providerLabel = provider === 'gemini' ? 'Google Gemini' : 'OpenRouter';

    let response: Response;
    try {
      response = await this.fetchFn(endpointUrl, {
        method: 'POST',
        credentials: 'omit',
        headers: {
          Authorization: `Bearer ${trimmedKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
    } catch (fetchErr) {
      if (params.signal?.aborted) {
        throw new Error('Scoring cancelled');
      }
      throw fetchErr;
    } finally {
      clearTimeout(timeoutId);
      if (params.signal) {
        params.signal.removeEventListener('abort', onUserAbort);
      }
    }

    if (response.status === 429) {
      const errText = await response.text().catch(() => '');
      let detail = errText.trim();
      let isJson429 = false;
      try {
        const parsed = JSON.parse(detail);
        if (parsed && typeof parsed === 'object') {
          isJson429 = true;
          const errObj = (parsed as Record<string, unknown>).error as
            | Record<string, unknown>
            | undefined;
          const msg = typeof errObj?.message === 'string' ? errObj.message : '';
          const metaRaw =
            errObj?.metadata &&
              typeof (errObj.metadata as Record<string, unknown>).raw === 'string'
              ? ((errObj.metadata as Record<string, unknown>).raw as string)
              : '';
          detail = [msg, metaRaw].filter(Boolean).join(' — ') || detail;
        }
      } catch {
        // Plain text 429 body
      }
      throw new RateLimitError(
        detail
          ? `HTTP 429 (${params.model}): ${detail}`
          : `${providerLabel} rate limit reached (HTTP 429 on ${params.model}).`,
        isJson429
      );
    }

    // If a model rejects `response_format: { type: 'json_object' }` with 400 or 404 regarding parameters/response_format,
    // retry once without response_format before treating it as model unavailable
    if (
      (response.status === 400 || response.status === 404) &&
      params.useJsonMode !== false
    ) {
      const errText = await response.text().catch(() => '');
      const lower = errText.toLowerCase();
      if (
        lower.includes('response_format') ||
        lower.includes('json_object') ||
        lower.includes('requested parameters') ||
        lower.includes('structured')
      ) {
        return this.chatCompletion({
          ...params,
          useJsonMode: false,
        });
      }
      throw new ModelUnavailableError(params.model, response.status, errText);
    }

    if (!response.ok) {
      const errText = await response.text().catch(() => '');
      if (response.status === 401) {
        const masked =
          trimmedKey.length <= 8
            ? '••••••••'
            : `${trimmedKey.slice(0, 6)}••••••••${trimmedKey.slice(-4)}`;
        throw new ModelUnavailableError(
          params.model,
          401,
          `${providerLabel} rejected API key (${masked}, length ${trimmedKey.length}) with HTTP 401: ${errText || 'User not found'}`
        );
      }
      throw new ModelUnavailableError(params.model, response.status, errText);
    }

    const data = (await response.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
      error?: { code?: number; message?: string };
    };

    if (data?.error) {
      if (data.error.code === 429) {
        throw new RateLimitError(
          `HTTP 429 (${params.model}): ${data.error.message ?? 'Rate limit reached'}`,
          true
        );
      }
      throw new ModelUnavailableError(
        params.model,
        data.error.code ?? 500,
        data.error.message
      );
    }

    const content = data?.choices?.[0]?.message?.content;
    if (typeof content !== 'string') {
      throw new ModelUnavailableError(
        params.model,
        502,
        'Empty or malformed response from model'
      );
    }

    return content;
  }
}

export interface ScoringRunProgress {
  scoredCount: number;
  unscoredCount: number;
  pendingCount: number;
  rateLimited: boolean;
  error?: string;
}

export interface ScoringRunResult {
  newlyScored: ScoreRecord[];
  markedUnscored: string[];
  remainingPendingCount: number;
  rateLimited: boolean;
  cancelled?: boolean;
  error?: string;
}

/**
 * Runs a batched scoring job for all pending videos:
 * - Chunks pending videos by `batchSize` (default 20)
 * - Calls OpenRouter with primary model, falling back across `fallbackModels` on model-unavailable errors
 * - Validates response; stores valid records immediately
 * - Retries invalid/missing items by halving batch down to single items
 * - Marks single items that still fail as unscored
 * - Stops immediately on HTTP 429 rate limit or user cancellation, preserving all records already obtained
 */
export async function runScoringJob(params: {
  videos: Video[];
  goals: Goal[];
  store: ScoreStore;
  client: OpenRouterClient;
  batchSize?: number;
  primaryModel?: string;
  fallbackModels?: string[];
  provider?: ScoringProvider;
  signal?: AbortSignal;
  onProgress?: (progress: ScoringRunProgress) => void;
}): Promise<ScoringRunResult> {
  const { videos, goals, store, client, signal, onProgress } = params;

  const settings = await store.getSettings();
  const provider = params.provider ?? settings.provider ?? 'openrouter';
  const apiKey = (await store.getActiveApiKey()) || (await store.getApiKey(provider));
  if (!apiKey) {
    throw new MissingApiKeyError(provider);
  }

  const batchSize = params.batchSize ?? settings.batchSize ?? 20;
  const rawModels = [
    params.primaryModel ?? settings.primaryModel,
    ...(params.fallbackModels ?? settings.fallbackModels),
  ].filter((m, idx, arr) => Boolean(m) && arr.indexOf(m) === idx);

  let models = rawModels.filter((m) => isModelCompatibleWithProvider(m, provider));
  if (models.length === 0) {
    const fallbackList =
      provider === 'gemini'
        ? [defaultGeminiSettings.primaryModel, ...defaultGeminiSettings.fallbackModels]
        : [
            defaultOpenRouterSettings.primaryModel,
            ...defaultOpenRouterSettings.fallbackModels,
          ];
    models = Array.from(new Set(fallbackList));
  }

  // When provider is Gemini, dynamically cross-reference live available models supporting generateContent
  if (provider === 'gemini') {
    const liveAvailable = await fetchGeminiAvailableModels(
      apiKey,
      client.getFetchFn()
    );
    if (liveAvailable.length > 0) {
      const liveSet = new Set(liveAvailable);
      const liveFiltered = models.filter((m) => liveSet.has(m));
      if (liveFiltered.length > 0) {
        models = liveFiltered;
      } else {
        const preferredOrder = [
          'gemini-3.8-flash',
          'gemini-3.5-flash-lite',
          'gemini-3.6-flash',
          'gemini-3.1-pro-preview',
          'gemini-2.5-flash-lite',
        ];
        const selected: string[] = [];
        for (const pref of preferredOrder) {
          if (liveSet.has(pref)) selected.push(pref);
        }
        for (const live of liveAvailable) {
          if (!selected.includes(live) && /flash|lite/i.test(live)) {
            selected.push(live);
          }
        }
        models = selected.length > 0 ? selected : liveAvailable.slice(0, 4);
      }
    }
  }

  const zdr = settings.requireZdr && provider === 'openrouter';
  const pending = await store.getPendingVideos(videos, goals);
  const newlyScored: ScoreRecord[] = [];
  const markedUnscored: string[] = [];

  let activeModelIndex = 0;

  const callWithModelFallback = async (
    system: string,
    user: string
  ): Promise<string> => {
    let lastError: unknown;
    for (let i = activeModelIndex; i < models.length; i++) {
      if (signal?.aborted) {
        throw new Error('Scoring cancelled');
      }
      const model = models[i];
      try {
        const res = await client.chatCompletion({
          apiKey,
          model,
          system,
          user,
          provider,
          signal,
          zdr,
        });
        activeModelIndex = i;
        return res;
      } catch (err) {
        if (signal?.aborted) {
          throw err;
        }
        if (
          err instanceof MissingApiKeyError ||
          (err instanceof ModelUnavailableError && err.status === 401)
        ) {
          throw err;
        }
        if (err instanceof RateLimitError) {
          // If it's a non-JSON plain-text 429 or the last fallback model, throw RateLimitError immediately;
          // if it's an OpenRouter JSON 429 on an earlier model, try the next fallback model first!
          if (!err.isUpstreamModelLimit || i === models.length - 1) {
            throw err;
          }
          lastError = err;
          continue;
        }
        lastError = err;
        // Continue to next fallback model
      }
    }
    if (zdr && lastError instanceof ModelUnavailableError && lastError.status === 404) {
      throw new ModelUnavailableError(
        lastError.model,
        404,
        `${ZDR_HINT} ${lastError.message}`
      );
    }
    throw (
      lastError ??
      new ModelUnavailableError(models[0] ?? 'unknown', 503, 'All models failed')
    );
  };

  const scoreSubBatch = async (subBatch: Video[]): Promise<void> => {
    if (subBatch.length === 0 || signal?.aborted) return;

    const existingThemes = await store.getExistingThemes(goals);
    const { system, user } = buildScoringPrompt(
      subBatch,
      goals,
      existingThemes
    );

    let rawResponse: string;
    try {
      rawResponse = await callWithModelFallback(system, user);
    } catch (err) {
      if (signal?.aborted) {
        return;
      }
      if (
        err instanceof RateLimitError ||
        err instanceof MissingApiKeyError ||
        err instanceof ModelUnavailableError
      ) {
        throw err;
      }
      rawResponse = '';
    }

    if (signal?.aborted) return;

    const { valid, missingIds } = validateScoringResponse(
      rawResponse,
      subBatch.map((v) => v.id),
      goals
    );

    if (valid.length > 0) {
      await store.saveScores(valid, goals);
      newlyScored.push(...valid);
    }

    if (missingIds.length === 0 || signal?.aborted) {
      return;
    }

    const missingSet = new Set(missingIds);
    const missingVideos = subBatch.filter((v) => missingSet.has(v.id));

    if (missingVideos.length === 1) {
      // Single video failed validation -> retry once if it was originally part of a larger sub-batch,
      // or if subBatch was already size 1, mark it as persistently unscorable
      if (subBatch.length === 1) {
        await store.markUnscored([missingVideos[0].id], goals);
        markedUnscored.push(missingVideos[0].id);
        return;
      }
      // It was the only missing item in a multi-item batch; try it once on its own
      if (!signal?.aborted) {
        await scoreSubBatch(missingVideos);
      }
      return;
    }

    // Halve the remaining missing videos and retry each half
    const mid = Math.ceil(missingVideos.length / 2);
    const firstHalf = missingVideos.slice(0, mid);
    const secondHalf = missingVideos.slice(mid);

    await scoreSubBatch(firstHalf);
    if (!signal?.aborted) {
      await scoreSubBatch(secondHalf);
    }
  };

  const emitProgress = async (rateLimited: boolean, error?: string) => {
    if (!onProgress) return;
    const validScores = await store.getValidScores(goals);
    const unscoredMap = await store.getUnscoredMap();
    const stillPending = await store.getPendingVideos(videos, goals);
    const videoIdSet = new Set(videos.map((v) => v.id));

    const scoredCount = Object.keys(validScores).filter((id) =>
      videoIdSet.has(id)
    ).length;
    const unscoredCount = Object.keys(unscoredMap).filter((id) =>
      videoIdSet.has(id)
    ).length;

    onProgress({
      scoredCount,
      unscoredCount,
      pendingCount: stillPending.length,
      rateLimited,
      error,
    });
  };

  for (let i = 0; i < pending.length; i += batchSize) {
    if (signal?.aborted) {
      break;
    }
    const batch = pending.slice(i, i + batchSize);
    try {
      await scoreSubBatch(batch);
      await emitProgress(false);
    } catch (err) {
      if (signal?.aborted) {
        break;
      }
      if (err instanceof RateLimitError) {
        const remaining = await store.getPendingVideos(videos, goals);
        await emitProgress(true, err.message);
        return {
          newlyScored,
          markedUnscored,
          remainingPendingCount: remaining.length,
          rateLimited: true,
          error: err.message,
        };
      }
      throw err;
    }
  }

  const finalRemaining = await store.getPendingVideos(videos, goals);
  return {
    newlyScored,
    markedUnscored,
    remainingPendingCount: finalRemaining.length,
    rateLimited: false,
    cancelled: Boolean(signal?.aborted),
  };
}

export interface GoalCopilotMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface GoalCopilotResult {
  reply: string;
  proposedGoals?: Goal[];
}

export async function generateGoalCopilotReply(params: {
  client: OpenRouterClient;
  apiKey: string;
  model: string;
  currentGoals: Goal[];
  userMessage: string;
  history?: GoalCopilotMessage[];
  provider?: ScoringProvider;
  zdr?: boolean;
}): Promise<GoalCopilotResult> {
  const currentGoalsJson = JSON.stringify(params.currentGoals, null, 2);

  const systemPrompt = `You are DeltaTube Goal Copilot, an expert AI advisor helping YouTube users configure and tune their Watch Later priorities.
Users organize what they watch through learning and interest "Goals". Each goal has:
- id: a string unique identifier (e.g. "goal_123"). CRITICAL: Keep original IDs for existing goals so system score caches are preserved. For newly added goals, generate a new ID like "goal_<timestamp>_<random>".
- name: concise, friendly title (e.g. "Rust Systems Programming").
- description: clear, actionable criteria describing what videos qualify (used to score relevance 0–10).
- weight: positive number indicating the relative weight/share of time (e.g. 1.0, 1.5, 2.0).

Active goals currently configured:
${currentGoalsJson}

Instructions:
1. Help the user clarify, add, modify, rebalance, or remove goals based on their requests.
2. If the user asks for advice or wants changes, provide an updated array of goals in 'proposedGoals'.
   - Retain existing goal IDs when preserving or modifying goals.
   - Set weights so they reflect the user's desired focus.
   - If the user's message is purely conversational or doesn't change goals, 'proposedGoals' can match current goals or be omitted.
3. Respond STRICTLY with a valid JSON object matching this schema:
{
  "reply": "Conversational message explaining your recommendation and proposed changes.",
  "proposedGoals": [
    { "id": "string", "name": "string", "description": "string", "weight": 1.0 }
  ]
}`;

  let userPrompt = '';
  if (params.history && params.history.length > 0) {
    const historyText = params.history
      .map((m) => `${m.role === 'user' ? 'User' : 'Assistant'}: ${m.content}`)
      .join('\n');
    userPrompt = `Prior conversation:\n${historyText}\n\nUser request: ${params.userMessage}`;
  } else {
    userPrompt = params.userMessage;
  }

  const raw = await params.client.chatCompletion({
    apiKey: params.apiKey,
    model: params.model,
    system: systemPrompt,
    user: userPrompt,
    useJsonMode: true,
    provider: params.provider,
    zdr: params.zdr,
  });

  let clean = raw.trim();
  if (clean.startsWith('```json')) {
    clean = clean.replace(/^```json\s*/, '').replace(/\s*```$/, '');
  } else if (clean.startsWith('```')) {
    clean = clean.replace(/^```\s*/, '').replace(/\s*```$/, '');
  }

  try {
    const parsed = JSON.parse(clean) as {
      reply?: unknown;
      proposedGoals?: unknown[];
    };
    const reply =
      typeof parsed?.reply === 'string' && parsed.reply.trim().length > 0
        ? parsed.reply
        : clean;

    let proposedGoals: Goal[] | undefined = undefined;
    if (Array.isArray(parsed?.proposedGoals)) {
      proposedGoals = parsed.proposedGoals
        .filter((g) => g && typeof g === 'object')
        .map((g: any, idx: number) => {
          const rawWeight = Number(g.weight);
          const weight =
            Number.isFinite(rawWeight) && rawWeight > 0
              ? Math.round(rawWeight * 100) / 100
              : 1;
          const id =
            typeof g.id === 'string' && g.id.trim()
              ? g.id.trim()
              : `goal_${Date.now()}_${idx}`;
          const name =
            typeof g.name === 'string' && g.name.trim()
              ? g.name.trim()
              : `Goal ${idx + 1}`;
          const description =
            typeof g.description === 'string' ? g.description.trim() : '';
          return { id, name, description, weight };
        });
    }

    return { reply, proposedGoals };
  } catch {
    return {
      reply: clean,
    };
  }
}


