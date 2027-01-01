import {
  buildQueue,
  detectCleanupCandidates,
  Goal,
  goalsHash,
  MoodMode,
  Override,
  QueuePriority,
  QueueResult,
  ScoreRecord,
  ScoringProvider,
  Settings,
  Video,
  withDetails,
} from '../core';
import {
  MissingApiKeyError,
  OpenRouterClient,
  runScoringJob,
  ScoringRunProgress,
  generateGoalCopilotReply,
  GoalCopilotMessage,
  isModelCompatibleWithProvider,
  ModelUnavailableError,
  ZDR_HINT,
} from './openrouter';
import { suggestGoalsFromList } from './goal-suggestions';
import { ApplyRun, ScoreStore, LEGACY_REMOVED_MODELS } from './storage';
import {
  embedNextBatch,
  EmbeddingError,
  embeddingSource,
  storedVectors,
} from './embeddings';
import { refreshDetails, testYouTubeKey } from './youtube';
import { ApplyProgressEvent, ApplyResult } from '../content/page-adapter';

export interface PrioritizerStatus {
  videos: Video[];
  scoredCount: number;
  unscoredCount: number;
  unscoredVideos: Video[];
  pendingCount: number;
  isScoring?: boolean;
  rateLimited: boolean;
  lastError?: string;
  notOnWatchLater: boolean;
  noGoalsConfigured: boolean;
  missingApiKey: boolean;
  settings: Settings;
  hasApiKey: boolean;
  maskedApiKey: string;
  maskedOpenRouterApiKey?: string;
  maskedGeminiApiKey?: string;
  hasOpenRouterKey?: boolean;
  hasGeminiKey?: boolean;
  hasYouTubeKey?: boolean;
  maskedYouTubeKey?: string;
  /** Why the last list read could not get descriptions. */
  detailsWarning?: string;
  preview: QueueResult | null;
  modelScores: Record<string, ScoreRecord>;
  effectiveScores: Record<string, ScoreRecord>;
  overrides: Record<string, Override>;
  /** Ids of the listed videos that the next apply removes from Watch Later. */
  marked: string[];
  /** Progress of the apply that is running, also for a panel opened after it started. */
  applying?: ApplyProgressEvent | null;
}

/** What the map page needs. API keys never leave the background. */
export interface MapData {
  videos: Video[];
  scores: Record<string, ScoreRecord>;
  /** Ids of the videos that the next apply removes from Watch Later. */
  marked: string[];
  settings: Pick<
    Settings,
    'goals' | 'relevanceThreshold' | 'inspiringThreshold' | 'funThreshold'
  >;
  /** Provider and chosen model of the map's embeddings. */
  embeddingProvider: ScoringProvider;
  embeddingModel: string;
  /** Whether there is a key for the embedding provider. */
  hasApiKey: boolean;
  /** Packed embedding per video id, only for videos that already have one. */
  vectors: Record<string, string>;
  /** Videos whose title, channel or description changed after their embedding was made. */
  outdated: string[];
}

export interface TabMessenger {
  /** `onTab` gets the id of the tab right before the message is sent to it. */
  sendToActiveTab(
    message: Record<string, unknown>,
    onTab?: (tabId: number) => Promise<void>
  ): Promise<Record<string, unknown>>;
  /** Sends to that tab even if another one is in front. */
  sendToTab(tabId: number, message: Record<string, unknown>): Promise<Record<string, unknown>>;
  broadcastEvent(message: Record<string, unknown>): void;
}

export function maskApiKey(key: string): string {
  const trimmed = key.trim();
  if (!trimmed) return '';
  if (trimmed.length <= 8) return '••••••••';
  return `${trimmed.slice(0, 6)}••••••••${trimmed.slice(-4)}`;
}

/** How long a tab has to answer a quick question. A suspended tab may never answer. */
const TAB_ANSWER_MS = 2000;
const APPLY_RUNNING = 'An apply is running. Wait for it to end, or cancel it.';

export function createChromeTabMessenger(): TabMessenger {
  return {
    async sendToActiveTab(message, onTab) {
      const tabs = await chrome.tabs.query({
        active: true,
        currentWindow: true,
      });
      const activeTab = tabs[0];
      if (!activeTab?.id) {
        return {
          ok: false,
          notOnWatchLater: true,
          error: 'No active browser tab found. Please open the YouTube Watch Later page.',
        };
      }
      const url = activeTab.url ?? '';
      if (url && !url.includes('youtube.com/playlist') && !url.includes('list=WL')) {
        return {
          ok: false,
          notOnWatchLater: true,
          error: 'Please open the YouTube Watch Later page (https://www.youtube.com/playlist?list=WL).',
        };
      }
      await onTab?.(activeTab.id);
      try {
        const res = await chrome.tabs.sendMessage(activeTab.id, message);
        return (res as Record<string, unknown>) ?? { ok: false, error: 'Empty response from page' };
      } catch {
        return {
          ok: false,
          notOnWatchLater: true,
          error: 'Please open or reload the YouTube Watch Later page (https://www.youtube.com/playlist?list=WL).',
        };
      }
    },
    async sendToTab(tabId, message) {
      try {
        const res = await chrome.tabs.sendMessage(tabId, message);
        return (res as Record<string, unknown>) ?? { ok: false };
      } catch {
        return { ok: false };
      }
    },
    broadcastEvent(message: Record<string, unknown>) {
      if (typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
        void chrome.runtime.sendMessage(message);
      }
    },
  };
}

export class BackgroundOrchestrator {
  private scoringAbortController: AbortController | null = null;
  /** The apply that this background started and is waiting for. */
  private run: ApplyRun | null = null;
  /** List reads in progress. */
  private reading = 0;

  constructor(
    private store: ScoreStore = new ScoreStore(),
    private client: OpenRouterClient = new OpenRouterClient(),
    private messenger: TabMessenger = createChromeTabMessenger()
  ) {}

  async setVideosForState(videos: Video[]): Promise<void> {
    await this.store.saveVideos(videos);
  }

  async changePriority(priority: QueuePriority): Promise<PrioritizerStatus> {
    const settings = await this.store.getSettings();
    settings.queuePriority = priority;
    await this.store.saveSettings(settings);
    return this.getStatusAndPreview();
  }

  /**
   * The apply in progress. If the background was restarted since it began, only its tab knows
   * whether it is still running.
   */
  private async currentRun(): Promise<ApplyRun | null> {
    return this.run ?? (await this.runBeforeRestart());
  }

  private async runBeforeRestart(): Promise<ApplyRun | null> {
    const saved = await this.store.getApplyRun();
    if (!saved || saved.tabId === undefined) return null;
    const resp = await this.askTab(saved.tabId, 'CONTENT_IS_APPLYING');
    // Without an answer the apply may go on later, so it still counts as running.
    if (!resp || resp.applying === true) return saved;
    // An apply started in the meantime has saved its own.
    if (this.run?.tabId === undefined) await this.store.saveApplyRun(null);
    return null;
  }

  /** The answer of a tab, or null if it does not come in time. */
  private async askTab(tabId: number, type: string): Promise<Record<string, unknown> | null> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<null>((r) => (timer = setTimeout(() => r(null), TAB_ANSWER_MS)));
    try {
      return await Promise.race([this.messenger.sendToTab(tabId, { type }), late]);
    } finally {
      clearTimeout(timer);
    }
  }

  private async applyQueue(
    confirmed: unknown[],
    run: ApplyRun
  ): Promise<{ ok: boolean; error?: string; applyResult?: ApplyResult }> {
    const before = await this.getStatusAndPreview();
    const queueVideoIds = (before.preview?.queue ?? []).map((item) => item.video.id);
    // Only what the user saw in the confirmation, and only if it is still marked.
    const removeVideoIds = before.marked.filter((id) => confirmed.includes(id));
    if (queueVideoIds.length === 0 && removeVideoIds.length === 0) {
      return { ok: false, error: 'No preview queue available to apply.' };
    }
    run.progress = {
      completedMoves: 0,
      totalMoves: queueVideoIds.length,
      completedRemovals: 0,
      totalRemovals: removeVideoIds.length,
      skippedVideoIds: [],
    };
    const resp = await this.messenger.sendToActiveTab(
      {
        type: 'CONTENT_APPLY_QUEUE',
        removeVideoIds,
        queueVideoIds,
        pacing: before.settings.pacing,
      },
      async (tabId) => {
        run.tabId = tabId;
        await this.store.saveApplyRun(run);
      }
    );
    return this.saveApplyOutcome(resp);
  }

  private async saveApplyOutcome(
    resp: Record<string, unknown>
  ): Promise<{ ok: boolean; error?: string; applyResult?: ApplyResult }> {
    if (!resp.ok) {
      const lastError = (resp.error as string) ?? 'Apply failed.';
      await this.store.saveRuntimeState({ lastError });
      return { ok: false, error: lastError };
    }
    const applyResult = resp.result as ApplyResult;
    // Each removal was saved as it happened, unless its message got lost.
    if (applyResult.removedVideoIds?.length) {
      await this.store.forgetRemoved(applyResult.removedVideoIds);
    }
    if (applyResult.error) {
      await this.store.saveRuntimeState({ lastError: applyResult.error });
    }
    return { ok: true, applyResult };
  }

  private async readList(): Promise<Record<string, unknown>> {
    await this.store.saveRuntimeState({ lastError: undefined });
    const resp = await this.messenger.sendToActiveTab({
      type: 'CONTENT_READ_LIST',
    });
    if (!resp.ok) {
      const lastError =
        (resp.error as string) ?? 'Failed to read Watch Later list.';
      await this.store.saveRuntimeState({
        notOnWatchLater: Boolean(resp.notOnWatchLater),
        lastError,
      });
      const state = await this.getStatusAndPreview();
      return { ok: false, error: lastError, state };
    }
    const videos = (resp.videos as Video[]) ?? [];
    const { details, warning } = await refreshDetails(
      this.store,
      this.client.getFetchFn(),
      videos.map((v) => v.id)
    );
    await this.store.saveVideos(withDetails(videos, details));
    // A page that is still loading shows no videos, or only some. That says nothing about the
    // others, so their marks stay.
    if (videos.length > 0 && resp.complete !== false) await this.store.keepMarksOf(videos);
    await this.store.saveRuntimeState({
      notOnWatchLater: false,
      lastError: undefined,
      detailsWarning: warning,
    });
    const state = await this.getStatusAndPreview();
    return { ok: true, state };
  }

  /** An answer for something that cannot be done right now. */
  private async refuse(error: string): Promise<Record<string, unknown>> {
    return { ok: false, error, state: { ...(await this.getStatusAndPreview()), lastError: error } };
  }

  async getStatusAndPreview(): Promise<PrioritizerStatus> {
    const videos = await this.store.getVideos();
    const runtimeState = await this.store.getRuntimeState();
    const settings = await this.store.getSettings();
    const apiKey = await this.store.getActiveApiKey();
    const openRouterApiKey = await this.store.getOpenRouterApiKey();
    const geminiApiKey = await this.store.getGeminiApiKey();
    const youtubeApiKey = await this.store.getYouTubeApiKey();
    const currentHash = goalsHash(settings.goals);

    const modelScores = await this.store.getValidScores(settings.goals);
    const effectiveScores = await this.store.getEffectiveScores(settings.goals);
    const overrides = await this.store.getAllOverrides();
    const unscoredMap = await this.store.getUnscoredMap();
    const pending = await this.store.getPendingVideos(
      videos,
      settings.goals
    );

    const videoIdSet = new Set(videos.map((v) => v.id));
    const scoredCount = Object.keys(modelScores).filter((id) =>
      videoIdSet.has(id)
    ).length;

    const unscoredVideos = videos.filter(
      (v) => unscoredMap[v.id] === currentHash
    );

    const marked = (await this.store.getMarked()).filter((id) => videoIdSet.has(id));
    const markedSet = new Set(marked);

    const noGoalsConfigured = settings.goals.length === 0;
    const preview =
      noGoalsConfigured || videos.length === 0
        ? null
        : {
            ...buildQueue(
              videos.filter((v) => !markedSet.has(v.id)),
              effectiveScores,
              settings.goals,
              settings
            ),
            // A marked video stays among the candidates, where it can be undone.
            cleanup: detectCleanupCandidates(videos, effectiveScores, settings.goals),
          };

    return {
      videos,
      scoredCount,
      unscoredCount: unscoredVideos.length,
      unscoredVideos,
      pendingCount: pending.length,
      isScoring: Boolean(runtimeState.isScoring),
      rateLimited: Boolean(runtimeState.rateLimited),
      lastError: runtimeState.lastError,
      notOnWatchLater: Boolean(runtimeState.notOnWatchLater),
      noGoalsConfigured,
      missingApiKey: !apiKey,
      settings,
      hasApiKey: Boolean(apiKey),
      maskedApiKey: maskApiKey(apiKey),
      hasOpenRouterKey: Boolean(openRouterApiKey),
      hasGeminiKey: Boolean(geminiApiKey),
      hasYouTubeKey: Boolean(youtubeApiKey),
      maskedYouTubeKey: maskApiKey(youtubeApiKey),
      detailsWarning: runtimeState.detailsWarning,
      maskedOpenRouterApiKey: maskApiKey(openRouterApiKey),
      maskedGeminiApiKey: maskApiKey(geminiApiKey),
      preview,
      modelScores,
      effectiveScores,
      overrides,
      marked,
      applying: (await this.currentRun())?.progress ?? null,
    };
  }

  async handleMessage(
    message: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    const type = message.type as string;

    switch (type) {
      case 'GET_STATE': {
        const state = await this.getStatusAndPreview();
        return { ok: true, state };
      }

      case 'GET_MAP_DATA': {
        const settings = await this.store.getSettings();
        // The map keys everything by video id, so a video listed twice counts once.
        const videos = Array.from(
          new Map((await this.store.getVideos()).map((v) => [v.id, v])).values()
        );
        const videoIds = new Set(videos.map((v) => v.id));
        const source = await embeddingSource(this.store);
        const data: MapData = {
          videos,
          scores: await this.store.getEffectiveScores(settings.goals),
          marked: (await this.store.getMarked()).filter((id) => videoIds.has(id)),
          settings: {
            goals: settings.goals,
            relevanceThreshold: settings.relevanceThreshold,
            inspiringThreshold: settings.inspiringThreshold,
            funThreshold: settings.funThreshold,
          },
          embeddingProvider: source.provider,
          embeddingModel: source.models[0],
          hasApiKey: Boolean(source.apiKey),
          ...storedVectors(videos, await this.store.getEmbeddingCache(), source.models),
        };
        return { ok: true, data };
      }

      case 'EMBED_BATCH': {
        try {
          const result = await embedNextBatch(this.store, this.client.getFetchFn());
          return { ok: true, ...result };
        } catch (err) {
          return {
            ok: false,
            error: err instanceof Error ? err.message : String(err),
            rateLimited: err instanceof EmbeddingError && err.status === 429,
          };
        }
      }

      case 'READ_LIST': {
        // Counted before the check, so that an apply cannot start in between.
        this.reading++;
        try {
          // The list read from the page may still have videos that the apply is removing.
          return (await this.currentRun()) ? await this.refuse(APPLY_RUNNING) : await this.readList();
        } finally {
          this.reading--;
        }
      }

      case 'SCORE_PENDING': {
        const currentRuntime = await this.store.getRuntimeState();
        if (currentRuntime.isScoring && this.scoringAbortController) {
          const state = await this.getStatusAndPreview();
          return { ok: true, state };
        }
        await this.store.saveRuntimeState({
          lastError: undefined,
          rateLimited: false,
        });
        const videos = await this.store.getVideos();
        const settings = await this.store.getSettings();
        if (settings.goals.length === 0) {
          const lastError =
            'Please add at least one goal in Options before scoring.';
          await this.store.saveRuntimeState({ lastError });
          const state = await this.getStatusAndPreview();
          return { ok: false, error: lastError, state };
        }

        // Clear any previous unscored markers before an explicit user-triggered Score Pending run
        // so videos that failed due to transient network/model issues can be scored.
        await this.store.clearUnscored();

        await this.store.saveRuntimeState({ isScoring: true });
        this.messenger.broadcastEvent({
          type: 'SCORING_PROGRESS_EVENT',
          progress: { isScoring: true },
        });

        this.scoringAbortController = new AbortController();
        const signal = this.scoringAbortController.signal;

        try {
          const res = await runScoringJob({
            videos,
            goals: settings.goals,
            store: this.store,
            client: this.client,
            signal,
            onProgress: (progress: ScoringRunProgress) => {
              this.messenger.broadcastEvent({
                type: 'SCORING_PROGRESS_EVENT',
                progress,
              });
            },
          });
          const wasStopped = signal.aborted;
          await this.store.saveRuntimeState({
            isScoring: false,
            rateLimited: res.rateLimited,
            lastError: wasStopped ? 'Scoring stopped by user.' : res.error,
          });
          const state = await this.getStatusAndPreview();
          this.messenger.broadcastEvent({
            type: 'SCORING_PROGRESS_EVENT',
            progress: {
              isScoring: false,
              error: wasStopped ? 'Scoring stopped by user.' : res.error,
            },
          });
          return { ok: true, result: res, state };
        } catch (err) {
          let lastError: string;
          if (signal.aborted) {
            lastError = 'Scoring stopped by user.';
          } else if (err instanceof MissingApiKeyError) {
            lastError = err.message;
          } else {
            lastError = err instanceof Error ? err.message : String(err);
          }
          await this.store.saveRuntimeState({
            isScoring: false,
            lastError,
          });
          const state = await this.getStatusAndPreview();
          this.messenger.broadcastEvent({
            type: 'SCORING_PROGRESS_EVENT',
            progress: { isScoring: false, error: lastError },
          });
          return { ok: false, error: lastError, state };
        } finally {
          this.scoringAbortController = null;
        }
      }

      case 'STOP_SCORING': {
        if (this.scoringAbortController) {
          this.scoringAbortController.abort();
          this.scoringAbortController = null;
        }
        await this.store.saveRuntimeState({
          isScoring: false,
          lastError: 'Scoring stopped by user.',
        });
        const state = await this.getStatusAndPreview();
        this.messenger.broadcastEvent({
          type: 'SCORING_PROGRESS_EVENT',
          progress: { isScoring: false, error: 'Scoring stopped by user.' },
        });
        return { ok: true, state };
      }

      case 'BUILD_PREVIEW': {
        const settings = await this.store.getSettings();
        let changed = false;
        if (typeof message.mode === 'string') {
          settings.mode = message.mode as MoodMode;
          changed = true;
        }
        if (typeof message.queuePriority === 'string') {
          settings.queuePriority = message.queuePriority as QueuePriority;
          changed = true;
        } else if (typeof message.priority === 'string') {
          settings.queuePriority = message.priority as QueuePriority;
          changed = true;
        }
        if (changed) {
          await this.store.saveSettings(settings);
        }
        const state = await this.getStatusAndPreview();
        return { ok: true, state };
      }

      case 'CHANGE_PRIORITY': {
        const priority = (message.priority ?? message.queuePriority) as QueuePriority;
        const state = await this.changePriority(priority);
        return { ok: true, state };
      }

      case 'SAVE_OVERRIDE': {
        const videoId = message.videoId as string;
        const override = (message.override as Override | null) ?? null;
        await this.store.setOverride(videoId, override);
        const state = await this.getStatusAndPreview();
        return { ok: true, state };
      }

      case 'CLEAR_OVERRIDE': {
        const videoId = message.videoId as string;
        await this.store.setOverride(videoId, null);
        const state = await this.getStatusAndPreview();
        return { ok: true, state };
      }

      case 'SET_MARKED': {
        const listed = await this.store.setMarked(String(message.videoId), message.marked === true);
        if (!listed) return this.refuse('This video is no longer in your Watch Later list.');
        return { ok: true, state: await this.getStatusAndPreview() };
      }

      case 'SAVE_SETTINGS': {
        const nextSettings = message.settings as Settings;
        await this.store.saveSettings(nextSettings);
        if (typeof message.newApiKey === 'string' && message.newApiKey.trim()) {
          const provider = (message.provider as ScoringProvider) || nextSettings.provider;
          await this.store.setApiKey(message.newApiKey.trim(), provider);
        }
        await this.store.saveRuntimeState({
          lastError: undefined,
          rateLimited: false,
        });
        const state = await this.getStatusAndPreview();
        return { ok: true, state };
      }

      case 'SAVE_YOUTUBE_KEY': {
        await this.store.setYouTubeApiKey(String(message.apiKey ?? ''));
        await this.store.saveRuntimeState({ detailsWarning: undefined });
        return { ok: true, state: await this.getStatusAndPreview() };
      }

      case 'TEST_YOUTUBE_KEY': {
        const key = await this.store.getYouTubeApiKey();
        if (!key) return { ok: false, error: 'Add a YouTube API key first.' };
        try {
          await testYouTubeKey(this.client.getFetchFn(), key);
          await this.store.saveRuntimeState({ detailsWarning: undefined });
          return { ok: true };
        } catch (err) {
          return { ok: false, error: err instanceof Error ? err.message : String(err) };
        }
      }

      case 'TEST_API_KEY': {
        const settings = await this.store.getSettings();
        let provider = message.provider as ScoringProvider | undefined;
        let candidateRaw =
          typeof message.apiKey === 'string' && message.apiKey.trim()
            ? message.apiKey
            : await this.store.getActiveApiKey();
        const key = candidateRaw.trim();
        if (!key) {
          return { ok: false, error: 'No API key configured.' };
        }

        if (!provider) {
          provider = key.startsWith('AIzaSy') ? 'gemini' : (settings.provider || 'openrouter');
        }

        try {
          if (provider === 'gemini') {
            const r = await fetch(
              `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(key)}`,
              {
                method: 'GET',
                credentials: 'omit',
              }
            );
            const bodyText = await r.text();
            if (!r.ok) {
              return {
                ok: false,
                error: `Google Gemini rejected key (${maskApiKey(key)}, length ${key.length}) with HTTP ${r.status}: ${bodyText}`,
              };
            }
            await this.store.saveRuntimeState({ lastError: undefined });
            let availableModels: string[] = [];
            try {
              const data = JSON.parse(bodyText) as {
                models?: Array<{
                  name?: string;
                  supportedGenerationMethods?: string[];
                }>;
              };
              if (Array.isArray(data.models)) {
                availableModels = data.models
                  .filter((m) =>
                    m.supportedGenerationMethods?.includes('generateContent')
                  )
                  .map((m) => (m.name || '').replace(/^models\//, ''))
                  .filter((m) => Boolean(m) && !LEGACY_REMOVED_MODELS.has(m));
              }
            } catch {
              // ignore parse errors
            }
            const infoSuffix =
              availableModels.length > 0
                ? ` — Active models: ${availableModels.slice(0, 3).join(', ')}`
                : '';
            return {
              ok: true,
              info: `(${maskApiKey(key)}, length ${key.length})${infoSuffix}`,
              availableModels,
            };
          } else {
            const r = await fetch('https://openrouter.ai/api/v1/key', {
              method: 'GET',
              credentials: 'omit',
              headers: {
                Authorization: `Bearer ${key}`,
              },
            });
            const bodyText = await r.text();
            if (!r.ok) {
              return {
                ok: false,
                error: `OpenRouter rejected key (${maskApiKey(key)}, length ${key.length}) with HTTP ${r.status}: ${bodyText}`,
              };
            }
            await this.store.saveRuntimeState({ lastError: undefined });
            return { ok: true, info: `(${maskApiKey(key)}, length ${key.length})` };
          }
        } catch (err) {
          return {
            ok: false,
            error: err instanceof Error ? err.message : String(err),
          };
        }
      }

      case 'GOAL_COPILOT_MESSAGE': {
        const settings = await this.store.getSettings();
        const provider = (message.provider as ScoringProvider) || settings.provider || 'openrouter';
        const key = await this.store.getActiveApiKey();
        if (!key) {
          const providerLabel = provider === 'gemini' ? 'Google Gemini' : 'OpenRouter';
          return {
            ok: false,
            error: `No ${providerLabel} API key configured. Please configure your key in Options.`,
          };
        }
        const defaultModel = provider === 'gemini' ? 'gemini-2.5-flash' : 'google/gemini-2.5-flash';
        const model = settings.primaryModel || defaultModel;
        const currentGoals = Array.isArray(message.currentGoals)
          ? (message.currentGoals as Goal[])
          : settings.goals;
        const userMessage =
          typeof message.message === 'string' ? message.message : '';
        const history = Array.isArray(message.history)
          ? (message.history as GoalCopilotMessage[])
          : [];

        // The switch on the page counts at once, even before it is saved.
        const zdr = settings.requireZdr || message.requireZdr === true;
        try {
          const data = await generateGoalCopilotReply({
            client: this.client,
            apiKey: key,
            model,
            currentGoals,
            userMessage,
            history,
            provider,
            zdr,
          });
          return { ok: true, data };
        } catch (err) {
          const error = err instanceof Error ? err.message : String(err);
          const noZdrProvider =
            zdr && err instanceof ModelUnavailableError && err.status === 404;
          return { ok: false, error: noZdrProvider ? `${ZDR_HINT} ${error}` : error };
        }
      }

      case 'GOAL_SUGGEST_MESSAGE': {
        const settings = await this.store.getSettings();
        const provider = settings.provider;
        const apiKey = await this.store.getActiveApiKey();
        if (!apiKey) {
          return { ok: false, error: 'No API key configured. Add one under AI and models.' };
        }
        const videos = Array.from(
          new Map((await this.store.getVideos()).map((v) => [v.id, v])).values()
        );
        if (videos.length === 0) {
          return {
            ok: false,
            error: 'No videos collected yet. Press Read Watch Later List in the side panel.',
          };
        }
        const models = [...new Set([settings.primaryModel, ...settings.fallbackModels])].filter(
          (m) => isModelCompatibleWithProvider(m, provider)
        );
        try {
          const data = await suggestGoalsFromList({
            client: this.client,
            apiKey,
            models,
            videos,
            currentGoals: Array.isArray(message.currentGoals)
              ? (message.currentGoals as Goal[])
              : settings.goals,
            exclude: Array.isArray(message.exclude) ? (message.exclude as string[]) : [],
            provider,
            zdr: settings.requireZdr || message.requireZdr === true,
          });
          return { ok: true, data };
        } catch (err) {
          return { ok: false, error: err instanceof Error ? err.message : String(err) };
        }
      }

      case 'APPLY_QUEUE': {
        if (this.run) return this.refuse(APPLY_RUNNING);
        if (this.reading > 0) return this.refuse('The list is being read. Apply when it is done.');
        const run: ApplyRun = { progress: { completedMoves: 0, totalMoves: 0, skippedVideoIds: [] } };
        this.run = run;
        let outcome: { ok: boolean; error?: string; applyResult?: ApplyResult };
        try {
          if (await this.runBeforeRestart()) {
            outcome = { ok: false, error: APPLY_RUNNING };
          } else {
            const confirmed = Array.isArray(message.removeVideoIds) ? message.removeVideoIds : [];
            outcome = await this.applyQueue(confirmed, run);
          }
        } finally {
          // If this cannot be saved, the next check finds out from the tab that it ended.
          if (run.tabId !== undefined) await this.store.saveApplyRun(null).catch(() => {});
          this.run = null;
        }
        if (outcome.applyResult) {
          this.messenger.broadcastEvent({
            type: 'APPLY_ENDED_EVENT',
            applyResult: outcome.applyResult,
          });
        }
        return { ...outcome, state: await this.getStatusAndPreview() };
      }

      case 'APPLY_ENDED': {
        // Needed only if the background was restarted and no longer waits for the answer.
        if (this.run || !(await this.store.getApplyRun())) return { ok: true };
        const { applyResult } = await this.saveApplyOutcome(
          message.response as Record<string, unknown>
        );
        await this.store.saveApplyRun(null);
        if (applyResult) {
          this.messenger.broadcastEvent({ type: 'APPLY_ENDED_EVENT', applyResult });
        }
        return { ok: true };
      }

      case 'IS_MARKED':
        return { ok: true, marked: await this.store.isMarked(String(message.videoId)) };

      case 'CANCEL_APPLY': {
        const run = await this.currentRun();
        if (run?.tabId === undefined) return { ok: false, error: 'No apply is running.' };
        const resp = await this.askTab(run.tabId, 'CONTENT_CANCEL_APPLY');
        if (resp?.ok) return { ok: true };
        return {
          ok: false,
          error:
            'The cancel did not reach the Watch Later tab, so the apply may still be running. Close that tab to stop it.',
        };
      }

      case 'APPLY_PROGRESS_EVENT': {
        const progress = message.progress as ApplyProgressEvent;
        // Saved at once, so that an interrupted apply does not lose track of it.
        if (progress.removedVideoId) {
          await this.store.forgetRemoved([progress.removedVideoId]);
        }
        if (this.run) {
          this.run.progress = progress;
        } else {
          const saved = await this.store.getApplyRun();
          if (saved) await this.store.saveApplyRun({ ...saved, progress });
        }
        this.messenger.broadcastEvent({
          type: 'APPLY_PROGRESS_EVENT',
          progress,
        });
        return { ok: true };
      }

      default:
        return { ok: false, error: `Unknown message type: ${type}` };
    }
  }
}

