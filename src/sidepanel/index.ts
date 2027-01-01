import { MoodMode, Override, QueuePriority, ScoreRecord, Video } from '../core';
import { PrioritizerStatus } from '../background/orchestrator';
import { ApplyProgressEvent, ApplyResult } from '../content/page-adapter';
import { BIN_ICON } from '../icons';
import { buildListExport, downloadJsonFile, listExportFileName } from './export';

export interface SidePanelDeps {
  getState: () => Promise<PrioritizerStatus>;
  readList: () => Promise<{ ok: boolean; error?: string; state: PrioritizerStatus }>;
  scorePending: () => Promise<{ ok: boolean; error?: string; state: PrioritizerStatus }>;
  stopScoring?: () => Promise<{ ok: boolean; state: PrioritizerStatus }>;
  changeMode: (mode: MoodMode) => Promise<PrioritizerStatus>;
  changePriority?: (priority: QueuePriority) => Promise<PrioritizerStatus>;
  saveOverride: (videoId: string, override: Override) => Promise<PrioritizerStatus>;
  clearOverride: (videoId: string) => Promise<PrioritizerStatus>;
  /** Marks a video for removal on the next apply, or undoes it. */
  setMarked?: (videoId: string, marked: boolean) => Promise<PrioritizerStatus>;
  /** `removeVideoIds` are the removals that the user confirmed. */
  applyQueue: (removeVideoIds: string[]) => Promise<{
    ok: boolean;
    error?: string;
    applyResult?: ApplyResult;
    state: PrioritizerStatus;
  }>;
  cancelApply: () => Promise<{ ok: boolean; error?: string } | void>;
  openOptions: () => void;
  openMap?: () => void;
  downloadFile?: (fileName: string, json: string) => void;
  saveAndTestApiKey?: (
    apiKey: string
  ) => Promise<{
    ok: boolean;
    error?: string;
    info?: string;
    state?: PrioritizerStatus;
  }>;
}

const GOAL_ACCENTS = ['#22c55e', '#c084fc', '#f59e0b', '#38bdf8', '#f43f5e', '#14b8a6', '#a855f7'];

export function formatDuration(seconds: number): string {
  const hrs = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  const secs = Math.floor(seconds % 60);
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export function formatSessionRuntime(totalSeconds: number): string {
  const totalMins = Math.max(0, Math.round(totalSeconds / 60));
  const hrs = Math.floor(totalMins / 60);
  const mins = totalMins % 60;
  if (hrs > 0) {
    return mins > 0 ? `${hrs}h ${mins}m` : `${hrs}h`;
  }
  return `${mins}m`;
}

export function formatRelativeDate(
  timestamp: number | undefined,
  referenceDate: number = Date.now()
): string | null {
  if (!timestamp) return null;
  const diffMs = referenceDate - timestamp;
  if (diffMs < 0) return 'recent';
  const days = Math.floor(diffMs / 86_400_000);
  if (days < 1) return 'today';
  if (days === 1) return 'yesterday';
  if (days < 7) return `${days}d ago`;
  if (days < 30) return `${Math.floor(days / 7)}w ago`;
  if (days < 365) return `${Math.floor(days / 30)}mo ago`;
  return `${Math.floor(days / 365)}y ago`;
}

const plural = (count: number, noun: string) => `${count} ${noun}${count === 1 ? '' : 's'}`;

/** "2 removals, 25 moves", without the ones there are none of. */
function describePlan(removals: number, moves: number): string {
  return [removals > 0 && plural(removals, 'removal'), moves > 0 && plural(moves, 'move')]
    .filter(Boolean)
    .join(', ');
}

/**
 * Builds the apply summary shown after an apply finishes. Full success is only claimed when
 * every planned removal and move was done (nothing skipped, nothing failed).
 */
export function formatApplySummary(r: ApplyResult): string {
  const removed = r.removedVideoIds?.length ?? 0;
  const removals = r.totalRemovals ?? 0;
  const counts = [
    removals > 0 && `${removed} of ${removals} removals`,
    (r.totalMoves > 0 || removals === 0) && `${r.completedMoves} of ${r.totalMoves} moves`,
  ]
    .filter(Boolean)
    .join(' and ');
  if (r.cancelled) {
    return `Apply cancelled: ${counts} completed.`;
  }
  if (r.error) {
    return `Apply stopped after ${counts}: ${r.error}`;
  }
  const skipped = r.skippedVideoIds?.length ?? 0;
  const failed = r.failedVideoIds?.length ?? 0;
  if (skipped === 0 && failed === 0) {
    if (removals > 0) {
      return r.totalMoves > 0
        ? `Successfully removed ${plural(removed, 'video')} and moved ${r.completedMoves} to the top of Watch Later!`
        : `Successfully removed ${plural(removed, 'video')} from Watch Later!`;
    }
    if (r.totalMoves === 0) return 'Nothing was changed: every removal was undone.';
    return `Successfully applied ${r.completedMoves} of ${r.totalMoves} videos to the top of Watch Later!`;
  }
  const parts: string[] = [];
  if (skipped > 0) parts.push(`${skipped} skipped (not found)`);
  if (failed > 0) parts.push(`${failed} failed (${removals > 0 ? 'no effect' : 'move had no effect'})`);
  const done = [
    removals > 0 && `removed ${removed} of ${plural(removals, 'video')}`,
    (r.totalMoves > 0 || removals === 0) &&
      `moved ${r.completedMoves} of ${r.totalMoves} videos to the top of Watch Later`,
  ]
    .filter(Boolean)
    .join(' and ');
  return `${done[0].toUpperCase()}${done.slice(1)}. ${parts.join(', ')}.`;
}

export function formatViewCount(views: number | undefined): string | null {
  if (views === undefined || views === null) return null;
  if (views >= 1_000_000_000) {
    return `${(views / 1_000_000_000).toFixed(1).replace(/\.0$/, '')}B views`;
  }
  if (views >= 1_000_000) {
    return `${(views / 1_000_000).toFixed(1).replace(/\.0$/, '')}M views`;
  }
  if (views >= 1_000) {
    return `${(views / 1_000).toFixed(1).replace(/\.0$/, '')}K views`;
  }
  return `${views} views`;
}

export async function mountSidePanel(
  container: HTMLElement,
  deps: SidePanelDeps
): Promise<{
  setApplyProgress: (progress: ApplyProgressEvent) => void;
  /** Shows how an apply ended, in a panel that did not start it. */
  showApplyResult: (result: ApplyResult) => Promise<void>;
  refreshState: () => Promise<void>;
}> {
  let state = await deps.getState();
  let editingVideoId: string | null = null;
  /** The removals listed in the open confirmation, or null when it is closed. */
  let confirming: string[] | null = null;
  /** This panel started the apply and waits for its result. */
  let isApplying = false;
  let cancelError: string | null = null;
  let isReadingList = false;
  let isScoringLocal = false;
  let isStoppingScoring = false;
  let applyProgress: ApplyProgressEvent | null = null;
  let applySummaryMessage: string | null = null;
  let applySummaryTone: 'is-success' | 'is-partial' | 'is-stopped' = 'is-success';
  let rankDeltas = new Map<string, 'new' | number>();
  let animateResequence = false;

  const snapshotQueuePositions = (): Map<string, number> => {
    const map = new Map<string, number>();
    for (const item of state.preview?.queue ?? []) {
      map.set(item.video.id, item.position);
    }
    return map;
  };

  const computeRankDeltas = (prevPositions: Map<string, number>) => {
    rankDeltas = new Map<string, 'new' | number>();
    if (prevPositions.size === 0) return;
    for (const item of state.preview?.queue ?? []) {
      const prev = prevPositions.get(item.video.id);
      if (prev === undefined) {
        rankDeltas.set(item.video.id, 'new');
      } else if (prev !== item.position) {
        rankDeltas.set(item.video.id, prev - item.position);
      }
    }
    animateResequence = rankDeltas.size > 0;
  };

  /** Also true for an apply that was started before this panel opened. */
  const applyRunning = () => isApplying || Boolean(state.applying);

  const readDisabled = () =>
    isReadingList || isScoringLocal || Boolean(state.isScoring) || applyRunning();

  const showSummary = (r: ApplyResult) => {
    applySummaryMessage = formatApplySummary(r);
    if (r.cancelled || r.error) {
      applySummaryTone = 'is-stopped';
    } else if (r.skippedVideoIds?.length || r.failedVideoIds?.length) {
      applySummaryTone = 'is-partial';
    } else {
      applySummaryTone = 'is-success';
    }
  };

  const marksChanged = () => confirming?.join() !== state.marked.join();

  /** Remove, or Undo once the video is marked. `place` tells apart the lists it can be in. */
  const markButton = (video: { id: string; title: string }, place: string) => {
    const marked = state.marked.includes(video.id);
    return `<button type="button" class="mark-btn ${marked ? 'secondary' : 'quiet'}" data-key="${place}:${escapeAttr(video.id)}" data-mark-id="${escapeAttr(video.id)}" aria-label="${marked ? 'Undo removal of' : 'Remove'} ${escapeAttr(video.title)}">${marked ? 'Undo' : `${BIN_ICON} Remove`}</button>`;
  };

  const markedVideos = () => {
    const titles = new Map(state.videos.map((v) => [v.id, v.title]));
    return state.marked.map((id) => ({ id, title: titles.get(id) ?? id }));
  };

  const renderApplyControls = () => {
    const marked = markedVideos();
    const moves = state.preview?.queue.length ?? 0;
    const plan = describePlan(marked.length, moves);

    let control: string;
    if (applyRunning()) {
      const p = applyProgress ?? state.applying;
      const removals = p?.totalRemovals ?? 0;
      const done = (p?.completedMoves ?? 0) + (p?.completedRemovals ?? 0);
      const total = (p?.totalMoves ?? 0) + removals;
      control = `<div class="apply-progress-panel" id="apply-progress-panel">
          <div class="cue-status-line">
            <span class="cue-dot" aria-hidden="true"></span>
            <span>${removals > 0 ? 'Applying' : 'Applying queue'} to Watch Later... <strong>${done} / ${total}</strong> ${removals > 0 ? 'removals and moves' : 'moves'}</span>
          </div>
          <div class="progress-bar-outer">
            <div class="progress-bar-inner" style="width: ${total > 0 ? Math.round((done / total) * 100) : 0}%"></div>
          </div>
          ${cancelError ? `<div class="alert alert-error" id="cancel-error" role="alert">${escapeHtml(cancelError)}</div>` : ''}
          <button type="button" class="danger" id="cancel-apply-btn">Cancel Apply</button>
        </div>`;
    } else if (confirming) {
      const question =
        marked.length === 0
          ? `Move these <strong>${moves}</strong> videos to the top of your YouTube Watch Later playlist?`
          : `Remove <strong>${plural(marked.length, 'video')}</strong> from your YouTube Watch Later playlist${
              moves > 0 ? ` and move <strong>${plural(moves, 'video')}</strong> to the top` : ''
            }?`;
      control = `<div class="alert alert-warn" id="apply-confirm-box">
          <div>${question}</div>
          ${
            marked.length > 0
              ? `<ul id="apply-confirm-removals">${marked.map((v) => `<li>${escapeHtml(v.title)}</li>`).join('')}</ul>
          <div>Removals can't be undone after this.</div>`
              : ''
          }
          <div class="alert-action-row">
            <button type="button" id="confirm-apply-btn">Confirm Apply</button>
            <button type="button" class="secondary" id="abort-apply-btn">Cancel</button>
          </div>
        </div>`;
    } else {
      control = `<button type="button" class="apply-queue-btn" id="start-apply-btn" ${plan && !isReadingList ? '' : 'disabled'}>Apply to Watch Later${plan ? ` (${plan})` : ''}</button>`;
    }

    return `
      <div class="apply-controls-wrap" id="apply-controls">
        ${control}
        ${applySummaryMessage
        ? `<div class="apply-summary-banner ${applySummaryTone}" id="apply-summary">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              ${applySummaryTone === 'is-success'
          ? '<path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"></path><polyline points="22 4 12 14.01 9 11.01"></polyline>'
          : '<circle cx="12" cy="12" r="10"></circle><line x1="12" y1="8" x2="12" y2="12"></line><line x1="12" y1="16" x2="12.01" y2="16"></line>'
        }
            </svg>
            <span>${escapeHtml(applySummaryMessage)}</span>
          </div>`
        : ''
      }
        ${marked.length > 0
        ? `<div id="marked-list">
            <h3>Marked for removal (${marked.length})</h3>
            <ul>${marked
          .map((v) => `<li><span>${escapeHtml(v.title)}</span>${markButton(v, 'marked')}</li>`)
          .join('')}</ul>
          </div>`
        : ''
      }
      </div>
    `;
  };

  /** Also used for the apply controls alone. `root` has the buttons that were just drawn. */
  const bindApplyControls = (root: HTMLElement) => {
    root.querySelectorAll<HTMLButtonElement>('.mark-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const videoId = btn.dataset.markId!;
        const next = await deps.setMarked?.(videoId, !state.marked.includes(videoId));
        if (next) state = next;
        // Every video below moves up one place, which is no news.
        rankDeltas = new Map();
        animateResequence = false;
        applySummaryMessage = null;
        render();
      });
    });

    root
      .querySelector('#start-apply-btn')
      ?.addEventListener('click', () => {
        animateResequence = false;
        confirming = [...state.marked];
        applySummaryMessage = null;
        render();
        // On a scrolled page the titles could stay out of view, with Confirm under the pointer.
        container.querySelector('#apply-confirm-box')?.scrollIntoView?.({ block: 'nearest' });
      });

    root
      .querySelector('#abort-apply-btn')
      ?.addEventListener('click', () => {
        animateResequence = false;
        confirming = null;
        render();
      });

    root
      .querySelector('#confirm-apply-btn')
      ?.addEventListener('click', async () => {
        animateResequence = false;
        // The state may be newer than the screen while the user edits a score.
        if (!confirming || marksChanged()) {
          render();
          return;
        }
        const removeVideoIds = confirming;
        confirming = null;
        isApplying = true;
        cancelError = null;
        applyProgress = {
          completedMoves: 0,
          totalMoves: state.preview?.queue.length ?? 0,
          completedRemovals: 0,
          totalRemovals: removeVideoIds.length,
          skippedVideoIds: [],
        };
        render();

        try {
          const res = await deps.applyQueue(removeVideoIds);
          state = res.state;
          if (res.applyResult) showSummary(res.applyResult);
        } catch {
          // Chrome stopped the background meanwhile. The state says whether the apply goes on.
          state = await deps.getState();
        } finally {
          isApplying = false;
          if (!state.applying) applyProgress = null;
          draw();
        }
      });

    root
      .querySelector('#cancel-apply-btn')
      ?.addEventListener('click', async () => {
        const res = await deps.cancelApply();
        cancelError = res && !res.ok ? (res.error ?? 'The apply could not be cancelled.') : null;
        if (applyRunning()) draw();
      });
  };

  /**
   * Draws the new state. While the user types in a score, only the apply controls are drawn, so
   * that nothing typed is lost.
   */
  const draw = () => {
    const typing =
      container.contains(document.activeElement) && document.activeElement?.tagName === 'INPUT';
    if (!typing) {
      render();
      return;
    }
    if (confirming && marksChanged()) confirming = null;
    const controls = container.querySelector('#apply-controls');
    if (!controls) return;
    controls.outerHTML = renderApplyControls();
    bindApplyControls(container.querySelector<HTMLElement>('#apply-controls')!);
    container.querySelector<HTMLButtonElement>('#read-list-btn')!.disabled = readDisabled();
  };

  const render = () => {
    // The list in the confirmation must be the one that is applied.
    if (confirming && marksChanged()) confirming = null;
    const focused = container.contains(document.activeElement)
      ? (document.activeElement as HTMLElement).closest<HTMLElement>('[data-key]')
      : null;
    const focusedTop = focused?.getBoundingClientRect().top ?? 0;
    const otherScoredOpen =
      container.querySelector<HTMLDetailsElement>('#other-scored-details')?.open ?? false;
    const hasPreviewCard = !state.noGoalsConfigured && Boolean(state.preview);

    const goalNameMap = new Map<string, string>();
    const goalColorMap = new Map<string, string>();
    state.settings.goals.forEach((g, idx) => {
      goalNameMap.set(g.id, g.name);
      goalColorMap.set(g.id, GOAL_ACCENTS[idx % GOAL_ACCENTS.length]);
    });

    const totalVideos = state.videos.length;
    const scoringActive = isScoringLocal || Boolean(state.isScoring);
    const totalGoalMinutes = state.settings.goals.reduce(
      (acc, g) => acc + (state.preview?.goalMinutesTotal[g.id] ?? 0),
      0
    );
    const totalQueueSeconds = (state.preview?.queue ?? []).reduce(
      (acc, q) => acc + (q.video.durationSeconds || 0),
      0
    );

    container.innerHTML = `
      <h1>
        <span>
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <polygon points="5 3 19 12 5 21 5 3"></polygon>
          </svg>
          DeltaTube Prioritizer
        </span>
        <div class="header-actions">
          <button type="button" class="secondary icon-btn" id="open-map-btn" aria-label="Open map" title="Open map">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <circle cx="6" cy="7" r="2.5"></circle>
              <circle cx="18" cy="6" r="2.5"></circle>
              <circle cx="13" cy="17" r="2.5"></circle>
              <path d="M8.4 7 15.6 6.2M7.5 9.2l4.3 5.6M16.8 8.2l-2.7 6.5"></path>
            </svg>
          </button>
          <button type="button" class="secondary icon-btn" id="export-list-btn" aria-label="Export list as JSON" ${totalVideos === 0 ? 'disabled' : ''}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M12 4v11"></path>
              <polyline points="7 10 12 15 17 10"></polyline>
              <path d="M5 20h14"></path>
            </svg>
          </button>
          <button type="button" class="secondary" id="open-options-btn">Options</button>
        </div>
      </h1>

      <!-- 9.1 Scoring Status & Prompts -->
      <div class="card" id="status-card">
        <h2>Watch Later & Scoring Status</h2>
        <div class="counts-row">
          <span class="stat-pill">Total: <strong id="total-count">${totalVideos}</strong></span>
          <span class="stat-pill">Scored: <strong id="scored-count">${state.scoredCount}</strong></span>
          <span class="stat-pill">Pending: <strong id="pending-count">${state.pendingCount}</strong></span>
          <span class="stat-pill">Unscored: <strong id="unscored-count">${state.unscoredCount}</strong></span>
        </div>

        ${state.notOnWatchLater
        ? `<div class="alert alert-warn" id="not-on-wl-prompt">
                Please open the <a href="https://www.youtube.com/playlist?list=WL" target="_blank" rel="noreferrer">YouTube Watch Later page</a> and click Read Watch Later List.
              </div>`
        : ''
      }

        ${state.noGoalsConfigured
        ? `<div class="alert alert-warn" id="no-goals-prompt">
                No goals configured. Please add at least one goal in Options to score and build a queue.
                <div class="alert-action-row"><button type="button" id="prompt-options-btn">Configure Goals</button></div>
              </div>`
        : ''
      }

        ${state.missingApiKey
        ? `<div class="alert alert-warn" id="missing-key-prompt">
                ${state.settings.provider === 'gemini' ? 'Google Gemini' : 'OpenRouter'} API key not configured. Add your key in Options before scoring.
                <div class="alert-action-row"><button type="button" class="secondary open-options-action-btn">Configure API Key</button></div>
              </div>`
        : ''
      }

        ${state.rateLimited
        ? `<div class="alert alert-warn" id="rate-limit-banner">
                <div><strong>Rate limit reached:</strong> Scoring stopped with <strong>${state.pendingCount}</strong> videos remaining unscored. Partial scores have been saved.</div>
                ${state.lastError
          ? `<div class="alert-detail-line">${escapeHtml(state.lastError)}</div>`
          : ''
        }
                <div class="alert-action-row">
                  <button type="button" id="resume-scoring-btn">Resume Scoring (${state.pendingCount} left)</button>
                </div>
              </div>`
        : ''
      }

        ${state.lastError && !state.rateLimited
        ? `<div class="alert alert-error" id="error-banner">${escapeHtml(state.lastError)}</div>`
        : ''
      }

        ${state.detailsWarning
        ? `<div class="alert alert-warn" id="details-warning">The list was read, but some descriptions could not be fetched. ${escapeHtml(state.detailsWarning)}</div>`
        : ''
      }

        <div class="status-actions-row">
          <button type="button" class="${totalVideos > 0 ? 'secondary' : ''}" id="read-list-btn" ${readDisabled() ? 'disabled' : ''}>
            ${isReadingList ? 'Reading Watch Later...' : 'Read Watch Later List'}
          </button>
          <button type="button" id="score-pending-btn" ${state.noGoalsConfigured || state.pendingCount === 0 || scoringActive
        ? 'disabled'
        : ''
      }>
            ${scoringActive
        ? `Scoring... (${state.scoredCount}/${totalVideos})`
        : `Score Pending (${state.pendingCount})`
      }
          </button>
          ${scoringActive
        ? `<button type="button" class="danger" id="stop-scoring-btn" ${isStoppingScoring ? 'disabled' : ''}>
                  ${isStoppingScoring ? 'Stopping...' : 'Stop Scoring'}
                </button>`
        : ''
      }
        </div>
        ${scoringActive
        ? `<div class="scoring-progress-wrap" id="scoring-progress-box">
                <div class="cue-status-line">
                  <span class="cue-dot" aria-hidden="true"></span>
                  <span>Scoring batches via ${state.settings.provider === 'gemini' ? 'Google Gemini' : 'OpenRouter'} (${escapeHtml(state.settings.primaryModel)})... <strong>${state.scoredCount}</strong> scored, <strong>${state.pendingCount}</strong> remaining</span>
                </div>
                <div class="progress-bar-outer">
                  <div class="progress-bar-inner" style="width: ${totalVideos > 0
          ? Math.round((state.scoredCount / totalVideos) * 100)
          : 10
        }%"></div>
                </div>
              </div>`
        : ''
      }

        ${state.unscoredVideos.length > 0
        ? `<div class="unscored-list-box" id="unscored-list">
                <strong>Unscorable videos (${state.unscoredVideos.length}):</strong>
                ${state.unscoredVideos.map((v) => escapeHtml(v.title)).join(', ')}
              </div>`
        : ''
      }
      </div>

      <!-- 9.2 & 9.3 Preview Table, Goal Minute Totals, Mode Switch, and Overrides -->
      ${hasPreviewCard && state.preview
        ? `
        <div class="card" id="preview-card">
          <div class="preview-header">
            <h2 class="preview-title">Planned Queue Preview <span class="preview-count">(${state.preview.queue.length}/${state.settings.k})</span></h2>
            ${state.preview.queue.length > 0
          ? `<span class="preview-runtime-pill" title="Total curated session watch time">
                <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <circle cx="12" cy="12" r="10"></circle>
                  <polyline points="12 6 12 12 16 14"></polyline>
                </svg>
                <strong>${formatSessionRuntime(totalQueueSeconds)}</strong> session
              </span>`
          : ''}
          </div>

          <div class="preview-toolbar">
            <label class="preview-control">
              <span class="control-label">Priority</span>
              <select id="preview-priority-select" class="preview-select">
                <option value="relevance" ${state.settings.queuePriority === 'relevance' ? 'selected' : ''}>Relevance</option>
                <option value="most_recent_published" ${state.settings.queuePriority === 'most_recent_published' ? 'selected' : ''}>Most Recent</option>
                <option value="most_recent_added" ${state.settings.queuePriority === 'most_recent_added' ? 'selected' : ''}>Recently Added</option>
                <option value="most_popular" ${state.settings.queuePriority === 'most_popular' ? 'selected' : ''}>Most Popular</option>
              </select>
            </label>
            <label class="preview-control">
              <span class="control-label">Mood</span>
              <select id="preview-mode-select" class="preview-select">
                <option value="Focus" ${state.settings.mode === 'Focus' ? 'selected' : ''}>Focus · 3 Learn : 1 Inspiring : 1 Fun</option>
                <option value="Balanced" ${state.settings.mode === 'Balanced' ? 'selected' : ''}>Balanced · 2 Learn : 1 Inspiring : 1 Fun</option>
                <option value="Chill" ${state.settings.mode === 'Chill' ? 'selected' : ''}>Chill · 1 Learn : 1 Inspiring : 2 Fun</option>
              </select>
            </label>
          </div>

          ${state.preview.shortBy > 0 && state.preview.queue.length > 0
          ? `<div class="alert alert-warn" id="short-queue-notice">
                  Queue contains ${state.preview.queue.length} videos (${state.preview.shortBy} below target queue size of ${state.settings.k}) because no additional eligible videos passed the thresholds.
                </div>`
          : ''
        }

          <!-- Per-goal minute totals -->
          <div class="goal-distribution-card" id="goal-distribution-wrap">
            <div class="goal-alloc-bar-wrap">
              <div class="goal-alloc-bar" role="group" aria-label="Goal Time Distribution">
                ${totalGoalMinutes > 0
          ? state.settings.goals
            .map((g, idx) => {
              const mins = state.preview?.goalMinutesTotal[g.id] ?? 0;
              const pct = (mins / totalGoalMinutes) * 100;
              if (pct <= 0) return '';
              const color = GOAL_ACCENTS[idx % GOAL_ACCENTS.length];
              return `<div
                    class="goal-alloc-seg"
                    tabindex="0"
                    role="button"
                    aria-label="${escapeAttr(g.name)}: ${Math.round(mins)} min (${Math.round(pct)}%)"
                    data-goal-id="${g.id}"
                    data-goal-name="${escapeAttr(g.name)}"
                    data-goal-mins="${Math.round(mins)}"
                    data-goal-pct="${Math.round(pct)}"
                    data-goal-color="${color}"
                    style="width: ${pct.toFixed(1)}%; background: ${color};"
                    title="${escapeAttr(g.name)}: ${Math.round(mins)} min (${Math.round(pct)}%)"
                  ></div>`;
            })
            .join('')
          : '<div class="goal-alloc-seg empty" style="width: 100%;"></div>'}
              </div>
              <div class="goal-alloc-tooltip" id="goal-alloc-tooltip" role="tooltip" aria-hidden="true"></div>
            </div>
            <!-- Visually hidden breakdown for DOM/test accessibility -->
            <div class="goal-breakdown-row" id="goal-minutes-totals" style="display: none;">
              ${state.settings.goals
          .map((g, idx) => {
            const mins = Math.round(state.preview?.goalMinutesTotal[g.id] ?? 0);
            const color = GOAL_ACCENTS[idx % GOAL_ACCENTS.length];
            return `
                  <span class="goal-stat-item" data-goal-minutes="${g.id}">
                    <span class="goal-dot" style="background: ${color};" aria-hidden="true"></span>
                    <span class="goal-stat-name" title="${escapeAttr(g.name)}">${escapeHtml(g.name)}:</span>
                    <strong class="goal-stat-val">${mins} min</strong>
                  </span>
                `;
          })
          .join('')}
            </div>
          </div>

          <!-- 9.4 Explicit Apply Controls -->
          ${renderApplyControls()}

          <!-- Responsive Queue Card List -->
          <div id="preview-table" class="queue-card-list" role="list">
            ${state.preview.queue
          .map((item, idx) => {
            const vid = item.video;
            const eff = item.score;
            const ov = state.overrides[vid.id];
            const hasOverride = Boolean(
              ov &&
              (ov.theme !== undefined ||
                ov.inspiring !== undefined ||
                ov.fun !== undefined ||
                (ov.relevance && Object.keys(ov.relevance).length > 0))
            );
            const laneLabel =
              item.lane === 'useful'
                ? `Useful: ${goalNameMap.get(item.goalId ?? '') ?? item.goalId ?? ''}`
                : item.lane === 'inspiring'
                ? 'Inspiring'
                : 'Fun';

            const inspiringSummary = `Inspiring:${eff.inspiring}${ov?.inspiring !== undefined ? '*' : ''}`;
            const funSummary = `Fun:${eff.fun}${ov?.fun !== undefined ? '*' : ''}`;
            const themeOverridden = ov?.theme !== undefined;
            const isEditing = editingVideoId === vid.id;
            const pubStr = formatRelativeDate(vid.publishedAt);
            const viewsStr = formatViewCount(vid.viewCount);
            const cardGoalColor =
              item.lane === 'useful' && item.goalId
                ? goalColorMap.get(item.goalId) ?? '#22c55e'
                : item.lane === 'inspiring'
                ? '#38bdf8'
                : '#c084fc';
            const delta = rankDeltas.get(vid.id);
            const staggerMs = Math.min(idx * 22, 160);
            let deltaBadgeHtml = '';
            if (delta === 'new') {
              deltaBadgeHtml = `<span class="rank-shift-badge rank-shift-new" title="Newly entered top queue">NEW</span>`;
            } else if (typeof delta === 'number' && delta > 0) {
              deltaBadgeHtml = `<span class="rank-shift-badge rank-shift-up" title="Moved up ${delta} positions">↑${delta}</span>`;
            } else if (typeof delta === 'number' && delta < 0) {
              deltaBadgeHtml = `<span class="rank-shift-badge rank-shift-down" title="Moved down ${Math.abs(delta)} positions">↓${Math.abs(delta)}</span>`;
            }

            return `
                  <div
                    class="queue-card${hasOverride ? ' has-override' : ''}${animateResequence && delta !== undefined ? ' is-resequenced' : ''}"
                    data-video-id="${vid.id}"
                    data-goal-id="${escapeAttr(item.goalId ?? '')}"
                    data-lane="${item.lane}"
                    style="--card-goal-color: ${cardGoalColor}; --stagger-delay: ${staggerMs}ms;"
                    role="listitem"
                  >
                    <div class="queue-card-main">
                      <div class="queue-card-thumb-wrap">
                        <span class="queue-card-pos" title="Queue Position">#${item.position}</span>
                        <img
                          src="https://i.ytimg.com/vi/${encodeURIComponent(vid.id)}/mqdefault.jpg"
                          alt=""
                          loading="lazy"
                          class="queue-card-thumb"
                          onerror="this.style.display='none'"
                        />
                        <span class="queue-card-duration">${formatDuration(vid.durationSeconds)}</span>
                      </div>

                      <div class="queue-card-info">
                        <a
                          href="https://www.youtube.com/watch?v=${encodeURIComponent(vid.id)}&list=WL"
                          target="_blank"
                          rel="noreferrer"
                          class="queue-card-title"
                          title="${escapeAttr(vid.title)}"
                        >${escapeHtml(vid.title)}</a>

                        <div class="queue-card-channel-row">
                          <span class="queue-card-channel" title="${escapeAttr(vid.channel)}">${escapeHtml(vid.channel)}</span>
                          ${pubStr ? `<span class="meta-separator" aria-hidden="true">·</span><span class="badge-pub">${escapeHtml(pubStr)}</span>` : ''}
                          ${viewsStr ? `<span class="meta-separator" aria-hidden="true">·</span><span class="badge-views">${escapeHtml(viewsStr)}</span>` : ''}
                        </div>

                        <div class="queue-card-badges-row">
                          <span class="lane-badge ${item.lane === 'useful' ? 'lane-useful' : item.lane === 'inspiring' ? 'lane-inspiring' : 'lane-fun'}">${escapeHtml(laneLabel)}</span>
                          <span class="theme-pill" title="Theme">${escapeHtml(eff.theme)}</span>
                          ${deltaBadgeHtml}
                          ${themeOverridden ? `<span class="manual-marker" title="Manually overridden">theme*</span>` : ''}
                          ${hasOverride ? `<span class="manual-marker" title="Score override active">overridden</span>` : ''}
                          ${markButton(vid, 'queue')}
                        </div>
                      </div>
                    </div>

                    <details class="queue-drawer"${isEditing ? ' open' : ''}>
                      <summary class="queue-drawer-summary">
                        <div class="drawer-summary-left">
                          <span class="drawer-summary-title">Scores &amp; Overrides</span>
                          ${hasOverride ? `<span class="manual-marker">custom</span>` : ''}
                        </div>
                        <div class="drawer-summary-right">
                          <span class="stat-pill drawer-pill-inspiring">${escapeHtml(inspiringSummary)}</span>
                          <span class="stat-pill drawer-pill-fun">${escapeHtml(funSummary)}</span>
                          <svg class="drawer-chevron" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
                            <polyline points="6 9 12 15 18 9"></polyline>
                          </svg>
                        </div>
                      </summary>

                      <div class="queue-drawer-body">
                        ${isEditing
                ? renderOverrideEditor(vid, eff, ov, state.settings.goals)
                : `
                            <div class="drawer-scores-breakdown">
                              <div class="drawer-breakdown-row">
                                <span class="drawer-label">Inspiring Score</span>
                                <span class="drawer-value"><strong>${eff.inspiring}</strong> / 10 ${ov?.inspiring !== undefined ? '<span class="manual-marker">manual</span>' : ''}</span>
                              </div>
                              <div class="drawer-breakdown-row">
                                <span class="drawer-label">Fun Score</span>
                                <span class="drawer-value"><strong>${eff.fun}</strong> / 10 ${ov?.fun !== undefined ? '<span class="manual-marker">manual</span>' : ''}</span>
                              </div>
                              ${state.settings.goals.length > 0
                  ? `
                                  <div class="drawer-goals-header">Goal Relevance</div>
                                  <div class="drawer-goals-grid">
                                    ${state.settings.goals
                    .map((g) => {
                      const val = eff.relevance[g.id] ?? 0;
                      const isOverridden = ov?.relevance?.[g.id] !== undefined;
                      return `
                                          <div class="drawer-goal-item">
                                            <span class="drawer-goal-name" title="${escapeAttr(g.name)}">${escapeHtml(g.name)}</span>
                                            <span class="drawer-goal-val">
                                              <strong>${val}</strong>/10${isOverridden ? '<span class="manual-marker">*</span>' : ''}
                                            </span>
                                          </div>
                                        `;
                    })
                    .join('')}
                                  </div>
                                `
                  : ''
                }
                            </div>
                            <div class="drawer-actions">
                              <button type="button" class="secondary edit-override-btn" data-video-id="${vid.id}">Edit Scores</button>
                              ${hasOverride
                  ? `<button type="button" class="secondary revert-override-btn" data-video-id="${vid.id}">Revert</button>`
                  : ''
                }
                            </div>
                          `
              }
                      </div>
                    </details>
                  </div>
                `;
          })
          .join('')}
          </div>

          <!-- All Scored Videos Override Section (so videos currently outside top-K can also be boosted into the queue) -->
          ${renderNonQueuedScoredVideos(state, editingVideoId, otherScoredOpen)}
        </div>
      `
        : state.marked.length > 0 || applyRunning() || applySummaryMessage
          ? `<div class="card" id="apply-card">${renderApplyControls()}</div>`
          : ''
      }

      <!-- 9.4 Cleanup Candidates List -->
      ${state.preview && state.preview.cleanup.length > 0
        ? `
        <div class="card" id="cleanup-card">
          <h2>Low-Relevance Candidates (${state.preview.cleanup.length})</h2>
          <p class="cleanup-description">
            Low-relevance candidates with low alignment across all goals and fun (suggested for cleanup):
          </p>
          <ul id="cleanup-list">
            ${state.preview.cleanup
          .map(
            (v) => `
              <li${state.marked.includes(v.id) ? ' class="is-marked"' : ''}>
                <div><a href="https://www.youtube.com/watch?v=${encodeURIComponent(v.id)}&list=WL" target="_blank" rel="noreferrer">${escapeHtml(v.title)}</a>
                <span class="cleanup-meta">(${state.marked.includes(v.id) ? 'Marked for removal' : `${escapeHtml(v.channel)} · ${formatDuration(v.durationSeconds)}`})</span></div>
                ${markButton(v, 'cleanup')}
              </li>
            `
          )
          .join('')}
          </ul>
        </div>
      `
        : ''
      }
    `;

    attachHandlers();

    // Keep the focus, and keep the button under the pointer when a list above it grew.
    if (focused) {
      const all = Array.from(container.querySelectorAll<HTMLElement>('[data-key]'));
      const same = all.find((b) => b.dataset.key === focused.dataset.key);
      const moved = same ? same.getBoundingClientRect().top - focusedTop : 0;
      if (moved) window.scrollBy(0, moved);
      // A video that left this list still has its button in another one.
      (same ?? all.find((b) => b.dataset.markId === focused.dataset.markId))?.focus({
        preventScroll: true,
      });
    }
  };

  const renderOverrideEditor = (
    video: Video,
    eff: ScoreRecord,
    ov: Override | undefined,
    goals: PrioritizerStatus['settings']['goals']
  ) => {
    return `
      <div class="override-editor" data-editor-for="${video.id}">
        <div class="override-editor-title">Override scores for "${escapeHtml(video.title)}"</div>
        <div class="override-editor-fields">
          <label class="override-field">
            <span class="override-label">Theme</span>
            <input type="text" class="ov-theme-input" value="${escapeAttr(eff.theme)}" />
          </label>
          <div class="override-scores-grid">
            <label class="override-field">
              <span class="override-label">Inspiring (0–10)</span>
              <input type="number" min="0" max="10" step="1" class="ov-inspiring-input" value="${eff.inspiring}" />
            </label>
            <label class="override-field">
              <span class="override-label">Fun (0–10)</span>
              <input type="number" min="0" max="10" step="1" class="ov-fun-input" value="${eff.fun}" />
            </label>
            ${goals
        .map(
          (g) => `
              <label class="override-field">
                <span class="override-label" title="${escapeAttr(g.name)}">${escapeHtml(g.name)} (0–10)</span>
                <input type="number" min="0" max="10" step="1" class="ov-rel-input" data-goal-id="${g.id}" value="${eff.relevance[g.id] ?? 0}" />
              </label>
            `
        )
        .join('')}
          </div>
        </div>
        <div class="override-editor-actions">
          <button type="button" class="save-override-btn" data-video-id="${video.id}">Save Override</button>
          ${ov
        ? `<button type="button" class="secondary revert-override-btn" data-video-id="${video.id}">Revert to Model Score</button>`
        : ''
      }
          <button type="button" class="secondary close-editor-btn">Cancel</button>
        </div>
      </div>
    `;
  };

  const renderNonQueuedScoredVideos = (
    st: PrioritizerStatus,
    activeEditorId: string | null,
    keepOpen: boolean
  ) => {
    const queuedIds = new Set(st.preview?.queue.map((q) => q.video.id) ?? []);
    const otherScored = st.videos.filter(
      (v) => !queuedIds.has(v.id) && Boolean(st.effectiveScores[v.id])
    );
    if (otherScored.length === 0) return '';

    const isEditorOpenInOther = Boolean(
      activeEditorId && otherScored.some((v) => v.id === activeEditorId)
    );

    return `
      <details id="other-scored-details"${isEditorOpenInOther || keepOpen ? ' open' : ''}>
        <summary>
          Other Scored Videos Outside Target Queue (${otherScored.length})
        </summary>
        <div class="other-scored-list">
          ${otherScored
        .map((v) => {
          const eff = st.effectiveScores[v.id];
          const ov = st.overrides[v.id];
          return `
                <div class="other-scored-row${st.marked.includes(v.id) ? ' is-marked' : ''}" data-other-video-id="${v.id}">
                  <div class="other-scored-info">
                    <strong>${escapeHtml(v.title)}</strong>
                    <span class="other-scored-meta">(${escapeHtml(eff.theme)} · Inspiring:${eff.inspiring} · Fun:${eff.fun})</span>
                    ${ov ? `<span class="manual-marker">overridden</span>` : ''}
                  </div>
                  <div class="other-scored-actions">
                    <button type="button" class="secondary edit-override-btn" data-video-id="${v.id}">Edit</button>
                    ${ov
              ? `<button type="button" class="secondary revert-override-btn" data-video-id="${v.id}">Revert</button>`
              : ''
            }
                    ${markButton(v, 'other')}
                  </div>
                </div>
                ${activeEditorId === v.id
              ? renderOverrideEditor(v, eff, ov, st.settings.goals)
              : ''
            }
              `;
        })
        .join('')}
        </div>
      </details>
    `;
  };

  const attachHandlers = () => {
    container
      .querySelector('#export-list-btn')
      ?.addEventListener('click', () => {
        const now = new Date();
        const json = JSON.stringify(buildListExport(state, now), null, 2);
        (deps.downloadFile ?? downloadJsonFile)(listExportFileName(now), json);
      });
    container
      .querySelector('#open-map-btn')
      ?.addEventListener('click', () => deps.openMap?.());
    container
      .querySelector('#open-options-btn')
      ?.addEventListener('click', () => deps.openOptions());
    container
      .querySelector('#prompt-options-btn')
      ?.addEventListener('click', () => deps.openOptions());
    container
      .querySelectorAll('.open-options-action-btn')
      .forEach((btn) => btn.addEventListener('click', () => deps.openOptions()));

    container
      .querySelector('#read-list-btn')
      ?.addEventListener('click', async () => {
        isReadingList = true;
        render();
        try {
          const res = await deps.readList();
          if (res?.state) state = res.state;
        } finally {
          isReadingList = false;
          render();
        }
      });

    const handleScore = async () => {
      isScoringLocal = true;
      render();
      try {
        const res = await deps.scorePending();
        if (res?.state) state = res.state;
      } finally {
        isScoringLocal = false;
        render();
      }
    };

    container
      .querySelector('#score-pending-btn')
      ?.addEventListener('click', handleScore);
    container
      .querySelector('#resume-scoring-btn')
      ?.addEventListener('click', handleScore);
    container
      .querySelector('#stop-scoring-btn')
      ?.addEventListener('click', async () => {
        isStoppingScoring = true;
        render();
        try {
          if (deps.stopScoring) {
            const res = await deps.stopScoring();
            if (res?.state) state = res.state;
          }
        } finally {
          isScoringLocal = false;
          isStoppingScoring = false;
          state = await deps.getState();
          render();
        }
      });

    container
      .querySelector<HTMLSelectElement>('#preview-mode-select')
      ?.addEventListener('change', async (e) => {
        const select = e.currentTarget as HTMLSelectElement;
        const prevPos = snapshotQueuePositions();
        state = await deps.changeMode(select.value as MoodMode);
        computeRankDeltas(prevPos);
        render();
      });

    container
      .querySelector<HTMLSelectElement>('#preview-priority-select')
      ?.addEventListener('change', async (e) => {
        const select = e.currentTarget as HTMLSelectElement;
        const priority = select.value as QueuePriority;
        const prevPos = snapshotQueuePositions();
        if (deps.changePriority) {
          state = await deps.changePriority(priority);
        } else {
          state = await deps.changeMode(state.settings.mode);
        }
        computeRankDeltas(prevPos);
        render();
      });

    container
      .querySelectorAll<HTMLButtonElement>('.edit-override-btn')
      .forEach((btn) => {
        btn.addEventListener('click', () => {
          animateResequence = false;
          editingVideoId = btn.dataset.videoId ?? null;
          render();
        });
      });

    container
      .querySelectorAll<HTMLButtonElement>('.close-editor-btn')
      .forEach((btn) => {
        btn.addEventListener('click', () => {
          animateResequence = false;
          editingVideoId = null;
          render();
        });
      });

    container
      .querySelectorAll<HTMLButtonElement>('.save-override-btn')
      .forEach((btn) => {
        btn.addEventListener('click', async () => {
          const videoId = btn.dataset.videoId!;
          const editor = container.querySelector(
            `[data-editor-for="${videoId}"]`
          );
          if (!editor) return;

          const modelScore = state.modelScores[videoId];
          const themeVal = editor
            .querySelector<HTMLInputElement>('.ov-theme-input')
            ?.value.trim()
            .toLowerCase();
          const inspiringVal = Number(
            editor.querySelector<HTMLInputElement>('.ov-inspiring-input')?.value
          );
          const funVal = Number(
            editor.querySelector<HTMLInputElement>('.ov-fun-input')?.value
          );

          const override: Override = {};
          if (themeVal && themeVal !== modelScore?.theme) {
            override.theme = themeVal;
          }
          if (!Number.isNaN(inspiringVal) && inspiringVal !== modelScore?.inspiring) {
            override.inspiring = inspiringVal;
          }
          if (!Number.isNaN(funVal) && funVal !== modelScore?.fun) {
            override.fun = funVal;
          }

          const relOverrides: Record<string, number> = {};
          editor
            .querySelectorAll<HTMLInputElement>('.ov-rel-input')
            .forEach((input) => {
              const gId = input.dataset.goalId!;
              const val = Number(input.value);
              if (!Number.isNaN(val) && val !== modelScore?.relevance?.[gId]) {
                relOverrides[gId] = val;
              }
            });

          if (Object.keys(relOverrides).length > 0) {
            override.relevance = relOverrides;
          }

          const prevPos = snapshotQueuePositions();
          editingVideoId = null;
          state = await deps.saveOverride(videoId, override);
          computeRankDeltas(prevPos);
          render();
        });
      });

    container
      .querySelectorAll<HTMLButtonElement>('.revert-override-btn')
      .forEach((btn) => {
        btn.addEventListener('click', async () => {
          const videoId = btn.dataset.videoId!;
          const prevPos = snapshotQueuePositions();
          editingVideoId = null;
          state = await deps.clearOverride(videoId);
          computeRankDeltas(prevPos);
          render();
        });
      });

    bindApplyControls(container);

    const allocBarWrap = container.querySelector('.goal-alloc-bar-wrap');
    const allocTooltip = container.querySelector<HTMLElement>('#goal-alloc-tooltip');
    const queueListEl = container.querySelector<HTMLElement>('#preview-table');
    if (allocBarWrap && allocTooltip) {
      const segs = allocBarWrap.querySelectorAll<HTMLElement>('.goal-alloc-seg');
      segs.forEach((seg) => {
        const showGoalHighlight = () => {
          const goalId = seg.getAttribute('data-goal-id');
          const name = seg.getAttribute('data-goal-name');
          const mins = seg.getAttribute('data-goal-mins');
          const pct = seg.getAttribute('data-goal-pct');
          const color = seg.getAttribute('data-goal-color');
          if (!name) return;

          allocTooltip.innerHTML = `<span class="goal-dot" style="background: ${color};"></span><span>${escapeHtml(name)}: <strong>${mins} min</strong> (${pct}%)</span>`;

          const wrapRect = allocBarWrap.getBoundingClientRect();
          const segRect = seg.getBoundingClientRect();
          if (wrapRect.width > 0) {
            let segCenter = segRect.left + segRect.width / 2 - wrapRect.left;
            segCenter = Math.max(60, Math.min(wrapRect.width - 60, segCenter));
            allocTooltip.style.left = `${Math.round(segCenter)}px`;
          }
          allocTooltip.classList.add('visible');

          if (queueListEl && goalId) {
            queueListEl.classList.add('is-highlighting-goal');
            queueListEl.querySelectorAll<HTMLElement>('.queue-card').forEach((card) => {
              card.classList.toggle('is-goal-match', card.getAttribute('data-goal-id') === goalId);
            });
          }
        };

        const hideGoalHighlight = () => {
          allocTooltip.classList.remove('visible');
          if (queueListEl) {
            queueListEl.classList.remove('is-highlighting-goal');
            queueListEl.querySelectorAll<HTMLElement>('.queue-card.is-goal-match').forEach((card) => {
              card.classList.remove('is-goal-match');
            });
          }
        };

        const spotlightFirstMatch = () => {
          const goalId = seg.getAttribute('data-goal-id');
          if (!queueListEl || !goalId) return;
          const firstMatch = queueListEl.querySelector<HTMLElement>(
            `.queue-card[data-goal-id="${goalId}"]`
          );
          if (firstMatch) {
            firstMatch.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' });
            firstMatch.classList.remove('is-spotlighted');
            void firstMatch.offsetWidth;
            firstMatch.classList.add('is-spotlighted');
          }
        };

        seg.addEventListener('mouseenter', showGoalHighlight);
        seg.addEventListener('focus', showGoalHighlight);
        seg.addEventListener('mouseleave', hideGoalHighlight);
        seg.addEventListener('blur', hideGoalHighlight);
        seg.addEventListener('click', spotlightFirstMatch);
        seg.addEventListener('keydown', (e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            spotlightFirstMatch();
          }
        });
      });
    }
  };

  const refreshState = async () => {
    state = await deps.getState();
    if (!applyRunning()) {
      applyProgress = null;
      cancelError = null;
    }
    if (!state.isScoring) {
      isScoringLocal = false;
    }
    draw();
  };

  render();

  return {
    setApplyProgress(progress: ApplyProgressEvent) {
      applyProgress = progress;
      draw();
    },
    async showApplyResult(result: ApplyResult) {
      if (isApplying) return;
      showSummary(result);
      await refreshState();
    },
    refreshState,
  };
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function escapeAttr(str: string): string {
  return escapeHtml(str).replace(/"/g, '&quot;');
}

if (typeof document !== 'undefined') {
  const appEl = document.getElementById('app');
  if (appEl && typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
    (async () => {
      const controller = await mountSidePanel(appEl, {
        async getState() {
          const res = await chrome.runtime.sendMessage({ type: 'GET_STATE' });
          return res.state;
        },
        async readList() {
          return chrome.runtime.sendMessage({ type: 'READ_LIST' });
        },
        async scorePending() {
          return chrome.runtime.sendMessage({ type: 'SCORE_PENDING' });
        },
        async stopScoring() {
          return chrome.runtime.sendMessage({ type: 'STOP_SCORING' });
        },
        async changeMode(mode) {
          const res = await chrome.runtime.sendMessage({
            type: 'BUILD_PREVIEW',
            mode,
          });
          return res.state;
        },
        async changePriority(priority) {
          const res = await chrome.runtime.sendMessage({
            type: 'CHANGE_PRIORITY',
            priority,
          });
          return res.state;
        },
        async saveOverride(videoId, override) {
          const res = await chrome.runtime.sendMessage({
            type: 'SAVE_OVERRIDE',
            videoId,
            override,
          });
          return res.state;
        },
        async clearOverride(videoId) {
          const res = await chrome.runtime.sendMessage({
            type: 'CLEAR_OVERRIDE',
            videoId,
          });
          return res.state;
        },
        async setMarked(videoId, marked) {
          const res = await chrome.runtime.sendMessage({ type: 'SET_MARKED', videoId, marked });
          return res.state;
        },
        async applyQueue(removeVideoIds) {
          return chrome.runtime.sendMessage({ type: 'APPLY_QUEUE', removeVideoIds });
        },
        async cancelApply() {
          return chrome.runtime.sendMessage({ type: 'CANCEL_APPLY' });
        },
        openOptions() {
          chrome.runtime.openOptionsPage?.();
        },
        openMap() {
          void chrome.tabs.create({ url: chrome.runtime.getURL('src/map/index.html') });
        },
        async saveAndTestApiKey(apiKey) {
          return chrome.runtime.sendMessage({
            type: 'TEST_API_KEY',
            apiKey,
          });
        },
      });

      chrome.runtime.onMessage.addListener((message) => {
        if (message?.type === 'APPLY_PROGRESS_EVENT' && message.progress) {
          controller.setApplyProgress(message.progress);
        } else if (message?.type === 'APPLY_ENDED_EVENT' && message.applyResult) {
          void controller.showApplyResult(message.applyResult);
        } else if (message?.type === 'SCORING_PROGRESS_EVENT') {
          void controller.refreshState();
        }
      });

      chrome.storage?.onChanged?.addListener(() => {
        void controller.refreshState();
      });
    })();
  }
}
