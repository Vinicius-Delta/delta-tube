import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import {
  buildQueue,
  defaultSettings,
  Goal,
  Video,
} from '../src/core';
import {
  BENCHMARK_GOALS,
  CANDIDATE_FREE_MODELS,
  runModelBenchmark,
} from '../scripts/evaluate-models';
import { OpenRouterClient } from '../src/background/openrouter';
import { ScoreStore, StorageLike } from '../src/background/storage';
import { BackgroundOrchestrator } from '../src/background/orchestrator';
import { runApplyLoop, VideoNotFoundError } from '../src/content/page-adapter';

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

describe('10.1 Default model selection benchmark on 20-video sample', () => {
  it('runs the scoring prompt against candidate OpenRouter :free models and verifies defaultSettings uses the winning model and ordered fallbacks', async () => {
    const sampleVideos: Video[] = JSON.parse(
      readFileSync(resolve(__dirname, '../scripts/sample-videos.json'), 'utf-8')
    );
    expect(sampleVideos).toHaveLength(20);

    const buildRealisticScores = (omitCount = 0) =>
      sampleVideos.slice(0, sampleVideos.length - omitCount).map((v) => {
        const isRust = ['wl-01', 'wl-02', 'wl-03', 'wl-04', 'wl-17'].includes(
          v.id
        );
        const isJp = ['wl-05', 'wl-06', 'wl-07', 'wl-08', 'wl-18'].includes(
          v.id
        );
        const isFit = ['wl-09', 'wl-10', 'wl-11', 'wl-12'].includes(v.id);
        const isFun = ['wl-13', 'wl-14', 'wl-15', 'wl-16'].includes(v.id);
        const isJunk = ['wl-19', 'wl-20'].includes(v.id);

        return {
          id: v.id,
          theme: isRust
            ? 'rust'
            : isJp
              ? 'japanese'
              : isFit
                ? 'fitness'
                : isFun
                  ? 'gaming'
                  : 'misc',
          relevance: {
            g_rust: isRust ? 9 : 0,
            g_jp: isJp ? 8 : 0,
            g_fitness: isFit ? 8 : 0,
          },
          inspiring: isJunk ? 1 : 5,
          fun: isFun ? 9 : isJunk ? 1 : 5,
        };
      });

    const fetchMock = vi.fn(async (_url: string, init: RequestInit) => {
      const body = JSON.parse(init.body as string);
      const model: string = body.model;
      const omit =
        model === CANDIDATE_FREE_MODELS[CANDIDATE_FREE_MODELS.length - 1]
          ? 1
          : 0;

      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  scores: buildRealisticScores(omit),
                }),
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

    const summaries = await runModelBenchmark({
      apiKey: 'sk-or-test',
      client,
    });

    expect(summaries).toHaveLength(CANDIDATE_FREE_MODELS.length);
    expect(summaries[0].model).toBe(CANDIDATE_FREE_MODELS[0]);
    expect(summaries[0].validJsonRate).toBe(1.0);
    expect(summaries[0].sanityChecksPassed).toBe(10);

    // Confirm defaultSettings matches the chosen primary model and runners-up
    expect(defaultSettings.primaryModel).toBe(CANDIDATE_FREE_MODELS[0]);
    expect(defaultSettings.fallbackModels).toEqual(
      CANDIDATE_FREE_MODELS.slice(1)
    );
  });
});

describe('11.1 End-to-end integration check on 120-video Watch Later list', () => {
  it('scores 120 videos within free-tier batch limits (6 requests), respects theme-run & mood rhythm, preserves overrides across goal edit + rescore, and applies the top 25 to the Watch Later list', async () => {
    const store = new ScoreStore(createMockStorage());
    await store.setApiKey('sk-or-v1-integration');

    const initialGoals: Goal[] = [...BENCHMARK_GOALS];
    await store.saveSettings({
      ...defaultSettings,
      goals: initialGoals,
      mode: 'Balanced',
      k: 25,
    });

    // Generate 120 Watch Later videos across diverse themes and goals
    const themes = [
      'rust',
      'databases',
      'distributed-systems',
      'japanese',
      'linguistics',
      'anime',
      'hypertrophy',
      'mobility',
      'nutrition',
      'comedy',
      'speedrunning',
      'gamedev',
    ];
    const videos120: Video[] = Array.from({ length: 120 }, (_, i) => {
      const idx = i + 1;
      return {
        id: `vid-${idx}`,
        title: `Watch Later Video #${idx}`,
        channel: `Creator ${(idx % 15) + 1}`,
        durationSeconds: 10 * 60, // 10 minutes each
        descriptionExcerpt: `Description for video ${idx}`,
        position: idx,
      };
    });

    let openRouterRequestCount = 0;
    const fetchMock = vi.fn(async (_url: string, init: RequestInit) => {
      openRouterRequestCount++;
      const body = JSON.parse(init.body as string);
      const userMsg: string = body.messages[1].content;
      const batch: Array<{ id: string }> = JSON.parse(
        userMsg.split('Videos Batch (JSON):\n')[1]
      );

      // Extract goal ids from prompt
      const goalMatches = Array.from(userMsg.matchAll(/- "(g_[^"]+)"/g)).map(
        (m) => m[1]
      );

      const scores = batch.map((v, bIdx) => {
        const num = parseInt(v.id.replace('vid-', ''), 10);
        const theme = themes[num % themes.length];
        const rel: Record<string, number> = {};
        for (const gId of goalMatches) {
          rel[gId] = 2;
        }
        if (num % 4 === 0 && goalMatches[0]) rel[goalMatches[0]] = 8 + (bIdx % 3);
        if (num % 4 === 1 && goalMatches[1]) rel[goalMatches[1]] = 8 + (bIdx % 3);

        const inspiring = num % 4 === 2 ? 8 + (bIdx % 3) : 2;
        const fun = num % 4 === 3 ? 9 : 2;
        return {
          id: v.id,
          theme,
          relevance: rel,
          inspiring,
          fun,
        };
      });

      return new Response(
        JSON.stringify({
          choices: [{ message: { content: JSON.stringify(scores) } }],
        }),
        { status: 200 }
      );
    });

    const client = new OpenRouterClient({
      fetchFn: fetchMock as unknown as typeof fetch,
      minIntervalMs: 0,
    });

    // Simulate live Watch Later playlist order
    const liveWatchLaterIds = videos120.map((v) => v.id);

    const orchestrator = new BackgroundOrchestrator(store, client, {
      async sendToActiveTab(msg) {
        if (msg.type === 'CONTENT_READ_LIST') {
          return { ok: true, videos: videos120 };
        }
        if (msg.type === 'CONTENT_APPLY_QUEUE') {
          const result = await runApplyLoop({
            isWatchLater: () => true,
            queueVideoIds: msg.queueVideoIds as string[],
            pacing: 'Fast',
            sleepFn: async () => { },
            moveToTopFn: async (videoId) => {
              const idx = liveWatchLaterIds.indexOf(videoId);
              if (idx === -1) throw new VideoNotFoundError(videoId);
              liveWatchLaterIds.splice(idx, 1);
              liveWatchLaterIds.unshift(videoId);
            },
          });
          return { ok: true, result };
        }
        return { ok: true };
      },
      sendToTab: async () => ({ ok: true }), broadcastEvent() { },
    });

    // 1. Read 120-item Watch Later list
    await orchestrator.handleMessage({ type: 'READ_LIST' });

    // 2. First full scoring: 120 videos / batchSize 20 = 6 requests (well within ~20 req/min free tier)
    const scoreRes = await orchestrator.handleMessage({ type: 'SCORE_PENDING' });
    expect(scoreRes.ok).toBe(true);
    expect(openRouterRequestCount).toBe(6);

    const state1 = (await orchestrator.getStatusAndPreview())!;
    expect(state1.scoredCount).toBe(120);
    expect(state1.pendingCount).toBe(0);
    expect(state1.preview?.queue).toHaveLength(25);

    // 3. Verify theme-run rule (max 3 consecutive, max 60m) and Balanced rhythm (U, U, I, F)
    const q1 = state1.preview!.queue;
    for (let i = 0; i < q1.length; i++) {
      const mod = i % 4;
      const expectedLane =
        mod === 2 ? 'inspiring' : mod === 3 ? 'fun' : 'useful';
      expect(q1[i].lane).toBe(expectedLane);
    }
    let consecutiveSameTheme = 1;
    for (let i = 1; i < q1.length; i++) {
      if (q1[i].score.theme === q1[i - 1].score.theme) {
        consecutiveSameTheme++;
        expect(consecutiveSameTheme).toBeLessThanOrEqual(3);
      } else {
        consecutiveSameTheme = 1;
      }
    }

    // 4. Add a manual override on vid-119 (fun = 10, theme = 'special-override')
    await orchestrator.handleMessage({
      type: 'SAVE_OVERRIDE',
      videoId: 'vid-119',
      override: { fun: 10, theme: 'special-override' },
    });

    // 5. Edit goal description and rescore -> overrides survive and take precedence
    const editedGoals: Goal[] = [
      {
        ...initialGoals[0],
        description: 'Updated Rust systems & WebAssembly engineering',
      },
      initialGoals[1],
      initialGoals[2],
    ];
    await orchestrator.handleMessage({
      type: 'SAVE_SETTINGS',
      settings: {
        ...state1.settings,
        goals: editedGoals,
      },
    });

    const stateBeforeRescore = await orchestrator.getStatusAndPreview();
    expect(stateBeforeRescore.pendingCount).toBe(120);

    await orchestrator.handleMessage({ type: 'SCORE_PENDING' });
    expect(openRouterRequestCount).toBe(12); // 6 more requests for the rescore

    const stateAfterRescore = await orchestrator.getStatusAndPreview();
    expect(stateAfterRescore.effectiveScores['vid-119'].fun).toBe(10);
    expect(stateAfterRescore.effectiveScores['vid-119'].theme).toBe(
      'special-override'
    );

    const previewedTop25Ids = stateAfterRescore.preview!.queue.map(
      (item) => item.video.id
    );
    expect(previewedTop25Ids).toHaveLength(25);
    expect(previewedTop25Ids).toContain('vid-119');

    // 6. Apply produces the exact previewed top 25 at the top of Watch Later, leaving remaining 95 in relative order
    const applyRes = await orchestrator.handleMessage({ type: 'APPLY_QUEUE' });
    expect(applyRes.ok).toBe(true);
    expect(liveWatchLaterIds.slice(0, 25)).toEqual(previewedTop25Ids);
    expect(liveWatchLaterIds).toHaveLength(120);
  });
});

