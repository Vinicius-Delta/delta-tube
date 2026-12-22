import { Goal, ScoreRecord, Video } from './types';

export interface PromptVideoPayload {
  id: string;
  title: string;
  channel: string;
  durationSeconds: number;
  descriptionExcerpt: string;
}

/**
 * Extracts strictly the allowed fields for sending to OpenRouter:
 * id, title, channel, durationSeconds, descriptionExcerpt.
 * Never includes position or any other field.
 */
export function toPromptVideoPayload(video: Video): PromptVideoPayload {
  return {
    id: video.id,
    title: video.title,
    channel: video.channel,
    durationSeconds: video.durationSeconds,
    descriptionExcerpt: video.descriptionExcerpt,
  };
}

export interface ScoringMessages {
  system: string;
  user: string;
}

/**
 * Builds the system and user prompt messages for scoring a batch of videos.
 */
export function buildScoringPrompt(
  videos: Video[],
  goals: Goal[],
  existingThemes: string[] = []
): ScoringMessages {
  const normalizedVocab = Array.from(
    new Set(
      existingThemes
        .map((t) => t.trim().toLowerCase())
        .filter((t) => t.length > 0)
    )
  ).sort();

  const goalsSection = goals
    .map((g) => `- "${g.id}" (${g.name}): ${g.description}`)
    .join('\n');

  const vocabSection =
    normalizedVocab.length > 0
      ? `Existing theme labels (reuse these exact labels whenever appropriate instead of inventing near-duplicates):\n${JSON.stringify(normalizedVocab)}`
      : 'Existing theme labels: [] (none yet; create concise lowercase labels like "rust", "japanese", "game design", "cooking").';

  const system = [
    'You are an assistant that classifies YouTube Watch Later videos against a user\'s goals and entertainment taste.',
    'Return ONLY a valid JSON array (or a JSON object with a "scores" array) with one entry per input video.',
    'Do not include markdown commentary outside the JSON.',
    '',
    'Scoring Rubric:',
    '- theme: A concise, lowercase topic label (1-3 words, e.g. "rust", "japanese", "fitness", "comedy"). Reuse existing theme labels when they fit.',
    '- relevance: An object mapping EVERY configured goal ID to an integer from 0 to 10:',
    '  - 0-2: Unrelated to the goal',
    '  - 3-4: Tangentially related or very weak connection',
    '  - 5-7: Solidly relevant and useful for the goal',
    '  - 8-10: Directly addresses the core of the goal with high value',
    '- inspiring: An integer from 0 to 10 measuring awe, motivation, creative craftsmanship, intellectual depth, or perspective shifts:',
    '  - 0-2: Routine, mundane, or purely transactional with no creative or inspiring spark',
    '  - 3-5: Interesting ideas, thoughtful perspective, or mild creative polish',
    '  - 6-8: Inspiring craftsmanship, motivating essay, or deep perspective shift',
    '  - 9-10: Profoundly moving, breathtaking craft, or paradigm-shifting life motivation',
    '- fun: An integer from 0 to 10 measuring pure entertainment / enjoyment / relaxation value:',
    '  - 0-2: Dry lecture, purely utilitarian reference, or low entertainment',
    '  - 3-5: Moderately engaging informational content',
    '  - 6-8: Entertaining, engaging storytelling, humor, or hobby enjoyment',
    '  - 9-10: Purely fun, hilarious, or captivating leisure watch',
    '',
    'Calibration Examples:',
    '- A deep-dive "Async Rust Tokio Internals" tutorial for a user with goals {"g_rust": "Rust backend", "g_jp": "Japanese"} -> {"id": "ex1", "theme": "rust", "relevance": {"g_rust": 9, "g_jp": 0}, "inspiring": 4, "fun": 4}',
    '- A comedy sketch or gaming highlight unrelated to goals -> {"id": "ex2", "theme": "comedy", "relevance": {"g_rust": 0, "g_jp": 0}, "inspiring": 1, "fun": 9}',
    '- A Japanese street food vlog in Tokyo -> {"id": "ex3", "theme": "japanese", "relevance": {"g_rust": 0, "g_jp": 7}, "inspiring": 6, "fun": 8}',
    '- A breathtaking documentary on woodworking and Japanese joinery craft -> {"id": "ex4", "theme": "craftsmanship", "relevance": {"g_rust": 0, "g_jp": 3}, "inspiring": 9, "fun": 6}',
  ].join('\n');

  const batchPayload = videos.map(toPromptVideoPayload);

  const user = [
    'User Goals:',
    goalsSection,
    '',
    vocabSection,
    '',
    'Required Output Schema per item:',
    `{"id": "<video id>", "theme": "<lowercase theme>", "relevance": {${goals.map((g) => `"${g.id}": <0-10>`).join(', ')}}, "inspiring": <0-10>, "fun": <0-10>}`,
    '',
    'Videos Batch (JSON):',
    JSON.stringify(batchPayload),
  ].join('\n');

  return { system, user };
}

export interface ValidationResult {
  valid: ScoreRecord[];
  missingIds: string[];
}

/**
 * Extracts a JSON array of records from a raw LLM response string.
 * Handles markdown code fences and `{ scores: [...] }` / `{ items: [...] }` wrappers.
 */
function extractRawArray(rawText: string): unknown[] | null {
  let cleaned = rawText.trim();

  // Strip ```json ... ``` fences if present
  const fenceMatch = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenceMatch) {
    cleaned = fenceMatch[1].trim();
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    // Try locating first '[' and last ']'
    const startIdx = cleaned.indexOf('[');
    const endIdx = cleaned.lastIndexOf(']');
    if (startIdx !== -1 && endIdx > startIdx) {
      try {
        parsed = JSON.parse(cleaned.slice(startIdx, endIdx + 1));
      } catch {
        return null;
      }
    } else {
      return null;
    }
  }

  if (Array.isArray(parsed)) {
    return parsed;
  }

  if (parsed && typeof parsed === 'object') {
    const obj = parsed as Record<string, unknown>;
    for (const key of ['scores', 'results', 'items', 'videos', 'data']) {
      if (Array.isArray(obj[key])) {
        return obj[key] as unknown[];
      }
    }
    if (typeof obj.id === 'string' && typeof obj.theme === 'string') {
      return [obj];
    }
    for (const val of Object.values(obj)) {
      if (Array.isArray(val)) {
        return val as unknown[];
      }
    }
  }

  return null;
}

function toValidScoreNumber(val: unknown): number | null {
  if (typeof val === 'number') {
    if (!Number.isNaN(val) && Number.isFinite(val) && val >= 0 && val <= 10) {
      return Math.round(val);
    }
    return null;
  }
  if (typeof val === 'string' && val.trim() !== '') {
    const parsed = Number(val.trim());
    if (
      !Number.isNaN(parsed) &&
      Number.isFinite(parsed) &&
      parsed >= 0 &&
      parsed <= 10
    ) {
      return Math.round(parsed);
    }
  }
  return null;
}

/**
 * Validates the LLM response against the expected batch video IDs and goals.
 * Normalizes theme labels (lowercase, trimmed).
 * Never returns invalid records; any batch video without a valid record is listed in `missingIds`.
 */
export function validateScoringResponse(
  rawResponse: string,
  batchVideoIds: string[],
  goals: Goal[]
): ValidationResult {
  const expectedSet = new Set(batchVideoIds);
  const validMap = new Map<string, ScoreRecord>();

  const arr = extractRawArray(rawResponse);
  if (!arr) {
    return {
      valid: [],
      missingIds: [...batchVideoIds],
    };
  }

  for (const item of arr) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;

    const id = typeof rec.id === 'string' ? rec.id : undefined;
    if (!id || !expectedSet.has(id) || validMap.has(id)) continue;

    if (typeof rec.theme !== 'string') continue;
    const normalizedTheme = rec.theme.trim().toLowerCase();
    if (normalizedTheme.length === 0) continue;

    const inspiringVal = toValidScoreNumber(rec.inspiring);
    if (inspiringVal === null) continue;

    const funVal = toValidScoreNumber(rec.fun);
    if (funVal === null) continue;

    let rawRel: Record<string, unknown> | null = null;
    if (rec.relevance && typeof rec.relevance === 'object') {
      rawRel = rec.relevance as Record<string, unknown>;
    } else if (goals.length === 1 && toValidScoreNumber(rec.relevance) !== null) {
      rawRel = { [goals[0].id]: rec.relevance };
    }
    if (!rawRel) continue;

    const lowerKeyMap = new Map<string, unknown>();
    for (const [k, v] of Object.entries(rawRel)) {
      lowerKeyMap.set(k.trim().toLowerCase(), v);
    }

    const validatedRel: Record<string, number> = {};
    let allGoalsValid = true;
    for (const goal of goals) {
      const candidateVal =
        rawRel[goal.id] ??
        rawRel[goal.name] ??
        lowerKeyMap.get(goal.id.toLowerCase()) ??
        lowerKeyMap.get(goal.name.trim().toLowerCase());
      const scoreVal = toValidScoreNumber(candidateVal);
      if (scoreVal === null) {
        allGoalsValid = false;
        break;
      }
      validatedRel[goal.id] = scoreVal;
    }

    if (!allGoalsValid) continue;

    validMap.set(id, {
      id,
      theme: normalizedTheme,
      inspiring: inspiringVal,
      fun: funVal,
      relevance: validatedRel,
    });
  }

  const valid: ScoreRecord[] = [];
  const missingIds: string[] = [];

  for (const id of batchVideoIds) {
    const record = validMap.get(id);
    if (record) {
      valid.push(record);
    } else {
      missingIds.push(id);
    }
  }

  return { valid, missingIds };
}

