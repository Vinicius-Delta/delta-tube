import { describe, it, expect } from 'vitest';
import { ScoreStore, StorageLike } from '../src/background/storage';
import { defaultSettings } from '../src/core';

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

describe('ScoreStore Multi-Provider Storage', () => {
  it('stores and retrieves OpenRouter and Gemini API keys independently', async () => {
    const store = new ScoreStore(createMockStorage());

    await store.setOpenRouterApiKey('sk-or-v1-openrouter-secret-key');
    await store.setGeminiApiKey('AIzaSyGeminiSecretKey');

    expect(await store.getOpenRouterApiKey()).toBe('sk-or-v1-openrouter-secret-key');
    expect(await store.getGeminiApiKey()).toBe('AIzaSyGeminiSecretKey');
  });

  it('getActiveApiKey returns the key corresponding to current settings provider', async () => {
    const store = new ScoreStore(createMockStorage());

    await store.setOpenRouterApiKey('sk-or-v1-openrouter-key');
    await store.setGeminiApiKey('AIzaSyGeminiKey');

    // Default provider is openrouter
    await store.saveSettings({ ...defaultSettings, provider: 'openrouter' });
    expect(await store.getActiveApiKey()).toBe('sk-or-v1-openrouter-key');
    expect(await store.getApiKey()).toBe('sk-or-v1-openrouter-key');

    // Switch provider to gemini
    await store.saveSettings({ ...defaultSettings, provider: 'gemini' });
    expect(await store.getActiveApiKey()).toBe('AIzaSyGeminiKey');
    expect(await store.getApiKey()).toBe('AIzaSyGeminiKey');

    // OpenRouter key is still preserved
    expect(await store.getOpenRouterApiKey()).toBe('sk-or-v1-openrouter-key');
  });

  it('setApiKey with explicit provider saves to the requested provider', async () => {
    const store = new ScoreStore(createMockStorage());

    await store.setApiKey('AIzaSyExplicitGemini', 'gemini');
    await store.setApiKey('sk-or-v1-explicit-or', 'openrouter');

    expect(await store.getGeminiApiKey()).toBe('AIzaSyExplicitGemini');
    expect(await store.getOpenRouterApiKey()).toBe('sk-or-v1-explicit-or');
  });

  it('sanitizes keys properly on save', async () => {
    const store = new ScoreStore(createMockStorage());

    await store.setGeminiApiKey('  Bearer "AIzaSyWithBearerAndQuotes"  ');
    expect(await store.getGeminiApiKey()).toBe('AIzaSyWithBearerAndQuotes');
  });

  it('defaults inspiringThreshold to 6 in getSettings when loading legacy settings or defaults', async () => {
    const storage = createMockStorage();
    const store = new ScoreStore(storage);

    const initialSettings = await store.getSettings();
    expect(initialSettings.inspiringThreshold).toBe(6);

    // Save settings without inspiringThreshold (simulating legacy settings)
    const { inspiringThreshold, ...legacySettings } = defaultSettings;
    await storage.set({ settings: legacySettings });

    const loadedSettings = await store.getSettings();
    expect(loadedSettings.inspiringThreshold).toBe(6);

    // Save with custom inspiringThreshold
    await store.saveSettings({ ...initialSettings, inspiringThreshold: 8 });
    const updatedSettings = await store.getSettings();
    expect(updatedSettings.inspiringThreshold).toBe(8);
  });

  it('requires numeric inspiring score for valid cache entries and treats legacy records as pending', async () => {
    const storage = createMockStorage();
    const store = new ScoreStore(storage);
    const goals = [{ id: 'g1', name: 'Rust', description: 'Systems', weight: 1 }];
    const currentHash = 'test-hash-123';

    // Mock goalsHash indirectly or via matching cache entry
    const mockVideos = [
      { id: 'v1', title: 'Modern Video', channel: 'C1', durationSeconds: 100, descriptionExcerpt: '', position: 1 },
      { id: 'v2', title: 'Legacy Video', channel: 'C2', durationSeconds: 200, descriptionExcerpt: '', position: 2 },
    ];

    await store.saveScores(
      [
        { id: 'v1', theme: 'rust', relevance: { g1: 8 }, inspiring: 7, fun: 5 },
      ],
      goals
    );

    // Inject legacy entry missing inspiring
    const rawCache = await store.getRawScoreCache();
    const currentGoalsHash = rawCache['v1'].goalsHash;
    rawCache['v2'] = {
      score: { id: 'v2', theme: 'rust', relevance: { g1: 7 }, fun: 4 } as any,
      goalsHash: currentGoalsHash,
    };
    await storage.set({ scoreCache: rawCache });

    const validScores = await store.getValidScores(goals);
    expect(validScores['v1']).toBeDefined();
    expect(validScores['v1'].inspiring).toBe(7);
    expect(validScores['v2']).toBeUndefined(); // Legacy score is excluded

    const pending = await store.getPendingVideos(mockVideos, goals);
    expect(pending.map((v) => v.id)).toEqual(['v2']); // v2 needs rescoring
  });

  it('persists and deletes inspiring overrides in setOverride', async () => {
    const store = new ScoreStore(createMockStorage());

    // Set inspiring override only
    await store.setOverride('v1', { inspiring: 9 });
    let overrides = await store.getAllOverrides();
    expect(overrides['v1']).toEqual({ inspiring: 9 });

    // Clear override
    await store.setOverride('v1', null);
    overrides = await store.getAllOverrides();
    expect(overrides['v1']).toBeUndefined();

    // Set and clear via empty object
    await store.setOverride('v2', { inspiring: 8, fun: 7 });
    expect((await store.getAllOverrides())['v2']).toEqual({ inspiring: 8, fun: 7 });

    await store.setOverride('v2', { inspiring: undefined, fun: undefined });
    expect((await store.getAllOverrides())['v2']).toBeUndefined();
  });

  it('isolates default primary and fallback models per provider and strips foreign models', async () => {
    const storage = createMockStorage();
    const store = new ScoreStore(storage);

    // 1. OpenRouter defaults
    const orSettings = await store.getSettings();
    expect(orSettings.provider).toBe('openrouter');
    expect(orSettings.primaryModel).toBe('openrouter/free');
    expect(orSettings.fallbackModels).toContain('liquid/lfm-2.5-2.6b:free');
    expect(orSettings.fallbackModels.some((m) => m.startsWith('gemini-'))).toBe(false);

    // 2. Gemini defaults when provider is set to gemini
    await store.saveSettings({ ...orSettings, provider: 'gemini', primaryModel: '', fallbackModels: [] });
    const geminiSettings = await store.getSettings();
    expect(geminiSettings.provider).toBe('gemini');
    expect(geminiSettings.primaryModel).toBe('gemini-3.8-flash');
    expect(geminiSettings.fallbackModels).toContain('gemini-3.5-flash-lite');
    expect(geminiSettings.fallbackModels.some((m) => m.endsWith(':free'))).toBe(false);
    expect(geminiSettings.fallbackModels.some((m) => m.includes('liquid'))).toBe(false);

    // 3. Foreign OpenRouter models and retired legacy Gemini models in Gemini settings are stripped
    await storage.set({
      settings: {
        provider: 'gemini',
        primaryModel: 'openrouter/free',
        fallbackModels: ['liquid/lfm-2.5-2.6b:free', 'gemini-1.5-pro', 'gemini-3.5-flash-lite'],
      },
    });
    const cleanedGemini = await store.getSettings();
    expect(cleanedGemini.primaryModel).toBe('gemini-3.8-flash');
    expect(cleanedGemini.fallbackModels).toContain('gemini-3.5-flash-lite');
    expect(cleanedGemini.fallbackModels.includes('gemini-1.5-pro')).toBe(false);
    expect(cleanedGemini.fallbackModels.includes('liquid/lfm-2.5-2.6b:free')).toBe(false);
  });
});

