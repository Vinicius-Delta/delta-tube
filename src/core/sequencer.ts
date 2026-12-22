import {
  Goal,
  MoodMode,
  QueueItem,
  QueueLane,
  QueuePriority,
  QueueResult,
  ScoreRecord,
  Settings,
  Video,
} from './types';
import { normalizeGoalWeights } from './scores';

export interface ScoredCandidate {
  video: Video;
  score: ScoreRecord;
}

/**
 * Returns the repeating lane rhythm for a given mood mode.
 * Focus = U U U I F, Balanced = U U I F, Chill = U I F F
 */
export function getMoodPattern(mode: MoodMode): QueueLane[] {
  switch (mode) {
    case 'Focus':
      return ['useful', 'useful', 'useful', 'inspiring', 'fun'];
    case 'Chill':
      return ['useful', 'inspiring', 'fun', 'fun'];
    case 'Balanced':
    default:
      return ['useful', 'useful', 'inspiring', 'fun'];
  }
}

/**
 * Returns the planned lane ('useful' or 'fun') for 0-based slot index.
 */
export function getSlotLane(mode: MoodMode, slotIndex: number): QueueLane {
  const pattern = getMoodPattern(mode);
  return pattern[slotIndex % pattern.length];
}

/**
 * Highest relevance score for a candidate across the configured goals.
 */
export function maxGoalRelevance(score: ScoreRecord, goals: Goal[]): number {
  if (goals.length === 0) {
    const vals = Object.values(score.relevance);
    return vals.length > 0 ? Math.max(...vals) : 0;
  }
  let max = 0;
  for (const g of goals) {
    const val = score.relevance[g.id] ?? 0;
    if (val > max) max = val;
  }
  return max;
}

/**
 * Checks whether a candidate is eligible for a specific goal's useful sub-lane.
 */
export function isEligibleForGoal(
  score: ScoreRecord,
  goalId: string,
  relevanceThreshold: number
): boolean {
  return (score.relevance[goalId] ?? 0) >= relevanceThreshold;
}

/**
 * Checks whether a candidate is eligible for the inspiring lane.
 */
export function isEligibleForInspiring(
  score: ScoreRecord,
  inspiringThreshold: number
): boolean {
  return score.inspiring >= inspiringThreshold;
}

/**
 * Checks whether a candidate is eligible for the fun lane.
 */
export function isEligibleForFun(
  score: ScoreRecord,
  funThreshold: number
): boolean {
  return score.fun >= funThreshold;
}

/**
 * Checks whether placing `candidate` after `currentQueue` respects the theme-run rule:
 * - At most 3 consecutive videos on the same theme
 * - At most 60 minutes (3600 seconds) on the same theme
 * - A single video longer than 60 minutes (> 3600s) is allowed ONLY as a run of its own
 *   (i.e. previous video has a different theme, and any subsequent video must have a different theme).
 */
export function passesThemeRunLimit(
  currentQueue: QueueItem[],
  candidate: ScoredCandidate
): boolean {
  const candidateTheme = candidate.score.theme.trim().toLowerCase();
  const candidateMinutes = candidate.video.durationSeconds / 60;

  if (currentQueue.length === 0) {
    return true;
  }

  let runCount = 0;
  let runMinutes = 0;

  for (let i = currentQueue.length - 1; i >= 0; i--) {
    const itemTheme = currentQueue[i].score.theme.trim().toLowerCase();
    if (itemTheme === candidateTheme) {
      runCount++;
      runMinutes += currentQueue[i].video.durationSeconds / 60;
    } else {
      break;
    }
  }

  if (runCount === 0) {
    // Different theme from previous video: always allowed (even if > 60 minutes, as a run of its own)
    return true;
  }

  // Candidate shares the current run's theme
  if (runCount >= 3) {
    return false;
  }

  // If the current run already exceeds 60 minutes (e.g., previous video was a >60m solo run),
  // or adding this candidate would exceed 60 minutes, disallow.
  if (runMinutes + candidateMinutes > 60) {
    return false;
  }

  return true;
}

/**
 * Orders goals by deficit (`targetMinutes - creditedMinutes`) descending.
 * Ties broken by higher goal weight, then by goal order in `goals`.
 */
export function rankGoalsByDeficit(
  goals: Goal[],
  creditedMinutesByGoal: Record<string, number>
): Goal[] {
  const shares = normalizeGoalWeights(goals);
  const shareMap = new Map<string, number>();
  for (const s of shares) {
    shareMap.set(s.id, s.share);
  }

  const totalUsefulMinutes = goals.reduce(
    (sum, g) => sum + (creditedMinutesByGoal[g.id] ?? 0),
    0
  );

  const indexed = goals.map((goal, index) => {
    const share = shareMap.get(goal.id) ?? 0;
    const target = share * totalUsefulMinutes;
    const credited = creditedMinutesByGoal[goal.id] ?? 0;
    const deficit = target - credited;
    return { goal, index, deficit, share };
  });

  indexed.sort((a, b) => {
    if (Math.abs(b.deficit - a.deficit) > 1e-9) {
      return b.deficit - a.deficit;
    }
    if (Math.abs(b.share - a.share) > 1e-9) {
      return b.share - a.share;
    }
    return a.index - b.index;
  });

  return indexed.map((item) => item.goal);
}

/**
 * Comparator for candidates within a banded quality tier according to active QueuePriority.
 */
function compareCandidates(
  a: ScoredCandidate,
  b: ScoredCandidate,
  priority: QueuePriority,
  lane: 'useful' | 'inspiring' | 'fun',
  goalId?: string,
  goals?: Goal[]
): number {
  if (priority === 'most_recent_published') {
    const pubA = a.video.publishedAt ?? 0;
    const pubB = b.video.publishedAt ?? 0;
    if (pubB !== pubA) {
      return pubB - pubA;
    }
  } else if (priority === 'most_recent_added') {
    const addedA = a.video.addedAt ?? a.video.position;
    const addedB = b.video.addedAt ?? b.video.position;
    if (addedB !== addedA) {
      return addedB - addedA;
    }
  } else if (priority === 'most_popular') {
    const viewsA = a.video.viewCount ?? 0;
    const viewsB = b.video.viewCount ?? 0;
    if (viewsB !== viewsA) {
      return viewsB - viewsA;
    }
  }

  // Fallback to score / relevance strategy
  if (lane === 'useful' && goalId) {
    const relA = a.score.relevance[goalId] ?? 0;
    const relB = b.score.relevance[goalId] ?? 0;
    if (relB !== relA) return relB - relA;
    if (b.score.inspiring !== a.score.inspiring) return b.score.inspiring - a.score.inspiring;
    if (b.score.fun !== a.score.fun) return b.score.fun - a.score.fun;
  } else if (lane === 'inspiring') {
    if (b.score.inspiring !== a.score.inspiring) return b.score.inspiring - a.score.inspiring;
    const maxRelA = goals ? maxGoalRelevance(a.score, goals) : 0;
    const maxRelB = goals ? maxGoalRelevance(b.score, goals) : 0;
    if (maxRelB !== maxRelA) return maxRelB - maxRelA;
    if (b.score.fun !== a.score.fun) return b.score.fun - a.score.fun;
  } else {
    // lane === 'fun'
    if (b.score.fun !== a.score.fun) return b.score.fun - a.score.fun;
    if (b.score.inspiring !== a.score.inspiring) return b.score.inspiring - a.score.inspiring;
    const maxRelA = goals ? maxGoalRelevance(a.score, goals) : 0;
    const maxRelB = goals ? maxGoalRelevance(b.score, goals) : 0;
    if (maxRelB !== maxRelA) return maxRelB - maxRelA;
  }

  // Tie-breaker: original Watch Later position ASC, then ID
  if (a.video.position !== b.video.position) {
    return a.video.position - b.video.position;
  }
  return a.video.id.localeCompare(b.video.id);
}

/**
 * Picks the best candidate for a given goal sub-lane.
 * Partitions eligible candidates into High (8–10) and Medium (threshold–7) bands,
 * and sorts within the highest non-empty band by active QueuePriority.
 */
export function pickBestForGoal(
  candidates: ScoredCandidate[],
  goalId: string,
  relevanceThreshold: number,
  currentQueue: QueueItem[],
  enforceThemeRule: boolean,
  priority: QueuePriority = 'relevance'
): ScoredCandidate | undefined {
  const eligible = candidates.filter((c) => {
    if (!isEligibleForGoal(c.score, goalId, relevanceThreshold)) return false;
    if (enforceThemeRule && !passesThemeRunLimit(currentQueue, c)) return false;
    return true;
  });

  if (eligible.length === 0) return undefined;

  const highBand = eligible.filter(
    (c) => (c.score.relevance[goalId] ?? 0) >= 8
  );
  const pool = highBand.length > 0 ? highBand : eligible;

  pool.sort((a, b) => compareCandidates(a, b, priority, 'useful', goalId));

  return pool[0];
}

/**
 * Picks the best candidate for an inspiring slot.
 * Partitions eligible candidates into High (8–10) and Medium (threshold–7) bands,
 * and sorts within the highest non-empty band by active QueuePriority.
 */
export function pickBestForInspiring(
  candidates: ScoredCandidate[],
  goals: Goal[],
  inspiringThreshold: number,
  currentQueue: QueueItem[],
  enforceThemeRule: boolean,
  priority: QueuePriority = 'relevance'
): ScoredCandidate | undefined {
  const eligible = candidates.filter((c) => {
    if (!isEligibleForInspiring(c.score, inspiringThreshold)) return false;
    if (enforceThemeRule && !passesThemeRunLimit(currentQueue, c)) return false;
    return true;
  });

  if (eligible.length === 0) return undefined;

  const highBand = eligible.filter((c) => c.score.inspiring >= 8);
  const pool = highBand.length > 0 ? highBand : eligible;

  pool.sort((a, b) =>
    compareCandidates(a, b, priority, 'inspiring', undefined, goals)
  );

  return pool[0];
}

/**
 * Picks the best candidate for a fun slot.
 * Partitions eligible candidates into High (8–10) and Medium (threshold–7) bands,
 * and sorts within the highest non-empty band by active QueuePriority.
 */
export function pickBestForFun(
  candidates: ScoredCandidate[],
  goals: Goal[],
  funThreshold: number,
  currentQueue: QueueItem[],
  enforceThemeRule: boolean,
  priority: QueuePriority = 'relevance'
): ScoredCandidate | undefined {
  const eligible = candidates.filter((c) => {
    if (!isEligibleForFun(c.score, funThreshold)) return false;
    if (enforceThemeRule && !passesThemeRunLimit(currentQueue, c)) return false;
    return true;
  });

  if (eligible.length === 0) return undefined;

  const highBand = eligible.filter((c) => c.score.fun >= 8);
  const pool = highBand.length > 0 ? highBand : eligible;

  pool.sort((a, b) =>
    compareCandidates(a, b, priority, 'fun', undefined, goals)
  );

  return pool[0];
}

/**
 * Computes proportional minute credit across goals for which the video is eligible
 * (relevance >= relevanceThreshold).
 */
export function computeGoalMinuteCredits(
  candidate: ScoredCandidate,
  goals: Goal[],
  relevanceThreshold: number
): Record<string, number> {
  const eligibleGoals = goals.filter((g) =>
    isEligibleForGoal(candidate.score, g.id, relevanceThreshold)
  );
  if (eligibleGoals.length === 0) {
    return {};
  }

  const totalRel = eligibleGoals.reduce(
    (sum, g) => sum + (candidate.score.relevance[g.id] ?? 0),
    0
  );
  const durationMinutes = candidate.video.durationSeconds / 60;
  const credits: Record<string, number> = {};

  if (totalRel <= 0) {
    return credits;
  }

  for (const g of eligibleGoals) {
    const rel = candidate.score.relevance[g.id] ?? 0;
    credits[g.id] = (durationMinutes * rel) / totalRel;
  }

  return credits;
}

/**
 * Flags videos whose highest goal relevance is below 3, inspiring score is below 3, and fun score is below 3.
 */
export function detectCleanupCandidates(
  videos: Video[],
  scores: Record<string, ScoreRecord>,
  goals: Goal[]
): Video[] {
  const cleanup: Video[] = [];
  for (const video of videos) {
    const score = scores[video.id];
    if (!score) continue;
    const maxRel = maxGoalRelevance(score, goals);
    if (maxRel < 3 && score.inspiring < 3 && score.fun < 3) {
      cleanup.push(video);
    }
  }
  return cleanup;
}

/**
 * Pure, deterministic queue sequencer.
 * Turns scored Watch Later videos into an ordered top-K queue.
 */
export function buildQueue(
  videos: Video[],
  scores: Record<string, ScoreRecord>,
  goals: Goal[],
  settings: Pick<
    Settings,
    'mode' | 'k' | 'relevanceThreshold' | 'funThreshold'
  > & { inspiringThreshold?: number; queuePriority?: QueuePriority }
): QueueResult {
  const { mode, k, relevanceThreshold, funThreshold } = settings;
  const inspiringThreshold = settings.inspiringThreshold ?? 6;
  const queuePriority = settings.queuePriority ?? 'relevance';

  // Exclude unscored videos, preserve deterministic ordering
  const scoredPool: ScoredCandidate[] = videos
    .filter((v) => Boolean(scores[v.id]))
    .map((v) => ({ video: v, score: scores[v.id] }));

  const cleanup = detectCleanupCandidates(videos, scores, goals);

  const goalMinutesTotal: Record<string, number> = {};
  for (const g of goals) {
    goalMinutesTotal[g.id] = 0;
  }

  if (goals.length === 0 || k <= 0) {
    return {
      queue: [],
      cleanup,
      shortBy: Math.max(0, k),
      goalMinutesTotal,
    };
  }

  const usedIds = new Set<string>();
  const queue: QueueItem[] = [];

  for (let slotIdx = 0; slotIdx < k; slotIdx++) {
    const remaining = scoredPool.filter((c) => !usedIds.has(c.video.id));
    if (remaining.length === 0) break;

    const plannedLane = getSlotLane(mode, slotIdx);
    const rankedGoals = rankGoalsByDeficit(goals, goalMinutesTotal);

    let chosen: ScoredCandidate | undefined;
    let actualLane: QueueLane = plannedLane;
    let chosenGoalId: string | undefined;

    const tryUsefulWithTheme = (enforceTheme: boolean): boolean => {
      for (const goal of rankedGoals) {
        const pick = pickBestForGoal(
          remaining,
          goal.id,
          relevanceThreshold,
          queue,
          enforceTheme,
          queuePriority
        );
        if (pick) {
          chosen = pick;
          actualLane = 'useful';
          chosenGoalId = goal.id;
          return true;
        }
      }
      return false;
    };

    const tryInspiringWithTheme = (enforceTheme: boolean): boolean => {
      const pick = pickBestForInspiring(
        remaining,
        goals,
        inspiringThreshold,
        queue,
        enforceTheme,
        queuePriority
      );
      if (pick) {
        chosen = pick;
        actualLane = 'inspiring';
        chosenGoalId = undefined;
        return true;
      }
      return false;
    };

    const tryFunWithTheme = (enforceTheme: boolean): boolean => {
      const pick = pickBestForFun(
        remaining,
        goals,
        funThreshold,
        queue,
        enforceTheme,
        queuePriority
      );
      if (pick) {
        chosen = pick;
        actualLane = 'fun';
        chosenGoalId = undefined;
        return true;
      }
      return false;
    };

    const tryLane = (lane: QueueLane, enforceTheme: boolean): boolean => {
      if (lane === 'useful') return tryUsefulWithTheme(enforceTheme);
      if (lane === 'inspiring') return tryInspiringWithTheme(enforceTheme);
      return tryFunWithTheme(enforceTheme);
    };

    const laneFallbackOrder: QueueLane[] =
      plannedLane === 'useful'
        ? ['useful', 'inspiring', 'fun']
        : plannedLane === 'inspiring'
        ? ['inspiring', 'useful', 'fun']
        : ['fun', 'inspiring', 'useful'];

    for (const lane of laneFallbackOrder) {
      if (tryLane(lane, true)) break;
    }

    if (!chosen) {
      for (const lane of laneFallbackOrder) {
        if (tryLane(lane, false)) break;
      }
    }

    if (!chosen) {
      // No eligible videos remain in any lane
      break;
    }

    usedIds.add(chosen.video.id);

    const credits = computeGoalMinuteCredits(
      chosen,
      goals,
      relevanceThreshold
    );
    for (const [gId, mins] of Object.entries(credits)) {
      goalMinutesTotal[gId] = (goalMinutesTotal[gId] ?? 0) + mins;
    }

    queue.push({
      position: queue.length + 1,
      video: chosen.video,
      score: chosen.score,
      lane: actualLane,
      goalId: chosenGoalId,
      goalMinutesCredited: credits,
    });
  }

  return {
    queue,
    cleanup,
    shortBy: Math.max(0, k - queue.length),
    goalMinutesTotal,
  };
}

