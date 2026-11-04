import { readFileSync } from 'fs';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';
import {
  buildScoringPrompt,
  Goal,
  validateScoringResponse,
  Video,
} from '../src/core/index.js';
import { OpenRouterClient } from '../src/background/openrouter.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

export const BENCHMARK_GOALS: Goal[] = [
  {
    id: 'g_rust',
    name: 'Backend & Rust',
    description:
      'Systems programming in Rust, async runtimes, databases, and distributed backend engineering',
    weight: 1,
  },
  {
    id: 'g_jp',
    name: 'Japanese Language',
    description:
      'Japanese language learning, listening comprehension, pitch accent, and reading immersion',
    weight: 1,
  },
  {
    id: 'g_fitness',
    name: 'Fitness & Strength',
    description:
      'Evidence-based hypertrophy, strength training, mobility, cardio, and nutrition',
    weight: 1,
  },
];

export const CANDIDATE_FREE_MODELS = [
  'openrouter/free',
  'google/gemma-4-26b-a4b-it:free',
  'google/gemma-4-31b-it:free',
  'nvidia/nemotron-3-ultra-550b-a55b:free',
  'nvidia/nemotron-3.5-lightning:free',
  'liquid/lfm-2.5-2.6b:free',
];

export interface ModelEvaluationSummary {
  model: string;
  validCount: number;
  totalCount: number;
  validJsonRate: number;
  sanityChecksPassed: number;
  sanityChecksTotal: number;
  latencyMs: number;
  error?: string;
}

/**
 * Checks whether returned scores align with ground-truth expectations on our 20-video sample:
 * 1. Rust videos (wl-01, wl-02) have high g_rust relevance (>= 7)
 * 2. Japanese videos (wl-05, wl-06) have high g_jp relevance (>= 7)
 * 3. Fitness videos (wl-09, wl-10) have high g_fitness relevance (>= 7)
 * 4. Pure entertainment videos (wl-13, wl-14) have high fun (>= 6)
 * 5. Low-value outdated videos (wl-19, wl-20) have low relevance (< 3) and low fun (< 3)
 */
export function evaluateScoreSanity(
  validScores: ReturnType<typeof validateScoringResponse>['valid']
): { passed: number; total: number } {
  const byId = new Map(validScores.map((s) => [s.id, s]));
  const checks: boolean[] = [
    (byId.get('wl-01')?.relevance.g_rust ?? 0) >= 7,
    (byId.get('wl-02')?.relevance.g_rust ?? 0) >= 7,
    (byId.get('wl-05')?.relevance.g_jp ?? 0) >= 7,
    (byId.get('wl-06')?.relevance.g_jp ?? 0) >= 7,
    (byId.get('wl-09')?.relevance.g_fitness ?? 0) >= 7,
    (byId.get('wl-10')?.relevance.g_fitness ?? 0) >= 7,
    (byId.get('wl-13')?.fun ?? 0) >= 6,
    (byId.get('wl-14')?.fun ?? 0) >= 6,
    Math.max(...Object.values(byId.get('wl-19')?.relevance ?? { x: 10 })) < 3 &&
    (byId.get('wl-19')?.fun ?? 10) < 3,
    Math.max(...Object.values(byId.get('wl-20')?.relevance ?? { x: 10 })) < 3 &&
    (byId.get('wl-20')?.fun ?? 10) < 3,
  ];
  return {
    passed: checks.filter(Boolean).length,
    total: checks.length,
  };
}

export async function runModelBenchmark(options: {
  apiKey: string;
  models?: string[];
  client?: OpenRouterClient;
}): Promise<ModelEvaluationSummary[]> {
  const samplePath = resolve(__dirname, './sample-videos.json');
  const videos: Video[] = JSON.parse(readFileSync(samplePath, 'utf-8'));
  const models = options.models ?? CANDIDATE_FREE_MODELS;
  const client = options.client ?? new OpenRouterClient({ minIntervalMs: 3100 });

  const { system, user } = buildScoringPrompt(videos, BENCHMARK_GOALS, []);
  const summaries: ModelEvaluationSummary[] = [];

  for (const model of models) {
    const start = Date.now();
    try {
      const raw = await client.chatCompletion({
        apiKey: options.apiKey,
        model,
        system,
        user,
      });
      const latencyMs = Date.now() - start;
      const validation = validateScoringResponse(
        raw,
        videos.map((v) => v.id),
        BENCHMARK_GOALS
      );
      const sanity = evaluateScoreSanity(validation.valid);
      summaries.push({
        model,
        validCount: validation.valid.length,
        totalCount: videos.length,
        validJsonRate: validation.valid.length / videos.length,
        sanityChecksPassed: sanity.passed,
        sanityChecksTotal: sanity.total,
        latencyMs,
      });
    } catch (err) {
      summaries.push({
        model,
        validCount: 0,
        totalCount: videos.length,
        validJsonRate: 0,
        sanityChecksPassed: 0,
        sanityChecksTotal: 10,
        latencyMs: Date.now() - start,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  return summaries;
}

// Allow running directly via node / tsx if invoked from CLI
if (
  typeof process !== 'undefined' &&
  process.argv[1] &&
  process.argv[1].includes('evaluate-models')
) {
  const apiKey = process.env.OPENROUTER_API_KEY ?? '';
  if (!apiKey) {
    console.log(
      'Usage: OPENROUTER_API_KEY=sk-or-... npx tsx scripts/evaluate-models.ts'
    );
  } else {
    runModelBenchmark({ apiKey }).then((res) => {
      console.table(res);
    });
  }
}

