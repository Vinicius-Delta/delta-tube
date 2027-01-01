export type MoodMode = 'Focus' | 'Balanced' | 'Chill';

export type QueuePriority = 'relevance' | 'most_recent_published' | 'most_recent_added' | 'most_popular';

export type ApplyPacing = 'Fast' | 'Moderate' | 'Slow';

export type ScoringProvider = 'openrouter' | 'gemini';

export interface Video {
  id: string;
  title: string;
  channel: string;
  /** Duration in seconds */
  durationSeconds: number;
  /** Best-effort description excerpt (empty string if unavailable) */
  descriptionExcerpt: string;
  /** 1-based position in the Watch Later list */
  position: number;
  /** Publication timestamp in ms epoch */
  publishedAt?: number;
  /** Added-to-Watch-Later timestamp in ms epoch */
  addedAt?: number;
  /** View count */
  viewCount?: number;
}

export interface Goal {
  id: string;
  name: string;
  description: string;
  /** Raw weight; default equal weights e.g. 1 */
  weight: number;
}

export interface ScoreRecord {
  id: string;
  theme: string;
  /** Relevance score from 0 to 10 keyed by goal.id */
  relevance: Record<string, number>;
  /** Inspiring score from 0 to 10 */
  inspiring: number;
  /** Fun score from 0 to 10 */
  fun: number;
}

export interface Override {
  theme?: string;
  inspiring?: number;
  fun?: number;
  relevance?: Record<string, number>;
}

export interface Settings {
  provider: ScoringProvider;
  goals: Goal[];
  mode: MoodMode;
  queuePriority: QueuePriority;
  k: number;
  relevanceThreshold: number;
  inspiringThreshold: number;
  funThreshold: number;
  batchSize: number;
  pacing: ApplyPacing;
  primaryModel: string;
  fallbackModels: string[];
  /** Model that turns videos into vectors for the map. */
  embeddingModel: string;
  embeddingFallbackModels: string[];
  /** Only use providers with zero data retention (OpenRouter only). */
  requireZdr: boolean;
}

export type QueueLane = 'useful' | 'inspiring' | 'fun';

export interface QueueItem {
  position: number;
  video: Video;
  score: ScoreRecord;
  lane: QueueLane;
  /** Set when lane === 'useful', indicating which goal sub-lane picked this item */
  goalId?: string;
  /** Per-goal minutes credited for this item */
  goalMinutesCredited: Record<string, number>;
}

export interface QueueResult {
  queue: QueueItem[];
  cleanup: Video[];
  /** Number of items fewer than K (0 if queue.length === K) */
  shortBy: number;
  /** Total minutes credited per goal id across the queue */
  goalMinutesTotal: Record<string, number>;
}

export const defaultGeminiSettings = {
  primaryModel: 'gemini-3.8-flash',
  fallbackModels: [
    'gemini-3.5-flash-lite',
    'gemini-3.6-flash',
    'gemini-3.1-pro-preview',
    'gemini-2.5-flash-lite',
  ],
  embeddingModel: 'gemini-embedding-001',
  embeddingFallbackModels: [] as string[],
};

export const defaultOpenRouterSettings = {
  primaryModel: 'openrouter/free',
  fallbackModels: [
    'google/gemma-4-26b-a4b-it:free',
    'google/gemma-4-31b-it:free',
    'nvidia/nemotron-3-ultra-550b-a55b:free',
    'nvidia/nemotron-3.5-lightning:free',
    'liquid/lfm-2.5-2.6b:free',
  ],
  embeddingModel: 'baai/bge-m3',
  embeddingFallbackModels: ['qwen/qwen3-embedding-8b', 'amazon/titan-embed-text-v2'],
};

export const defaultSettings: Settings = {
  provider: 'openrouter',
  goals: [],
  mode: 'Balanced',
  queuePriority: 'relevance',
  k: 25,
  relevanceThreshold: 5,
  inspiringThreshold: 6,
  funThreshold: 6,
  batchSize: 20,
  pacing: 'Moderate',
  embeddingModel: defaultOpenRouterSettings.embeddingModel,
  embeddingFallbackModels: defaultOpenRouterSettings.embeddingFallbackModels,
  requireZdr: false,
  primaryModel: 'openrouter/free',
  fallbackModels: [
    'google/gemma-4-26b-a4b-it:free',
    'google/gemma-4-31b-it:free',
    'nvidia/nemotron-3-ultra-550b-a55b:free',
    'nvidia/nemotron-3.5-lightning:free',
    'liquid/lfm-2.5-2.6b:free',
  ],
};

