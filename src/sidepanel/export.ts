import type { PrioritizerStatus } from '../background/orchestrator';

export const WATCH_URL_PREFIX = 'https://www.youtube.com/watch?v=';

/**
 * Builds the JSON payload for "Export list": the last read Watch Later videos,
 * their effective scores (manual overrides included) and the configured goals.
 *
 * Fields are picked one by one on purpose, so API keys (even masked ones) and
 * other settings never end up in the file.
 */
export function buildListExport(state: PrioritizerStatus, now: Date = new Date()) {
  return {
    format: 'deltatube-watch-later',
    version: 1,
    exportedAt: now.toISOString(),
    goals: state.settings.goals.map((g) => ({
      id: g.id,
      name: g.name,
      description: g.description,
      weight: g.weight,
    })),
    videos: state.videos.map((v) => {
      const score = state.effectiveScores[v.id];
      return {
        position: v.position,
        id: v.id,
        url: `${WATCH_URL_PREFIX}${encodeURIComponent(v.id)}`,
        title: v.title,
        channel: v.channel,
        durationSeconds: v.durationSeconds,
        descriptionExcerpt: v.descriptionExcerpt,
        publishedAt: v.publishedAt,
        addedAt: v.addedAt,
        viewCount: v.viewCount,
        score: score
          ? {
              theme: score.theme,
              relevance: { ...score.relevance },
              inspiring: score.inspiring,
              fun: score.fun,
            }
          : null,
      };
    }),
  };
}

/** `deltatube-watch-later-YYYY-MM-DD.json`, using the local date. */
export function listExportFileName(now: Date = new Date()): string {
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `deltatube-watch-later-${now.getFullYear()}-${month}-${day}.json`;
}

/** Saves text as a local file. Needs no extra extension permission. */
export function downloadJsonFile(fileName: string, json: string): void {
  const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
