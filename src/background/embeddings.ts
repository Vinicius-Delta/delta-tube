import { embeddingText, packVector, ScoringProvider, textHash, Video } from '../core';
import { FetchLike, MissingApiKeyError, sanitizeApiKey } from './openrouter';
import { ScoreStore } from './storage';

export const GEMINI_EMBEDDING_MODELS = ['gemini-embedding-001'];
/** Paid models: OpenRouter's embedding list had no free one on 2026-12-31. */
export const OPENROUTER_EMBEDDING_MODELS = [
  'openai/text-embedding-3-small',
  'qwen/qwen3-embedding-8b',
];
export const EMBEDDING_BATCH_SIZE: Record<ScoringProvider, number> = {
  gemini: 50,
  openrouter: 64,
};

export interface EmbeddingCache {
  /** Vectors from different models cannot be compared, so the cache holds one model. */
  model: string;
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

/**
 * Which key the map uses. Gemini has a free tier, so a saved Gemini key wins even
 * when scoring runs on OpenRouter. The two choices are independent.
 */
export async function embeddingSource(
  store: ScoreStore
): Promise<{ provider: ScoringProvider; apiKey: string }> {
  const gemini = await store.getGeminiApiKey();
  if (gemini) return { provider: 'gemini', apiKey: gemini };
  return { provider: 'openrouter', apiKey: await store.getOpenRouterApiKey() };
}

const FREE_OPTION =
  'Or save a free Gemini API key in Options: the map uses it, and scoring can stay on OpenRouter.';

export function embeddingModels(provider: ScoringProvider): string[] {
  return provider === 'gemini' ? GEMINI_EMBEDDING_MODELS : OPENROUTER_EMBEDDING_MODELS;
}

/** Title and channel decide whether a stored vector is still current. */
function videoHash(video: Video): string {
  return textHash(`${video.title}\n${video.channel}`);
}

/** The packed vectors that are still valid for these videos. */
export function validVectors(
  videos: Video[],
  cache: EmbeddingCache | null,
  provider: ScoringProvider
): Record<string, string> {
  const result: Record<string, string> = {};
  if (!cache || !embeddingModels(provider).includes(cache.model)) return result;
  for (const video of videos) {
    const entry = cache.vectors[video.id];
    if (entry && entry.h === videoHash(video)) result[video.id] = entry.v;
  }
  return result;
}

export async function requestEmbeddings(params: {
  fetchFn: FetchLike;
  provider: ScoringProvider;
  apiKey: string;
  model: string;
  texts: string[];
  timeoutMs?: number;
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
    : { model, input: texts, encoding_format: 'float' };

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

/**
 * Embeds the next batch of videos that have no current vector and saves it.
 * One batch per call keeps the service worker's work short and lets the map page
 * show progress, stop, or resume after a rate limit without losing anything.
 */
export async function embedNextBatch(
  store: ScoreStore,
  fetchFn: FetchLike
): Promise<EmbedBatchResult> {
  const { provider, apiKey } = await embeddingSource(store);
  if (!apiKey) throw new MissingApiKeyError(provider);

  const videos = await store.getVideos();
  const cache = await store.getEmbeddingCache();
  const all = embeddingModels(provider);
  const models =
    cache && all.includes(cache.model)
      ? [cache.model, ...all.filter((m) => m !== cache.model)]
      : all;

  const gone: string[] = [];
  for (let i = 0; i < models.length; i++) {
    const model = models[i];
    const vectors = cache?.model === model ? { ...cache.vectors } : {};
    const pending = videos.filter((v) => vectors[v.id]?.h !== videoHash(v));
    if (pending.length === 0) {
      return { done: videos.length, total: videos.length, model };
    }

    const batch = pending.slice(0, EMBEDDING_BATCH_SIZE[provider]);
    let values: number[][];
    try {
      values = await requestEmbeddings({
        fetchFn,
        provider,
        apiKey,
        model,
        texts: batch.map((v) => embeddingText(v) || v.id),
      });
    } catch (err) {
      if (!(err instanceof EmbeddingError)) throw err;
      // Only a model that is gone (or blocked for this account) moves to the next one.
      if (err.status === 404) {
        // Keep every model's answer, so the last one does not hide the others.
        gone.push(err.message);
        if (i < models.length - 1) continue;
        const hint = provider === 'openrouter' ? ` ${FREE_OPTION}` : '';
        throw new EmbeddingError(`No embedding model answered. ${gone.join(' ')}${hint}`, 404);
      }
      if (err.status === 402) {
        throw new EmbeddingError(
          `Your OpenRouter account has no credits for this paid model. Add credits on openrouter.ai. ${FREE_OPTION}`,
          402
        );
      }
      throw err;
    }

    batch.forEach((video, k) => {
      vectors[video.id] = { h: videoHash(video), v: packVector(values[k]) };
    });
    await store.saveEmbeddingCache({ model, vectors });
    return {
      done: videos.length - pending.length + batch.length,
      total: videos.length,
      model,
    };
  }

  throw new EmbeddingError('No embedding model is available.', 503);
}
