// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest';
import { BackgroundOrchestrator } from '../src/background/orchestrator';
import { OpenRouterClient } from '../src/background/openrouter';
import { ScoreStore, StorageLike } from '../src/background/storage';

/** The options page as Chrome loads it, talking to the real background code. */
describe('options page wired to the background', () => {
  it('reads the list size, suggests goals with ZDR, adds and saves them', async () => {
    const data: Record<string, unknown> = {};
    const storage: StorageLike = {
      async get() {
        return { ...data };
      },
      async set(items) {
        Object.assign(data, items);
      },
    };
    const store = new ScoreStore(storage);
    await store.setOpenRouterApiKey('sk-or-v1-test-key-1234');
    await store.saveVideos([
      {
        id: 'v1',
        title: 'How I run a design critique',
        channel: 'Studio',
        durationSeconds: 60,
        descriptionExcerpt: '',
        position: 1,
      },
    ]);

    const sent: Array<{ provider?: unknown }> = [];
    const client = new OpenRouterClient({
      minIntervalMs: 0,
      fetchFn: (async (_url: unknown, init?: RequestInit) => {
        sent.push(JSON.parse(String(init?.body)));
        const content = JSON.stringify({
          suggestions: [{ name: 'Product design', description: 'Design process', videos: [1] }],
        });
        return new Response(JSON.stringify({ choices: [{ message: { content } }] }), {
          status: 200,
        });
      }) as typeof fetch,
    });
    const orchestrator = new BackgroundOrchestrator(store, client, {
      sendToActiveTab: async () => ({ ok: false }),
      sendToTab: async () => ({ ok: true }), broadcastEvent: () => {},
    });
    vi.stubGlobal('chrome', {
      runtime: {
        sendMessage: (message: Record<string, unknown>) =>
          orchestrator.handleMessage(JSON.parse(JSON.stringify(message))),
      },
    });
    document.body.innerHTML = '<div id="app"></div>';
    await import('../src/options');

    const $ = <T extends Element = HTMLButtonElement>(selector: string) =>
      document.querySelector<T & Element>(selector)!;
    const until = (check: () => unknown) => vi.waitFor(() => expect(check()).toBeTruthy());

    await until(() => document.querySelector('#suggest-goals-btn'));
    expect($('#suggest-tip').textContent).toContain('1 video,');

    $<HTMLInputElement>('#zdr-toggle').click();
    $('#suggest-goals-btn').click();
    await until(() => document.querySelector('.suggest-check'));
    expect(sent[0].provider).toEqual({ zdr: true });

    $<HTMLInputElement>('.suggest-check').click();
    $('.suggest-apply-btn').click();
    $('#save-options-btn').click();
    await until(() => $('#save-status').textContent === 'Settings saved!');

    const saved = await store.getSettings();
    expect(saved.requireZdr).toBe(true);
    expect(saved.goals.map((g) => g.name)).toEqual(['Product design']);
    expect(saved.embeddingModel).toBe('baai/bge-m3');
    vi.unstubAllGlobals();
  });
});
