import { describe, it, expect } from 'vitest';
import { BackgroundOrchestrator } from '../src/background/orchestrator';
import { OpenRouterClient } from '../src/background/openrouter';
import { ScoreStore, StorageLike } from '../src/background/storage';
import { fetchVideoDetails, parseIsoDuration, refreshDetails } from '../src/background/youtube';
import { descriptionExcerpt, EXCERPT_LENGTH, Video } from '../src/core';
import { buildListExport } from '../src/sidepanel/export';

const KEY = 'AIzaSyYOUTUBE-TEST-KEY';
const DAY = 24 * 60 * 60 * 1000;

function createStore(): ScoreStore {
  const data: Record<string, unknown> = {};
  const storage: StorageLike = {
    async get() {
      return structuredClone(data);
    },
    async set(items) {
      Object.assign(data, structuredClone(items));
    },
  };
  return new ScoreStore(storage);
}

const ids = (n: number) => Array.from({ length: n }, (_, i) => `v${i}`);

/** Answers like the API; `status` decides what the nth call gets. */
function api(options: { status?: (call: number) => number; reason?: string; missing?: string[] } = {}) {
  const calls: Array<{ ids: string[]; url: string; key: string | null }> = [];
  const fetchFn = (async (input: unknown, init?: RequestInit) => {
    const url = new URL(String(input));
    const asked = url.searchParams.get('id')!.split(',');
    calls.push({ ids: asked, url: url.href, key: new Headers(init?.headers).get('x-goog-api-key') });
    const status = options.status?.(calls.length) ?? 200;
    const body =
      status === 200
        ? {
            items: asked
              .filter((id) => !options.missing?.includes(id))
              .map((id) => ({
                id,
                snippet: { description: `All about ${id}.` },
                contentDetails: { duration: 'PT15M51S' },
              })),
          }
        : { error: { message: 'nope', errors: [{ reason: options.reason }] } };
    return new Response(JSON.stringify(body), { status });
  }) as typeof fetch;
  return { calls, fetchFn };
}

const pageVideo = (id: string, extra: Partial<Video> = {}): Video => ({
  id,
  title: `Title ${id}`,
  channel: 'Ch',
  durationSeconds: 0,
  descriptionExcerpt: '',
  position: 1,
  ...extra,
});

function orchestrate(store: ScoreStore, fetchFn: typeof fetch, videos: Video[]) {
  return new BackgroundOrchestrator(store, new OpenRouterClient({ fetchFn, minIntervalMs: 0 }), {
    sendToActiveTab: async () => ({ ok: true, videos }),
    sendToTab: async () => ({ ok: true }), broadcastEvent: () => {},
  });
}

describe('description cleaning', () => {
  it('drops a sponsor opening and links, in English and Portuguese', () => {
    expect(
      descriptionExcerpt(
        'This video is sponsored by Acme. Get 20% off: https://acme.com/x\n\nHow sourdough works and how long to wait.\nInstagram: https://instagram.com/me'
      )
    ).toBe('How sourdough works and how long to wait.');
    expect(
      descriptionExcerpt(
        'Use o cupom VERAO com 10% de desconto: bit.ly/abc\r\nInscreva-se no canal!\r\nComparei três panelas de ferro.\r\n\r\n#cozinha #casa'
      )
    ).toBe('Comparei três panelas de ferro.');
  });

  it('keeps a summary that shares its paragraph with promotion', () => {
    expect(
      descriptionExcerpt('Why mysteries are about rich people. Subscribe for more videos!')
    ).toBe('Why mysteries are about rich people.');
  });

  it('keeps chapter titles without their times, and the text around a link', () => {
    expect(descriptionExcerpt('0:00 Intro\n01:25 - Training volume\n1:02:10')).toBe(
      'Intro Training volume'
    );
    expect(
      descriptionExcerpt('Based on the study at https://x.org/1 about sleep and muscle growth')
    ).toBe('Based on the study at about sleep and muscle growth');
  });

  it('is empty when there are only links, tags or promotion', () => {
    expect(
      descriptionExcerpt('https://a.com/b\n#one #two\n-----\nFollow me on X: https://x.com/me\nme@mail.com')
    ).toBe('');
  });

  it('drops text that only introduces a link, on the same line or the next', () => {
    expect(
      descriptionExcerpt(
        'Garanta sua panela nova nos preços mais baixos: https://a.b/c\nUm app simples para guardar receitas todo dia:\n\nhttps://a.b/d\nAprenda a vender bolos pela internet sem sair de casa 👉🏻 https://a.b/e\nSovar a massa por mais tempo muda o pão.'
      )
    ).toBe('Sovar a massa por mais tempo muda o pão.');
  });

  it('drops credits, calls to action and decoration seen in real descriptions', () => {
    expect(
      descriptionExcerpt(
        [
          'Gostou do vídeo? ESTUDE COMIGO! 🌟',
          'CRÉDITOS',
          'Direção e apresentação: Fulano',
          '✅LEMBRE-SE: 👍 Deixe seu like pra apoiar o conteúdo',
          'Enjoyed? Leave a like and SUBSCRIBE!',
          'Recipe app Sign up with code BREAD for 2 free weeks of Recipe Pro!',
          'I-----------------I',
          '🎥 Qual é a melhor farinha para pão?',
        ].join('\n')
      )
    ).toBe('Enjoyed? I I Qual é a melhor farinha para pão?');
  });

  it('keeps sentences that only look like credits or promotion', () => {
    for (const text of [
      'Música cura o cérebro, diz a psicóloga.',
      'Alex grew it into one of the most-read business newsletters in the world.',
      'How discipline became a product, and who joined the army for it.',
      'Por que apoiar um amigo em luto é tão difícil.',
    ]) {
      expect(descriptionExcerpt(text)).toBe(text);
    }
  });

  it('stops at 300 characters without cutting a word', () => {
    const text = descriptionExcerpt('palavra '.repeat(100));
    expect(text.length).toBeLessThanOrEqual(EXCERPT_LENGTH);
    expect(text.endsWith('palavra')).toBe(true);
  });
});

describe('YouTube Data API client', () => {
  it('reads ISO 8601 durations', () => {
    expect(['PT15M51S', 'PT1H2M3S', 'PT45S', 'P1DT1S', 'P0D', '', undefined].map(parseIsoDuration)).toEqual([
      951, 3723, 45, 86401, 0, 0, 0,
    ]);
  });

  it('sends the key in a header, never in the address', async () => {
    const { calls, fetchFn } = api();
    await fetchVideoDetails({ fetchFn, apiKey: KEY, ids: ['a'] });
    expect(calls[0].key).toBe(KEY);
    expect(calls[0].url).not.toContain(KEY);
  });

  it.each([
    [400, 'API_KEY_INVALID', /did not recognise/],
    [403, 'quotaExceeded', /quota for today is used up/],
    [403, 'accessNotConfigured', /Enable that API/],
    [500, 'backendError', /HTTP 500: nope/],
  ])('explains HTTP %i %s', async (status, reason, message) => {
    const { fetchFn } = api({ status: () => status, reason });
    await expect(fetchVideoDetails({ fetchFn, apiKey: KEY, ids: ['a'] })).rejects.toThrow(message);
  });

  it('gives up when there is no answer in time', async () => {
    const silent = ((_url: unknown, init?: RequestInit) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new Error('aborted')));
      })) as typeof fetch;
    await expect(
      fetchVideoDetails({ fetchFn: silent, apiKey: KEY, ids: ['a'], timeoutMs: 5 })
    ).rejects.toThrow(/did not answer/);
  });
});

describe('saved video details', () => {
  it('asks for 139 videos in groups of up to 50, then only for new ones', async () => {
    const store = createStore();
    await store.setYouTubeApiKey(KEY);
    const { calls, fetchFn } = api({ missing: ['v7'] });
    const first = await refreshDetails(store, fetchFn, ids(139), 1000);
    expect(calls.map((c) => c.ids.length)).toEqual([50, 50, 39]);
    expect(first.warning).toBeUndefined();
    // Private or deleted: saved as empty, and not asked for again.
    expect(first.details.v7).toMatchObject({ excerpt: '', durationSeconds: 0, fetchedAt: 1000 });

    await refreshDetails(store, fetchFn, ids(142), 1000 + DAY);
    expect(calls[3].ids).toEqual(['v139', 'v140', 'v141']);
  });

  it('asks again for excerpts made by an older cleaning', async () => {
    const store = createStore();
    await store.setYouTubeApiKey(KEY);
    await store.saveVideoDetails({ a: { excerpt: 'Buy now', durationSeconds: 5, fetchedAt: 1000 } });
    const { calls, fetchFn } = api();
    expect((await refreshDetails(store, fetchFn, ['a'], 1000)).details.a.excerpt).toBe('All about a.');
    await refreshDetails(store, fetchFn, ['a'], 1000);
    expect(calls.length).toBe(1);
  });

  it('renews details after 30 days and keeps the old ones when that fails', async () => {
    const store = createStore();
    await store.setYouTubeApiKey(KEY);
    await refreshDetails(store, api().fetchFn, ['a'], 0);
    const broken = api({ status: () => 500 });
    await refreshDetails(store, broken.fetchFn, ['a'], 29 * DAY);
    expect(broken.calls.length).toBe(0);
    const late = await refreshDetails(store, broken.fetchFn, ['a'], 31 * DAY);
    expect(late.warning).toMatch(/HTTP 500/);
    expect(late.details.a.excerpt).toBe('All about a.');
    const working = api();
    expect((await refreshDetails(store, working.fetchFn, ['a'], 31 * DAY)).details.a.fetchedAt).toBe(31 * DAY);
  });
});

describe('reading the list with the YouTube Data API', () => {
  it('adds descriptions and only the durations the page did not give', async () => {
    const store = createStore();
    await store.setYouTubeApiKey(KEY);
    const videos = [pageVideo('a'), pageVideo('b', { durationSeconds: 60 })];
    await orchestrate(store, api().fetchFn, videos).handleMessage({ type: 'READ_LIST' });
    expect((await store.getVideos()).map((v) => [v.descriptionExcerpt, v.durationSeconds])).toEqual([
      ['All about a.', 951],
      ['All about b.', 60],
    ]);
  });

  it('sends nothing without a key, and keeps saved descriptions after the key is removed', async () => {
    const store = createStore();
    const { calls, fetchFn } = api();
    const background = orchestrate(store, fetchFn, [pageVideo('a')]);
    await background.handleMessage({ type: 'READ_LIST' });
    expect(calls).toEqual([]);

    await background.handleMessage({ type: 'SAVE_YOUTUBE_KEY', apiKey: KEY });
    await background.handleMessage({ type: 'READ_LIST' });
    await background.handleMessage({ type: 'SAVE_YOUTUBE_KEY', apiKey: '' });
    await background.handleMessage({ type: 'READ_LIST' });
    expect(calls.length).toBe(1);
    expect((await store.getVideos())[0].descriptionExcerpt).toBe('All about a.');
  });

  it('saves the list and what it got when the API fails midway, and says why', async () => {
    const store = createStore();
    await store.setYouTubeApiKey(KEY);
    const { fetchFn } = api({ status: (call) => (call === 1 ? 200 : 403), reason: 'quotaExceeded' });
    const background = orchestrate(store, fetchFn, ids(70).map((id) => pageVideo(id)));
    const res = (await background.handleMessage({ type: 'READ_LIST' })) as {
      ok: boolean;
      state: { detailsWarning?: string; lastError?: string };
    };
    expect(res.ok).toBe(true);
    expect(res.state.detailsWarning).toMatch(/quota for today/);
    expect(res.state.lastError).toBeUndefined();
    const saved = await store.getVideos();
    expect(saved.length).toBe(70);
    expect(saved.filter((v) => v.descriptionExcerpt).length).toBe(50);
  });

  it('tests the saved key and never shows it in the state or the exported list', async () => {
    const store = createStore();
    const good = orchestrate(store, api().fetchFn, []);
    expect(await good.handleMessage({ type: 'TEST_YOUTUBE_KEY' })).toMatchObject({ ok: false });
    await good.handleMessage({ type: 'SAVE_YOUTUBE_KEY', apiKey: ` ${KEY} ` });
    expect(await good.handleMessage({ type: 'TEST_YOUTUBE_KEY' })).toEqual({ ok: true });
    const bad = orchestrate(store, api({ status: () => 400, reason: 'API_KEY_INVALID' }).fetchFn, []);
    expect(await bad.handleMessage({ type: 'TEST_YOUTUBE_KEY' })).toMatchObject({
      ok: false,
      error: expect.stringMatching(/did not recognise/),
    });

    const state = await good.getStatusAndPreview();
    expect(state.hasYouTubeKey).toBe(true);
    expect(JSON.stringify(state)).not.toContain(KEY);
    expect(JSON.stringify(buildListExport(state))).not.toContain(state.maskedYouTubeKey);
  });
});
