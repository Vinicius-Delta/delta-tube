import { describe, it, expect } from 'vitest';
import {
  buildScoringPrompt,
  toPromptVideoPayload,
  validateScoringResponse,
  Goal,
  Video,
} from '../src/core';

const sampleGoals: Goal[] = [
  {
    id: 'g_rust',
    name: 'Backend/Rust',
    description: 'Systems programming, async Rust, and distributed backends',
    weight: 2,
  },
  {
    id: 'g_jp',
    name: 'Japanese',
    description: 'Japanese language listening and grammar',
    weight: 1,
  },
];

const sampleVideos: Video[] = [
  {
    id: 'vid-1',
    title: 'Tokio Async Deep Dive',
    channel: 'Jon Gjengset',
    durationSeconds: 3600,
    descriptionExcerpt: 'Exploring async executors in Rust.',
    position: 1,
  },
  {
    id: 'vid-2',
    title: 'Daily Japanese Conversation Practice',
    channel: 'Nihongo Lab',
    durationSeconds: 900,
    descriptionExcerpt: 'Listening practice for N3.',
    position: 2,
  },
];

describe('4.1 Batch prompt builder', () => {
  it('includes only allowed fields (id, title, channel, durationSeconds, descriptionExcerpt) in the batch JSON and excludes extra fields like position or goal weights', () => {
    const payload = toPromptVideoPayload(sampleVideos[0]);
    expect(Object.keys(payload).sort()).toEqual([
      'channel',
      'descriptionExcerpt',
      'durationSeconds',
      'id',
      'title',
    ]);
    expect('position' in payload).toBe(false);

    const prompt = buildScoringPrompt(sampleVideos, sampleGoals, [
      'Rust',
      'Japanese',
      'rust',
    ]);

    // Check that the JSON batch embedded in user prompt only has the 5 allowed keys per video
    const batchLine = prompt.user.split('Videos Batch (JSON):\n')[1];
    const parsedBatch = JSON.parse(batchLine);
    expect(parsedBatch).toHaveLength(2);
    for (const item of parsedBatch) {
      expect(Object.keys(item).sort()).toEqual([
        'channel',
        'descriptionExcerpt',
        'durationSeconds',
        'id',
        'title',
      ]);
    }
  });

  it('matches expected prompt structure snapshot', () => {
    const prompt = buildScoringPrompt(sampleVideos, sampleGoals, [
      'rust',
      'japanese',
    ]);
    expect(prompt).toMatchInlineSnapshot(`
      {
        "system": "You are an assistant that classifies YouTube Watch Later videos against a user's goals and entertainment taste.
      Return ONLY a valid JSON array (or a JSON object with a "scores" array) with one entry per input video.
      Do not include markdown commentary outside the JSON.

      Scoring Rubric:
      - theme: A concise, lowercase topic label (1-3 words, e.g. "rust", "japanese", "fitness", "comedy"). Reuse existing theme labels when they fit.
      - relevance: An object mapping EVERY configured goal ID to an integer from 0 to 10:
        - 0-2: Unrelated to the goal
        - 3-4: Tangentially related or very weak connection
        - 5-7: Solidly relevant and useful for the goal
        - 8-10: Directly addresses the core of the goal with high value
      - inspiring: An integer from 0 to 10 measuring awe, motivation, creative craftsmanship, intellectual depth, or perspective shifts:
        - 0-2: Routine, mundane, or purely transactional with no creative or inspiring spark
        - 3-5: Interesting ideas, thoughtful perspective, or mild creative polish
        - 6-8: Inspiring craftsmanship, motivating essay, or deep perspective shift
        - 9-10: Profoundly moving, breathtaking craft, or paradigm-shifting life motivation
      - fun: An integer from 0 to 10 measuring pure entertainment / enjoyment / relaxation value:
        - 0-2: Dry lecture, purely utilitarian reference, or low entertainment
        - 3-5: Moderately engaging informational content
        - 6-8: Entertaining, engaging storytelling, humor, or hobby enjoyment
        - 9-10: Purely fun, hilarious, or captivating leisure watch

      Calibration Examples:
      - A deep-dive "Async Rust Tokio Internals" tutorial for a user with goals {"g_rust": "Rust backend", "g_jp": "Japanese"} -> {"id": "ex1", "theme": "rust", "relevance": {"g_rust": 9, "g_jp": 0}, "inspiring": 4, "fun": 4}
      - A comedy sketch or gaming highlight unrelated to goals -> {"id": "ex2", "theme": "comedy", "relevance": {"g_rust": 0, "g_jp": 0}, "inspiring": 1, "fun": 9}
      - A Japanese street food vlog in Tokyo -> {"id": "ex3", "theme": "japanese", "relevance": {"g_rust": 0, "g_jp": 7}, "inspiring": 6, "fun": 8}
      - A breathtaking documentary on woodworking and Japanese joinery craft -> {"id": "ex4", "theme": "craftsmanship", "relevance": {"g_rust": 0, "g_jp": 3}, "inspiring": 9, "fun": 6}",
        "user": "User Goals:
      - "g_rust" (Backend/Rust): Systems programming, async Rust, and distributed backends
      - "g_jp" (Japanese): Japanese language listening and grammar

      Existing theme labels (reuse these exact labels whenever appropriate instead of inventing near-duplicates):
      ["japanese","rust"]

      Required Output Schema per item:
      {"id": "<video id>", "theme": "<lowercase theme>", "relevance": {"g_rust": <0-10>, "g_jp": <0-10>}, "inspiring": <0-10>, "fun": <0-10>}

      Videos Batch (JSON):
      [{"id":"vid-1","title":"Tokio Async Deep Dive","channel":"Jon Gjengset","durationSeconds":3600,"descriptionExcerpt":"Exploring async executors in Rust."},{"id":"vid-2","title":"Daily Japanese Conversation Practice","channel":"Nihongo Lab","durationSeconds":900,"descriptionExcerpt":"Listening practice for N3."}]",
      }
    `);
  });
});

describe('4.2 Response validator and theme normalization', () => {
  const batchIds = ['vid-1', 'vid-2', 'vid-3'];

  it('validates a well-formed response and normalizes themes to lowercase trimmed strings', () => {
    const raw = JSON.stringify([
      {
        id: 'vid-1',
        theme: '  Rust Programming  ',
        relevance: { g_rust: 9, g_jp: 0 },
        inspiring: 6,
        fun: 5,
      },
      {
        id: 'vid-2',
        theme: 'JAPANESE',
        relevance: { g_rust: 0, g_jp: 8 },
        inspiring: 7,
        fun: 7,
      },
      {
        id: 'vid-3',
        theme: 'comedy',
        relevance: { g_rust: 1, g_jp: 1 },
        inspiring: 2,
        fun: 9,
      },
    ]);

    const res = validateScoringResponse(raw, batchIds, sampleGoals);
    expect(res.missingIds).toEqual([]);
    expect(res.valid).toHaveLength(3);
    expect(res.valid[0].theme).toBe('rust programming');
    expect(res.valid[0].inspiring).toBe(6);
    expect(res.valid[1].theme).toBe('japanese');
    expect(res.valid[1].inspiring).toBe(7);
  });

  it('rejects out-of-range scores, missing goal entries, missing inspiring score, unknown ids, and returns missingIds for partial/malformed batches', () => {
    const raw = `\`\`\`json
    {
      "scores": [
        {
          "id": "vid-1",
          "theme": "Rust",
          "relevance": { "g_rust": 9, "g_jp": 0 },
          "inspiring": 4,
          "fun": 5
        },
        {
          "id": "vid-2",
          "theme": "Japanese",
          "relevance": { "g_rust": 0 },
          "inspiring": 5,
          "fun": 7
        },
        {
          "id": "vid-3",
          "theme": "Comedy",
          "relevance": { "g_rust": 12, "g_jp": 0 },
          "inspiring": 1,
          "fun": 9
        },
        {
          "id": "unknown-id",
          "theme": "Other",
          "relevance": { "g_rust": 5, "g_jp": 5 },
          "inspiring": 5,
          "fun": 5
        }
      ]
    }
    \`\`\``;

    const res = validateScoringResponse(raw, batchIds, sampleGoals);
    expect(res.valid).toHaveLength(1);
    expect(res.valid[0].id).toBe('vid-1');
    // vid-2 is missing g_jp, vid-3 has g_rust = 12 (>10)
    expect(res.missingIds).toEqual(['vid-2', 'vid-3']);
  });

  it('rejects records missing the inspiring field', () => {
    const raw = JSON.stringify([
      {
        id: 'vid-1',
        theme: 'Rust',
        relevance: { g_rust: 9, g_jp: 0 },
        fun: 5,
      },
    ]);
    const res = validateScoringResponse(raw, ['vid-1'], sampleGoals);
    expect(res.valid).toHaveLength(0);
    expect(res.missingIds).toEqual(['vid-1']);
  });

  it('returns empty valid list and all batchIds in missingIds on completely invalid JSON', () => {
    const res = validateScoringResponse(
      'not valid json at all',
      batchIds,
      sampleGoals
    );
    expect(res.valid).toEqual([]);
    expect(res.missingIds).toEqual(batchIds);
  });
});

