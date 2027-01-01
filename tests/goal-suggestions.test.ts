import { describe, it, expect } from 'vitest';
import {
  parseSuggestions,
  sampleVideos,
  suggestGoalsFromList,
} from '../src/background/goal-suggestions';
import { OpenRouterClient } from '../src/background/openrouter';
import { Video } from '../src/core';

const videos: Video[] = Array.from({ length: 6 }, (_, i) => ({
  id: `v${i}`,
  title: `Title ${i + 1}`,
  channel: 'Ch',
  durationSeconds: 60,
  descriptionExcerpt: 'secret excerpt',
  position: i + 1,
}));

const answer = (suggestions: unknown) => JSON.stringify({ suggestions });

describe('goal suggestions', () => {
  it('counts only real positions and drops repeated or unsupported goals', () => {
    const result = parseSuggestions(
      answer([
        { name: 'Rust', description: 'x', videos: [1] },
        { name: 'Design', description: 'UX', videos: [2, 2, '3', 99, 0] },
        { name: 'Empty', description: 'x', videos: [] },
        { name: 'design', description: 'again', videos: [4] },
      ]),
      videos,
      ['Rust']
    );
    expect(result).toEqual([
      { name: 'Design', description: 'UX', videoCount: 2, exampleTitle: 'Title 2' },
    ]);
    expect(parseSuggestions('not json', videos, [])).toBeNull();
  });

  it('samples long lists evenly', () => {
    const picked = sampleVideos(videos, 3);
    expect(picked.map((v) => v.id)).toEqual(['v0', 'v2', 'v4']);
  });

  it('sends titles and channels only, with ZDR, and tries the next model', async () => {
    const bodies: Array<{ model: string; provider?: unknown; messages: Array<{ content: string }> }> = [];
    const client = new OpenRouterClient({
      minIntervalMs: 0,
      fetchFn: (async (_url: unknown, init?: RequestInit) => {
        const body = JSON.parse(String(init?.body));
        bodies.push(body);
        if (body.model === 'a/one') return new Response('gone', { status: 404 });
        return new Response(
          JSON.stringify({
            choices: [
              { message: { content: answer([{ name: 'Design', description: 'UX', videos: [1] }]) } },
            ],
          }),
          { status: 200 }
        );
      }) as typeof fetch,
    });

    const result = await suggestGoalsFromList({
      client,
      apiKey: 'sk-or-v1-test',
      models: ['a/one', 'b/two'],
      videos,
      currentGoals: [],
      exclude: [],
      provider: 'openrouter',
      zdr: true,
    });

    expect(result).toMatchObject({ sent: 6, total: 6 });
    expect(result.suggestions[0].name).toBe('Design');
    expect(bodies.map((b) => b.model)).toEqual(['a/one', 'b/two']);
    expect(bodies[1].provider).toEqual({ zdr: true });
    expect(bodies[1].messages[1].content).toContain('1 | Title 1 | Ch');
    expect(JSON.stringify(bodies[1])).not.toContain('secret excerpt');
  });
});
