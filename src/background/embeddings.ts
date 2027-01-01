import { embeddingText, packVector, ScoringProvider, textHash, Video } from '../core';
import { FetchLike, MissingApiKeyError, sanitizeApiKey } from './openrouter';
import { ScoreStore } from './storage';

export const EMBEDDING_BATCH_SIZE: Record<ScoringProvider, number> = {
  gemini: 50,
  openrouter: 64,
};

export interface EmbeddingCache {
  /** Vectors from different models cannot be compared, so the cache holds one model. */
  model: string;
  /** The chosen model when these were built; differs from `model` after a fallback. */
  primary?: string;
  vectors: Record<string, { h: string; v: string }>;
}

export interface EmbedBatchResult {
  done: number;
  total: number;
  model: string;
}

export class EmbeddingError extends Error {
  constructor(message: string, public status: number) {
    super(message);
    this.name = 'EmbeddingError';
  }
}

export interface EmbeddingSource {
  provider: ScoringProvider;
  apiKey: string;
  /** The chosen model first, then its fallbacks. */
  models: string[];
  zdr: boolean;
}

/** The map uses the same provider and key as scoring, with its own models. */
export async function embeddingSource(store: ScoreStore): Promise<EmbeddingSource> {
  const settings = await store.getSettings();
  const provider = settings.provider;
  return {
    provider,
    apiKey: await store.getApiKey(provider),
    models: [...new Set([settings.embeddingModel, ...settings.embeddingFallbackModels])],
    zdr: settings.requireZdr && provider === 'openrouter',
  };
}

/**
 * Whether stored vectors belong to the current choice: built by the chosen model,
 * or by a fallback that took over from that same choice.
 */
function cacheFits(cache: EmbeddingCache, models: string[]): boolean {
  return (
    cache.model === models[0] || (cache.primary === models[0] && models.includes(cache.model))
  );
}

/** The text that is embedded decides whether a stored vector is still current. */
function videoHash(video: Video): string {
  return textHash(embeddingText(video));
}

/**
 * The packed vectors for these videos, and which of them were made from a text that has
 * changed since. Outdated ones still place the video until the person updates the map.
 */
export function storedVectors(
  videos: Video[],
  cache: EmbeddingCache | null,
  models: string[]
): { vectors: Record<string, string>; outdated: string[] } {
  const vectors: Record<string, string> = {};
  const outdated: string[] = [];
  if (!cache || !cacheFits(cache, models)) return { vectors, outdated };
  for (const video of videos) {
    const entry = cache.vectors[video.id];
    if (!entry) continue;
    vectors[video.id] = entry.v;
    if (entry.h !== videoHash(video)) outdated.push(video.id);
  }
  return { vectors, outdated };
}

export async function requestEmbeddings(params: {
  fetchFn: FetchLike;
  provider: ScoringProvider;
  apiKey: string;
  model: string;
  texts: string[];
  timeoutMs?: number;
  zdr?: boolean;
}): Promise<number[][]> {
  const { fetchFn, provider, model, texts } = params;
  const apiKey = sanitizeApiKey(params.apiKey);
  if (!apiKey) throw new MissingApiKeyError(provider);

  const gemini = provider === 'gemini';
  const url = gemini
    ? `https://generativelanguage.googleapis.com/v1beta/models/${model}:batchEmbedContents`
    : 'https://openrouter.ai/api/v1/embeddings';
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (gemini) headers['x-goog-api-key'] = apiKey;
  else headers.Authorization = `Bearer ${apiKey}`;
  const body = gemini
    ? {
        requests: texts.map((text) => ({
          model: `models/${model}`,
          content: { parts: [{ text }] },
          taskType: 'CLUSTERING',
          outputDimensionality: 512,
        })),
      }
    : {
        model,
        input: texts,
        encoding_format: 'float',
        ...(params.zdr ? { provider: { zdr: true } } : {}),
      };

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), params.timeoutMs ?? 60000);
  let status: number;
  let raw: string;
  try {
    const response = await fetchFn(url, {
      method: 'POST',
      credentials: 'omit',
      headers,
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    status = response.status;
    raw = await response.text();
  } finally {
    clearTimeout(timeout);
  }

  let data: {
    embeddings?: Array<{ values?: number[] }>;
    data?: Array<{ index?: number; embedding?: number[] }>;
    error?: { code?: number; message?: string };
  } = {};
  try {
    data = JSON.parse(raw);
  } catch {
    // Plain text error body
  }

  if (status < 200 || status >= 300 || data.error) {
    const code = status >= 200 && status < 300 ? data.error?.code ?? 500 : status;
    const detail = data.error?.message ?? raw.slice(0, 300);
    const label = gemini ? 'Google Gemini' : 'OpenRouter';
    throw new EmbeddingError(`${label} (${model}) answered HTTP ${code}: ${detail}`, code);
  }

  const vectors = gemini
    ? (data.embeddings ?? []).map((e) => e.values ?? [])
    : [...(data.data ?? [])]
        .sort((a, b) => (a.index ?? 0) - (b.index ?? 0))
        .map((e) => e.embedding ?? []);
  if (vectors.length !== texts.length || vectors.some((v) => v.length === 0)) {
    throw new EmbeddingError(`${model} returned an incomplete list of embeddings.`, 502);
  }
  return vectors;
}

/** Failures that another model would hit too, so the fallbacks are not tried. */
const ACCOUNT_ERRORS = new Set([401, 402, 403, 429]);

/**
 * Embeds the next batch of videos that have no current vector and saves it.
 * One batch per call keeps the service worker's work short and lets the map page
 * show progress, stop, or resume after a rate limit without losing anything.
 * When a model fails, the next one redoes the whole list: vectors are never mixed.
 */
export async function embedNextBatch(
  store: ScoreStore,
  fetchFn: FetchLike
): Promise<EmbedBatchResult> {
  const { provider, apiKey, models: chosen, zdr } = await embeddingSource(store);
  if (!apiKey) throw new MissingApiKeyError(provider);

  const videos = await store.getVideos();
  const stored = await store.getEmbeddingCache();
  const cache = stored && cacheFits(stored, chosen) ? stored : null;
  // Carry on with the model that built the cache, so a fallback does not start over.
  const models = cache ? [cache.model, ...chosen.filter((m) => m !== cache.model)] : chosen;

  const failures: EmbeddingError[] = [];
  for (const model of models) {
    const vectors = cache?.model === model ? { ...cache.vectors } : {};
    const pending = videos.filter((v) => vectors[v.id]?.h !== videoHash(v));
    if (pending.length === 0) {
      return { done: videos.length, total: videos.length, model };
    }

    const batch = pending.slice(0, EMBEDDING_BATCH_SIZE[provider]);
    const request = () =>
      requestEmbeddings({
        fetchFn,
        provider,
        apiKey,
        model,
        zdr,
        texts: batch.map((v) => embeddingText(v) || v.id),
      });
    let values: number[][];
    try {
      values = await request().catch((err) => {
        // One more try for a server hiccup, before paying to redo the list elsewhere.
        if (err instanceof EmbeddingError && err.status >= 500) return request();
        throw err;
      });
    } catch (err) {
      if (!(err instanceof EmbeddingError)) throw err;
      if (err.status === 402) {
        throw new EmbeddingError(
          'Your OpenRouter account has no credits for this paid model. Add credits on openrouter.ai.',
          402
        );
      }
      if (ACCOUNT_ERRORS.has(err.status)) throw err;
      // Keep every model's answer, so the last one does not hide the others.
      failures.push(err);
      continue;
    }

    batch.forEach((video, k) => {
      vectors[video.id] = { h: videoHash(video), v: packVector(values[k]) };
    });
    await store.saveEmbeddingCache({ model, primary: chosen[0], vectors });
    return {
      done: videos.length - pending.length + batch.length,
      total: videos.length,
      model,
    };
  }

  const hint =
    zdr && failures.some((f) => f.status === 404)
      ? ' Zero data retention is required: turn it off in Options (Privacy) or pick a model that has a zero-retention provider.'
      : '';
  throw new EmbeddingError(
    `No embedding model answered. ${failures.map((f) => f.message).join(' ')}${hint}`,
    failures[failures.length - 1]?.status ?? 503
  );
}
