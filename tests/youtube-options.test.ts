// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest';
import { BackgroundOrchestrator } from '../src/background/orchestrator';
import { OpenRouterClient } from '../src/background/openrouter';
import { ScoreStore } from '../src/background/storage';

const KEY = 'AIzaSyYOUTUBE-TEST-KEY';

describe('YouTube API key in Options, wired to the background', () => {
  it('saves, tests, replaces and removes the key without touching the provider', async () => {
    const data: Record<string, unknown> = {};
    const store = new ScoreStore({
      get: async () => ({ ...data }),
      set: async (items) => void Object.assign(data, items),
    });
    let accept = false;
    const fetchFn = (async () =>
      accept
        ? new Response(JSON.stringify({ items: [] }), { status: 200 })
        : new Response(
            JSON.stringify({ error: { message: 'x', errors: [], details: [{ reason: 'API_KEY_INVALID' }] } }),
            { status: 400 }
          )) as unknown as typeof fetch;
    const background = new BackgroundOrchestrator(
      store,
      new OpenRouterClient({ fetchFn, minIntervalMs: 0 }),
      { sendToActiveTab: async () => ({ ok: false }), sendToTab: async () => ({ ok: true }), broadcastEvent: () => {} }
    );
    vi.stubGlobal('chrome', {
      runtime: {
        sendMessage: (message: Record<string, unknown>) =>
          background.handleMessage(JSON.parse(JSON.stringify(message))),
      },
    });
    document.body.innerHTML = '<div id="app"></div>';
    await import('../src/options');
    const $ = <T extends Element = HTMLButtonElement>(s: string) => document.querySelector<T & Element>(s)!;
    const type = (value: string) => {
      const input = $<HTMLInputElement>('#youtube-key-input');
      input.value = value;
      input.dispatchEvent(new Event('input', { bubbles: true }));
    };
    const says = (text: string | RegExp) =>
      vi.waitFor(() => expect($('#youtube-key-status').textContent).toMatch(text));

    await vi.waitFor(() => expect($('#youtube-key-input')).toBeTruthy());
    expect($('#youtube-section').textContent).toContain('Optional');
    expect($('#masked-youtube-key').textContent).toBe('Not configured');
    expect($('#remove-youtube-key-btn')).toBeNull();
    expect($('#data-sharing-notice').textContent).toContain('video ids are also sent to the YouTube Data API');

    // A refused key is explained.
    type('wrong');
    $('#test-youtube-key-btn').click();
    await says(/did not recognise/);
    expect($('#youtube-key-status').className).toContain('is-error');

    // Save changes stores and tests a new one, shown only masked.
    accept = true;
    type(KEY);
    expect($('#save-status').textContent).toBe('Unsaved changes');
    $('#save-options-btn').click();
    await says('Key accepted by YouTube.');
    expect(data.youtubeApiKey).toBe(KEY);
    expect(document.body.innerHTML).not.toContain(KEY);
    expect($('#masked-youtube-key').textContent).toContain('••••');
    expect($<HTMLSelectElement>('#provider-select').value).toBe('openrouter');
    expect(data.openRouterApiKey).toBeUndefined();
    expect(data.geminiApiKey).toBeUndefined();

    $('#remove-youtube-key-btn').click();
    await says(/Key removed/);
    expect(data.youtubeApiKey).toBe('');
    expect($('#masked-youtube-key').textContent).toBe('Not configured');
  });
});
