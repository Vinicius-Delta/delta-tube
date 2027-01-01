import { describe, it, expect } from 'vitest';
import { embedNextBatch, embeddingSource, storedVectors } from '../src/background/embeddings';
import { ScoreStore, StorageLike } from '../src/background/storage';
import { textHash, Video } from '../src/core';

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
    const { models } = await embeddingSource(store);
    const { vectors, outdated } = storedVectors(videos, await store.getEmbeddingCache(), models);
    expect(Object.keys(vectors).length).toBe(70);
    expect(outdated).toEqual([]);
  });

  it('uses the chosen model, then redoes the whole list with the next one', async () => {
    const { store, sent, fetchFn } = await setup();
    await embedNextBatch(store, fetchFn(() => 200));
    expect(sent[0].model).toBe('baai/bge-m3');

    const broken = fetchFn((m) => (m === 'baai/bge-m3' ? 404 : 200));
    const result = await embedNextBatch(store, broken);
    expect(result.model).toBe('qwen/qwen3-embedding-8b');
    expect(result.done).toBe(64);
    const cache = (await store.getEmbeddingCache())!;
    expect(cache.primary).toBe('baai/bge-m3');
    expect(Object.keys(cache.vectors).length).toBe(64);

    // It then carries on with the fallback, and those vectors stay valid.
    expect((await embedNextBatch(store, broken)).done).toBe(70);
    const { models } = await embeddingSource(store);
    const { vectors, outdated } = storedVectors(videos, await store.getEmbeddingCache(), models);
    expect(Object.keys(vectors).length).toBe(70);
    expect(outdated).toEqual([]);
  });

  it('starts over when another model is chosen, even one that was a fallback', async () => {
    const { store, sent, fetchFn } = await setup();
    const ok = fetchFn(() => 200);
    await embedNextBatch(store, ok);
    const settings = await store.getSettings();
    await store.saveSettings({ ...settings, embeddingModel: 'qwen/qwen3-embedding-8b' });
    const { models } = await embeddingSource(store);
    expect(storedVectors(videos, await store.getEmbeddingCache(), models).vectors).toEqual({});
    await embedNextBatch(store, ok);
    expect(sent[sent.length - 1].model).toBe('qwen/qwen3-embedding-8b');
  });

  it('retries a server error once before moving on', async () => {
    const { store, sent, fetchFn } = await setup();
    let calls = 0;
    const result = await embedNextBatch(store, fetchFn(() => (calls++ === 0 ? 503 : 200)));
    expect(result.model).toBe('baai/bge-m3');
    expect(sent.length).toBe(2);
  });

  it('asks for zero data retention only when the setting is on', async () => {
    const { store, sent, fetchFn } = await setup();
    await embedNextBatch(store, fetchFn(() => 200));
    expect(sent[0]).not.toHaveProperty('provider');
    await store.saveSettings({ ...(await store.getSettings()), requireZdr: true });
    await embedNextBatch(store, fetchFn(() => 200));
    expect(sent[1]).toMatchObject({ provider: { zdr: true } });
    await store.saveEmbeddingCache({ model: 'none', vectors: {} });
    await expect(embedNextBatch(store, fetchFn(() => 404))).rejects.toThrow(/Zero data retention/);
  });

  it('keeps vectors made before descriptions, and renews only the videos whose text changed', async () => {
    const { store, sent, fetchFn } = await setup();
    const ok = fetchFn(() => 200);
    // The hash used before descriptions counted: title and channel.
    await store.saveEmbeddingCache({
      model: 'baai/bge-m3',
      vectors: Object.fromEntries(
        videos.map((v) => [v.id, { h: textHash(`${v.title}\n${v.channel}`), v: 'AAAA' }])
      ),
    });
    expect((await embedNextBatch(store, ok)).done).toBe(70);
    expect(sent).toEqual([]);

    const described = videos.map((v) => (v.id === 'v3' ? { ...v, descriptionExcerpt: 'New' } : v));
    await store.saveVideos(described);
    const { models } = await embeddingSource(store);
    const stored = storedVectors(described, await store.getEmbeddingCache(), models);
    expect(stored.outdated).toEqual(['v3']);
    expect(Object.keys(stored.vectors).length).toBe(70);

    await embedNextBatch(store, ok);
    expect(sent.map((s) => s.input)).toEqual([['Video 3\nCh\nNew']]);
    expect(storedVectors(described, await store.getEmbeddingCache(), models).outdated).toEqual([]);
  });

  it('keeps an emptied fallback list empty', async () => {
    const { store } = await setup();
    await store.saveSettings({ ...(await store.getSettings()), embeddingFallbackModels: [] });
    expect((await embeddingSource(store)).models).toEqual(['baai/bge-m3']);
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
      /bge-m3.*qwen3-embedding-8b.*titan-embed-text-v2/s
    );
  });

  it('explains missing OpenRouter credits without trying the other models', async () => {
    const { store, fetchFn } = await setup();
    await expect(embedNextBatch(store, fetchFn(() => 402))).rejects.toThrow(/no credits/);
  });

  it('uses the provider and key chosen for scoring', async () => {
    const { store } = await setup();
    await store.setGeminiApiKey('AIzaSyTEST');
    expect((await embeddingSource(store)).provider).toBe('openrouter');
    await store.saveSettings({ ...(await store.getSettings()), provider: 'gemini' });
    const source = await embeddingSource(store);
    expect(source).toMatchObject({ provider: 'gemini', apiKey: 'AIzaSyTEST', zdr: false });
    expect(source.models).toEqual(['gemini-embedding-001']);
  });
});
