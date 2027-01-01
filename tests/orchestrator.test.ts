import { describe, it, expect, vi } from 'vitest';
import { BackgroundOrchestrator, TabMessenger } from '../src/background/orchestrator';
import { ScoreStore, StorageLike } from '../src/background/storage';
import { OpenRouterClient } from '../src/background/openrouter';
import { defaultSettings, Video } from '../src/core';

function createMockStorage(): StorageLike {
  const data: Record<string, unknown> = {};
  return {
    async get(keys) {
      if (!keys) return { ...data };
      if (typeof keys === 'string') return { [keys]: data[keys] };
      if (Array.isArray(keys)) {
        const res: Record<string, unknown> = {};
        for (const k of keys) res[k] = data[k];
        return res;
      }
      return { ...data };
    },
    async set(items) {
      Object.assign(data, items);
    },
  };
}

const sampleVideos: Video[] = [
  {
    id: 'v1',
    title: 'Rust Async',
    channel: 'Ch1',
    durationSeconds: 600,
    descriptionExcerpt: '',
    position: 1,
  },
  {
    id: 'v2',
    title: 'Comedy Sketch',
    channel: 'Ch2',
    durationSeconds: 300,
    descriptionExcerpt: '',
    position: 2,
  },
];

describe('7.1 Background orchestrator message handlers', () => {
  it('orchestrates READ_LIST, SCORE_PENDING, BUILD_PREVIEW, SAVE_OVERRIDE, CLEAR_OVERRIDE, APPLY_QUEUE, and CANCEL_APPLY', async () => {
    const store = new ScoreStore(createMockStorage());
    await store.saveSettings({
      ...defaultSettings,
      goals: [{ id: 'g1', name: 'Rust', description: 'Learn Rust', weight: 1 }],
    });
    await store.setApiKey('sk-or-v1-secret1234');

    const fetchMock = vi.fn(async () => {
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify([
                  { id: 'v1', theme: 'rust', relevance: { g1: 8 }, inspiring: 2, fun: 3 },
                  { id: 'v2', theme: 'comedy', relevance: { g1: 1 }, inspiring: 2, fun: 4 },
                ]),
              },
            },
          ],
        }),
        { status: 200 }
      );
    });

    const client = new OpenRouterClient({
      fetchFn: fetchMock as unknown as typeof fetch,
      minIntervalMs: 0,
    });

    const broadcastEvents: Array<Record<string, unknown>> = [];
    const tabCalls: Array<Record<string, unknown>> = [];

    const messenger: TabMessenger = {
      async sendToActiveTab(msg) {
        tabCalls.push(msg);
        if (msg.type === 'CONTENT_READ_LIST') {
          return { ok: true, videos: sampleVideos };
        }
        if (msg.type === 'CONTENT_APPLY_QUEUE') {
          return {
            ok: true,
            result: {
              completedMoves: (msg.queueVideoIds as string[]).length,
              totalMoves: (msg.queueVideoIds as string[]).length,
              skippedVideoIds: [],
              cancelled: false,
            },
          };
        }
        return { ok: true };
      },
      sendToTab: async () => ({ ok: true }), broadcastEvent(msg) {
        broadcastEvents.push(msg);
      },
    };

    const orchestrator = new BackgroundOrchestrator(store, client, messenger);

    // 1. READ_LIST
    const readRes = await orchestrator.handleMessage({ type: 'READ_LIST' });
    expect(readRes.ok).toBe(true);
    const stateAfterRead = readRes.state as {
      videos: Video[];
      pendingCount: number;
      maskedApiKey: string;
    };
    expect(stateAfterRead.videos).toHaveLength(2);
    expect(stateAfterRead.pendingCount).toBe(2);
    expect(stateAfterRead.maskedApiKey).toContain('••••••••');
    expect(stateAfterRead.maskedApiKey).not.toContain('secret');

    // 2. SCORE_PENDING
    const scoreRes = await orchestrator.handleMessage({ type: 'SCORE_PENDING' });
    expect(scoreRes.ok).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const stateAfterScore = scoreRes.state as {
      scoredCount: number;
      pendingCount: number;
      preview: { queue: Array<{ video: Video }> };
    };
    expect(stateAfterScore.scoredCount).toBe(2);
    expect(stateAfterScore.pendingCount).toBe(0);
    // Only v1 is above threshold initially (v2 has fun=4 < 6, rel=1 < 5)
    expect(stateAfterScore.preview.queue.map((q) => q.video.id)).toEqual([
      'v1',
    ]);

    // 3. SAVE_OVERRIDE: raise v2's fun score from 4 to 9 -> v2 becomes eligible for fun slot without rescoring
    const overrideRes = await orchestrator.handleMessage({
      type: 'SAVE_OVERRIDE',
      videoId: 'v2',
      override: { fun: 9 },
    });
    expect(overrideRes.ok).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1); // No additional OpenRouter requests
    const stateAfterOverride = overrideRes.state as {
      preview: { queue: Array<{ video: Video }> };
    };
    expect(stateAfterOverride.preview.queue.map((q) => q.video.id)).toEqual([
      'v1',
      'v2',
    ]);

    // 4. BUILD_PREVIEW with mode switch (Chill) rebuilds without rescoring
    const modeRes = await orchestrator.handleMessage({
      type: 'BUILD_PREVIEW',
      mode: 'Chill',
    });
    expect(modeRes.ok).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // 5. APPLY_QUEUE
    const applyRes = await orchestrator.handleMessage({ type: 'APPLY_QUEUE' });
    expect(applyRes.ok).toBe(true);
    expect(tabCalls.some((c) => c.type === 'CONTENT_APPLY_QUEUE')).toBe(true);

    // 6. CLEAR_OVERRIDE: reverts v2 to fun=4, removing it from the queue
    const clearRes = await orchestrator.handleMessage({
      type: 'CLEAR_OVERRIDE',
      videoId: 'v2',
    });
    expect(clearRes.ok).toBe(true);
    const stateAfterClear = clearRes.state as {
      preview: { queue: Array<{ video: Video }> };
    };
    expect(stateAfterClear.preview.queue.map((q) => q.video.id)).toEqual([
      'v1',
    ]);

    // 7. CANCEL_APPLY: the apply is over, so there is nothing to cancel
    const cancelRes = await orchestrator.handleMessage({
      type: 'CANCEL_APPLY',
    });
    expect(cancelRes).toMatchObject({ ok: false, error: 'No apply is running.' });
  });

  it('handles STOP_SCORING to cancel an in-progress scoring job and reset stuck isScoring state', async () => {
    const store = new ScoreStore(createMockStorage());
    await store.saveSettings({
      ...defaultSettings,
      goals: [{ id: 'g1', name: 'Rust', description: 'Learn Rust', weight: 1 }],
    });
    await store.setApiKey('sk-or-v1-secret1234');
    await store.saveVideos(sampleVideos);

    // Simulate a slow fetch that can be aborted
    const fetchMock = vi.fn(
      (_url: string, init?: RequestInit) =>
        new Promise<Response>((resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            const err = new Error('Aborted');
            err.name = 'AbortError';
            reject(err);
          });
        })
    );

    const client = new OpenRouterClient({
      fetchFn: fetchMock as unknown as typeof fetch,
      minIntervalMs: 0,
    });

    const orchestrator = new BackgroundOrchestrator(store, client);

    // Start scoring asynchronously (will hang waiting on fetchMock)
    const scorePromise = orchestrator.handleMessage({ type: 'SCORE_PENDING' });
    // Let SCORE_PENDING reach the fetch call
    await new Promise((r) => setTimeout(r, 10));

    // Send STOP_SCORING
    const stopRes = await orchestrator.handleMessage({ type: 'STOP_SCORING' });
    expect(stopRes.ok).toBe(true);
    const stopState = stopRes.state as { isScoring: boolean; lastError?: string };
    expect(stopState.isScoring).toBe(false);
    expect(stopState.lastError).toBe('Scoring stopped by user.');

    // The in-flight scorePromise should resolve safely
    const scoreResult = await scorePromise;
    expect(scoreResult.ok).toBe(true);

    // Also test clearing an orphaned stuck isScoring state (e.g. after crash/reload)
    await store.saveRuntimeState({ isScoring: true, lastError: undefined });
    const stuckStateBefore = await orchestrator.getStatusAndPreview();
    expect(stuckStateBefore.isScoring).toBe(true);

    const unstickRes = await orchestrator.handleMessage({ type: 'STOP_SCORING' });
    expect(unstickRes.ok).toBe(true);
    const unstuckState = unstickRes.state as { isScoring: boolean };
    expect(unstuckState.isScoring).toBe(false);
  });

  it('stores and loads queuePriority in settings with default "relevance"', async () => {
    const store = new ScoreStore(createMockStorage());
    const initialSettings = await store.getSettings();
    expect(initialSettings.queuePriority).toBe('relevance');

    await store.saveSettings({
      ...initialSettings,
      queuePriority: 'most_recent_published',
    });

    const updated = await store.getSettings();
    expect(updated.queuePriority).toBe('most_recent_published');
  });

  it('changePriority immediately rebuilds preview without re-scoring or calling LLM APIs', async () => {
    const store = new ScoreStore(createMockStorage());
    await store.saveSettings({
      ...defaultSettings,
      queuePriority: 'relevance',
      goals: [{ id: 'g1', name: 'Rust', description: 'Rust', weight: 1 }],
    });

    const videos: Video[] = [
      {
        id: 'v_old_high',
        title: 'Old High',
        channel: 'Ch1',
        durationSeconds: 300,
        descriptionExcerpt: '',
        position: 1,
        publishedAt: 1000,
      },
      {
        id: 'v_new_high',
        title: 'New High',
        channel: 'Ch2',
        durationSeconds: 300,
        descriptionExcerpt: '',
        position: 2,
        publishedAt: 9999,
      },
    ];
    await store.saveVideos(videos);

    // Save valid scores (v_old_high: 10, v_new_high: 9)
    await store.saveScores(
      [
        { id: 'v_old_high', theme: 't', relevance: { g1: 10 }, inspiring: 2, fun: 2 },
        { id: 'v_new_high', theme: 't', relevance: { g1: 9 }, inspiring: 2, fun: 2 },
      ],
      [{ id: 'g1', name: 'Rust', description: 'Rust', weight: 1 }]
    );

    const fetchMock = vi.fn();
    const client = new OpenRouterClient({
      fetchFn: fetchMock as unknown as typeof fetch,
      minIntervalMs: 0,
    });
    const orchestrator = new BackgroundOrchestrator(store, client);

    // Initial preview with 'relevance': v_old_high (score 10) first
    const initialState = await orchestrator.getStatusAndPreview();
    expect(initialState.preview?.queue[0].video.id).toBe('v_old_high');

    // Call changePriority('most_recent_published')
    const newState = await orchestrator.changePriority('most_recent_published');

    // LLM client was NOT called
    expect(fetchMock).toHaveBeenCalledTimes(0);

    // Preview immediately updated: v_new_high (newer publishedAt) first
    expect(newState.preview?.queue[0].video.id).toBe('v_new_high');
    expect(newState.settings.queuePriority).toBe('most_recent_published');

    // Also verify handleMessage({ type: 'CHANGE_PRIORITY' })
    const msgRes = await orchestrator.handleMessage({
      type: 'CHANGE_PRIORITY',
      priority: 'relevance',
    });
    expect(msgRes.ok).toBe(true);
    const msgState = msgRes.state as typeof newState;
    expect(msgState.preview?.queue[0].video.id).toBe('v_old_high');
  });

  it('TEST_API_KEY handles Gemini and OpenRouter providers', async () => {
    const store = new ScoreStore(createMockStorage());
    const orchestrator = new BackgroundOrchestrator(store);

    const originalFetch = globalThis.fetch;
    const fetchCalls: Array<{ url: string; headers?: HeadersInit }> = [];

    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      fetchCalls.push({ url: String(input), headers: init?.headers });
      return new Response('{"ok": true}', { status: 200 });
    }) as unknown as typeof fetch;

    try {
      // Test Gemini key
      const geminiRes = await orchestrator.handleMessage({
        type: 'TEST_API_KEY',
        apiKey: 'AIzaSyTestKey123',
        provider: 'gemini',
      });
      expect(geminiRes.ok).toBe(true);
      expect(fetchCalls[0].url).toContain('generativelanguage.googleapis.com');
      expect(fetchCalls[0].url).toContain('key=AIzaSyTestKey123');

      // Test OpenRouter key
      const openRouterRes = await orchestrator.handleMessage({
        type: 'TEST_API_KEY',
        apiKey: 'sk-or-v1-my-key',
        provider: 'openrouter',
      });
      expect(openRouterRes.ok).toBe(true);
      expect(fetchCalls[1].url).toBe('https://openrouter.ai/api/v1/key');
      expect((fetchCalls[1].headers as Record<string, string>)?.['Authorization']).toBe(
        'Bearer sk-or-v1-my-key'
      );
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('GOAL_COPILOT_MESSAGE delegates to active provider and model', async () => {
    const store = new ScoreStore(createMockStorage());
    await store.setGeminiApiKey('AIzaSyGeminiCopilotKey');
    await store.saveSettings({
      ...defaultSettings,
      provider: 'gemini',
      primaryModel: 'gemini-2.5-flash',
      goals: [{ id: 'g1', name: 'Rust', description: 'Rust programming', weight: 1 }],
    });

    let calledProvider: string | undefined;
    const clientMock = {
      chatCompletion: vi.fn(async (params: any) => {
        calledProvider = params.provider;
        return JSON.stringify({
          reply: 'Great choice focusing on Rust!',
        });
      }),
    } as unknown as OpenRouterClient;

    const orchestrator = new BackgroundOrchestrator(store, clientMock);

    const res = await orchestrator.handleMessage({
      type: 'GOAL_COPILOT_MESSAGE',
      message: 'Help me adjust my goals',
    });

    expect(res.ok).toBe(true);
    expect(calledProvider).toBe('gemini');
  });
});

