import { describe, it, expect } from 'vitest';
import {
  buildQueue,
  getMoodPattern,
  getSlotLane,
  isEligibleForInspiring,
  pickBestForInspiring,
  Goal,
  ScoreRecord,
  Video,
} from '../src/core';

function makeVideo(
  id: string,
  durationMinutes = 10,
  position = 1
): Video {
  return {
    id,
    title: `Video ${id}`,
    channel: 'Channel',
    durationSeconds: durationMinutes * 60,
    descriptionExcerpt: '',
    position,
  };
}

const baseSettings = {
  mode: 'Balanced' as const,
  k: 25,
  relevanceThreshold: 5,
  inspiringThreshold: 6,
  funThreshold: 6,
};

describe('3.1 Lane eligibility', () => {
  const goals: Goal[] = [
    { id: 'g1', name: 'Rust', description: 'Rust', weight: 1 },
  ];

  it('checks isEligibleForInspiring against inspiringThreshold', () => {
    const s1: ScoreRecord = { id: 's1', theme: 't', relevance: {}, inspiring: 6, fun: 0 };
    const s2: ScoreRecord = { id: 's2', theme: 't', relevance: {}, inspiring: 5, fun: 0 };
    expect(isEligibleForInspiring(s1, 6)).toBe(true);
    expect(isEligibleForInspiring(s2, 6)).toBe(false);
  });

  it('Video eligible for multiple lanes can be picked by either and appears once', () => {
    const videos = [makeVideo('v1', 10, 1)];
    const scores: Record<string, ScoreRecord> = {
      v1: { id: 'v1', theme: 'rust', relevance: { g1: 7 }, inspiring: 8, fun: 8 },
    };

    // In Balanced mode (U U I F), slot 1 is useful -> v1 is picked there and not duplicated
    const resUsefulFirst = buildQueue(videos, scores, goals, baseSettings);
    expect(resUsefulFirst.queue).toHaveLength(1);
    expect(resUsefulFirst.queue[0].video.id).toBe('v1');
    expect(resUsefulFirst.queue[0].lane).toBe('useful');

    // If another video fills slots 1 & 2, v1 is picked by slot 3 (inspiring) and appears once
    const videos2 = [
      makeVideo('u1', 10, 1),
      makeVideo('u2', 10, 2),
      makeVideo('v1', 10, 3),
    ];
    const scores2: Record<string, ScoreRecord> = {
      u1: { id: 'u1', theme: 'go', relevance: { g1: 9 }, inspiring: 2, fun: 2 },
      u2: { id: 'u2', theme: 'zig', relevance: { g1: 8 }, inspiring: 2, fun: 2 },
      v1: { id: 'v1', theme: 'rust', relevance: { g1: 7 }, inspiring: 8, fun: 8 },
    };
    const resInspiringSlot = buildQueue(videos2, scores2, goals, baseSettings);
    expect(resInspiringSlot.queue).toHaveLength(3);
    expect(resInspiringSlot.queue[2].video.id).toBe('v1');
    expect(resInspiringSlot.queue[2].lane).toBe('inspiring');
  });

  it('Video below all thresholds is not placed in the queue', () => {
    const videos = [makeVideo('low', 10, 1)];
    const scores: Record<string, ScoreRecord> = {
      low: { id: 'low', theme: 'misc', relevance: { g1: 4 }, inspiring: 5, fun: 5 },
    };
    const res = buildQueue(videos, scores, goals, baseSettings);
    expect(res.queue).toHaveLength(0);
  });
});

describe('3.2 Mood-mode slot pattern', () => {
  it('defines Focus = U U U I F, Balanced = U U I F, Chill = U I F F', () => {
    expect(getMoodPattern('Focus')).toEqual([
      'useful',
      'useful',
      'useful',
      'inspiring',
      'fun',
    ]);
    expect(getMoodPattern('Balanced')).toEqual([
      'useful',
      'useful',
      'inspiring',
      'fun',
    ]);
    expect(getMoodPattern('Chill')).toEqual([
      'useful',
      'inspiring',
      'fun',
      'fun',
    ]);

    expect([0, 1, 2, 3, 4, 5, 6, 7].map((i) => getSlotLane('Balanced', i))).toEqual([
      'useful',
      'useful',
      'inspiring',
      'fun',
      'useful',
      'useful',
      'inspiring',
      'fun',
    ]);
  });

  it('Balanced yields U, U, I, F, U, U, I, F for eight slots with ample candidates', () => {
    const goals: Goal[] = [
      { id: 'g1', name: 'G1', description: 'G1', weight: 1 },
    ];
    const videos: Video[] = [];
    const scores: Record<string, ScoreRecord> = {};

    for (let i = 1; i <= 4; i++) {
      videos.push(makeVideo(`u${i}`, 10, i));
      scores[`u${i}`] = {
        id: `u${i}`,
        theme: `utheme-${i}`,
        relevance: { g1: 8 },
        inspiring: 2,
        fun: 2,
      };
      videos.push(makeVideo(`ins${i}`, 10, 10 + i));
      scores[`ins${i}`] = {
        id: `ins${i}`,
        theme: `instheme-${i}`,
        relevance: { g1: 1 },
        inspiring: 8,
        fun: 2,
      };
      videos.push(makeVideo(`f${i}`, 10, 20 + i));
      scores[`f${i}`] = {
        id: `f${i}`,
        theme: `ftheme-${i}`,
        relevance: { g1: 1 },
        inspiring: 2,
        fun: 9,
      };
    }

    const res = buildQueue(videos, scores, goals, {
      ...baseSettings,
      mode: 'Balanced',
      k: 8,
    });
    expect(res.queue.map((q) => q.lane)).toEqual([
      'useful',
      'useful',
      'inspiring',
      'fun',
      'useful',
      'useful',
      'inspiring',
      'fun',
    ]);
  });
});

describe('3.3 Fair-share goal selection and proportional minute credit', () => {
  it('Large backlog in one goal: distributes useful minutes roughly equally across equal-weight goals', () => {
    const goals: Goal[] = [
      { id: 'g1', name: 'G1', description: 'G1', weight: 1 },
      { id: 'g2', name: 'G2', description: 'G2', weight: 1 },
      { id: 'g3', name: 'G3', description: 'G3', weight: 1 },
    ];
    const videos: Video[] = [];
    const scores: Record<string, ScoreRecord> = {};

    // G1 has 60 eligible videos, G2 has 10, G3 has 10
    for (let i = 1; i <= 60; i++) {
      const id = `g1-${i}`;
      videos.push(makeVideo(id, 10, i));
      scores[id] = {
        id,
        theme: `t-g1-${i}`,
        relevance: { g1: 9, g2: 0, g3: 0 },
        inspiring: 1,
        fun: 1,
      };
    }
    for (let i = 1; i <= 10; i++) {
      const id2 = `g2-${i}`;
      videos.push(makeVideo(id2, 10, 100 + i));
      scores[id2] = {
        id: id2,
        theme: `t-g2-${i}`,
        relevance: { g1: 0, g2: 8, g3: 0 },
        inspiring: 1,
        fun: 1,
      };
      const id3 = `g3-${i}`;
      videos.push(makeVideo(id3, 10, 200 + i));
      scores[id3] = {
        id: id3,
        theme: `t-g3-${i}`,
        relevance: { g1: 0, g2: 0, g3: 8 },
        inspiring: 1,
        fun: 1,
      };
    }

    const res = buildQueue(videos, scores, goals, {
      ...baseSettings,
      k: 24,
    });

    const m1 = res.goalMinutesTotal.g1;
    const m2 = res.goalMinutesTotal.g2;
    const m3 = res.goalMinutesTotal.g3;
    expect(m1).toBe(80);
    expect(m2).toBe(80);
    expect(m3).toBe(80);
  });

  it('Weighted goals: useful minutes approach a 50/30/20 split within tolerance', () => {
    const goals: Goal[] = [
      { id: 'g1', name: 'G1', description: 'G1', weight: 50 },
      { id: 'g2', name: 'G2', description: 'G2', weight: 30 },
      { id: 'g3', name: 'G3', description: 'G3', weight: 20 },
    ];
    const videos: Video[] = [];
    const scores: Record<string, ScoreRecord> = {};

    for (let i = 1; i <= 20; i++) {
      for (const gId of ['g1', 'g2', 'g3']) {
        const id = `${gId}-${i}`;
        videos.push(makeVideo(id, 10, videos.length + 1));
        scores[id] = {
          id,
          theme: `theme-${id}`,
          relevance: {
            g1: gId === 'g1' ? 8 : 0,
            g2: gId === 'g2' ? 8 : 0,
            g3: gId === 'g3' ? 8 : 0,
          },
          inspiring: 1,
          fun: 1,
        };
      }
    }

    const res = buildQueue(videos, scores, goals, {
      ...baseSettings,
      k: 20,
    });

    const total =
      res.goalMinutesTotal.g1 +
      res.goalMinutesTotal.g2 +
      res.goalMinutesTotal.g3;
    expect(res.goalMinutesTotal.g1 / total).toBeCloseTo(0.5, 1);
    expect(res.goalMinutesTotal.g2 / total).toBeCloseTo(0.3, 1);
    expect(res.goalMinutesTotal.g3 / total).toBeCloseTo(0.2, 1);
  });

  it('Video serving two goals: 20-minute video with relevance 6 for G1 and 5 for G3 credits about 11 and 9 minutes', () => {
    const goals: Goal[] = [
      { id: 'g1', name: 'G1', description: 'G1', weight: 1 },
      { id: 'g2', name: 'G2', description: 'G2', weight: 1 },
      { id: 'g3', name: 'G3', description: 'G3', weight: 1 },
    ];
    const videos = [makeVideo('multi', 20, 1)];
    const scores: Record<string, ScoreRecord> = {
      multi: {
        id: 'multi',
        theme: 'overlap',
        relevance: { g1: 6, g2: 2, g3: 5 },
        inspiring: 1,
        fun: 2,
      },
    };

    const res = buildQueue(videos, scores, goals, { ...baseSettings, k: 1 });
    expect(res.queue).toHaveLength(1);
    expect(Math.round(res.goalMinutesTotal.g1)).toBe(11);
    expect(Math.round(res.goalMinutesTotal.g3)).toBe(9);
    expect(res.goalMinutesTotal.g2).toBe(0);
  });
});

describe('3.4 Inspiring-slot and fun-slot selection', () => {
  it('Inspiring slot pick: chooses candidate from top quality band (8-10) and breaks ties by highest inspiring score, then highest relevance across goals, then highest fun score', () => {
    const goals: Goal[] = [
      { id: 'g1', name: 'G1', description: 'G1', weight: 1 },
    ];
    const videos = [
      makeVideo('u1', 10, 1),
      makeVideo('i9', 10, 2),
      makeVideo('i8a', 10, 3),
      makeVideo('i8b', 10, 4),
      makeVideo('i7', 10, 5),
    ];
    const scores: Record<string, ScoreRecord> = {
      u1: { id: 'u1', theme: 't1', relevance: { g1: 9 }, inspiring: 1, fun: 1 },
      i9: { id: 'i9', theme: 't2', relevance: { g1: 1 }, inspiring: 9, fun: 2 },
      i8a: { id: 'i8a', theme: 't3', relevance: { g1: 5 }, inspiring: 8, fun: 1 },
      i8b: { id: 'i8b', theme: 't4', relevance: { g1: 2 }, inspiring: 8, fun: 5 },
      i7: { id: 'i7', theme: 't5', relevance: { g1: 4 }, inspiring: 7, fun: 3 },
    };

    // Chill mode: U, I, F, F
    const res = buildQueue(videos, scores, goals, {
      ...baseSettings,
      mode: 'Chill',
      k: 2,
    });
    expect(res.queue[0].video.id).toBe('u1');
    expect(res.queue[1].video.id).toBe('i9');

    // Tie between i8a and i8b broken by higher relevance (5 > 2)
    const resTie = buildQueue([videos[0], videos[2], videos[3]], scores, goals, {
      ...baseSettings,
      mode: 'Chill',
      k: 2,
    });
    expect(resTie.queue[1].video.id).toBe('i8a');
  });

  it('Fun slot pick: chooses highest fun score (9 over 8 and 7) and breaks ties by highest fun, then inspiring, then relevance', () => {
    const goals: Goal[] = [
      { id: 'g1', name: 'G1', description: 'G1', weight: 1 },
    ];
    const videos = [
      makeVideo('u1', 10, 1),
      makeVideo('ins1', 10, 2),
      makeVideo('f7', 10, 3),
      makeVideo('f9', 10, 4),
      makeVideo('f8a', 10, 5),
      makeVideo('f8b', 10, 6),
    ];
    const scores: Record<string, ScoreRecord> = {
      u1: { id: 'u1', theme: 't1', relevance: { g1: 9 }, inspiring: 1, fun: 1 },
      ins1: { id: 'ins1', theme: 't2', relevance: { g1: 1 }, inspiring: 9, fun: 1 },
      f7: { id: 'f7', theme: 't3', relevance: { g1: 4 }, inspiring: 2, fun: 7 },
      f9: { id: 'f9', theme: 't4', relevance: { g1: 1 }, inspiring: 2, fun: 9 },
      f8a: { id: 'f8a', theme: 't5', relevance: { g1: 2 }, inspiring: 4, fun: 8 },
      f8b: { id: 'f8b', theme: 't6', relevance: { g1: 4 }, inspiring: 2, fun: 8 },
    };

    const res = buildQueue(videos, scores, goals, {
      ...baseSettings,
      mode: 'Chill', // U, I, F, F
      k: 4,
    });
    expect(res.queue[0].video.id).toBe('u1');
    expect(res.queue[1].video.id).toBe('ins1');
    expect(res.queue[2].video.id).toBe('f9');
    // Tie between f8a and f8b: f8a has higher inspiring (4 > 2)
    expect(res.queue[3].video.id).toBe('f8a');
  });
});

describe('3.5 Theme-run limit', () => {
  const goals: Goal[] = [
    { id: 'g1', name: 'G1', description: 'G1', weight: 1 },
  ];

  it('Fourth video of the same theme is skipped when another theme is available', () => {
    const videos = [
      makeVideo('r1', 10, 1),
      makeVideo('r2', 10, 2),
      makeVideo('r3', 10, 3),
      makeVideo('r4', 10, 4),
      makeVideo('other', 10, 5),
    ];
    const scores: Record<string, ScoreRecord> = {
      r1: { id: 'r1', theme: 'rust', relevance: { g1: 10 }, inspiring: 2, fun: 8 },
      r2: { id: 'r2', theme: 'rust', relevance: { g1: 9 }, inspiring: 2, fun: 8 },
      r3: { id: 'r3', theme: 'rust', relevance: { g1: 8 }, inspiring: 2, fun: 8 },
      r4: { id: 'r4', theme: 'rust', relevance: { g1: 7 }, inspiring: 2, fun: 8 },
      other: { id: 'other', theme: 'japanese', relevance: { g1: 5 }, inspiring: 2, fun: 6 },
    };

    const res = buildQueue(videos, scores, goals, { ...baseSettings, k: 4 });
    expect(res.queue.map((q) => q.video.id)).toEqual([
      'r1',
      'r2',
      'r3',
      'other',
    ]);
  });

  it('Minute cap reached before 3 videos: 2 Rust videos totaling 50m skip a 15m Rust candidate', () => {
    const videos = [
      makeVideo('r1', 25, 1),
      makeVideo('r2', 25, 2),
      makeVideo('r3', 15, 3),
      makeVideo('other', 10, 4),
    ];
    const scores: Record<string, ScoreRecord> = {
      r1: { id: 'r1', theme: 'rust', relevance: { g1: 10 }, inspiring: 2, fun: 8 },
      r2: { id: 'r2', theme: 'rust', relevance: { g1: 9 }, inspiring: 2, fun: 8 },
      r3: { id: 'r3', theme: 'rust', relevance: { g1: 8 }, inspiring: 2, fun: 8 },
      other: { id: 'other', theme: 'cooking', relevance: { g1: 6 }, inspiring: 2, fun: 7 },
    };

    const res = buildQueue(videos, scores, goals, { ...baseSettings, k: 3 });
    expect(res.queue.map((q) => q.video.id)).toEqual(['r1', 'r2', 'other']);
  });

  it('Long video (90 minutes) is allowed as its own run and requires the next video to have a different theme', () => {
    const videos = [
      makeVideo('first', 10, 1),
      makeVideo('long90', 90, 2),
      makeVideo('sameThemeShort', 5, 3),
      makeVideo('diffTheme', 10, 4),
    ];
    const scores: Record<string, ScoreRecord> = {
      first: { id: 'first', theme: 'intro', relevance: { g1: 10 }, inspiring: 2, fun: 8 },
      long90: { id: 'long90', theme: 'deepdive', relevance: { g1: 9 }, inspiring: 2, fun: 8 },
      sameThemeShort: {
        id: 'sameThemeShort',
        theme: 'deepdive',
        relevance: { g1: 8 },
        inspiring: 2,
        fun: 8,
      },
      diffTheme: {
        id: 'diffTheme',
        theme: 'summary',
        relevance: { g1: 6 },
        inspiring: 2,
        fun: 6,
      },
    };

    const res = buildQueue(videos, scores, goals, { ...baseSettings, k: 3 });
    expect(res.queue.map((q) => q.video.id)).toEqual([
      'first',
      'long90',
      'diffTheme',
    ]);
  });
});

describe('3.6 Fallback chain and short-queue result', () => {
  it('Goal sub-lane exhausted: fills useful slot from next goal furthest below share', () => {
    const goals: Goal[] = [
      { id: 'g1', name: 'G1', description: 'G1', weight: 1 },
      { id: 'g2', name: 'G2', description: 'G2', weight: 1 },
      { id: 'g3', name: 'G3', description: 'G3', weight: 1 },
    ];
    // Only g1 and g3 have videos; g2 has none
    const videos = [makeVideo('v-g1', 10, 1), makeVideo('v-g3', 10, 2)];
    const scores: Record<string, ScoreRecord> = {
      'v-g1': {
        id: 'v-g1',
        theme: 't1',
        relevance: { g1: 8, g2: 0, g3: 0 },
        inspiring: 1,
        fun: 1,
      },
      'v-g3': {
        id: 'v-g3',
        theme: 't3',
        relevance: { g1: 0, g2: 0, g3: 8 },
        inspiring: 1,
        fun: 1,
      },
    };

    const res = buildQueue(videos, scores, goals, { ...baseSettings, k: 2 });
    expect(res.queue.map((q) => q.video.id)).toEqual(['v-g1', 'v-g3']);
  });

  it('Useful lane exhausted falls back to inspiring then fun (U -> I -> F)', () => {
    const goals: Goal[] = [{ id: 'g1', name: 'G1', description: 'G1', weight: 1 }];
    const videos = [makeVideo('ins1', 10, 1), makeVideo('fun1', 10, 2)];
    const scores: Record<string, ScoreRecord> = {
      ins1: { id: 'ins1', theme: 't1', relevance: { g1: 1 }, inspiring: 8, fun: 1 },
      fun1: { id: 'fun1', theme: 't2', relevance: { g1: 1 }, inspiring: 2, fun: 9 },
    };

    // Slot 1 in Balanced is 'useful'. No useful videos exist -> falls back to 'inspiring' (ins1)
    const res = buildQueue(videos, scores, goals, { ...baseSettings, k: 1 });
    expect(res.queue).toHaveLength(1);
    expect(res.queue[0].video.id).toBe('ins1');
    expect(res.queue[0].lane).toBe('inspiring');
  });

  it('Inspiring lane exhausted falls back to useful then fun (I -> U -> F)', () => {
    const goals: Goal[] = [{ id: 'g1', name: 'G1', description: 'G1', weight: 1 }];
    const videos = [makeVideo('use1', 10, 1), makeVideo('fun1', 10, 2)];
    const scores: Record<string, ScoreRecord> = {
      use1: { id: 'use1', theme: 't1', relevance: { g1: 8 }, inspiring: 1, fun: 1 },
      fun1: { id: 'fun1', theme: 't2', relevance: { g1: 1 }, inspiring: 2, fun: 9 },
    };

    // Slot 3 in Balanced (U U I F) is 'inspiring'. If slots 1 and 2 don't take use1, test a 1-slot queue where slot is inspiring:
    // With mode = Focus (U U U I F), slot 4 is inspiring.
    // Or we can just use 1 video where only use1 is available and slot 3 is inspiring:
    // Slot 1: use1 (useful)
    // For testing I -> U -> F specifically:
    // In Chill mode (U I F F), slot 2 is inspiring.
    // Give 2 useful videos (u1, u2) and 1 fun video (f1).
    // Slot 1 (useful) takes u1.
    // Slot 2 (inspiring) has no inspiring candidates -> falls back to useful (u2), NOT fun (f1)!
    const res = buildQueue(
      [makeVideo('u1', 10, 1), makeVideo('u2', 10, 2), makeVideo('f1', 10, 3)],
      {
        u1: { id: 'u1', theme: 't1', relevance: { g1: 8 }, inspiring: 1, fun: 1 },
        u2: { id: 'u2', theme: 't2', relevance: { g1: 7 }, inspiring: 1, fun: 1 },
        f1: { id: 'f1', theme: 't3', relevance: { g1: 1 }, inspiring: 1, fun: 9 },
      },
      goals,
      { ...baseSettings, mode: 'Chill', k: 2 }
    );
    expect(res.queue[0].video.id).toBe('u1');
    expect(res.queue[1].video.id).toBe('u2'); // slot 2 fell back to useful
    expect(res.queue[1].lane).toBe('useful');
  });

  it('Fun lane exhausted falls back to inspiring then useful (F -> I -> U)', () => {
    const goals: Goal[] = [{ id: 'g1', name: 'G1', description: 'G1', weight: 1 }];
    // In Chill mode (U I F F), slot 3 is fun.
    // Provide 1 useful (u1), 1 inspiring (i1), and 1 inspiring candidate for fallback (i2), but 0 fun candidates.
    // Slot 1 (useful) takes u1.
    // Slot 2 (inspiring) takes i1.
    // Slot 3 (fun) has no fun candidates -> falls back to inspiring (i2), NOT useful (u2)
    const videos = [
      makeVideo('u1', 10, 1),
      makeVideo('u2', 10, 2),
      makeVideo('i1', 10, 3),
      makeVideo('i2', 10, 4),
    ];
    const scores: Record<string, ScoreRecord> = {
      u1: { id: 'u1', theme: 't1', relevance: { g1: 9 }, inspiring: 1, fun: 1 },
      u2: { id: 'u2', theme: 't2', relevance: { g1: 8 }, inspiring: 1, fun: 1 },
      i1: { id: 'i1', theme: 't3', relevance: { g1: 1 }, inspiring: 9, fun: 1 },
      i2: { id: 'i2', theme: 't4', relevance: { g1: 1 }, inspiring: 8, fun: 1 },
    };

    const res = buildQueue(videos, scores, goals, { ...baseSettings, mode: 'Chill', k: 3 });
    expect(res.queue[0].video.id).toBe('u1');
    expect(res.queue[1].video.id).toBe('i1');
    expect(res.queue[2].video.id).toBe('i2'); // slot 3 fell back to inspiring!
    expect(res.queue[2].lane).toBe('inspiring');
  });

  it('Only one theme remains: fills slot ignoring the theme-run limit', () => {
    const goals: Goal[] = [
      { id: 'g1', name: 'G1', description: 'G1', weight: 1 },
    ];
    const videos = [
      makeVideo('r1', 10, 1),
      makeVideo('r2', 10, 2),
      makeVideo('r3', 10, 3),
      makeVideo('r4', 10, 4),
    ];
    const scores: Record<string, ScoreRecord> = {
      r1: { id: 'r1', theme: 'rust', relevance: { g1: 9 }, inspiring: 2, fun: 8 },
      r2: { id: 'r2', theme: 'rust', relevance: { g1: 8 }, inspiring: 2, fun: 8 },
      r3: { id: 'r3', theme: 'rust', relevance: { g1: 7 }, inspiring: 2, fun: 8 },
      r4: { id: 'r4', theme: 'rust', relevance: { g1: 6 }, inspiring: 2, fun: 8 },
    };

    const res = buildQueue(videos, scores, goals, { ...baseSettings, k: 4 });
    expect(res.queue).toHaveLength(4);
    expect(res.queue[3].video.id).toBe('r4');
  });

  it('Enough eligible videos: 120 scored videos with K = 25 yields 25 distinct videos', () => {
    const goals: Goal[] = [
      { id: 'g1', name: 'G1', description: 'G1', weight: 1 },
    ];
    const videos: Video[] = [];
    const scores: Record<string, ScoreRecord> = {};
    for (let i = 1; i <= 120; i++) {
      const id = `v${i}`;
      videos.push(makeVideo(id, 10, i));
      scores[id] = {
        id,
        theme: `theme-${i % 10}`,
        relevance: { g1: 7 },
        inspiring: 2,
        fun: 7,
      };
    }

    const res = buildQueue(videos, scores, goals, { ...baseSettings, k: 25 });
    expect(res.queue).toHaveLength(25);
    expect(new Set(res.queue.map((q) => q.video.id)).size).toBe(25);
    expect(res.shortBy).toBe(0);
  });

  it('Fewer eligible videos than K: 18 eligible with K = 25 returns 18 and shortBy = 7', () => {
    const goals: Goal[] = [
      { id: 'g1', name: 'G1', description: 'G1', weight: 1 },
    ];
    const videos: Video[] = [];
    const scores: Record<string, ScoreRecord> = {};
    for (let i = 1; i <= 18; i++) {
      const id = `v${i}`;
      videos.push(makeVideo(id, 10, i));
      scores[id] = {
        id,
        theme: `theme-${i}`,
        relevance: { g1: 6 },
        inspiring: 2,
        fun: 6,
      };
    }

    const res = buildQueue(videos, scores, goals, { ...baseSettings, k: 25 });
    expect(res.queue).toHaveLength(18);
    expect(res.shortBy).toBe(7);
  });
});

describe('3.7 Cleanup-candidate detection and determinism', () => {
  const goals: Goal[] = [
    { id: 'g1', name: 'G1', description: 'G1', weight: 1 },
    { id: 'g2', name: 'G2', description: 'G2', weight: 1 },
  ];

  it('Low-value video (max relevance 2, inspiring 2, and fun 1) is listed as a cleanup candidate', () => {
    const videos = [makeVideo('low', 10, 1), makeVideo('ok', 10, 2)];
    const scores: Record<string, ScoreRecord> = {
      low: { id: 'low', theme: 'junk', relevance: { g1: 2, g2: 1 }, inspiring: 2, fun: 1 },
      ok: { id: 'ok', theme: 'good', relevance: { g1: 3, g2: 0 }, inspiring: 2, fun: 1 },
    };

    const res = buildQueue(videos, scores, goals, baseSettings);
    expect(res.cleanup.map((v) => v.id)).toEqual(['low']);
  });

  it('High-inspiring video (max relevance 1, fun 2, inspiring 8) is NOT flagged as cleanup candidate', () => {
    const videos = [makeVideo('insp', 10, 1)];
    const scores: Record<string, ScoreRecord> = {
      insp: { id: 'insp', theme: 'art', relevance: { g1: 1 }, inspiring: 8, fun: 2 },
    };

    const res = buildQueue(videos, scores, goals, baseSettings);
    expect(res.cleanup).toHaveLength(0);
  });

  it('produces identical queues on two runs with identical inputs', () => {
    const videos = [
      makeVideo('v1', 12, 1),
      makeVideo('v2', 8, 2),
      makeVideo('v3', 15, 3),
      makeVideo('v4', 20, 4),
    ];
    const scores: Record<string, ScoreRecord> = {
      v1: { id: 'v1', theme: 'a', relevance: { g1: 8, g2: 3 }, inspiring: 2, fun: 4 },
      v2: { id: 'v2', theme: 'b', relevance: { g1: 4, g2: 9 }, inspiring: 2, fun: 5 },
      v3: { id: 'v3', theme: 'c', relevance: { g1: 2, g2: 2 }, inspiring: 2, fun: 9 },
      v4: { id: 'v4', theme: 'a', relevance: { g1: 7, g2: 7 }, inspiring: 2, fun: 7 },
    };

    const run1 = buildQueue(videos, scores, goals, baseSettings);
    const run2 = buildQueue(videos, scores, goals, baseSettings);
    expect(run1).toEqual(run2);
  });
});

describe('3.8 Queue prioritization strategies and banded tiers', () => {
  const goals: Goal[] = [
    { id: 'g1', name: 'Tech', description: 'Tech learning', weight: 1 },
  ];

  it('most_recent_published prioritizes newer video within the High band (8-10)', () => {
    const vOldHigh = {
      ...makeVideo('v_old', 10, 1),
      publishedAt: 1_000_000,
    };
    const vNewHigh = {
      ...makeVideo('v_new', 10, 2),
      publishedAt: 2_000_000,
    };
    const scores: Record<string, ScoreRecord> = {
      v_old: { id: 'v_old', theme: 't1', relevance: { g1: 10 }, inspiring: 2, fun: 2 },
      v_new: { id: 'v_new', theme: 't2', relevance: { g1: 9 }, inspiring: 2, fun: 2 },
    };

    const res = buildQueue([vOldHigh, vNewHigh], scores, goals, {
      ...baseSettings,
      k: 1,
      queuePriority: 'most_recent_published',
    });
    expect(res.queue).toHaveLength(1);
    expect(res.queue[0].video.id).toBe('v_new');
  });

  it('High band takes precedence over Medium band regardless of recency or popularity', () => {
    const vHighOld = {
      ...makeVideo('v_high', 10, 1),
      publishedAt: 1_000,
      viewCount: 10,
    };
    const vMedNew = {
      ...makeVideo('v_med', 10, 2),
      publishedAt: 9_999_999,
      viewCount: 10_000_000,
    };
    const scores: Record<string, ScoreRecord> = {
      v_high: { id: 'v_high', theme: 't1', relevance: { g1: 8 }, inspiring: 2, fun: 2 },
      v_med: { id: 'v_med', theme: 't2', relevance: { g1: 6 }, inspiring: 2, fun: 2 },
    };

    const resPub = buildQueue([vHighOld, vMedNew], scores, goals, {
      ...baseSettings,
      k: 1,
      queuePriority: 'most_recent_published',
    });
    expect(resPub.queue[0].video.id).toBe('v_high');

    const resPop = buildQueue([vHighOld, vMedNew], scores, goals, {
      ...baseSettings,
      k: 1,
      queuePriority: 'most_popular',
    });
    expect(resPop.queue[0].video.id).toBe('v_high');
  });

  it('most_popular prioritizes higher view count within high band', () => {
    const vNiche = {
      ...makeVideo('v_niche', 10, 1),
      viewCount: 25_000,
    };
    const vViral = {
      ...makeVideo('v_viral', 10, 2),
      viewCount: 2_500_000,
    };
    const scores: Record<string, ScoreRecord> = {
      v_niche: { id: 'v_niche', theme: 't1', relevance: { g1: 10 }, inspiring: 2, fun: 2 },
      v_viral: { id: 'v_viral', theme: 't2', relevance: { g1: 8 }, inspiring: 2, fun: 2 },
    };

    const res = buildQueue([vNiche, vViral], scores, goals, {
      ...baseSettings,
      k: 1,
      queuePriority: 'most_popular',
    });
    expect(res.queue[0].video.id).toBe('v_viral');
  });

  it('most_recent_added prioritizes explicitly added date and falls back to list position', () => {
    const vAddedOld = {
      ...makeVideo('v_old', 10, 1),
      addedAt: 1_000_000,
    };
    const vAddedNew = {
      ...makeVideo('v_new', 10, 2),
      addedAt: 2_000_000,
    };
    const scores: Record<string, ScoreRecord> = {
      v_old: { id: 'v_old', theme: 't1', relevance: { g1: 10 }, inspiring: 2, fun: 2 },
      v_new: { id: 'v_new', theme: 't2', relevance: { g1: 9 }, inspiring: 2, fun: 2 },
    };

    const res = buildQueue([vAddedOld, vAddedNew], scores, goals, {
      ...baseSettings,
      k: 1,
      queuePriority: 'most_recent_added',
    });
    expect(res.queue[0].video.id).toBe('v_new');

    // Position fallback when addedAt is absent
    const vPos1 = makeVideo('v_pos1', 10, 1);
    const vPos5 = makeVideo('v_pos5', 10, 5);
    const scoresPos: Record<string, ScoreRecord> = {
      v_pos1: { id: 'v_pos1', theme: 't1', relevance: { g1: 9 }, inspiring: 2, fun: 2 },
      v_pos5: { id: 'v_pos5', theme: 't2', relevance: { g1: 9 }, inspiring: 2, fun: 2 },
    };

    const resPos = buildQueue([vPos1, vPos5], scoresPos, goals, {
      ...baseSettings,
      k: 1,
      queuePriority: 'most_recent_added',
    });
    expect(resPos.queue[0].video.id).toBe('v_pos5');
  });

  it('applies banded tier priority to fun lane', () => {
    const vFunOld = {
      ...makeVideo('f_old', 10, 1),
      publishedAt: 100,
    };
    const vFunNew = {
      ...makeVideo('f_new', 10, 2),
      publishedAt: 200,
    };
    const vFunMed = {
      ...makeVideo('f_med', 10, 3),
      publishedAt: 999,
    };
    const scores: Record<string, ScoreRecord> = {
      f_old: { id: 'f_old', theme: 't1', relevance: { g1: 1 }, inspiring: 2, fun: 10 },
      f_new: { id: 'f_new', theme: 't2', relevance: { g1: 1 }, inspiring: 2, fun: 8 },
      f_med: { id: 'f_med', theme: 't3', relevance: { g1: 1 }, inspiring: 2, fun: 6 },
    };

    // Chill mode: slot 1 is useful (empty -> falls to inspiring -> fun), slot 2 is inspiring (empty -> falls to fun)
    const res = buildQueue([vFunOld, vFunNew, vFunMed], scores, goals, {
      ...baseSettings,
      mode: 'Chill',
      k: 2,
      queuePriority: 'most_recent_published',
    });

    // High band (f_old fun 10, f_new fun 8) beats medium band (f_med fun 6)
    // Within high band, f_new (publishedAt 200) beats f_old (publishedAt 100)
    expect(res.queue[0].video.id).toBe('f_new');
    expect(res.queue[1].video.id).toBe('f_old');
  });

  it('relevance priority sorts by pure score within the band', () => {
    const vScore8 = {
      ...makeVideo('v_8', 10, 1),
      publishedAt: 999_999,
      viewCount: 10_000_000,
    };
    const vScore10 = {
      ...makeVideo('v_10', 10, 2),
      publishedAt: 1,
      viewCount: 1,
    };
    const scores: Record<string, ScoreRecord> = {
      v_8: { id: 'v_8', theme: 't1', relevance: { g1: 8 }, inspiring: 2, fun: 2 },
      v_10: { id: 'v_10', theme: 't2', relevance: { g1: 10 }, inspiring: 2, fun: 2 },
    };

    const res = buildQueue([vScore8, vScore10], scores, goals, {
      ...baseSettings,
      k: 1,
      queuePriority: 'relevance',
    });
    expect(res.queue[0].video.id).toBe('v_10');
  });
});

