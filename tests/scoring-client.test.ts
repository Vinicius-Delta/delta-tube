import { describe, it, expect, vi } from 'vitest';
import { Goal, Video } from '../src/core';
import { ScoreStore, StorageLike } from '../src/background/storage';
import {
  MissingApiKeyError,
  OpenRouterClient,
  runScoringJob,
  generateGoalCopilotReply,
} from '../src/background/openrouter';

function createMockStorage(): StorageLike {
  const data: Record<string, unknown> = {};
  return {
    async get(keys) {
      if (!keys) return { ...data };
      if (typeof keys === 'string') {
        return { [keys]: data[keys] };
      }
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

function makeVideos(count: number, startIdx = 1): Video[] {
  const list: Video[] = [];
  for (let i = 0; i < count; i++) {
    const idx = startIdx + i;
    list.push({
      id: `v${idx}`,
      title: `Title ${idx}`,
      channel: `Channel ${idx}`,
      durationSeconds: 600,
      descriptionExcerpt: `Desc ${idx}`,
      position: idx,
    });
  }
  return list;
}

const baseGoals: Goal[] = [
  { id: 'g1', name: 'Rust', description: 'Learn Rust', weight: 1 },
];

describe('5.1 Score cache and override store', () => {
  it('Rescoring after adding videos: when 100 videos are cached and 3 new videos are added, only the 3 new videos are pending', async () => {
    const store = new ScoreStore(createMockStorage());
    const initial100 = makeVideos(100, 1);

    await store.saveScores(
      initial100.map((v) => ({
        id: v.id,
        theme: 'rust',
        relevance: { g1: 7 },
        inspiring: 3,
        fun: 5,
      })),
      baseGoals
    );

    const added3 = makeVideos(3, 101);
    const all103 = [...initial100, ...added3];

    const pending = await store.getPendingVideos(all103, baseGoals);
    expect(pending.map((v) => v.id)).toEqual(['v101', 'v102', 'v103']);
  });

  it('Goals edited: adding a new goal marks all cached records stale so all videos are pending again, while preserving overrides', async () => {
    const store = new ScoreStore(createMockStorage());
    const videos = makeVideos(5, 1);

    await store.saveScores(
      videos.map((v) => ({
        id: v.id,
        theme: 'rust',
        relevance: { g1: 8 },
        inspiring: 3,
        fun: 4,
      })),
      baseGoals
    );
    await store.setOverride('v1', { fun: 9, relevance: { g1: 10 } });

    const newGoals: Goal[] = [
      ...baseGoals,
      { id: 'g2', name: 'Japanese', description: 'Learn Japanese', weight: 1 },
    ];

    const pendingAfterEdit = await store.getPendingVideos(videos, newGoals);
    expect(pendingAfterEdit).toHaveLength(5);

    // Rescore with new goals; override on v1 still takes precedence
    await store.saveScores(
      videos.map((v) => ({
        id: v.id,
        theme: 'general',
        relevance: { g1: 5, g2: 6 },
        inspiring: 3,
        fun: 3,
      })),
      newGoals
    );

    const effective = await store.getEffectiveScores(newGoals);
    expect(effective.v1.fun).toBe(9);
    expect(effective.v1.relevance.g1).toBe(10);
    expect(effective.v1.relevance.g2).toBe(6);
  });

  it('prunes deleted goal overrides when settings are saved without that goal', async () => {
    const store = new ScoreStore(createMockStorage());
    const twoGoals: Goal[] = [
      { id: 'g1', name: 'G1', description: 'D1', weight: 1 },
      { id: 'g2', name: 'G2', description: 'D2', weight: 1 },
    ];
    const settings = await store.getSettings();
    await store.saveSettings({ ...settings, goals: twoGoals });

    await store.setOverride('v1', {
      fun: 8,
      relevance: { g1: 9, g2: 7 },
    });

    // Remove g2
    await store.saveSettings({ ...settings, goals: [twoGoals[0]] });
    const overrides = await store.getAllOverrides();
    expect(overrides.v1).toEqual({
      fun: 8,
      relevance: { g1: 9 },
    });
  });
});

describe('5.2 OpenRouter client', () => {
  it('No API key configured: refuses to send any network request when key is missing', async () => {
    const fetchMock = vi.fn();
    const client = new OpenRouterClient({
      fetchFn: fetchMock as unknown as typeof fetch,
      minIntervalMs: 0,
    });

    await expect(
      client.chatCompletion({
        apiKey: '   ',
        model: 'test-model:free',
        system: 'sys',
        user: 'usr',
      })
    ).rejects.toThrow(MissingApiKeyError);

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('sends expected headers and body fields and spaces consecutive requests', async () => {
    const sleepCalls: number[] = [];
    const fetchMock = vi.fn(async () => {
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: '[]' } }],
        }),
        { status: 200 }
      );
    });

    const client = new OpenRouterClient({
      fetchFn: fetchMock as unknown as typeof fetch,
      minIntervalMs: 3000,
      sleepFn: async (ms) => {
        sleepCalls.push(ms);
      },
    });

    await client.chatCompletion({
      apiKey: 'sk-or-test-123',
      model: 'meta-llama/llama-3.3-70b-instruct:free',
      system: 'system prompt',
      user: 'user prompt',
    });

    await client.chatCompletion({
      apiKey: 'sk-or-test-123',
      model: 'meta-llama/llama-3.3-70b-instruct:free',
      system: 'system prompt 2',
      user: 'user prompt 2',
    });

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(sleepCalls.length).toBe(1);
    expect(sleepCalls[0]).toBeGreaterThan(0);

    const [url, init] = fetchMock.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    expect(url).toBe('https://openrouter.ai/api/v1/chat/completions');
    expect(init.credentials).toBe('omit');
    expect(init.headers).toEqual({
      Authorization: 'Bearer sk-or-test-123',
      'Content-Type': 'application/json',
    });

    const parsedBody = JSON.parse(init.body as string);
    expect(Object.keys(parsedBody).sort()).toEqual([
      'messages',
      'model',
      'response_format',
      'temperature',
    ]);
    expect(parsedBody.model).toBe('meta-llama/llama-3.3-70b-instruct:free');
    expect(parsedBody.response_format).toEqual({ type: 'json_object' });
  });
});

describe('5.3 Batched scoring run, retries, unscored marking, and model fallback', () => {
  it('Initial scoring of a large list: 100 unscored videos with batch size 20 sends 5 scoring requests', async () => {
    const store = new ScoreStore(createMockStorage());
    await store.setApiKey('sk-test');
    const videos = makeVideos(100, 1);

    const fetchMock = vi.fn(async (_url: string, init: RequestInit) => {
      const body = JSON.parse(init.body as string);
      const userMsg: string = body.messages[1].content;
      const batchJson = userMsg.split('Videos Batch (JSON):\n')[1];
      const batch: Array<{ id: string }> = JSON.parse(batchJson);

      const scores = batch.map((v) => ({
        id: v.id,
        theme: 'rust',
        relevance: { g1: 7 },
        inspiring: 3,
        fun: 6,
      }));

      return new Response(
        JSON.stringify({
          choices: [{ message: { content: JSON.stringify(scores) } }],
        }),
        { status: 200 }
      );
    });

    const client = new OpenRouterClient({
      fetchFn: fetchMock as unknown as typeof fetch,
      minIntervalMs: 0,
    });

    const result = await runScoringJob({
      videos,
      goals: baseGoals,
      store,
      client,
      batchSize: 20,
    });

    expect(fetchMock).toHaveBeenCalledTimes(5);
    expect(result.newlyScored).toHaveLength(100);
    expect(result.remainingPendingCount).toBe(0);
  });

  it('Malformed response for a batch & Persistently unscorable video: stores valid records, retries remaining in smaller batches down to single videos, and marks persistently unscorable video as unscored', async () => {
    const store = new ScoreStore(createMockStorage());
    await store.setApiKey('sk-test');
    const videos = makeVideos(4, 1); // v1, v2, v3, v4

    // v3 will persistently return invalid JSON / missing record even when retried alone
    const fetchMock = vi.fn(async (_url: string, init: RequestInit) => {
      const body = JSON.parse(init.body as string);
      const userMsg: string = body.messages[1].content;
      const batch: Array<{ id: string }> = JSON.parse(
        userMsg.split('Videos Batch (JSON):\n')[1]
      );

      // First full batch of 4 returns only v1 and v2; omits v3 and v4
      if (batch.length === 4) {
        return new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify([
                    { id: 'v1', theme: 't', relevance: { g1: 8 }, inspiring: 3, fun: 5 },
                    { id: 'v2', theme: 't', relevance: { g1: 7 }, inspiring: 3, fun: 5 },
                  ]),
                },
              },
            ],
          }),
          { status: 200 }
        );
      }

      // Retry batch of [v3, v4] returns malformed JSON
      if (batch.length === 2) {
        return new Response(
          JSON.stringify({
            choices: [{ message: { content: 'not valid json' } }],
          }),
          { status: 200 }
        );
      }

      // Single video retries: v4 succeeds, v3 fails
      if (batch.length === 1 && batch[0].id === 'v4') {
        return new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify([
                    { id: 'v4', theme: 't', relevance: { g1: 6 }, inspiring: 3, fun: 6 },
                  ]),
                },
              },
            ],
          }),
          { status: 200 }
        );
      }

      return new Response(
        JSON.stringify({
          choices: [{ message: { content: '{}' } }],
        }),
        { status: 200 }
      );
    });

    const client = new OpenRouterClient({
      fetchFn: fetchMock as unknown as typeof fetch,
      minIntervalMs: 0,
    });

    const result = await runScoringJob({
      videos,
      goals: baseGoals,
      store,
      client,
      batchSize: 4,
    });

    expect(result.newlyScored.map((s) => s.id).sort()).toEqual([
      'v1',
      'v2',
      'v4',
    ]);
    expect(result.markedUnscored).toEqual(['v3']);
    expect(result.remainingPendingCount).toBe(0);
  });

  it('Primary free model removed: falls back to the next configured model when primary returns model-unavailable error', async () => {
    const store = new ScoreStore(createMockStorage());
    await store.setApiKey('sk-test');
    const videos = makeVideos(2, 1);

    const modelsTried: string[] = [];
    const fetchMock = vi.fn(async (_url: string, init: RequestInit) => {
      const body = JSON.parse(init.body as string);
      modelsTried.push(body.model);

      if (body.model === 'dead-model:free') {
        return new Response('Model not found', { status: 404 });
      }

      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify([
                  { id: 'v1', theme: 'rust', relevance: { g1: 8 }, inspiring: 3, fun: 5 },
                  { id: 'v2', theme: 'rust', relevance: { g1: 7 }, inspiring: 3, fun: 6 },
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

    const result = await runScoringJob({
      videos,
      goals: baseGoals,
      store,
      client,
      primaryModel: 'dead-model:free',
      fallbackModels: ['backup-model:free'],
    });

    expect(modelsTried).toEqual(['dead-model:free', 'backup-model:free']);
    expect(result.newlyScored).toHaveLength(2);
  });
});

describe('5.4 Rate-limit handling', () => {
  it('Daily limit reached mid-run: stops after 3 of 5 batches on 429, keeps records from the 3 batches, and reports remaining unscored count', async () => {
    const store = new ScoreStore(createMockStorage());
    await store.setApiKey('sk-test');
    const videos = makeVideos(100, 1);

    let callCount = 0;
    const fetchMock = vi.fn(async (_url: string, init: RequestInit) => {
      callCount++;
      if (callCount === 4) {
        return new Response('Rate limit exceeded', { status: 429 });
      }

      const body = JSON.parse(init.body as string);
      const userMsg: string = body.messages[1].content;
      const batch: Array<{ id: string }> = JSON.parse(
        userMsg.split('Videos Batch (JSON):\n')[1]
      );
      const scores = batch.map((v) => ({
        id: v.id,
        theme: 'rust',
        relevance: { g1: 7 },
        inspiring: 3,
        fun: 6,
      }));

      return new Response(
        JSON.stringify({
          choices: [{ message: { content: JSON.stringify(scores) } }],
        }),
        { status: 200 }
      );
    });

    const client = new OpenRouterClient({
      fetchFn: fetchMock as unknown as typeof fetch,
      minIntervalMs: 0,
    });

    const result = await runScoringJob({
      videos,
      goals: baseGoals,
      store,
      client,
      batchSize: 20,
    });

    expect(callCount).toBe(4);
    expect(result.rateLimited).toBe(true);
    expect(result.newlyScored).toHaveLength(60);
    expect(result.remainingPendingCount).toBe(40);

    const cachedValid = await store.getValidScores(baseGoals);
    expect(Object.keys(cachedValid)).toHaveLength(60);
  });

  describe('generateGoalCopilotReply', () => {
    it('parses valid JSON response with proposedGoals and preserves existing goal IDs', async () => {
      const fetchMock = vi.fn(async () => {
        return new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    reply: 'Adjusted weights to focus 70% on Rust and added Game Dev.',
                    proposedGoals: [
                      {
                        id: 'g1',
                        name: 'Rust Systems',
                        description: 'Advanced systems programming',
                        weight: 2.33,
                      },
                      {
                        id: 'g2',
                        name: 'Indie Game Dev',
                        description: 'Devlogs and engine architecture',
                        weight: 1.0,
                      },
                    ],
                  }),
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

      const result = await generateGoalCopilotReply({
        client,
        apiKey: 'test-key',
        model: 'primary-model',
        currentGoals: baseGoals,
        userMessage: 'Make Rust 70% and add Game Dev 30%',
      });

      expect(result.reply).toContain('Adjusted weights');
      expect(result.proposedGoals).toHaveLength(2);
      expect(result.proposedGoals![0].id).toBe('g1');
      expect(result.proposedGoals![0].weight).toBe(2.33);
      expect(result.proposedGoals![1].name).toBe('Indie Game Dev');
    });

    it('handles markdown code fences and handles non-JSON fallback smoothly', async () => {
      const fetchMock = vi.fn(async () => {
        return new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: '```json\n{"reply": "I recommend keeping 2 goals."}\n```',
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

      const result = await generateGoalCopilotReply({
        client,
        apiKey: 'test-key',
        model: 'primary-model',
        currentGoals: baseGoals,
        userMessage: 'Any suggestions?',
      });

      expect(result.reply).toBe('I recommend keeping 2 goals.');
      expect(result.proposedGoals).toBeUndefined();
    });
  });
});

