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
});

