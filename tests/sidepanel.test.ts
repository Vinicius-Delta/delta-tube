// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest';
import { formatApplySummary, mountSidePanel, SidePanelDeps } from '../src/sidepanel';
import { BackgroundOrchestrator } from '../src/background/orchestrator';
import { ScoreStore, StorageLike } from '../src/background/storage';
import { OpenRouterClient } from '../src/background/openrouter';
import type { ApplyResult } from '../src/content/page-adapter';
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

describe('Descriptions that could not be fetched', () => {
  it('shows the reason without calling the list read a failure', async () => {
    const container = document.createElement('div');
    const store = new ScoreStore(createMockStorage());
    await store.saveVideos(sampleVideos);
    await store.saveRuntimeState({ detailsWarning: 'The quota is used up.' });
    const getState = () => new BackgroundOrchestrator(store).getStatusAndPreview();
    await mountSidePanel(container, {
      getState,
      readList: async () => ({ ok: true, state: await getState() }),
      scorePending: async () => ({ ok: true, state: await getState() }),
      changeMode: getState,
      saveOverride: getState,
      clearOverride: getState,
      applyQueue: async () => ({ ok: true, state: await getState() }),
      cancelApply: async () => {},
      openOptions: () => {},
    });
    expect(container.querySelector('#details-warning')?.textContent).toContain('The quota is used up.');
    expect(container.querySelector('#error-banner')).toBeNull();
    expect(container.querySelector('#total-count')?.textContent).toBe('3');
  });
});

describe('Export list as JSON', () => {
  it('is disabled with no list, then downloads videos, scores and goals without API keys', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);

    const store = new ScoreStore(createMockStorage());
    await store.setApiKey('sk-or-v1-secret-test-key-123456');
    await store.saveSettings({
      ...defaultSettings,
      goals: [{ id: 'g1', name: 'Rust', description: 'Systems', weight: 1 }],
    });
    const orchestrator = new BackgroundOrchestrator(store);
    const downloadFile = vi.fn();
    const getState = () => orchestrator.getStatusAndPreview();

    const controller = await mountSidePanel(container, {
      getState,
      readList: async () => ({ ok: true, state: await getState() }),
      scorePending: async () => ({ ok: true, state: await getState() }),
      changeMode: getState,
      saveOverride: getState,
      clearOverride: getState,
      applyQueue: async () => ({ ok: true, state: await getState() }),
      cancelApply: async () => { },
      openOptions: () => { },
      downloadFile,
    });

    const button = () =>
      container.querySelector<HTMLButtonElement>('#export-list-btn')!;
    expect(button().disabled).toBe(true);

    await store.saveVideos(sampleVideos);
    await store.saveScores(
      [{ id: 'v1', theme: 'rust', relevance: { g1: 9 }, inspiring: 5, fun: 2 }],
      (await store.getSettings()).goals
    );
    await controller.refreshState();
    button().click();

    expect(downloadFile).toHaveBeenCalledTimes(1);
    const [fileName, json] = downloadFile.mock.calls[0];
    expect(fileName).toMatch(/^deltatube-watch-later-\d{4}-\d{2}-\d{2}\.json$/);
    const data = JSON.parse(json);
    expect(data.videos.map((v: { id: string }) => v.id)).toEqual(['v1', 'v2', 'v3']);
    expect(data.videos[0].score.relevance).toEqual({ g1: 9 });
    expect(data.videos[1].score).toBeNull();
    expect(data.goals[0].name).toBe('Rust');
    expect(json).not.toContain('sk-or');
  });
});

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
      cancelApply: async () => { },
      openOptions: () => { },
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
                  { id: 'v1', theme: 'rust', relevance: { g1: 9 }, inspiring: 2, fun: 4 },
                  { id: 'v2', theme: 'comedy', relevance: { g1: 1 }, inspiring: 2, fun: 4 },
                  { id: 'v3', theme: 'misc', relevance: { g1: 1 }, inspiring: 1, fun: 1 },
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
      sendToTab: async () => ({ ok: true }), broadcastEvent() { },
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
      openOptions: () => { },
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

    // Human-readable rhythm labels replace developer acronyms
    const modeOptionTexts = Array.from(
      container.querySelectorAll<HTMLOptionElement>('#preview-mode-select option')
    ).map((o) => o.textContent);
    expect(modeOptionTexts).toEqual([
      'Focus · 3 Learn : 1 Inspiring : 1 Fun',
      'Balanced · 2 Learn : 1 Inspiring : 1 Fun',
      'Chill · 1 Learn : 1 Inspiring : 2 Fun',
    ]);

    // Plain user terminology for low-relevance candidates without math jargon
    const cleanupCard = container.querySelector('#cleanup-card');
    expect(cleanupCard?.querySelector('h2')?.textContent).toContain('Low-Relevance Candidates');
    expect(cleanupCard?.textContent).not.toContain('relevance < 3');
    expect(cleanupCard?.textContent).toContain('Low-relevance candidates');

    // Secondary sections (Other Scored Videos) default to collapsed (<details>)
    const otherDetails = container.querySelector<HTMLDetailsElement>('#other-scored-details');
    expect(otherDetails).not.toBeNull();
    expect(otherDetails?.hasAttribute('open')).toBe(false);
    expect(otherDetails?.querySelector('summary')?.textContent).toContain(
      'Other Scored Videos Outside Target Queue'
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

    // v2 is now in the preview list with an overridden marker, NEW rank-shift badge, and no extra OpenRouter call occurred
    expect(openRouterCalls).toBe(2);
    const v2Row = container.querySelector('#preview-table [data-video-id="v2"]');
    expect(v2Row).not.toBeNull();
    expect(v2Row?.textContent).toContain('Fun:9*');
    expect(v2Row?.textContent).toContain('overridden');
    expect(v2Row?.querySelector('.rank-shift-badge')?.textContent).toBe('NEW');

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
      container.querySelector('#preview-table [data-video-id="v2"]')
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
      cancelApply: async () => { },
      openOptions: () => { },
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

  it('renders Priority dropdown beside Mood selector, wires changePriority, and displays metadata badges', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);

    const store = new ScoreStore(createMockStorage());
    await store.saveSettings({
      ...defaultSettings,
      queuePriority: 'relevance',
      goals: [{ id: 'g1', name: 'Rust', description: 'Learn Rust', weight: 1 }],
    });

    const videosWithMeta: Video[] = [
      {
        id: 'v1',
        title: 'Modern Rust',
        channel: 'RustCh',
        durationSeconds: 600,
        descriptionExcerpt: '',
        position: 1,
        publishedAt: Date.now() - 14 * 86_400_000, // 2 weeks ago
        viewCount: 1_500_000,
      },
    ];
    await store.saveVideos(videosWithMeta);
    await store.saveScores(
      [{ id: 'v1', theme: 'rust', relevance: { g1: 9 }, inspiring: 2, fun: 5 }],
      [{ id: 'g1', name: 'Rust', description: 'Learn Rust', weight: 1 }]
    );

    const orchestrator = new BackgroundOrchestrator(store);
    let changedPriorityValue: string | null = null;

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
      changePriority: async (priority) => {
        changedPriorityValue = priority;
        return orchestrator.changePriority(priority);
      },
      saveOverride: async () => orchestrator.getStatusAndPreview(),
      clearOverride: async () => orchestrator.getStatusAndPreview(),
      applyQueue: async () => ({
        ok: true,
        state: await orchestrator.getStatusAndPreview(),
      }),
      cancelApply: async () => { },
      openOptions: () => { },
    });

    // 1. Priority dropdown is rendered beside Mood selector
    const prioritySelect = container.querySelector<HTMLSelectElement>(
      '#preview-priority-select'
    );
    expect(prioritySelect).not.toBeNull();
    expect(prioritySelect?.value).toBe('relevance');

    const modeSelect = container.querySelector<HTMLSelectElement>(
      '#preview-mode-select'
    );
    expect(modeSelect).not.toBeNull();

    // 2. Badges for published date and view count are displayed
    const pubBadge = container.querySelector('.badge-pub');
    expect(pubBadge).not.toBeNull();
    expect(pubBadge?.textContent).toBe('2w ago');

    const viewsBadge = container.querySelector('.badge-views');
    expect(viewsBadge).not.toBeNull();
    expect(viewsBadge?.textContent).toBe('1.5M views');

    // 3. Changing Priority triggers changePriority
    prioritySelect!.value = 'most_recent_published';
    prioritySelect!.dispatchEvent(new Event('change'));
    await new Promise((r) => setTimeout(r, 15));

    expect(changedPriorityValue).toBe('most_recent_published');
    const updatedSettings = await store.getSettings();
    expect(updatedSettings.queuePriority).toBe('most_recent_published');
  });

  it('renders responsive Queue Card List with thumbnail, channel, duration, lane badge, and expandable drawer', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);

    const store = new ScoreStore(createMockStorage());
    await store.saveSettings({
      ...defaultSettings,
      goals: [{ id: 'g1', name: 'Rust', description: 'Learn Rust', weight: 1 }],
    });

    const videosWithMeta: Video[] = [
      {
        id: 'dQw4w9WgXcQ',
        title: 'Learn Rust Concurrency in Depth',
        channel: 'Rust Mastery',
        durationSeconds: 1245,
        descriptionExcerpt: '',
        position: 1,
      },
    ];
    await store.saveVideos(videosWithMeta);
    await store.saveScores(
      [{ id: 'dQw4w9WgXcQ', theme: 'concurrency', relevance: { g1: 9 }, inspiring: 3, fun: 6 }],
      [{ id: 'g1', name: 'Rust', description: 'Learn Rust', weight: 1 }]
    );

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
      cancelApply: async () => { },
      openOptions: () => { },
    });

    // 1. Verifies queue card list container and card exist
    const list = container.querySelector('#preview-table.queue-card-list');
    expect(list).not.toBeNull();
    const card = container.querySelector('.queue-card[data-video-id="dQw4w9WgXcQ"]');
    expect(card).not.toBeNull();

    // 2. Thumbnail with standard YouTube mqdefault URL
    const thumb = card?.querySelector<HTMLImageElement>('.queue-card-thumb');
    expect(thumb).not.toBeNull();
    expect(thumb?.getAttribute('src')).toBe('https://i.ytimg.com/vi/dQw4w9WgXcQ/mqdefault.jpg');

    // 3. Channel, duration, and position overlay
    expect(card?.querySelector('.queue-card-pos')?.textContent).toBe('#1');
    expect(card?.querySelector('.queue-card-duration')?.textContent).toBe('20:45');
    expect(card?.querySelector('.queue-card-channel')?.textContent).toBe('Rust Mastery');
    expect(card?.querySelector('.queue-card-title')?.textContent).toBe('Learn Rust Concurrency in Depth');

    // 4. Lane badge cleanly rendered
    const laneBadge = card?.querySelector('.lane-badge');
    expect(laneBadge).not.toBeNull();
    expect(laneBadge?.classList.contains('lane-useful')).toBe(true);
    expect(laneBadge?.textContent).toBe('Useful: Rust');

    // 5. Expandable per-card drawer exists with summary and breakdown
    const drawer = card?.querySelector('details.queue-drawer');
    expect(drawer).not.toBeNull();
    const drawerSummary = drawer?.querySelector('summary.queue-drawer-summary');
    expect(drawerSummary).not.toBeNull();
    expect(drawerSummary?.textContent).toContain('Scores & Overrides');
    expect(drawerSummary?.textContent).toContain('Inspiring:3');
    expect(drawerSummary?.textContent).toContain('Fun:6');

    // 6. Goal allocation bar is visible while unbordered breakdown is hidden, and session runtime pill is shown
    const runtimePill = container.querySelector('.preview-runtime-pill');
    expect(runtimePill).not.toBeNull();
    expect(runtimePill?.textContent).toContain('21m');

    const allocBar = container.querySelector('.goal-alloc-bar');
    expect(allocBar).not.toBeNull();
    const hiddenBreakdown = container.querySelector<HTMLElement>('#goal-minutes-totals');
    expect(hiddenBreakdown?.style.display).toBe('none');

    // Hover on allocation segment reveals tooltip with color meaning and cross-highlights matching queue cards
    const seg = container.querySelector<HTMLElement>('.goal-alloc-seg');
    expect(seg).not.toBeNull();
    const tooltip = container.querySelector<HTMLElement>('#goal-alloc-tooltip');
    expect(tooltip).not.toBeNull();
    expect(tooltip?.classList.contains('visible')).toBe(false);

    seg?.dispatchEvent(new Event('mouseenter'));
    expect(tooltip?.classList.contains('visible')).toBe(true);
    expect(tooltip?.textContent).toContain('Rust');
    expect(tooltip?.textContent).toContain('21 min');
    expect(list?.classList.contains('is-highlighting-goal')).toBe(true);
    expect(card?.classList.contains('is-goal-match')).toBe(true);

    seg?.click();
    expect(card?.classList.contains('is-spotlighted')).toBe(true);

    seg?.dispatchEvent(new Event('mouseleave'));
    expect(tooltip?.classList.contains('visible')).toBe(false);
    expect(list?.classList.contains('is-highlighting-goal')).toBe(false);
    expect(card?.classList.contains('is-goal-match')).toBe(false);

    // Keyboard focus and Enter/Space on allocation segment also reveals tooltip and spotlights first card
    seg?.dispatchEvent(new Event('focus'));
    expect(tooltip?.classList.contains('visible')).toBe(true);
    expect(list?.classList.contains('is-highlighting-goal')).toBe(true);
    seg?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    expect(card?.classList.contains('is-spotlighted')).toBe(true);
    seg?.dispatchEvent(new Event('blur'));
    expect(tooltip?.classList.contains('visible')).toBe(false);

    // Drawer body contains score breakdown and Edit Scores button
    const drawerBody = drawer?.querySelector('.queue-drawer-body');
    expect(drawerBody?.textContent).toContain('Inspiring Score');
    expect(drawerBody?.textContent).toContain('Fun Score');
    expect(drawerBody?.textContent).toContain('Goal Relevance');
    expect(drawerBody?.querySelector('.edit-override-btn')).not.toBeNull();
  });

  it('renders Inspiring lane badge and supports editing Inspiring score via override drawer', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);

    const store = new ScoreStore(createMockStorage());
    await store.saveSettings({
      ...defaultSettings,
      mode: 'Chill', // U I F F
      goals: [{ id: 'g1', name: 'Rust', description: 'Learn Rust', weight: 1 }],
    });

    const videos: Video[] = [
      { id: 'v_learn', title: 'Rust Basics', channel: 'C1', durationSeconds: 600, descriptionExcerpt: '', position: 1 },
      { id: 'v_insp', title: 'Art of Woodworking', channel: 'C2', durationSeconds: 600, descriptionExcerpt: '', position: 2 },
    ];
    await store.saveVideos(videos);
    await store.saveScores(
      [
        { id: 'v_learn', theme: 'rust', relevance: { g1: 9 }, inspiring: 2, fun: 2 },
        { id: 'v_insp', theme: 'craft', relevance: { g1: 1 }, inspiring: 8, fun: 2 },
      ],
      [{ id: 'g1', name: 'Rust', description: 'Learn Rust', weight: 1 }]
    );

    const orchestrator = new BackgroundOrchestrator(store);

    await mountSidePanel(container, {
      getState: () => orchestrator.getStatusAndPreview(),
      readList: async () => ({ ok: true, state: await orchestrator.getStatusAndPreview() }),
      scorePending: async () => ({ ok: true, state: await orchestrator.getStatusAndPreview() }),
      changeMode: async (mode) => {
        const r = await orchestrator.handleMessage({ type: 'BUILD_PREVIEW', mode });
        return r.state as any;
      },
      saveOverride: async (videoId, override) => {
        const r = await orchestrator.handleMessage({ type: 'SAVE_OVERRIDE', videoId, override });
        return r.state as any;
      },
      clearOverride: async (videoId) => {
        const r = await orchestrator.handleMessage({ type: 'CLEAR_OVERRIDE', videoId });
        return r.state as any;
      },
      applyQueue: async () => ({ ok: true, state: await orchestrator.getStatusAndPreview() }),
      cancelApply: async () => {},
      openOptions: () => {},
    });

    // v_insp is in the inspiring slot (Chill slot 2) and gets the 'lane-inspiring' badge
    const inspCard = container.querySelector('.queue-card[data-video-id="v_insp"]');
    expect(inspCard).not.toBeNull();
    const laneBadge = inspCard?.querySelector('.lane-badge');
    expect(laneBadge?.classList.contains('lane-inspiring')).toBe(true);
    expect(laneBadge?.textContent).toBe('Inspiring');

    // Click Edit Scores on v_insp
    const editBtn = inspCard?.querySelector<HTMLButtonElement>('.edit-override-btn')!;
    editBtn.click();

    // Verify Inspiring (0-10) input exists and edit it
    const inspInput = container.querySelector<HTMLInputElement>('.ov-inspiring-input');
    expect(inspInput).not.toBeNull();
    expect(inspInput?.value).toBe('8');

    inspInput!.value = '10';
    container.querySelector<HTMLButtonElement>('.save-override-btn[data-video-id="v_insp"]')!.click();
    await new Promise((r) => setTimeout(r, 15));

    const updatedCard = container.querySelector('.queue-card[data-video-id="v_insp"]');
    expect(updatedCard?.textContent).toContain('Inspiring:10*');
    expect(updatedCard?.textContent).toContain('overridden');
  });
});

describe('formatApplySummary: honest apply results', () => {
  const base = { cancelled: false, skippedVideoIds: [] as string[], failedVideoIds: [] as string[] };

  it('shows provider-specific missing key prompt for Google Gemini and OpenRouter', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);

    const store = new ScoreStore(createMockStorage());
    await store.saveSettings({
      ...defaultSettings,
      provider: 'gemini',
      goals: [{ id: 'g1', name: 'Rust', description: 'desc', weight: 1 }],
    });
    const orchestrator = new BackgroundOrchestrator(store);

    await mountSidePanel(container, {
      getState: () => orchestrator.getStatusAndPreview(),
      readList: async () => ({ ok: true, state: await orchestrator.getStatusAndPreview() }),
      scorePending: async () => ({ ok: true, state: await orchestrator.getStatusAndPreview() }),
      applyQueue: async () => ({ ok: true, state: await orchestrator.getStatusAndPreview() }),
      saveOverride: async () => orchestrator.getStatusAndPreview(),
      clearOverride: async () => orchestrator.getStatusAndPreview(),
      changeMode: async () => orchestrator.getStatusAndPreview(),
      changePriority: async () => orchestrator.getStatusAndPreview(),
      cancelApply: async () => { },
      openOptions: () => { },
    });

    const alertEl = container.querySelector('#missing-key-prompt');
    expect(alertEl).not.toBeNull();
    expect(alertEl?.textContent).toContain('Google Gemini API key not configured');
  });

  it('some videos skipped: shows moved and skipped counts and does not claim full success', () => {
    const msg = formatApplySummary({
      ...base,
      completedMoves: 20,
      totalMoves: 25,
      skippedVideoIds: ['a', 'b', 'c', 'd', 'e'],
    });
    expect(msg).toContain('Moved 20 of 25');
    expect(msg).toContain('5 skipped');
    expect(msg).not.toContain('Successfully');
  });

  it('nothing took effect: shows 0 moved and the failed count, no success claim', () => {
    const msg = formatApplySummary({
      ...base,
      completedMoves: 0,
      totalMoves: 4,
      failedVideoIds: ['a', 'b', 'c', 'd'],
    });
    expect(msg).toContain('Moved 0 of 4');
    expect(msg).toContain('4 failed');
    expect(msg).not.toContain('Successfully');
  });

  it('everything moved: states the apply succeeded', () => {
    const msg = formatApplySummary({ ...base, completedMoves: 25, totalMoves: 25 });
    expect(msg).toBe('Successfully applied 25 of 25 videos to the top of Watch Later!');
  });

  it('keeps cancelled and error summaries', () => {
    expect(
      formatApplySummary({ ...base, cancelled: true, completedMoves: 10, totalMoves: 25 })
    ).toContain('Apply cancelled: 10 of 25');
    expect(
      formatApplySummary({ ...base, completedMoves: 3, totalMoves: 25, error: 'boom' })
    ).toContain('Apply stopped after 3 of 25 moves: boom');
  });
});

describe('Marking videos for removal in the side panel', () => {
  const evil = '<img src=x onerror=alert(1)> "quoted"';
  const applied = (ids: string[], more: Partial<ApplyResult> = {}): ApplyResult => ({
    completedMoves: 1,
    totalMoves: 1,
    removedVideoIds: ids,
    totalRemovals: ids.length,
    skippedVideoIds: [],
    failedVideoIds: [],
    cancelled: false,
    ...more,
  });
  const settle = () => new Promise((r) => setTimeout(r, 5));

  /** v1 is queued, v2 is scored but not queued and v3 is a low-relevance candidate. */
  async function open(options: { goals?: boolean; result?: ApplyResult } = {}) {
    const container = document.createElement('div');
    document.body.replaceChildren(container);
    const goals = [{ id: 'g1', name: 'Rust', description: 'Systems', weight: 1 }];
    const store = new ScoreStore(createMockStorage());
    await store.saveSettings({ ...defaultSettings, goals: options.goals === false ? [] : goals });
    await store.saveVideos(sampleVideos.map((v) => (v.id === 'v2' ? { ...v, title: evil } : v)));
    const score = (id: string, useful: number, fun: number) => ({
      id,
      theme: 't',
      relevance: { g1: useful },
      inspiring: 1,
      fun,
    });
    await store.saveScores([score('v1', 9, 1), score('v2', 4, 4), score('v3', 1, 1)], goals);

    const sent: Array<Record<string, unknown>> = [];
    let finish: () => void = () => {};
    let reading: Promise<void> = Promise.resolve();
    let tabAnswers = true;
    const orchestrator = new BackgroundOrchestrator(store, undefined, {
      async sendToActiveTab(message, onTab) {
        sent.push(message);
        await onTab?.(7);
        await new Promise<void>((r) => (finish = r));
        return { ok: true, result: options.result ?? applied(message.removeVideoIds as string[]) };
      },
      sendToTab: async () => ({ ok: tabAnswers }), broadcastEvent() {},
    });
    const ask = async (message: Record<string, unknown>) =>
      (await orchestrator.handleMessage(message as never)) as any;
    const getState = () => orchestrator.getStatusAndPreview();
    const deps: SidePanelDeps = {
      getState,
      readList: async () => {
        await reading;
        return { ok: true, state: await getState() };
      },
      scorePending: async () => ({ ok: true, state: await getState() }),
      changeMode: getState,
      saveOverride: getState,
      clearOverride: getState,
      setMarked: async (videoId, marked) => (await ask({ type: 'SET_MARKED', videoId, marked })).state,
      applyQueue: (removeVideoIds) => ask({ type: 'APPLY_QUEUE', removeVideoIds }),
      cancelApply: () => ask({ type: 'CANCEL_APPLY' }),
      openOptions: () => {},
    };
    const controller = await mountSidePanel(container, deps);
    const find = (selector: string) => container.querySelector<HTMLElement>(selector);
    return {
      container,
      controller,
      sent,
      find,
      text: (selector: string) => find(selector)?.textContent?.replace(/\s+/g, ' ').trim() ?? null,
      /** Clicks Remove or Undo of a video in one of the lists. */
      async mark(place: string, id: string) {
        const button = find(`[data-key="${place}:${id}"]`)!;
        button.focus();
        button.click();
        await settle();
      },
      markElsewhere: async (videoId: string, marked: boolean) => {
        await ask({ type: 'SET_MARKED', videoId, marked });
        await controller.refreshState();
      },
      marked: async () => (await getState()).marked,
      async apply() {
        find('#start-apply-btn')!.click();
        find('#confirm-apply-btn')!.click();
        await settle();
      },
      async finish() {
        finish();
        await settle();
      },
      /** Closes the panel and opens it again, as a new page. */
      async reopen() {
        const again = document.createElement('div');
        document.body.replaceChildren(again);
        const reopened = await mountSidePanel(again, deps);
        return { root: again, controller: reopened };
      },
      loseTab: () => (tabAnswers = false),
      holdRead() {
        let release = () => {};
        reading = new Promise((r) => (release = r));
        return release;
      },
    };
  }

  it('marks from the queue, the other scored videos and the candidates, and undoes', async () => {
    const p = await open();
    await p.mark('queue', 'v1');
    expect(await p.marked()).toEqual(['v1']);
    expect(p.find('#preview-table [data-video-id="v1"]')).toBeNull();
    await p.mark('other', 'v2');
    await p.mark('cleanup', 'v3');
    expect(await p.marked()).toEqual(['v1', 'v2', 'v3']);
    expect(p.text('#marked-list h3')).toBe('Marked for removal (3)');
    expect(p.text('#cleanup-list')).toContain('Marked for removal');
    expect(p.sent).toEqual([]);

    await p.mark('marked', 'v1');
    await p.mark('cleanup', 'v3');
    expect(await p.marked()).toEqual(['v2']);
    expect(p.find('#preview-table [data-video-id="v1"]')).not.toBeNull();
    await p.mark('marked', 'v2');
    expect(p.find('#marked-list')).toBeNull();
  });

  it('shows titles as text and names the video of each button', async () => {
    const p = await open();
    await p.mark('other', 'v2');
    p.find('#start-apply-btn')!.click();
    expect(p.container.querySelector('img[src="x"]')).toBeNull();
    expect(p.text('#marked-list li span')).toBe(evil);
    expect(p.text('#apply-confirm-removals li')).toBe(evil);
    expect(p.find('[data-key="marked:v2"]')!.getAttribute('aria-label')).toBe(`Undo removal of ${evil}`);
    expect(p.find('[data-key="queue:v1"]')!.getAttribute('aria-label')).toBe('Remove Rust Async Internals');
  });

  it('keeps the focus and the open list while marking', async () => {
    const p = await open();
    p.find('#other-scored-details')!.setAttribute('open', '');
    await p.mark('other', 'v2');
    expect(p.find('#other-scored-details')!.hasAttribute('open')).toBe(true);
    expect((document.activeElement as HTMLElement).dataset.key).toBe('other:v2');
    // v1 leaves the queue, so the focus goes to where it can be undone.
    await p.mark('queue', 'v1');
    expect((document.activeElement as HTMLElement).dataset.key).toBe('marked:v1');
  });

  it('shows both counts, the titles and the warning, and applies only after confirming', async () => {
    const p = await open();
    await p.mark('cleanup', 'v3');
    expect(p.text('#start-apply-btn')).toBe('Apply to Watch Later (1 removal, 1 move)');
    p.find('#start-apply-btn')!.click();
    const box = p.text('#apply-confirm-box')!;
    expect(box).toContain('Remove 1 video from your YouTube Watch Later playlist and move 1 video to the top?');
    expect(box).toContain('Low Value Outdated Announcement');
    expect(box).toContain("can't be undone");
    expect(p.sent).toEqual([]);
    p.find('#abort-apply-btn')!.click();
    expect(await p.marked()).toEqual(['v3']);

    await p.apply();
    expect(p.sent).toMatchObject([{ removeVideoIds: ['v3'], queueVideoIds: ['v1'] }]);
  });

  it('brings the whole confirmation into view when it opens', async () => {
    const p = await open();
    const shown: string[] = [];
    HTMLElement.prototype.scrollIntoView = function (this: HTMLElement) {
      shown.push(this.id);
    };
    p.find('#start-apply-btn')!.click();
    delete (HTMLElement.prototype as Partial<HTMLElement>).scrollIntoView;
    expect(shown).toEqual(['apply-confirm-box']);
  });

  it('mentions only the moves when nothing is marked', async () => {
    const p = await open();
    expect(p.text('#start-apply-btn')).toBe('Apply to Watch Later (1 move)');
    p.find('#start-apply-btn')!.click();
    expect(p.text('#apply-confirm-box')).toContain('Move these 1 videos to the top');
    expect(p.text('#apply-confirm-box')).not.toMatch(/remov/i);
  });

  it('applies only removals without goals, and keeps the summary on screen', async () => {
    const p = await open({ goals: false, result: applied(['v3'], { completedMoves: 0, totalMoves: 0 }) });
    expect(p.find('#apply-controls')).toBeNull();
    await p.markElsewhere('v3', true);
    expect(p.text('#start-apply-btn')).toBe('Apply to Watch Later (1 removal)');
    p.find('#start-apply-btn')!.click();
    expect(p.text('#apply-confirm-box')).not.toContain('to the top');
    p.find('#abort-apply-btn')!.click();
    await p.apply();
    await p.finish();
    expect(p.find('#marked-list')).toBeNull();
    expect(p.text('#apply-summary')).toBe('Successfully removed 1 video from Watch Later!');
  });

  it('closes the confirmation when a video is marked or undone elsewhere', async () => {
    const p = await open();
    await p.mark('cleanup', 'v3');
    p.find('#start-apply-btn')!.click();
    await p.controller.refreshState();
    expect(p.find('#apply-confirm-box')).not.toBeNull();
    await p.markElsewhere('v2', true);
    expect(p.find('#apply-confirm-box')).toBeNull();
    p.find('#start-apply-btn')!.click();
    await p.markElsewhere('v2', false);
    expect(p.find('#apply-confirm-box')).toBeNull();
  });

  it('does not apply an outdated confirmation left on screen while a score is edited', async () => {
    const p = await open();
    await p.mark('cleanup', 'v3');
    p.find('[data-video-id="v1"] .edit-override-btn')!.click();
    p.find('#start-apply-btn')!.click();
    const confirm = p.find('#confirm-apply-btn')!;
    p.find('.ov-fun-input')!.focus();
    await p.markElsewhere('v2', true);
    confirm.click();
    await settle();
    expect(p.sent).toEqual([]);
    expect(p.find('#apply-confirm-box')).toBeNull();
  });

  it('counts removals and moves in one progress, and still lets a video be undone', async () => {
    const p = await open();
    await p.mark('cleanup', 'v3');
    await p.mark('other', 'v2');
    await p.apply();
    expect(p.text('#apply-progress-panel .cue-status-line')).toContain('0 / 3 removals and moves');
    p.controller.setApplyProgress({
      completedMoves: 0,
      totalMoves: 1,
      completedRemovals: 1,
      totalRemovals: 2,
      removedVideoId: 'v3',
      skippedVideoIds: [],
    });
    expect(p.text('#apply-progress-panel .cue-status-line')).toContain('1 / 3');
    expect(p.find('.progress-bar-inner')!.style.width).toBe('33%');
    await p.mark('marked', 'v2');
    expect(await p.marked()).toEqual(['v3']);
    await p.finish();
  });

  it('shows a running apply in a panel opened after it started, and then its result', async () => {
    const p = await open();
    await p.mark('cleanup', 'v3');
    await p.apply();
    const { root, controller } = await p.reopen();
    const line = () => root.querySelector('#apply-progress-panel .cue-status-line')?.textContent;
    expect(line()).toContain('0 / 2');
    expect(root.querySelector('#cancel-apply-btn')).not.toBeNull();
    expect(root.querySelector('#start-apply-btn')).toBeNull();
    expect(root.querySelector<HTMLButtonElement>('#read-list-btn')!.disabled).toBe(true);

    await p.finish();
    await controller.showApplyResult(applied(['v3']));
    expect(line()).toBeUndefined();
    expect(root.querySelector('#apply-summary')!.textContent).toContain('Successfully removed 1 video');
    expect(root.querySelector<HTMLButtonElement>('#read-list-btn')!.disabled).toBe(false);
  });

  it('shows the progress and the end of an apply while a score is edited, and keeps what was typed', async () => {
    const p = await open();
    await p.mark('cleanup', 'v3');
    await p.apply();
    const { root, controller } = await p.reopen();
    root.querySelector<HTMLButtonElement>('[data-video-id="v1"] .edit-override-btn')!.click();
    const field = root.querySelector<HTMLInputElement>('.ov-theme-input')!;
    field.focus();
    field.value = 'half typed';
    const typing = () => document.activeElement === field && field.value === 'half typed';

    controller.setApplyProgress({
      completedMoves: 0,
      totalMoves: 1,
      completedRemovals: 1,
      totalRemovals: 1,
      skippedVideoIds: [],
    });
    expect(root.querySelector('#apply-progress-panel')!.textContent).toContain('1 / 2');
    expect(typing()).toBe(true);

    await p.finish();
    await controller.showApplyResult(applied(['v3']));
    expect(root.querySelector('#apply-progress-panel')).toBeNull();
    expect(root.querySelector('#apply-summary')!.textContent).toContain('Successfully removed 1 video');
    expect(root.querySelector<HTMLButtonElement>('#read-list-btn')!.disabled).toBe(false);
    expect(typing()).toBe(true);

    // The buttons drawn in the meantime work.
    root.querySelector<HTMLButtonElement>('#start-apply-btn')!.click();
    expect(root.querySelector('#apply-confirm-box')).not.toBeNull();
  });

  it('says when a cancel did not reach the page', async () => {
    const p = await open();
    await p.apply();
    p.find('#cancel-apply-btn')!.click();
    await settle();
    expect(p.find('#cancel-error')).toBeNull();
    p.loseTab();
    p.find('#cancel-apply-btn')!.click();
    await settle();
    expect(p.text('#cancel-error')).toContain('did not reach the Watch Later tab');
    await p.finish();
    expect(p.find('#cancel-error')).toBeNull();
  });

  it('does not offer to read the list while applying, nor to apply while reading', async () => {
    const p = await open();
    const disabled = (selector: string) => (p.find(selector) as HTMLButtonElement).disabled;
    const release = p.holdRead();
    p.find('#read-list-btn')!.click();
    expect(disabled('#start-apply-btn')).toBe(true);
    release();
    await settle();
    expect(disabled('#start-apply-btn')).toBe(false);
    await p.apply();
    expect(disabled('#read-list-btn')).toBe(true);
    await p.finish();
    expect(disabled('#read-list-btn')).toBe(false);
  });

  it('claims full success only when everything was done', () => {
    const r = (more: Partial<ApplyResult>) =>
      formatApplySummary(applied(['a', 'b'], { completedMoves: 25, totalMoves: 25, ...more }));
    expect(r({})).toBe('Successfully removed 2 videos and moved 25 to the top of Watch Later!');
    expect(r({ totalRemovals: 3, failedVideoIds: ['c'] })).toBe(
      'Removed 2 of 3 videos and moved 25 of 25 videos to the top of Watch Later. 1 failed (no effect).'
    );
    expect(r({ totalRemovals: 3, skippedVideoIds: ['c'] })).not.toContain('Successfully');
    expect(r({ cancelled: true, totalRemovals: 3, completedMoves: 0 })).toBe(
      'Apply cancelled: 2 of 3 removals and 0 of 25 moves completed.'
    );
    expect(r({ error: 'boom', completedMoves: 4 })).toBe(
      'Apply stopped after 2 of 2 removals and 4 of 25 moves: boom'
    );
    expect(
      formatApplySummary(applied([], { completedMoves: 0, totalMoves: 0 }))
    ).toBe('Nothing was changed: every removal was undone.');
  });
});
