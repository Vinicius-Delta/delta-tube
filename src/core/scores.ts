import { Goal, Override, ScoreRecord } from './types';

/**
 * Deterministic hash over goal ids and descriptions (weights and names excluded,
 * though order-independent or sorted by id so reordering weights doesn't invalidate scores).
 */
export function goalsHash(goals: Goal[]): string {
  const canonical = [...goals]
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((g) => ({
      id: g.id,
      description: g.description.trim(),
    }));
  const serialized = JSON.stringify(canonical);

  // FNV-1a 32-bit hash, returned as 8-char hex string
  let hash = 0x811c9dc5;
  for (let i = 0; i < serialized.length; i++) {
    hash ^= serialized.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

/**
 * Merges a model ScoreRecord with an optional manual Override.
 * Overridden fields take precedence over model fields; cleared/undefined override fields
 * fall back to the model score.
 */
export function effectiveScore(
  score: ScoreRecord,
  override?: Override
): ScoreRecord {
  if (!override) {
    return {
      id: score.id,
      theme: score.theme,
      inspiring: score.inspiring,
      fun: score.fun,
      relevance: { ...score.relevance },
    };
  }

  const mergedRelevance: Record<string, number> = { ...score.relevance };
  if (override.relevance) {
    for (const [goalId, val] of Object.entries(override.relevance)) {
      if (typeof val === 'number' && !Number.isNaN(val)) {
        mergedRelevance[goalId] = val;
      }
    }
  }

  const theme =
    override.theme !== undefined && override.theme.trim() !== ''
      ? override.theme.trim().toLowerCase()
      : score.theme;

  const inspiring =
    typeof override.inspiring === 'number' && !Number.isNaN(override.inspiring)
      ? override.inspiring
      : score.inspiring;

  const fun =
    typeof override.fun === 'number' && !Number.isNaN(override.fun)
      ? override.fun
      : score.fun;

  return {
    id: score.id,
    theme,
    inspiring,
    fun,
    relevance: mergedRelevance,
  };
}

/**
 * Removes a deleted goal's relevance override from all video override records.
 * Other overrides (theme, inspiring, fun, and relevance for remaining goals) are preserved.
 * Empty override entries are pruned cleanly.
 */
export function pruneOverridesForGoal(
  overrides: Record<string, Override>,
  deletedGoalId: string
): Record<string, Override> {
  const result: Record<string, Override> = {};

  for (const [videoId, override] of Object.entries(overrides)) {
    const next: Override = {};
    if (override.theme !== undefined) {
      next.theme = override.theme;
    }
    if (override.inspiring !== undefined) {
      next.inspiring = override.inspiring;
    }
    if (override.fun !== undefined) {
      next.fun = override.fun;
    }
    if (override.relevance) {
      const nextRel: Record<string, number> = {};
      for (const [gId, val] of Object.entries(override.relevance)) {
        if (gId !== deletedGoalId) {
          nextRel[gId] = val;
        }
      }
      if (Object.keys(nextRel).length > 0) {
        next.relevance = nextRel;
      }
    }

    if (
      next.theme !== undefined ||
      next.inspiring !== undefined ||
      next.fun !== undefined ||
      next.relevance !== undefined
    ) {
      result[videoId] = next;
    }
  }

  return result;
}

/**
 * Normalizes goal weights into shares (0..1) and display percentages (0..100).
 * If all weights are <= 0, treats all goals as equal weight.
 */
export function normalizeGoalWeights(
  goals: Goal[]
): Array<{ id: string; share: number; percentage: number }> {
  if (goals.length === 0) return [];

  const positiveWeights = goals.map((g) => (g.weight > 0 ? g.weight : 0));
  const total = positiveWeights.reduce((acc, w) => acc + w, 0);

  if (total <= 0) {
    const equalShare = 1 / goals.length;
    const equalPct = Math.round(equalShare * 100);
    return goals.map((g) => ({
      id: g.id,
      share: equalShare,
      percentage: equalPct,
    }));
  }

  return goals.map((g, idx) => {
    const share = positiveWeights[idx] / total;
    return {
      id: g.id,
      share,
      percentage: Math.round(share * 100),
    };
  });
}

export type GoalDiffItemType = 'added' | 'removed' | 'modified' | 'unchanged';

export interface GoalDiffItem {
  id: string;
  name: string;
  type: GoalDiffItemType;
  oldWeight?: number;
  newWeight?: number;
  oldPercentage?: number;
  newPercentage?: number;
  descriptionChanged?: boolean;
  nameChanged?: boolean;
}

export interface GoalDiffResult {
  hasChanges: boolean;
  rescoringRequired: boolean;
  currentHash: string;
  proposedHash: string;
  items: GoalDiffItem[];
  proposedGoals: Goal[];
}

/**
 * Computes the diff between current active goals and proposed goals,
 * and detects whether rescoring will be required by checking goalsHash.
 */
export function diffGoals(
  currentGoals: Goal[],
  proposedGoals: Goal[]
): GoalDiffResult {
  const currentHash = goalsHash(currentGoals);
  const proposedHash = goalsHash(proposedGoals);
  const rescoringRequired = currentHash !== proposedHash;

  const currentMap = new Map(currentGoals.map((g) => [g.id, g]));
  const proposedMap = new Map(proposedGoals.map((g) => [g.id, g]));

  const currentPcts = new Map(
    normalizeGoalWeights(currentGoals).map((w) => [w.id, w.percentage])
  );
  const proposedPcts = new Map(
    normalizeGoalWeights(proposedGoals).map((w) => [w.id, w.percentage])
  );

  const items: GoalDiffItem[] = [];

  for (const proposed of proposedGoals) {
    const current = currentMap.get(proposed.id);
    if (!current) {
      items.push({
        id: proposed.id,
        name: proposed.name,
        type: 'added',
        newWeight: proposed.weight,
        newPercentage: proposedPcts.get(proposed.id),
        descriptionChanged: true,
      });
    } else {
      const weightChanged = Math.abs(current.weight - proposed.weight) > 0.001;
      const descChanged =
        current.description.trim() !== proposed.description.trim();
      const nameChanged = current.name.trim() !== proposed.name.trim();
      const pctChanged =
        currentPcts.get(current.id) !== proposedPcts.get(proposed.id);

      if (weightChanged || descChanged || nameChanged || pctChanged) {
        items.push({
          id: proposed.id,
          name: proposed.name,
          type: 'modified',
          oldWeight: current.weight,
          newWeight: proposed.weight,
          oldPercentage: currentPcts.get(current.id),
          newPercentage: proposedPcts.get(proposed.id),
          descriptionChanged: descChanged,
          nameChanged,
        });
      } else {
        items.push({
          id: proposed.id,
          name: proposed.name,
          type: 'unchanged',
          oldWeight: current.weight,
          newWeight: proposed.weight,
          oldPercentage: currentPcts.get(current.id),
          newPercentage: proposedPcts.get(proposed.id),
        });
      }
    }
  }

  for (const current of currentGoals) {
    if (!proposedMap.has(current.id)) {
      items.push({
        id: current.id,
        name: current.name,
        type: 'removed',
        oldWeight: current.weight,
        oldPercentage: currentPcts.get(current.id),
      });
    }
  }

  const hasChanges = items.some((item) => item.type !== 'unchanged');

  return {
    hasChanges,
    rescoringRequired,
    currentHash,
    proposedHash,
    items,
    proposedGoals,
  };
}


