import { describe, it, expect } from 'vitest';
import {
  defaultSettings,
  goalsHash,
  effectiveScore,
  pruneOverridesForGoal,
  normalizeGoalWeights,
  diffGoals,
  Goal,
  ScoreRecord,
  Override,
} from '../src/core';

describe('2.1 defaultSettings', () => {
  it('has expected defaults (mode Balanced, K 25, relevance threshold 5, inspiring threshold 6, fun threshold 6, batch size 20, pacing Moderate)', () => {
    expect(defaultSettings.mode).toBe('Balanced');
    expect(defaultSettings.k).toBe(25);
    expect(defaultSettings.relevanceThreshold).toBe(5);
    expect(defaultSettings.inspiringThreshold).toBe(6);
    expect(defaultSettings.funThreshold).toBe(6);
    expect(defaultSettings.batchSize).toBe(20);
    expect(defaultSettings.pacing).toBe('Moderate');
  });
});

describe('2.2 goalsHash', () => {
  const baseGoals: Goal[] = [
    { id: 'g1', name: 'Rust', description: 'Systems programming in Rust', weight: 1 },
    { id: 'g2', name: 'Japanese', description: 'Japanese language learning', weight: 1 },
  ];

  it('produces identical hash when only weights or order change', () => {
    const base = goalsHash(baseGoals);
    const reweighted = goalsHash([
      { ...baseGoals[0], weight: 5 },
      { ...baseGoals[1], weight: 2 },
    ]);
    const reordered = goalsHash([baseGoals[1], baseGoals[0]]);

    expect(reweighted).toBe(base);
    expect(reordered).toBe(base);
  });

  it('changes hash when a goal description changes or a goal is added', () => {
    const base = goalsHash(baseGoals);
    const editedDesc = goalsHash([
      { ...baseGoals[0], description: 'Async Rust & WebAssembly' },
      baseGoals[1],
    ]);
    const addedGoal = goalsHash([
      ...baseGoals,
      { id: 'g3', name: 'Fitness', description: 'Strength training', weight: 1 },
    ]);

    expect(editedDesc).not.toBe(base);
    expect(addedGoal).not.toBe(base);
  });
});

describe('2.3 effectiveScore and pruneOverridesForGoal', () => {
  const modelScore: ScoreRecord = {
    id: 'vid-1',
    theme: 'rust',
    inspiring: 3,
    fun: 4,
    relevance: { g1: 8, g2: 2 },
  };

  it('uses model values when no override is present', () => {
    expect(effectiveScore(modelScore)).toEqual(modelScore);
  });

  it('applies override precedence on inspiring, fun, theme, and per-goal relevance ("Rescoring after goal edit")', () => {
    const override: Override = {
      inspiring: 8,
      fun: 9,
      theme: '  Systems Programming ',
      relevance: { g2: 7 },
    };

    const merged = effectiveScore(modelScore, override);
    expect(merged.inspiring).toBe(8);
    expect(merged.fun).toBe(9);
    expect(merged.theme).toBe('systems programming');
    expect(merged.relevance).toEqual({ g1: 8, g2: 7 });

    // Simulate rescoring after goal edit: new model score arrives, override still takes precedence
    const rescoredModel: ScoreRecord = {
      id: 'vid-1',
      theme: 'backend',
      inspiring: 2,
      fun: 3,
      relevance: { g1: 6, g2: 1, g3: 5 },
    };
    const mergedAfterRescore = effectiveScore(rescoredModel, override);
    expect(mergedAfterRescore.inspiring).toBe(8);
    expect(mergedAfterRescore.fun).toBe(9);
    expect(mergedAfterRescore.theme).toBe('systems programming');
    expect(mergedAfterRescore.relevance).toEqual({ g1: 6, g2: 7, g3: 5 });
  });

  it('reverts to model score when an override field is cleared', () => {
    const clearedFunOverride: Override = {
      inspiring: undefined,
      fun: undefined,
      theme: undefined,
      relevance: {},
    };
    const merged = effectiveScore(modelScore, clearedFunOverride);
    expect(merged).toEqual(modelScore);
  });

  it('prunes only the deleted goal relevance override ("Goal deleted")', () => {
    const overrides: Record<string, Override> = {
      'vid-1': {
        inspiring: 8,
        fun: 9,
        relevance: { g1: 10, g2: 7 },
      },
      'vid-2': {
        relevance: { g2: 8 },
      },
      'vid-3': {
        theme: 'music',
      },
    };

    const pruned = pruneOverridesForGoal(overrides, 'g2');
    expect(pruned['vid-1']).toEqual({
      inspiring: 8,
      fun: 9,
      relevance: { g1: 10 },
    });
    // vid-2 only had a g2 override, so its entry is cleanly removed
    expect(pruned['vid-2']).toBeUndefined();
    expect(pruned['vid-3']).toEqual({ theme: 'music' });
  });
});

describe('2.4 normalizeGoalWeights', () => {
  it('normalizes three equal-weight goals to about 33% each', () => {
    const goals: Goal[] = [
      { id: 'g1', name: 'G1', description: 'd1', weight: 1 },
      { id: 'g2', name: 'G2', description: 'd2', weight: 1 },
      { id: 'g3', name: 'G3', description: 'd3', weight: 1 },
    ];
    const normalized = normalizeGoalWeights(goals);
    expect(normalized).toHaveLength(3);
    for (const item of normalized) {
      expect(item.percentage).toBe(33);
      expect(item.share).toBeCloseTo(1 / 3, 5);
    }
  });
});

describe('2.5 diffGoals', () => {
  const baseGoals: Goal[] = [
    { id: 'g1', name: 'Rust', description: 'Systems programming in Rust', weight: 1 },
    { id: 'g2', name: 'Japanese', description: 'Japanese language learning', weight: 1 },
  ];

  it('reports no rescoring when only weights change (rescoringRequired is false)', () => {
    const proposed: Goal[] = [
      { ...baseGoals[0], weight: 3 },
      { ...baseGoals[1], weight: 1 },
    ];
    const diff = diffGoals(baseGoals, proposed);

    expect(diff.hasChanges).toBe(true);
    expect(diff.rescoringRequired).toBe(false);
    expect(diff.items).toHaveLength(2);
    expect(diff.items[0].type).toBe('modified');
    expect(diff.items[0].oldPercentage).toBe(50);
    expect(diff.items[0].newPercentage).toBe(75);
    expect(diff.items[0].descriptionChanged).toBe(false);
  });

  it('reports rescoring required when a goal is added or description is modified', () => {
    const withAddition: Goal[] = [
      ...baseGoals,
      { id: 'g3', name: 'Fitness', description: 'Strength workouts', weight: 1 },
    ];
    const diffAdd = diffGoals(baseGoals, withAddition);
    expect(diffAdd.hasChanges).toBe(true);
    expect(diffAdd.rescoringRequired).toBe(true);
    expect(diffAdd.items.some((i) => i.type === 'added')).toBe(true);

    const withEditedDesc: Goal[] = [
      { ...baseGoals[0], description: 'Updated criteria for Rust' },
      baseGoals[1],
    ];
    const diffEdit = diffGoals(baseGoals, withEditedDesc);
    expect(diffEdit.hasChanges).toBe(true);
    expect(diffEdit.rescoringRequired).toBe(true);
    expect(diffEdit.items[0].descriptionChanged).toBe(true);
  });

  it('reports removed goals and unchanged state correctly', () => {
    const unchanged = diffGoals(baseGoals, baseGoals);
    expect(unchanged.hasChanges).toBe(false);
    expect(unchanged.rescoringRequired).toBe(false);

    const withRemoval: Goal[] = [baseGoals[0]];
    const diffRemove = diffGoals(baseGoals, withRemoval);
    expect(diffRemove.hasChanges).toBe(true);
    expect(diffRemove.rescoringRequired).toBe(true);
    expect(diffRemove.items.some((i) => i.type === 'removed')).toBe(true);
  });
});


