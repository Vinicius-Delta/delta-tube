import {
  defaultGeminiSettings,
  defaultOpenRouterSettings,
  defaultSettings,
  effectiveScore,
  Goal,
  goalsHash,
  Override,
  pruneOverridesForGoal,
  ScoreRecord,
  ScoringProvider,
  Settings,
  Video,
  VideoDetails,
} from '../core';
import { sanitizeApiKey } from './openrouter';
import type { EmbeddingCache } from './embeddings';
import type { ApplyProgressEvent } from '../content/page-adapter';

export interface CachedScoreEntry {
  score: ScoreRecord;
  goalsHash: string;
}

export interface StorageLike {
  get(keys?: string | string[] | Record<string, unknown> | null): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
}

export interface RuntimeStateEntry {
  isScoring?: boolean;
  rateLimited?: boolean;
  lastError?: string;
  notOnWatchLater?: boolean;
  /** Why the last list read could not get descriptions. The list itself is fine. */
  detailsWarning?: string;
}

/** An apply in progress, and the tab it runs in. */
export interface ApplyRun {
  /** Missing only until the tab is found. */
  tabId?: number;
  progress: ApplyProgressEvent;
}

const KEYS = {
  SCORES: 'scoreCache',
  OVERRIDES: 'overrides',
  UNSCORED: 'unscoredIds',
  SETTINGS: 'settings',
  API_KEY: 'openRouterApiKey',
  OPENROUTER_API_KEY: 'openRouterApiKey',
  GEMINI_API_KEY: 'geminiApiKey',
  YOUTUBE_API_KEY: 'youtubeApiKey',
  VIDEO_DETAILS: 'videoDetails',
  VIDEOS: 'lastReadVideos',
  RUNTIME_STATE: 'runtimeState',
  EMBEDDINGS: 'embeddingCache',
  MARKED: 'markedForRemoval',
  APPLY_RUN: 'applyRun',
} as const;

export const LEGACY_REMOVED_MODELS = new Set([
  'meta-llama/llama-3.3-70b-instruct:free',
  'google/gemma-3-27b-it:free',
  'qwen/qwen-2.5-72b-instruct:free',
  'mistralai/mistral-small-3.1-24b-instruct:free',
  'gemini-1.5-flash',
  'gemini-1.5-pro',
  'gemini-1.5-flash-8b',
  'gemini-2.0-flash',
  'gemini-2.5-flash',
]);

export function getChromeStorageLocal(): StorageLike {
  return {
    get: (keys) => chrome.storage.local.get(keys ?? null),
    set: (items) => chrome.storage.local.set(items),
  };
}

export class ScoreStore {
  /** The last update of the marks. Each one waits for it, so that none is lost. */
  private marksUpdate: Promise<void> = Promise.resolve();

  constructor(private storage: StorageLike = getChromeStorageLocal()) { }

  async getVideos(): Promise<Video[]> {
    const res = await this.storage.get(KEYS.VIDEOS);
    return (res[KEYS.VIDEOS] as Video[]) ?? [];
  }

  async saveVideos(videos: Video[]): Promise<void> {
    await this.storage.set({ [KEYS.VIDEOS]: videos });
  }

  /** Ids of the videos to remove on the next apply. Kept apart from the videos, like the details. */
  async getMarked(): Promise<string[]> {
    const res = await this.storage.get(KEYS.MARKED);
    return (res[KEYS.MARKED] as string[]) ?? [];
  }

  /** Returns false, and marks nothing, if the video is no longer in the saved list. */
  async setMarked(videoId: string, marked: boolean): Promise<boolean> {
    let listed = false;
    await this.inMarksOrder(async () => {
      listed = (await this.getVideos()).some((v) => v.id === videoId);
      const others = (await this.getMarked()).filter((id) => id !== videoId);
      await this.storage.set({ [KEYS.MARKED]: marked && listed ? [...others, videoId] : others });
    });
    return listed;
  }

  /** Forgets the marks of videos that are not in the list. */
  async keepMarksOf(videos: Video[]): Promise<void> {
    const inList = new Set(videos.map((v) => v.id));
    await this.inMarksOrder(async () => {
      const marked = await this.getMarked();
      await this.storage.set({ [KEYS.MARKED]: marked.filter((id) => inList.has(id)) });
    });
  }

  /** Whether a video is marked, once the updates already asked for are done. */
  async isMarked(videoId: string): Promise<boolean> {
    await this.marksUpdate;
    return (await this.getMarked()).includes(videoId);
  }

  /** Takes videos that are no longer in Watch Later out of the saved list and of the marks. */
  async forgetRemoved(videoIds: string[]): Promise<void> {
    const gone = new Set(videoIds);
    await this.inMarksOrder(async () => {
      const videos = await this.getVideos();
      const marked = await this.getMarked();
      await this.storage.set({
        [KEYS.VIDEOS]: videos.filter((v) => !gone.has(v.id)),
        [KEYS.MARKED]: marked.filter((id) => !gone.has(id)),
      });
    });
  }

  private inMarksOrder(change: () => Promise<void>): Promise<void> {
    const update = this.marksUpdate.then(change);
    // A failed update must not block the next ones.
    this.marksUpdate = update.catch(() => {});
    return update;
  }

  /** Saved, because Chrome may stop the background during a long apply. */
  async getApplyRun(): Promise<ApplyRun | null> {
    const res = await this.storage.get(KEYS.APPLY_RUN);
    return (res[KEYS.APPLY_RUN] as ApplyRun) ?? null;
  }

  async saveApplyRun(run: ApplyRun | null): Promise<void> {
    await this.storage.set({ [KEYS.APPLY_RUN]: run });
  }

  /** Kept apart from the videos, which every list read replaces. */
  async getVideoDetails(): Promise<Record<string, VideoDetails>> {
    const res = await this.storage.get(KEYS.VIDEO_DETAILS);
    return (res[KEYS.VIDEO_DETAILS] as Record<string, VideoDetails>) ?? {};
  }

  async saveVideoDetails(details: Record<string, VideoDetails>): Promise<void> {
    await this.storage.set({ [KEYS.VIDEO_DETAILS]: details });
  }

  async getYouTubeApiKey(): Promise<string> {
    const res = await this.storage.get(KEYS.YOUTUBE_API_KEY);
    const key = res[KEYS.YOUTUBE_API_KEY];
    return typeof key === 'string' ? sanitizeApiKey(key) : '';
  }

  /** An empty key removes the saved one. */
  async setYouTubeApiKey(apiKey: string): Promise<void> {
    await this.storage.set({ [KEYS.YOUTUBE_API_KEY]: sanitizeApiKey(apiKey) });
  }

  async getEmbeddingCache(): Promise<EmbeddingCache | null> {
    const res = await this.storage.get(KEYS.EMBEDDINGS);
    return (res[KEYS.EMBEDDINGS] as EmbeddingCache) ?? null;
  }

  async saveEmbeddingCache(cache: EmbeddingCache): Promise<void> {
    await this.storage.set({ [KEYS.EMBEDDINGS]: cache });
  }

  async getRuntimeState(): Promise<RuntimeStateEntry> {
    const res = await this.storage.get(KEYS.RUNTIME_STATE);
    return (res[KEYS.RUNTIME_STATE] as RuntimeStateEntry) ?? {};
  }

  async saveRuntimeState(patch: Partial<RuntimeStateEntry>): Promise<void> {
    const current = await this.getRuntimeState();
    await this.storage.set({
      [KEYS.RUNTIME_STATE]: { ...current, ...patch },
    });
  }

  async getSettings(): Promise<Settings> {
    const res = await this.storage.get(KEYS.SETTINGS);
    const saved = res[KEYS.SETTINGS] as Partial<Settings> | undefined;

    const provider: ScoringProvider = saved?.provider ?? defaultSettings.provider;
    const providerDefaults =
      provider === 'gemini' ? defaultGeminiSettings : defaultOpenRouterSettings;

    const isForeignForGemini = (m: string) =>
      m.endsWith(':free') ||
      m === 'openrouter/free' ||
      /^(liquid|nvidia|openrouter|google\/|meta-llama\/|anthropic\/|mistralai\/)/i.test(m);
    const isForeignForOpenRouter = (m: string) =>
      /^gemini-/i.test(m);

    const isForeign =
      provider === 'gemini' ? isForeignForGemini : isForeignForOpenRouter;

    const primaryModel =
      saved?.primaryModel &&
      !LEGACY_REMOVED_MODELS.has(saved.primaryModel) &&
      !isForeign(saved.primaryModel)
        ? saved.primaryModel
        : providerDefaults.primaryModel;

    const savedFallbacks = saved?.fallbackModels?.filter(
      (m) => !LEGACY_REMOVED_MODELS.has(m) && !isForeign(m)
    );
    const mergedFallbacks = Array.from(
      new Set([
        ...(savedFallbacks ?? []),
        ...providerDefaults.fallbackModels,
      ])
    );
    const fallbackModels =
      mergedFallbacks.length > 0
        ? mergedFallbacks
        : [...providerDefaults.fallbackModels];

    // OpenRouter ids are "vendor/model"; Gemini ids have no slash.
    const fitsEmbedding = (m: string) => m.includes('/') === (provider === 'openrouter');
    const embeddingModel =
      saved?.embeddingModel && fitsEmbedding(saved.embeddingModel)
        ? saved.embeddingModel
        : providerDefaults.embeddingModel;
    // A list the person emptied stays empty; only a missing one takes the defaults.
    const embeddingFallbackModels = saved?.embeddingFallbackModels
      ? saved.embeddingFallbackModels.filter(fitsEmbedding)
      : [...providerDefaults.embeddingFallbackModels];

    const queuePriority = saved?.queuePriority ?? defaultSettings.queuePriority;
    const inspiringThreshold =
      typeof saved?.inspiringThreshold === 'number'
        ? saved.inspiringThreshold
        : defaultSettings.inspiringThreshold;

    return {
      ...defaultSettings,
      ...saved,
      provider,
      queuePriority,
      inspiringThreshold,
      primaryModel,
      goals: saved?.goals ? [...saved.goals] : [...defaultSettings.goals],
      fallbackModels,
      embeddingModel,
      embeddingFallbackModels,
      requireZdr: saved?.requireZdr === true,
    };
  }

  async saveSettings(settings: Settings): Promise<void> {
    const prev = await this.getSettings();
    const nextIds = new Set(settings.goals.map((g) => g.id));

    // Prune overrides for any deleted goals
    let overrides = await this.getAllOverrides();
    let prunedAny = false;
    for (const prevGoal of prev.goals) {
      if (!nextIds.has(prevGoal.id)) {
        overrides = pruneOverridesForGoal(overrides, prevGoal.id);
        prunedAny = true;
      }
    }

    const updates: Record<string, unknown> = {
      [KEYS.SETTINGS]: settings,
    };
    if (prunedAny) {
      updates[KEYS.OVERRIDES] = overrides;
    }

    // If goalsHash changed, clear unscored markers so previously unscorable videos get another chance
    if (goalsHash(prev.goals) !== goalsHash(settings.goals)) {
      updates[KEYS.UNSCORED] = {};
    }

    await this.storage.set(updates);
  }

  async getOpenRouterApiKey(): Promise<string> {
    const res = await this.storage.get(KEYS.OPENROUTER_API_KEY);
    const key = res[KEYS.OPENROUTER_API_KEY];
    return typeof key === 'string' ? sanitizeApiKey(key) : '';
  }

  async setOpenRouterApiKey(apiKey: string): Promise<void> {
    await this.storage.set({ [KEYS.OPENROUTER_API_KEY]: sanitizeApiKey(apiKey) });
  }

  async getGeminiApiKey(): Promise<string> {
    const res = await this.storage.get(KEYS.GEMINI_API_KEY);
    const key = res[KEYS.GEMINI_API_KEY];
    return typeof key === 'string' ? sanitizeApiKey(key) : '';
  }

  async setGeminiApiKey(apiKey: string): Promise<void> {
    await this.storage.set({ [KEYS.GEMINI_API_KEY]: sanitizeApiKey(apiKey) });
  }

  async getActiveApiKey(): Promise<string> {
    const settings = await this.getSettings();
    if (settings.provider === 'gemini') {
      const geminiKey = await this.getGeminiApiKey();
      return geminiKey;
    }
    return this.getOpenRouterApiKey();
  }

  async getApiKey(provider?: ScoringProvider): Promise<string> {
    if (provider === 'gemini') {
      return this.getGeminiApiKey();
    }
    if (provider === 'openrouter') {
      return this.getOpenRouterApiKey();
    }
    return this.getActiveApiKey();
  }

  async setApiKey(apiKey: string, provider?: ScoringProvider): Promise<void> {
    if (provider === 'gemini') {
      await this.setGeminiApiKey(apiKey);
      return;
    }
    if (provider === 'openrouter') {
      await this.setOpenRouterApiKey(apiKey);
      return;
    }
    const settings = await this.getSettings();
    if (settings.provider === 'gemini') {
      await this.setGeminiApiKey(apiKey);
    } else {
      await this.setOpenRouterApiKey(apiKey);
    }
  }

  async getRawScoreCache(): Promise<Record<string, CachedScoreEntry>> {
    const res = await this.storage.get(KEYS.SCORES);
    return (res[KEYS.SCORES] as Record<string, CachedScoreEntry>) ?? {};
  }

  async getValidScores(goals: Goal[]): Promise<Record<string, ScoreRecord>> {
    const currentHash = goalsHash(goals);
    const cache = await this.getRawScoreCache();
    const valid: Record<string, ScoreRecord> = {};
    for (const [id, entry] of Object.entries(cache)) {
      if (
        entry &&
        entry.goalsHash === currentHash &&
        entry.score &&
        typeof entry.score.inspiring === 'number'
      ) {
        valid[id] = entry.score;
      }
    }
    return valid;
  }

  async saveScores(scores: ScoreRecord[], goals: Goal[]): Promise<void> {
    const currentHash = goalsHash(goals);
    const cache = { ...(await this.getRawScoreCache()) };
    const unscored = { ...(await this.getUnscoredMap()) };

    for (const record of scores) {
      cache[record.id] = {
        score: record,
        goalsHash: currentHash,
      };
      delete unscored[record.id];
    }

    await this.storage.set({
      [KEYS.SCORES]: cache,
      [KEYS.UNSCORED]: unscored,
    });
  }

  async getUnscoredMap(): Promise<Record<string, string>> {
    const res = await this.storage.get(KEYS.UNSCORED);
    return (res[KEYS.UNSCORED] as Record<string, string>) ?? {};
  }

  async markUnscored(videoIds: string[], goals: Goal[]): Promise<void> {
    const currentHash = goalsHash(goals);
    const unscored = { ...(await this.getUnscoredMap()) };
    for (const id of videoIds) {
      unscored[id] = currentHash;
    }
    await this.storage.set({ [KEYS.UNSCORED]: unscored });
  }

  async clearUnscored(): Promise<void> {
    await this.storage.set({ [KEYS.UNSCORED]: {} });
  }

  /**
   * Returns videos that do not have a valid cached score for the current goals
   * and have not been marked persistently unscorable for the current goals.
   */
  async getPendingVideos(videos: Video[], goals: Goal[]): Promise<Video[]> {
    const currentHash = goalsHash(goals);
    const cache = await this.getRawScoreCache();
    const unscored = await this.getUnscoredMap();

    return videos.filter((v) => {
      const entry = cache[v.id];
      if (
        entry &&
        entry.goalsHash === currentHash &&
        typeof entry.score?.inspiring === 'number'
      ) {
        return false;
      }
      if (unscored[v.id] === currentHash) {
        return false;
      }
      return true;
    });
  }

  async getExistingThemes(goals: Goal[]): Promise<string[]> {
    const valid = await this.getValidScores(goals);
    const overrides = await this.getAllOverrides();
    const themes = new Set<string>();
    for (const s of Object.values(valid)) {
      if (s.theme) themes.add(s.theme.trim().toLowerCase());
    }
    for (const o of Object.values(overrides)) {
      if (o.theme) themes.add(o.theme.trim().toLowerCase());
    }
    return Array.from(themes).sort();
  }

  async getAllOverrides(): Promise<Record<string, Override>> {
    const res = await this.storage.get(KEYS.OVERRIDES);
    return (res[KEYS.OVERRIDES] as Record<string, Override>) ?? {};
  }

  async setOverride(videoId: string, override: Override | null): Promise<void> {
    const overrides = { ...(await this.getAllOverrides()) };
    if (
      !override ||
      (override.theme === undefined &&
        override.inspiring === undefined &&
        override.fun === undefined &&
        (!override.relevance || Object.keys(override.relevance).length === 0))
    ) {
      delete overrides[videoId];
    } else {
      overrides[videoId] = override;
    }
    await this.storage.set({ [KEYS.OVERRIDES]: overrides });
  }

  async deleteGoalAndPruneOverrides(goalId: string): Promise<void> {
    const overrides = await this.getAllOverrides();
    const pruned = pruneOverridesForGoal(overrides, goalId);
    await this.storage.set({ [KEYS.OVERRIDES]: pruned });
  }

  async getEffectiveScores(goals: Goal[]): Promise<Record<string, ScoreRecord>> {
    const valid = await this.getValidScores(goals);
    const overrides = await this.getAllOverrides();
    const result: Record<string, ScoreRecord> = {};
    for (const [id, score] of Object.entries(valid)) {
      result[id] = effectiveScore(score, overrides[id]);
    }
    return result;
  }
}

