import { describe, it, expect, vi } from 'vitest';
import {
  OpenRouterClient,
  OPENROUTER_URL,
  GEMINI_OPENAI_URL,
  runScoringJob,
  MissingApiKeyError,
  ModelUnavailableError,
  RateLimitError,
  isModelCompatibleWithProvider,
} from '../src/background/openrouter';
import { ScoreStore, StorageLike } from '../src/background/storage';
import { Goal, Video, defaultSettings } from '../src/core';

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

describe('OpenRouterClient Google Gemini Compatibility', () => {
  it('routes to GEMINI_OPENAI_URL when provider is gemini', async () => {
    let capturedUrl = '';
    let capturedHeaders: Record<string, string> = {};

    const mockFetch = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      capturedUrl = String(url);
      capturedHeaders = (init?.headers as Record<string, string>) ?? {};
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: '{"scores": []}' } }],
        }),
        { status: 200 }
      );
    });

    const client = new OpenRouterClient({
      fetchFn: mockFetch as unknown as typeof fetch,
      minIntervalMs: 0,
    });

    const res = await client.chatCompletion({
      apiKey: 'AIzaSyTestGeminiKey',
      model: 'gemini-2.5-flash',
      system: 'system prompt',
      user: 'user prompt',
      provider: 'gemini',
    });

    expect(capturedUrl).toBe(GEMINI_OPENAI_URL);
    expect(capturedHeaders['Authorization']).toBe('Bearer AIzaSyTestGeminiKey');
    expect(capturedHeaders['Content-Type']).toBe('application/json');
    expect(res).toBe('{"scores": []}');
  });

  it('routes to OPENROUTER_URL when provider is openrouter', async () => {
    let capturedUrl = '';

    const mockFetch = vi.fn(async (url: string | URL | Request) => {
      capturedUrl = String(url);
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: '{"scores": []}' } }],
        }),
        { status: 200 }
      );
    });

    const client = new OpenRouterClient({
      fetchFn: mockFetch as unknown as typeof fetch,
      minIntervalMs: 0,
    });

    await client.chatCompletion({
      apiKey: 'sk-or-v1-testkey',
      model: 'openrouter/free',
      system: 'sys',
      user: 'usr',
      provider: 'openrouter',
    });

    expect(capturedUrl).toBe(OPENROUTER_URL);
  });

  it('auto-detects Gemini provider from key starting with AIzaSy', async () => {
    let capturedUrl = '';

    const mockFetch = vi.fn(async (url: string | URL | Request) => {
      capturedUrl = String(url);
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: '{"ok": true}' } }],
        }),
        { status: 200 }
      );
    });

    const client = new OpenRouterClient({
      fetchFn: mockFetch as unknown as typeof fetch,
      minIntervalMs: 0,
    });

    await client.chatCompletion({
      apiKey: 'AIzaSyAutoDetectKey',
      model: 'gemini-2.5-flash',
      system: 'sys',
      user: 'usr',
    });

    expect(capturedUrl).toBe(GEMINI_OPENAI_URL);
  });

  it('uses 4100ms pacing for Gemini and 3100ms for OpenRouter by default', async () => {
    const sleepSpy = vi.fn(async (_ms: number) => {});
    const mockFetch = vi.fn(async () => {
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: 'ok' } }],
        }),
        { status: 200 }
      );
    });

    const client = new OpenRouterClient({
      fetchFn: mockFetch as unknown as typeof fetch,
      sleepFn: sleepSpy,
    });

    // First call sets lastRequestTime
    await client.chatCompletion({
      apiKey: 'AIzaSyKey',
      model: 'gemini-2.5-flash',
      system: 'sys',
      user: 'usr',
      provider: 'gemini',
    });

    // Immediate second call should invoke sleepFn with approximately 4100ms
    await client.chatCompletion({
      apiKey: 'AIzaSyKey',
      model: 'gemini-2.5-flash',
      system: 'sys',
      user: 'usr',
      provider: 'gemini',
    });

    expect(sleepSpy).toHaveBeenCalledTimes(1);
    const delayArg = sleepSpy.mock.calls[0][0];
    expect(delayArg).toBeGreaterThan(4000);
    expect(delayArg).toBeLessThanOrEqual(4100);
  });

  it('formats 401 error message referencing Google Gemini when provider is gemini', async () => {
    const mockFetch = vi.fn(async () => {
      return new Response('API_KEY_INVALID', { status: 401 });
    });

    const client = new OpenRouterClient({
      fetchFn: mockFetch as unknown as typeof fetch,
      minIntervalMs: 0,
    });

    await expect(
      client.chatCompletion({
        apiKey: 'AIzaSyBadKey12345678',
        model: 'gemini-2.5-flash',
        system: 'sys',
        user: 'usr',
        provider: 'gemini',
      })
    ).rejects.toThrow(/Google Gemini rejected API key/);
  });

  it('runScoringJob works with Gemini provider and key', async () => {
    const store = new ScoreStore(createMockStorage());
    await store.setGeminiApiKey('AIzaSyValidGeminiKey');
    await store.saveSettings({
      ...defaultSettings,
      provider: 'gemini',
      primaryModel: 'gemini-3.8-flash',
      goals: [{ id: 'g1', name: 'Rust', description: 'Rust lang', weight: 1 }],
    });

    const videos: Video[] = [
      {
        id: 'v1',
        title: 'Learn Rust Async',
        channel: 'Tech',
        durationSeconds: 300,
        descriptionExcerpt: '',
        position: 1,
      },
    ];

    let calledUrl = '';
    const mockFetch = vi.fn(async (url: string | URL | Request) => {
      const u = String(url);
      if (u.includes('/models?key=')) {
        return new Response(JSON.stringify({ models: [] }), { status: 200 });
      }
      calledUrl = u;
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify([
                  { id: 'v1', theme: 'Rust', relevance: { g1: 9 }, inspiring: 8, fun: 6 },
                ]),
              },
            },
          ],
        }),
        { status: 200 }
      );
    });

    const client = new OpenRouterClient({
      fetchFn: mockFetch as unknown as typeof fetch,
      minIntervalMs: 0,
    });

    const result = await runScoringJob({
      videos,
      goals: [{ id: 'g1', name: 'Rust', description: 'Rust lang', weight: 1 }],
      store,
      client,
    });

    expect(calledUrl).toBe(GEMINI_OPENAI_URL);
    expect(result.newlyScored).toHaveLength(1);
    expect(result.newlyScored[0].id).toBe('v1');
    expect(result.newlyScored[0].relevance['g1']).toBe(9);
  });

  it('isModelCompatibleWithProvider correctly distinguishes Gemini and OpenRouter models', () => {
    expect(isModelCompatibleWithProvider('liquid/lfm-2.5-2.6b:free', 'gemini')).toBe(false);
    expect(isModelCompatibleWithProvider('openrouter/free', 'gemini')).toBe(false);
    expect(isModelCompatibleWithProvider('nvidia/nemotron-3.5-lightning:free', 'gemini')).toBe(false);
    expect(isModelCompatibleWithProvider('google/gemma-4-26b-a4b-it:free', 'gemini')).toBe(false);
    expect(isModelCompatibleWithProvider('gemini-3.8-flash', 'gemini')).toBe(true);
    expect(isModelCompatibleWithProvider('gemini-3.5-flash-lite', 'gemini')).toBe(true);

    expect(isModelCompatibleWithProvider('gemini-3.8-flash', 'openrouter')).toBe(false);
    expect(isModelCompatibleWithProvider('liquid/lfm-2.5-2.6b:free', 'openrouter')).toBe(true);
    expect(isModelCompatibleWithProvider('google/gemini-2.5-flash', 'openrouter')).toBe(true);
  });

  it('runScoringJob filters foreign OpenRouter models out of Gemini scoring requests and uses live available models', async () => {
    const store = new ScoreStore(createMockStorage());
    await store.setGeminiApiKey('AIzaSyValidGeminiKey');
    await store.saveSettings({
      ...defaultSettings,
      provider: 'gemini',
      primaryModel: 'openrouter/free', // Foreign primary
      fallbackModels: [
        'liquid/lfm-2.5-2.6b:free', // Foreign fallback 1
        'nvidia/nemotron-3.5-lightning:free', // Foreign fallback 2
        'gemini-3.8-flash', // Valid Gemini fallback
      ],
      goals: [{ id: 'g1', name: 'Rust', description: 'Rust lang', weight: 1 }],
    });

    const videos: Video[] = [
      {
        id: 'v1',
        title: 'Learn Rust Async',
        channel: 'Tech',
        durationSeconds: 300,
        descriptionExcerpt: '',
        position: 1,
      },
    ];

    const queriedModels: string[] = [];
    const mockFetch = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      const u = String(url);
      if (u.includes('/models?key=')) {
        return new Response(
          JSON.stringify({
            models: [
              {
                name: 'models/gemini-3.8-flash',
                supportedGenerationMethods: ['generateContent'],
              },
              {
                name: 'models/gemini-3.5-flash-lite',
                supportedGenerationMethods: ['generateContent'],
              },
            ],
          }),
          { status: 200 }
        );
      }
      const parsedBody = JSON.parse(init?.body as string);
      queriedModels.push(parsedBody.model);
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify([
                  { id: 'v1', theme: 'Rust', relevance: { g1: 9 }, inspiring: 8, fun: 6 },
                ]),
              },
            },
          ],
        }),
        { status: 200 }
      );
    });

    const client = new OpenRouterClient({
      fetchFn: mockFetch as unknown as typeof fetch,
      minIntervalMs: 0,
    });

    const result = await runScoringJob({
      videos,
      goals: [{ id: 'g1', name: 'Rust', description: 'Rust lang', weight: 1 }],
      store,
      client,
    });

    expect(result.newlyScored).toHaveLength(1);
    // Verified that foreign models ('liquid/...', 'nvidia/...', 'openrouter/free') were NOT queried
    expect(queriedModels).toEqual(['gemini-3.8-flash']);
  });
});
