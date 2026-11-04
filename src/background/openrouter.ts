import {
  buildScoringPrompt,
  Goal,
  ScoreRecord,
  validateScoringResponse,
  Video,
} from '../core';
import { ScoreStore } from './storage';

export class MissingApiKeyError extends Error {
  constructor() {
    super('OpenRouter API key is not configured. Please add your key in Options.');
    this.name = 'MissingApiKeyError';
  }
}

export class RateLimitError extends Error {
  constructor(
    message = 'OpenRouter rate limit reached (HTTP 429).',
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

export interface OpenRouterClientOptions {
  fetchFn?: FetchLike;
  /** Minimum delay in ms between consecutive requests to stay under ~20 req/min (default 3100ms) */
  minIntervalMs?: number;
  sleepFn?: (ms: number) => Promise<void>;
}

const OPENROUTER_URL = 'https://openrouter.ai/api/v1/chat/completions';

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

export class OpenRouterClient {
  private fetchFn: FetchLike;
  private minIntervalMs: number;
  private sleepFn: (ms: number) => Promise<void>;
  private lastRequestTime = 0;

  constructor(options: OpenRouterClientOptions = {}) {
    this.fetchFn = options.fetchFn ?? ((...args) => fetch(...args));
    this.minIntervalMs = options.minIntervalMs ?? 3100;
    this.sleepFn =
      options.sleepFn ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  }

  /**
   * Sends a single chat completion request to OpenRouter.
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
  }): Promise<string> {
    const trimmedKey = sanitizeApiKey(params.apiKey);
    if (!trimmedKey) {
      throw new MissingApiKeyError();
    }

    const now = Date.now();
    const elapsed = now - this.lastRequestTime;
    if (this.lastRequestTime > 0 && elapsed < this.minIntervalMs) {
      if (params.signal?.aborted) {
        throw new Error('Scoring cancelled');
      }
      await this.sleepFn(this.minIntervalMs - elapsed);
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

    let response: Response;
    try {
      response = await this.fetchFn(OPENROUTER_URL, {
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
          : `OpenRouter rate limit reached (HTTP 429 on ${params.model}).`,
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
          `OpenRouter rejected API key (${masked}, length ${trimmedKey.length}) with HTTP 401: ${errText || 'User not found'}`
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
  signal?: AbortSignal;
  onProgress?: (progress: ScoringRunProgress) => void;
}): Promise<ScoringRunResult> {
  const { videos, goals, store, client, signal, onProgress } = params;

  const apiKey = await store.getApiKey();
  if (!apiKey) {
    throw new MissingApiKeyError();
  }

  const settings = await store.getSettings();
  const batchSize = params.batchSize ?? settings.batchSize ?? 20;
  const models = [
    params.primaryModel ?? settings.primaryModel,
    ...(params.fallbackModels ?? settings.fallbackModels),
  ].filter((m, idx, arr) => Boolean(m) && arr.indexOf(m) === idx);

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
          signal,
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

