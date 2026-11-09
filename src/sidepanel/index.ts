import { MoodMode, Override, QueuePriority, ScoreRecord, Video } from '../core';
import { PrioritizerStatus } from '../background/orchestrator';
import { ApplyProgressEvent, ApplyResult } from '../content/page-adapter';

export interface SidePanelDeps {
  getState: () => Promise<PrioritizerStatus>;
  readList: () => Promise<{ ok: boolean; error?: string; state: PrioritizerStatus }>;
  scorePending: () => Promise<{ ok: boolean; error?: string; state: PrioritizerStatus }>;
  stopScoring?: () => Promise<{ ok: boolean; state: PrioritizerStatus }>;
  changeMode: (mode: MoodMode) => Promise<PrioritizerStatus>;
  changePriority?: (priority: QueuePriority) => Promise<PrioritizerStatus>;
  saveOverride: (videoId: string, override: Override) => Promise<PrioritizerStatus>;
  clearOverride: (videoId: string) => Promise<PrioritizerStatus>;
  applyQueue: () => Promise<{
    ok: boolean;
    error?: string;
    applyResult?: ApplyResult;
    state: PrioritizerStatus;
  }>;
  cancelApply: () => Promise<void>;
  openOptions: () => void;
  saveAndTestApiKey?: (
    apiKey: string
  ) => Promise<{
    ok: boolean;
    error?: string;
    info?: string;
    state?: PrioritizerStatus;
  }>;
}

export function formatDuration(seconds: number): string {
  const hrs = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  const secs = Math.floor(seconds % 60);
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${mins}:${String(secs).padStart(2, '0')}`;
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

/**
 * Builds the apply summary shown after an apply finishes. "Successfully applied" is only
 * used when every queued video was moved (nothing skipped, nothing failed).
 */
export function formatApplySummary(r: ApplyResult): string {
  if (r.cancelled) {
    return `Apply cancelled: ${r.completedMoves} of ${r.totalMoves} moves completed.`;
  }
  if (r.error) {
    return `Apply stopped after ${r.completedMoves} of ${r.totalMoves} moves: ${r.error}`;
  }
  const skipped = r.skippedVideoIds?.length ?? 0;
  const failed = r.failedVideoIds?.length ?? 0;
  if (skipped === 0 && failed === 0) {
    return `Successfully applied ${r.completedMoves} of ${r.totalMoves} videos to the top of Watch Later!`;
  }
  const parts: string[] = [];
  if (skipped > 0) parts.push(`${skipped} skipped (not found)`);
  if (failed > 0) parts.push(`${failed} failed (move had no effect)`);
  return `Moved ${r.completedMoves} of ${r.totalMoves} videos to the top of Watch Later. ${parts.join(', ')}.`;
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
  refreshState: () => Promise<void>;
}> {
  let state = await deps.getState();
  let editingVideoId: string | null = null;
  let confirmingApply = false;
  let isApplying = false;
  let isReadingList = false;
  let isScoringLocal = false;
  let isStoppingScoring = false;
  let applyProgress: ApplyProgressEvent | null = null;
  let applySummaryMessage: string | null = null;
  let showKeyEditor = false;
  let draftSidePanelKey = '';
  let sidePanelKeyMessage = '';
  let sidePanelKeyError = false;

  const render = () => {
    const goalNameMap = new Map<string, string>();
    for (const g of state.settings.goals) {
      goalNameMap.set(g.id, g.name);
    }

    const totalVideos = state.videos.length;
    const scoringActive = isScoringLocal || Boolean(state.isScoring);
    const hasKeyAuthIssue = Boolean(
      state.missingApiKey ||
      (state.lastError &&
        (state.lastError.includes('401') ||
          state.lastError.toLowerCase().includes('user not found') ||
          state.lastError.toLowerCase().includes('api key')))
    );
    const keyEditorExpanded = showKeyEditor || hasKeyAuthIssue;

    container.innerHTML = `
      <h1>
        <span>DeltaTube Prioritizer</span>
        <button type="button" class="secondary" id="open-options-btn">Options</button>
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
                <div style="margin-top: 6px;"><button type="button" id="prompt-options-btn">Configure Goals</button></div>
              </div>`
        : ''
      }

        ${state.missingApiKey
        ? `<div class="alert alert-warn" id="missing-key-prompt">
                OpenRouter API key not configured. Add your key in Options before scoring.
              </div>`
        : ''
      }

        ${state.rateLimited
        ? `<div class="alert alert-warn" id="rate-limit-banner">
                <div><strong>Rate limit reached:</strong> Scoring stopped with <strong>${state.pendingCount}</strong> videos remaining unscored. Partial scores have been saved.</div>
                ${state.lastError
          ? `<div style="margin-top: 4px; font-size: 0.76rem; opacity: 0.9;">${escapeHtml(state.lastError)}</div>`
          : ''
        }
                <div style="margin-top: 6px;">
                  <button type="button" id="resume-scoring-btn">Resume Scoring (${state.pendingCount} left)</button>
                </div>
              </div>`
        : ''
      }

        ${state.lastError && !state.rateLimited
        ? `<div class="alert alert-error" id="error-banner">${escapeHtml(state.lastError)}</div>`
        : ''
      }

        <div style="margin-bottom: 8px; padding: 6px 8px; background: #0b1120; border: 1px solid var(--border); border-radius: 6px; font-size: 0.78rem;">
          <div style="display: flex; justify-content: space-between; align-items: center;">
            <span>OpenRouter Key: <code>${state.hasApiKey ? escapeHtml(state.maskedApiKey) : 'Not set'}</code></span>
            <button type="button" class="secondary" id="toggle-key-editor-btn" style="padding: 2px 6px; font-size: 0.72rem;">
              ${keyEditorExpanded ? 'Hide' : 'Change / Verify Key'}
            </button>
          </div>
          ${keyEditorExpanded
        ? `<div style="margin-top: 6px; display: flex; gap: 6px;">
                  <input type="password" id="sidepanel-api-key-input" value="${escapeAttr(draftSidePanelKey)}" placeholder="Paste sk-or-v1-... key here" style="flex: 1;" autocomplete="off" />
                  <button type="button" id="sidepanel-save-key-btn">Save & Verify</button>
                </div>`
        : ''
      }
          ${sidePanelKeyMessage
        ? `<div style="margin-top: 4px; color: ${sidePanelKeyError ? 'var(--danger)' : 'var(--useful)'};">${escapeHtml(sidePanelKeyMessage)}</div>`
        : ''
      }
        </div>

        <div style="display: flex; gap: 8px; flex-wrap: wrap;">
          <button type="button" id="read-list-btn" ${isReadingList || scoringActive ? 'disabled' : ''}>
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
        ? `<div style="margin-top: 8px;" id="scoring-progress-box">
                <div style="font-size: 0.78rem; color: var(--accent);">
                  Scoring batches via OpenRouter (${escapeHtml(state.settings.primaryModel)})... ${state.scoredCount} scored, ${state.pendingCount} remaining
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
        ? `<div style="margin-top: 8px; font-size: 0.78rem; color: var(--muted);" id="unscored-list">
                <strong>Unscorable videos (${state.unscoredVideos.length}):</strong>
                ${state.unscoredVideos.map((v) => escapeHtml(v.title)).join(', ')}
              </div>`
        : ''
      }
      </div>

      <!-- 9.2 & 9.3 Preview Table, Goal Minute Totals, Mode Switch, and Overrides -->
      ${!state.noGoalsConfigured && state.preview
        ? `
        <div class="card" id="preview-card">
          <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px; flex-wrap: wrap; gap: 8px;">
            <h2 style="margin: 0;">Planned Queue Preview (${state.preview.queue.length}/${state.settings.k})</h2>
            <div style="display: flex; gap: 10px; align-items: center; font-size: 0.8rem;">
              <label style="display: flex; align-items: center; gap: 6px;">
                Priority:
                <select id="preview-priority-select">
                  <option value="relevance" ${state.settings.queuePriority === 'relevance' ? 'selected' : ''}>Relevance</option>
                  <option value="most_recent_published" ${state.settings.queuePriority === 'most_recent_published' ? 'selected' : ''}>Most Recent</option>
                  <option value="most_recent_added" ${state.settings.queuePriority === 'most_recent_added' ? 'selected' : ''}>Recently Added</option>
                  <option value="most_popular" ${state.settings.queuePriority === 'most_popular' ? 'selected' : ''}>Most Popular</option>
                </select>
              </label>
              <label style="display: flex; align-items: center; gap: 6px;">
                Mood:
                <select id="preview-mode-select">
                  <option value="Focus" ${state.settings.mode === 'Focus' ? 'selected' : ''}>Focus (UUUF)</option>
                  <option value="Balanced" ${state.settings.mode === 'Balanced' ? 'selected' : ''}>Balanced (UUF)</option>
                  <option value="Chill" ${state.settings.mode === 'Chill' ? 'selected' : ''}>Chill (UFF)</option>
                </select>
              </label>
            </div>
          </div>

          ${state.preview.shortBy > 0 && state.preview.queue.length > 0
          ? `<div class="alert alert-warn" id="short-queue-notice">
                  Queue contains ${state.preview.queue.length} videos (${state.preview.shortBy} shorter than K = ${state.settings.k}) because no additional eligible videos passed the thresholds.
                </div>`
          : ''
        }

          <!-- Per-goal minute totals -->
          <div class="counts-row" id="goal-minutes-totals">
            ${state.settings.goals
          .map(
            (g) =>
              `<span class="stat-pill" data-goal-minutes="${g.id}">${escapeHtml(g.name)}: <strong>${Math.round(state.preview?.goalMinutesTotal[g.id] ?? 0)} min</strong></span>`
          )
          .join('')}
          </div>

          <!-- 9.4 Explicit Apply Controls -->
          <div style="margin: 10px 0;" id="apply-controls">
            ${isApplying
          ? `<div class="card" style="margin: 0; background: #0b1120;">
                    <div>Applying queue to Watch Later... <strong>${applyProgress?.completedMoves ?? 0} / ${applyProgress?.totalMoves ?? state.preview.queue.length}</strong> moves</div>
                    <div class="progress-bar-outer">
                      <div class="progress-bar-inner" style="width: ${applyProgress && applyProgress.totalMoves > 0
            ? Math.round(
              (applyProgress.completedMoves /
                applyProgress.totalMoves) *
              100
            )
            : 0
          }%"></div>
                    </div>
                    <button type="button" class="danger" id="cancel-apply-btn">Cancel Apply</button>
                  </div>`
          : confirmingApply
            ? `<div class="alert alert-warn" id="apply-confirm-box">
                      <div>Move these <strong>${state.preview.queue.length}</strong> videos to the top of your YouTube Watch Later playlist?</div>
                      <div style="margin-top: 6px; display: flex; gap: 8px;">
                        <button type="button" id="confirm-apply-btn">Confirm Apply</button>
                        <button type="button" class="secondary" id="abort-apply-btn">Cancel</button>
                      </div>
                    </div>`
            : `<button type="button" id="start-apply-btn" ${state.preview.queue.length === 0 ? 'disabled' : ''
            }>Apply Queue to Watch Later (${state.preview.queue.length})</button>`
        }
            ${applySummaryMessage
          ? `<div style="margin-top: 6px; font-size: 0.8rem; color: var(--useful);" id="apply-summary">${escapeHtml(applySummaryMessage)}</div>`
          : ''
        }
          </div>

          <!-- Preview Table -->
          <table id="preview-table">
            <thead>
              <tr>
                <th>#</th>
                <th>Video</th>
                <th>Dur</th>
                <th>Lane</th>
                <th>Theme</th>
                <th>Scores</th>
                <th>Edit</th>
              </tr>
            </thead>
            <tbody>
              ${state.preview.queue
          .map((item) => {
            const vid = item.video;
            const eff = item.score;
            const ov = state.overrides[vid.id];
            const hasOverride = Boolean(
              ov &&
              (ov.theme !== undefined ||
                ov.fun !== undefined ||
                (ov.relevance && Object.keys(ov.relevance).length > 0))
            );
            const laneLabel =
              item.lane === 'useful'
                ? `Useful: ${goalNameMap.get(item.goalId ?? '') ?? item.goalId ?? ''}`
                : 'Fun';

            const relSummary = state.settings.goals
              .map((g) => {
                const val = eff.relevance[g.id] ?? 0;
                const isOverridden =
                  ov?.relevance?.[g.id] !== undefined;
                return `${escapeHtml(g.name)}:${val}${isOverridden ? '*' : ''}`;
              })
              .join(' ');

            const funSummary = `Fun:${eff.fun}${ov?.fun !== undefined ? '*' : ''}`;
            const themeOverridden = ov?.theme !== undefined;

            return `
                    <tr data-video-id="${vid.id}">
                      <td>${item.position}</td>
                      <td>
                        <a href="https://www.youtube.com/watch?v=${encodeURIComponent(vid.id)}&list=WL" target="_blank" rel="noreferrer">${escapeHtml(vid.title)}</a>
                        <div style="color: var(--muted); font-size: 0.72rem;">${escapeHtml(vid.channel)}</div>
                        ${(() => {
                const pubStr = formatRelativeDate(vid.publishedAt);
                const viewsStr = formatViewCount(vid.viewCount);
                if (!pubStr && !viewsStr) return '';
                return `
                            <div class="video-meta-badges" style="display: flex; gap: 4px; margin-top: 2px;">
                              ${pubStr ? `<span class="stat-pill badge-pub" style="font-size: 0.68rem; padding: 1px 4px;">${escapeHtml(pubStr)}</span>` : ''}
                              ${viewsStr ? `<span class="stat-pill badge-views" style="font-size: 0.68rem; padding: 1px 4px;">${escapeHtml(viewsStr)}</span>` : ''}
                            </div>
                          `;
              })()}
                      </td>
                      <td>${formatDuration(vid.durationSeconds)}</td>
                      <td class="${item.lane === 'useful' ? 'lane-useful' : 'lane-fun'}">${escapeHtml(laneLabel)}</td>
                      <td>
                        ${escapeHtml(eff.theme)}
                        ${themeOverridden ? `<span class="manual-marker" title="Manually overridden">manual</span>` : ''}
                      </td>
                      <td>
                        <div>${escapeHtml(funSummary)}</div>
                        <div style="color: var(--muted); font-size: 0.72rem;">${relSummary}</div>
                        ${hasOverride ? `<span class="manual-marker">overridden</span>` : ''}
                      </td>
                      <td>
                        <button type="button" class="secondary edit-override-btn" data-video-id="${vid.id}">Edit</button>
                        ${hasOverride
                ? `<button type="button" class="secondary revert-override-btn" data-video-id="${vid.id}" style="margin-top: 4px;">Revert</button>`
                : ''
              }
                      </td>
                    </tr>
                    ${editingVideoId === vid.id
                ? `<tr>
                            <td colspan="7">
                              ${renderOverrideEditor(vid, eff, ov, state.settings.goals)}
                            </td>
                          </tr>`
                : ''
              }
                  `;
          })
          .join('')}
            </tbody>
          </table>

          <!-- All Scored Videos Override Section (so videos currently outside top-K can also be boosted into the queue) -->
          ${renderNonQueuedScoredVideos(state, editingVideoId)}
        </div>
      `
        : ''
      }

      <!-- 9.4 Cleanup Candidates List -->
      ${state.preview && state.preview.cleanup.length > 0
        ? `
        <div class="card" id="cleanup-card">
          <h2>Cleanup Candidates (${state.preview.cleanup.length})</h2>
          <p style="color: var(--muted); font-size: 0.78rem; margin-top: 0;">
            Videos with relevance &lt; 3 for all goals and fun &lt; 3:
          </p>
          <ul id="cleanup-list" style="margin: 0; padding-left: 18px;">
            ${state.preview.cleanup
          .map(
            (v) => `
              <li>
                <a href="https://www.youtube.com/watch?v=${encodeURIComponent(v.id)}&list=WL" target="_blank" rel="noreferrer">${escapeHtml(v.title)}</a>
                <span style="color: var(--muted);">(${escapeHtml(v.channel)} · ${formatDuration(v.durationSeconds)})</span>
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
  };

  const renderOverrideEditor = (
    video: Video,
    eff: ScoreRecord,
    ov: Override | undefined,
    goals: PrioritizerStatus['settings']['goals']
  ) => {
    return `
      <div class="override-editor" data-editor-for="${video.id}">
        <div style="font-weight: 600; margin-bottom: 6px;">Override scores for "${escapeHtml(video.title)}"</div>
        <div style="display: flex; gap: 8px; flex-wrap: wrap; margin-bottom: 6px;">
          <label>
            Theme:
            <input type="text" class="ov-theme-input" value="${escapeAttr(eff.theme)}" />
          </label>
          <label>
            Fun (0–10):
            <input type="number" min="0" max="10" step="1" class="ov-fun-input" value="${eff.fun}" style="width: 60px;" />
          </label>
          ${goals
        .map(
          (g) => `
            <label>
              ${escapeHtml(g.name)} (0–10):
              <input type="number" min="0" max="10" step="1" class="ov-rel-input" data-goal-id="${g.id}" value="${eff.relevance[g.id] ?? 0}" style="width: 60px;" />
            </label>
          `
        )
        .join('')}
        </div>
        <div style="display: flex; gap: 6px;">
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
    activeEditorId: string | null
  ) => {
    const queuedIds = new Set(st.preview?.queue.map((q) => q.video.id) ?? []);
    const otherScored = st.videos.filter(
      (v) => !queuedIds.has(v.id) && Boolean(st.effectiveScores[v.id])
    );
    if (otherScored.length === 0) return '';

    return `
      <details style="margin-top: 10px;" open>
        <summary style="cursor: pointer; color: var(--muted); font-size: 0.8rem;">
          Other Scored Videos Outside Top-${st.settings.k} (${otherScored.length})
        </summary>
        <div style="margin-top: 6px;">
          ${otherScored
        .map((v) => {
          const eff = st.effectiveScores[v.id];
          const ov = st.overrides[v.id];
          return `
                <div style="border-bottom: 1px solid var(--border); padding: 4px 0; display: flex; justify-content: space-between; align-items: center;" data-other-video-id="${v.id}">
                  <div>
                    <strong>${escapeHtml(v.title)}</strong>
                    <span style="color: var(--muted); font-size: 0.75rem;">(${escapeHtml(eff.theme)} · Fun:${eff.fun})</span>
                    ${ov ? `<span class="manual-marker">overridden</span>` : ''}
                  </div>
                  <div style="display: flex; gap: 4px;">
                    <button type="button" class="secondary edit-override-btn" data-video-id="${v.id}">Edit</button>
                    ${ov
              ? `<button type="button" class="secondary revert-override-btn" data-video-id="${v.id}">Revert</button>`
              : ''
            }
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
      .querySelector('#open-options-btn')
      ?.addEventListener('click', () => deps.openOptions());
    container
      .querySelector('#prompt-options-btn')
      ?.addEventListener('click', () => deps.openOptions());

    container
      .querySelector('#toggle-key-editor-btn')
      ?.addEventListener('click', () => {
        showKeyEditor = !showKeyEditor;
        render();
      });

    const spKeyInput = container.querySelector<HTMLInputElement>(
      '#sidepanel-api-key-input'
    );
    if (spKeyInput) {
      spKeyInput.addEventListener('input', () => {
        draftSidePanelKey = spKeyInput.value;
      });
    }

    container
      .querySelector('#sidepanel-save-key-btn')
      ?.addEventListener('click', async () => {
        if (!deps.saveAndTestApiKey) return;
        const candidate = draftSidePanelKey.trim();
        sidePanelKeyMessage = 'Verifying key with OpenRouter...';
        sidePanelKeyError = false;
        render();
        const res = await deps.saveAndTestApiKey(candidate);
        if (res.state) state = res.state;
        if (res.ok) {
          draftSidePanelKey = '';
          showKeyEditor = false;
          sidePanelKeyError = false;
          sidePanelKeyMessage = `Verified with OpenRouter! ${res.info ?? ''}`;
        } else {
          sidePanelKeyError = true;
          sidePanelKeyMessage = res.error ?? 'Key verification failed.';
        }
        render();
      });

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
        state = await deps.changeMode(select.value as MoodMode);
        render();
      });

    container
      .querySelector<HTMLSelectElement>('#preview-priority-select')
      ?.addEventListener('change', async (e) => {
        const select = e.currentTarget as HTMLSelectElement;
        const priority = select.value as QueuePriority;
        if (deps.changePriority) {
          state = await deps.changePriority(priority);
        } else {
          state = await deps.changeMode(state.settings.mode);
        }
        render();
      });

    container
      .querySelectorAll<HTMLButtonElement>('.edit-override-btn')
      .forEach((btn) => {
        btn.addEventListener('click', () => {
          editingVideoId = btn.dataset.videoId ?? null;
          render();
        });
      });

    container
      .querySelectorAll<HTMLButtonElement>('.close-editor-btn')
      .forEach((btn) => {
        btn.addEventListener('click', () => {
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
          const funVal = Number(
            editor.querySelector<HTMLInputElement>('.ov-fun-input')?.value
          );

          const override: Override = {};
          if (themeVal && themeVal !== modelScore?.theme) {
            override.theme = themeVal;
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

          editingVideoId = null;
          state = await deps.saveOverride(videoId, override);
          render();
        });
      });

    container
      .querySelectorAll<HTMLButtonElement>('.revert-override-btn')
      .forEach((btn) => {
        btn.addEventListener('click', async () => {
          const videoId = btn.dataset.videoId!;
          editingVideoId = null;
          state = await deps.clearOverride(videoId);
          render();
        });
      });

    container
      .querySelector('#start-apply-btn')
      ?.addEventListener('click', () => {
        confirmingApply = true;
        applySummaryMessage = null;
        render();
      });

    container
      .querySelector('#abort-apply-btn')
      ?.addEventListener('click', () => {
        confirmingApply = false;
        render();
      });

    container
      .querySelector('#confirm-apply-btn')
      ?.addEventListener('click', async () => {
        confirmingApply = false;
        isApplying = true;
        applyProgress = {
          completedMoves: 0,
          totalMoves: state.preview?.queue.length ?? 0,
          skippedVideoIds: [],
        };
        render();

        const res = await deps.applyQueue();
        isApplying = false;
        state = res.state;
        if (res.applyResult) {
          applySummaryMessage = formatApplySummary(res.applyResult);
        }
        render();
      });

    container
      .querySelector('#cancel-apply-btn')
      ?.addEventListener('click', async () => {
        await deps.cancelApply();
      });
  };

  render();

  return {
    setApplyProgress(progress: ApplyProgressEvent) {
      applyProgress = progress;
      render();
    },
    async refreshState() {
      state = await deps.getState();
      if (!state.isScoring) {
        isScoringLocal = false;
      }
      if (
        typeof document !== 'undefined' &&
        document.activeElement &&
        container.contains(document.activeElement) &&
        document.activeElement.tagName === 'INPUT'
      ) {
        return;
      }
      render();
    },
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
        async applyQueue() {
          return chrome.runtime.sendMessage({ type: 'APPLY_QUEUE' });
        },
        async cancelApply() {
          await chrome.runtime.sendMessage({ type: 'CANCEL_APPLY' });
        },
        openOptions() {
          chrome.runtime.openOptionsPage?.();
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
