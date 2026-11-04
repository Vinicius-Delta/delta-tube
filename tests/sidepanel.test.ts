// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest';
import { mountSidePanel } from '../src/sidepanel';
import { BackgroundOrchestrator } from '../src/background/orchestrator';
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
    title: 'Rust Async Internals',
    channel: 'RustCh',
    durationSeconds: 1200,
    descriptionExcerpt: '',
    position: 1,
  },
  {
    id: 'v2',
    title: 'Standup Comedy Special',
    channel: 'FunCh',
    durationSeconds: 600,
    descriptionExcerpt: '',
    position: 2,
  },
  {
    id: 'v3',
    title: 'Low Value Outdated Announcement',
    channel: 'OldCh',
    durationSeconds: 180,
    descriptionExcerpt: '',
    position: 3,
  },
];

describe('9.1 - 9.4 Side panel status, preview, inline overrides, and explicit apply', () => {
  it('shows "No goals configured" prompt when goals are empty, and "Rate limit stop" banner with resume action when rate-limited', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);

    const store = new ScoreStore(createMockStorage());
    await store.setApiKey('sk-or-test');
    const orchestrator = new BackgroundOrchestrator(store);

    await mountSidePanel(container, {
      getState: () => orchestrator.getStatusAndPreview(),
      readList: async () => ({
        ok: true,
        state: await orchestrator.getStatusAndPreview(),
      }),
      scorePending: async () => ({
        ok: true,
        state: await orchestrator.getStatusAndPreview(),
      }),
      changeMode: async () => orchestrator.getStatusAndPreview(),
      saveOverride: async () => orchestrator.getStatusAndPreview(),
      clearOverride: async () => orchestrator.getStatusAndPreview(),
      applyQueue: async () => ({
        ok: true,
        state: await orchestrator.getStatusAndPreview(),
      }),
      cancelApply: async () => {},
      openOptions: () => {},
    });

    // "No goals configured" prompt shown, no preview table built
    expect(container.querySelector('#no-goals-prompt')).not.toBeNull();
    expect(container.querySelector('#preview-table')).toBeNull();
  });

  it('handles rate limit stop banner, preview table, mode switch without rescoring, inline overrides (raise fun 4->9, visible marker, revert), cleanup candidates, and explicit apply confirmation', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);

    const store = new ScoreStore(createMockStorage());
    await store.setApiKey('sk-or-test');
    await store.saveSettings({
      ...defaultSettings,
      goals: [{ id: 'g1', name: 'Rust', description: 'Systems', weight: 1 }],
    });

    let openRouterCalls = 0;
    const fetchMock = vi.fn(async () => {
      openRouterCalls++;
      if (openRouterCalls === 1) {
        // Simulate rate limit stop on first attempt
        return new Response('Rate limited', { status: 429 });
      }
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify([
                  { id: 'v1', theme: 'rust', relevance: { g1: 9 }, fun: 4 },
                  { id: 'v2', theme: 'comedy', relevance: { g1: 1 }, fun: 4 },
                  { id: 'v3', theme: 'misc', relevance: { g1: 1 }, fun: 1 },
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

    let applyTriggered = false;
    const orchestrator = new BackgroundOrchestrator(store, client, {
      async sendToActiveTab(msg) {
        if (msg.type === 'CONTENT_READ_LIST') {
          return { ok: true, videos: sampleVideos };
        }
        if (msg.type === 'CONTENT_APPLY_QUEUE') {
          applyTriggered = true;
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
      broadcastEvent() {},
    });

    await mountSidePanel(container, {
      getState: () => orchestrator.getStatusAndPreview(),
      readList: async () => {
        const r = await orchestrator.handleMessage({ type: 'READ_LIST' });
        return { ok: Boolean(r.ok), state: r.state as any };
      },
      scorePending: async () => {
        const r = await orchestrator.handleMessage({ type: 'SCORE_PENDING' });
        return { ok: Boolean(r.ok), state: r.state as any };
      },
      changeMode: async (mode) => {
        const r = await orchestrator.handleMessage({
          type: 'BUILD_PREVIEW',
          mode,
        });
        return r.state as any;
      },
      saveOverride: async (videoId, override) => {
        const r = await orchestrator.handleMessage({
          type: 'SAVE_OVERRIDE',
          videoId,
          override,
        });
        return r.state as any;
      },
      clearOverride: async (videoId) => {
        const r = await orchestrator.handleMessage({
          type: 'CLEAR_OVERRIDE',
          videoId,
        });
        return r.state as any;
      },
      applyQueue: async () => {
        const r = await orchestrator.handleMessage({ type: 'APPLY_QUEUE' });
        return {
          ok: Boolean(r.ok),
          applyResult: r.applyResult as any,
          state: r.state as any,
        };
      },
      cancelApply: async () => {
        await orchestrator.handleMessage({ type: 'CANCEL_APPLY' });
      },
      openOptions: () => {},
    });

    // 1. Read list
    container.querySelector<HTMLButtonElement>('#read-list-btn')!.click();
    await new Promise((r) => setTimeout(r, 15));
    expect(container.querySelector('#total-count')?.textContent).toBe('3');
    expect(container.querySelector('#pending-count')?.textContent).toBe('3');

    // 2. Score pending -> hits simulated 429 rate limit stop
    container.querySelector<HTMLButtonElement>('#score-pending-btn')!.click();
    await new Promise((r) => setTimeout(r, 15));
    expect(container.querySelector('#rate-limit-banner')).not.toBeNull();
    expect(
      container.querySelector('#resume-scoring-btn')?.textContent
    ).toContain('3 left');

    // 3. Resume scoring -> succeeds
    container.querySelector<HTMLButtonElement>('#resume-scoring-btn')!.click();
    await new Promise((r) => setTimeout(r, 15));
    expect(container.querySelector('#rate-limit-banner')).toBeNull();
    expect(container.querySelector('#scored-count')?.textContent).toBe('3');
    expect(openRouterCalls).toBe(2);

    // 4. Preview contents: v1 is queued (20 min credited to Rust), v3 is in cleanup candidates
    expect(
      container.querySelector('[data-goal-minutes="g1"]')?.textContent
    ).toContain('20 min');
    expect(container.querySelector('#cleanup-list')?.textContent).toContain(
      'Low Value Outdated Announcement'
    );

    // 5. Raising a fun score on v2 from 4 to 9 brings v2 into the preview queue
    const editV2Btn = container.querySelector<HTMLButtonElement>(
      '.edit-override-btn[data-video-id="v2"]'
    )!;
    editV2Btn.click();

    const funInput = container.querySelector<HTMLInputElement>('.ov-fun-input')!;
    funInput.value = '9';
    container
      .querySelector<HTMLButtonElement>(
        '.save-override-btn[data-video-id="v2"]'
      )!
      .click();
    await new Promise((r) => setTimeout(r, 15));

    // v2 is now in the preview table with an overridden marker, and no extra OpenRouter call occurred
    expect(openRouterCalls).toBe(2);
    const v2Row = container.querySelector('#preview-table tr[data-video-id="v2"]');
    expect(v2Row).not.toBeNull();
    expect(v2Row?.textContent).toContain('Fun:9*');
    expect(v2Row?.textContent).toContain('overridden');

    // 6. Mode switch rebuilds preview without rescoring
    const modeSelect = container.querySelector<HTMLSelectElement>(
      '#preview-mode-select'
    )!;
    modeSelect.value = 'Chill';
    modeSelect.dispatchEvent(new Event('change'));
    await new Promise((r) => setTimeout(r, 15));
    expect(openRouterCalls).toBe(2);

    // 7. Reverting an override restores model score (fun=4) and removes v2 from queue
    container
      .querySelector<HTMLButtonElement>(
        '#preview-table .revert-override-btn[data-video-id="v2"]'
      )!
      .click();
    await new Promise((r) => setTimeout(r, 15));
    expect(
      container.querySelector('#preview-table tr[data-video-id="v2"]')
    ).toBeNull();

    // 8. Explicit apply: preview without apply leaves applyTriggered false; clicking Apply + Confirm runs apply
    expect(applyTriggered).toBe(false);
    container.querySelector<HTMLButtonElement>('#start-apply-btn')!.click();
    expect(container.querySelector('#apply-confirm-box')).not.toBeNull();
    expect(applyTriggered).toBe(false);

    container.querySelector<HTMLButtonElement>('#confirm-apply-btn')!.click();
    await new Promise((r) => setTimeout(r, 15));
    expect(applyTriggered).toBe(true);
    expect(container.querySelector('#apply-summary')?.textContent).toContain(
      'Successfully applied'
    );
  });

  it('renders Stop Scoring button when scoring is active and handles user stop action', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);

    const store = new ScoreStore(createMockStorage());
    await store.setApiKey('sk-or-test');
    await store.saveSettings({
      ...defaultSettings,
      goals: [{ id: 'g1', name: 'Rust', description: 'Systems', weight: 1 }],
    });
    await store.saveVideos(sampleVideos);
    // Simulate isScoring is true (e.g. active or stuck)
    await store.saveRuntimeState({ isScoring: true });

    const orchestrator = new BackgroundOrchestrator(store);
    let stopScoringCalled = false;

    await mountSidePanel(container, {
      getState: () => orchestrator.getStatusAndPreview(),
      readList: async () => ({
        ok: true,
        state: await orchestrator.getStatusAndPreview(),
      }),
      scorePending: async () => ({
        ok: true,
        state: await orchestrator.getStatusAndPreview(),
      }),
      stopScoring: async () => {
        stopScoringCalled = true;
        await store.saveRuntimeState({ isScoring: false, lastError: 'Scoring stopped by user.' });
        return {
          ok: true,
          state: await orchestrator.getStatusAndPreview(),
        };
      },
      changeMode: async () => orchestrator.getStatusAndPreview(),
      saveOverride: async () => orchestrator.getStatusAndPreview(),
      clearOverride: async () => orchestrator.getStatusAndPreview(),
      applyQueue: async () => ({
        ok: true,
        state: await orchestrator.getStatusAndPreview(),
      }),
      cancelApply: async () => {},
      openOptions: () => {},
    });

    // When scoring is active, Stop Scoring button is visible
    const stopBtn = container.querySelector<HTMLButtonElement>('#stop-scoring-btn');
    expect(stopBtn).not.toBeNull();
    expect(stopBtn?.textContent).toContain('Stop Scoring');

    // Clicking Stop Scoring invokes stopScoring
    stopBtn!.click();
    await new Promise((r) => setTimeout(r, 15));

    expect(stopScoringCalled).toBe(true);
    // After stopping, stop button is gone and score button is re-enabled
    expect(container.querySelector('#stop-scoring-btn')).toBeNull();
    const scoreBtn = container.querySelector<HTMLButtonElement>('#score-pending-btn');
    expect(scoreBtn?.disabled).toBe(false);
  });
});

