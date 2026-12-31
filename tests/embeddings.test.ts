import { describe, it, expect } from 'vitest';
import { embedNextBatch, embeddingSource, validVectors } from '../src/background/embeddings';
import { ScoreStore, StorageLike } from '../src/background/storage';
import { Video } from '../src/core';

function createMockStorage(): StorageLike {
  const data: Record<string, unknown> = {};
  return {
    async get() {
      return { ...data };
    },
    async set(items) {
      Object.assign(data, items);
    },
  };
}

const videos: Video[] = Array.from({ length: 70 }, (_, i) => ({
  id: `v${i}`,
  title: `Video ${i}`,
  channel: 'Ch',
  durationSeconds: 60,
  descriptionExcerpt: '',
  position: i + 1,
}));

async function setup() {
  const store = new ScoreStore(createMockStorage());
  await store.saveVideos(videos);
  await store.setOpenRouterApiKey('sk-or-v1-test');
  const sent: Array<{ model: string; input: string[] }> = [];
  const fetchFn = (status: (model: string) => number) =>
    (async (_url: unknown, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body));
      sent.push(body);
      const code = status(body.model);
      const payload =
        code === 200
          ? { data: body.input.map((_: string, index: number) => ({ index, embedding: [1, index, 0] })) }
          : { error: { code, message: 'nope' } };
      return new Response(JSON.stringify(payload), { status: code });
    }) as typeof fetch;
  return { store, sent, fetchFn };
}

describe('embeddings', () => {
  it('embeds in batches, saves each one and then sends nothing more', async () => {
    const { store, sent, fetchFn } = await setup();
    const ok = fetchFn(() => 200);
    expect((await embedNextBatch(store, ok)).done).toBe(64);
    expect((await embedNextBatch(store, ok)).done).toBe(70);
    expect((await embedNextBatch(store, ok)).done).toBe(70);
    expect(sent.map((s) => s.input.length)).toEqual([64, 6]);
    const vectors = validVectors(videos, await store.getEmbeddingCache(), 'openrouter');
    expect(Object.keys(vectors).length).toBe(70);
  });

  it('moves to the next model only when one is not found', async () => {
    const { store, fetchFn } = await setup();
    const result = await embedNextBatch(store, fetchFn((m) => (m.startsWith('openai') ? 404 : 200)));
    expect(result.model.startsWith('qwen')).toBe(true);
  });

  it('reports a rate limit and keeps what was already saved', async () => {
    const { store, fetchFn } = await setup();
    await embedNextBatch(store, fetchFn(() => 200));
    await expect(embedNextBatch(store, fetchFn(() => 429))).rejects.toMatchObject({ status: 429 });
    expect(Object.keys((await store.getEmbeddingCache())!.vectors).length).toBe(64);
  });

  it('reports every model that is gone, not only the last one', async () => {
    const { store, fetchFn } = await setup();
    await expect(embedNextBatch(store, fetchFn(() => 404))).rejects.toThrow(
      /text-embedding-3-small.*qwen3-embedding-8b.*Gemini/s
    );
  });

  it('explains missing OpenRouter credits and offers the free option', async () => {
    const { store, fetchFn } = await setup();
    await expect(embedNextBatch(store, fetchFn(() => 402))).rejects.toThrow(/no credits.*Gemini/s);
  });

  it('uses a saved Gemini key even when scoring is on OpenRouter', async () => {
    const { store } = await setup();
    await store.setGeminiApiKey('AIzaSyTEST');
    expect((await embeddingSource(store)).provider).toBe('gemini');
    expect((await store.getSettings()).provider).toBe('openrouter');
  });
});
