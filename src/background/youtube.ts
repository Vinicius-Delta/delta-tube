/** Reads descriptions and durations from the official YouTube Data API. */
import { CLEANING_VERSION, descriptionExcerpt, VideoDetails } from '../core';
import { FetchLike, sanitizeApiKey } from './openrouter';
import type { ScoreStore } from './storage';

export const DETAILS_BATCH_SIZE = 50;
export const DETAILS_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
const TIMEOUT_MS = 10_000;
/** "Me at the zoo", the first public YouTube video. Used only to test a key. */
const TEST_VIDEO_ID = 'jNQXAC9IVRw';

export class YouTubeApiError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'YouTubeApiError';
  }
}

/** "PT1H2M3S" in seconds. Live and upcoming videos answer "P0D". */
export function parseIsoDuration(value: string | undefined): number {
  const match = value?.match(/^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/);
  if (!match) return 0;
  const [days, hours, minutes, seconds] = match.slice(1).map((n) => Number(n ?? 0));
  return days * 86400 + hours * 3600 + minutes * 60 + seconds;
}

interface ApiResponse {
  items?: Array<{
    id?: string;
    snippet?: { description?: string };
    contentDetails?: { duration?: string };
  }>;
  error?: {
    message?: string;
    errors?: Array<{ reason?: string }>;
    details?: Array<{ reason?: string }>;
  };
}

function explain(status: number, error: ApiResponse['error']): string {
  const reasons = [...(error?.errors ?? []), ...(error?.details ?? [])].map((e) => e.reason ?? '');
  const has = (pattern: RegExp) => reasons.some((reason) => pattern.test(reason));
  if (status === 429 || has(/quota|LimitExceeded|RATE_LIMIT/i)) {
    return 'The free YouTube API quota for today is used up. It resets at midnight Pacific Time.';
  }
  if (has(/API_KEY_INVALID/)) return 'YouTube did not recognise this API key.';
  if (has(/SERVICE_DISABLED|accessNotConfigured|API_KEY_SERVICE_BLOCKED|ACCESS_DENIED/)) {
    return 'This key cannot use the YouTube Data API v3. Enable that API in Google Cloud and allow it in the key restrictions.';
  }
  return `YouTube answered HTTP ${status}${error?.message ? `: ${error.message}` : ''}.`;
}

/** One request, for up to 50 videos. Videos YouTube does not return are left out. */
export async function fetchVideoDetails(params: {
  fetchFn: FetchLike;
  apiKey: string;
  ids: string[];
  now?: number;
  timeoutMs?: number;
}): Promise<Record<string, VideoDetails>> {
  const query = new URLSearchParams({
    part: 'snippet,contentDetails',
    fields: 'items(id,snippet/description,contentDetails/duration)',
    id: params.ids.join(','),
  });
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), params.timeoutMs ?? TIMEOUT_MS);
  let status: number;
  let raw: string;
  try {
    const response = await params.fetchFn(
      `https://youtube.googleapis.com/youtube/v3/videos?${query}`,
      {
        credentials: 'omit',
        headers: { 'x-goog-api-key': sanitizeApiKey(params.apiKey) },
        signal: controller.signal,
      }
    );
    status = response.status;
    raw = await response.text();
  } catch {
    throw new YouTubeApiError('YouTube did not answer. Check your connection and try again.');
  } finally {
    clearTimeout(timeout);
  }

  let data: ApiResponse = {};
  try {
    data = JSON.parse(raw);
  } catch {
    // Plain text error body
  }
  if (status < 200 || status >= 300) throw new YouTubeApiError(explain(status, data.error));
  if (!Array.isArray(data.items)) {
    throw new YouTubeApiError('YouTube sent an answer that could not be read.');
  }

  const fetchedAt = params.now ?? Date.now();
  const result: Record<string, VideoDetails> = {};
  for (const item of data.items) {
    if (!item.id) continue;
    result[item.id] = {
      excerpt: descriptionExcerpt(item.snippet?.description ?? ''),
      durationSeconds: parseIsoDuration(item.contentDetails?.duration),
      fetchedAt,
      cleaning: CLEANING_VERSION,
    };
  }
  return result;
}

export async function testYouTubeKey(fetchFn: FetchLike, apiKey: string): Promise<void> {
  await fetchVideoDetails({ fetchFn, apiKey, ids: [TEST_VIDEO_ID] });
}

/**
 * Brings the saved details up to date for these videos, one saved group at a time, so
 * a failure keeps what came before it. Returns the details and, on failure, the reason.
 */
export async function refreshDetails(
  store: ScoreStore,
  fetchFn: FetchLike,
  ids: string[],
  now = Date.now()
): Promise<{ details: Record<string, VideoDetails>; warning?: string }> {
  const details = { ...(await store.getVideoDetails()) };
  const apiKey = await store.getYouTubeApiKey();
  if (!apiKey) return { details };

  const pending = ids.filter(
    (id) =>
      !details[id] ||
      details[id].cleaning !== CLEANING_VERSION ||
      now - details[id].fetchedAt > DETAILS_MAX_AGE_MS
  );
  for (let i = 0; i < pending.length; i += DETAILS_BATCH_SIZE) {
    const group = pending.slice(i, i + DETAILS_BATCH_SIZE);
    try {
      const found = await fetchVideoDetails({ fetchFn, apiKey, ids: group, now });
      // A private or deleted video returns nothing. Saving that avoids asking every time.
      for (const id of group) {
        details[id] = found[id] ?? {
          excerpt: '',
          durationSeconds: 0,
          fetchedAt: now,
          cleaning: CLEANING_VERSION,
        };
      }
      await store.saveVideoDetails(details);
    } catch (err) {
      return { details, warning: err instanceof Error ? err.message : String(err) };
    }
  }
  return { details };
}
