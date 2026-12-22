// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { mountOptionsPage } from '../src/options';
import { defaultSettings, Settings } from '../src/core';
import { maskApiKey } from '../src/background/orchestrator';

describe('8.1 - 8.3 Options page UI', () => {
  it('displays defaults on first run, adds third goal at ~33% each ("New goal defaults"), shows data-sharing notice, masks API key after save, and persists changes', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);

    let storedSettings: Settings = {
      ...defaultSettings,
      goals: [
        { id: 'g1', name: 'Rust', description: 'Systems', weight: 1 },
        { id: 'g2', name: 'Japanese', description: 'Language', weight: 1 },
      ],
    };
    let storedKey = '';

    await mountOptionsPage(container, {
      async loadState() {
        return {
          settings: storedSettings,
          hasApiKey: Boolean(storedKey),
          maskedApiKey: maskApiKey(storedKey),
        };
      },
      async saveState(nextSettings, newApiKey) {
        storedSettings = nextSettings;
        if (newApiKey) storedKey = newApiKey;
        return {
          settings: storedSettings,
          hasApiKey: Boolean(storedKey),
          maskedApiKey: maskApiKey(storedKey),
        };
      },
    });

    // Check data-sharing notice is visible ("Viewing provider settings")
    const notice = container.querySelector('#data-sharing-notice');
    expect(notice?.textContent).toContain('OpenRouter');
    expect(notice?.textContent).toContain('titles');

    // Check defaults displayed on first run ("Default pacing")
    expect(
      container.querySelector<HTMLSelectElement>('#mode-select')?.value
    ).toBe('Balanced');
    expect(
      container.querySelector<HTMLSelectElement>('#priority-select')?.value
    ).toBe('relevance');
    expect(container.querySelector<HTMLInputElement>('#k-input')?.value).toBe(
      '25'
    );
    expect(
      container.querySelector<HTMLInputElement>('#rel-threshold-input')?.value
    ).toBe('5');
    expect(
      container.querySelector<HTMLInputElement>('#inspiring-threshold-input')?.value
    ).toBe('6');
    expect(
      container.querySelector<HTMLInputElement>('#fun-threshold-input')?.value
    ).toBe('6');
    expect(
      container.querySelector<HTMLSelectElement>('#pacing-select')?.value
    ).toBe('Moderate');

    // Check updated mood mode descriptions
    const modeOptionTexts = Array.from(
      container.querySelectorAll<HTMLOptionElement>('#mode-select option')
    ).map((o) => o.textContent);
    expect(modeOptionTexts).toEqual([
      'Focus (U U U I F — 60% useful, 20% inspiring)',
      'Balanced (U U I F — 50% useful, 25% inspiring)',
      'Chill (U I F F — 25% useful, 25% inspiring)',
    ]);

    // Add a 3rd goal ("New goal defaults": two goals with equal weights + third -> all three shown at 33% each)
    container.querySelector<HTMLButtonElement>('#add-goal-btn')!.click();
    const badges = Array.from(container.querySelectorAll('.pct-badge')).map(
      (b) => b.textContent
    );
    expect(badges).toEqual(['33% share', '33% share', '33% share']);

    // Enter API key, switch mode to Chill, switch default priority to most_recent_published, change inspiring threshold to 7, then save
    const keyInput = container.querySelector<HTMLInputElement>('#api-key-input')!;
    keyInput.value = 'sk-or-v1-secretkey9876';

    const modeSelect = container.querySelector<HTMLSelectElement>('#mode-select')!;
    modeSelect.value = 'Chill';

    const prioritySelect = container.querySelector<HTMLSelectElement>(
      '#priority-select'
    )!;
    prioritySelect.value = 'most_recent_published';

    const inspiringInput = container.querySelector<HTMLInputElement>('#inspiring-threshold-input')!;
    inspiringInput.value = '7';

    container.querySelector<HTMLButtonElement>('#save-options-btn')!.click();
    await new Promise((r) => setTimeout(r, 10));

    const maskedDisplay = container.querySelector('#masked-key-display')!;
    expect(maskedDisplay.textContent).toBe('sk-or-••••••••9876');
    expect(maskedDisplay.textContent).not.toContain('secretkey');
    expect(storedSettings.mode).toBe('Chill');
    expect(storedSettings.queuePriority).toBe('most_recent_published');
    expect(storedSettings.inspiringThreshold).toBe(7);
    expect(storedSettings.goals).toHaveLength(3);
  });

  it('displays API key warning banner and initial goals summary in copilot greeting when key is missing', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);

    const storedSettings: Settings = {
      ...defaultSettings,
      goals: [
        { id: 'g1', name: 'Rust', description: 'Systems', weight: 1 },
        { id: 'g2', name: 'Japanese', description: 'Language', weight: 1 },
      ],
    };

    await mountOptionsPage(container, {
      async loadState() {
        return {
          settings: storedSettings,
          hasApiKey: false,
          maskedApiKey: '',
        };
      },
      async saveState(s) {
        return { settings: s, hasApiKey: false, maskedApiKey: '' };
      },
    });

    const warning = container.querySelector('#copilot-no-key-warning');
    expect(warning).not.toBeNull();
    expect(warning?.textContent).toContain('OpenRouter Key Needed');

    const greeting = container.querySelector('.copilot-msg.assistant');
    expect(greeting?.textContent).toContain('Rust (50%)');
    expect(greeting?.textContent).toContain('Japanese (50%)');

    const input = container.querySelector<HTMLInputElement>('#copilot-user-input')!;
    expect(input.disabled).toBe(true);
  });

  it('handles copilot message, displays diff card, and applies weight rebalance without rescoring warning', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);

    let storedSettings: Settings = {
      ...defaultSettings,
      goals: [
        { id: 'g1', name: 'Rust', description: 'Systems', weight: 1 },
        { id: 'g2', name: 'Japanese', description: 'Language', weight: 1 },
      ],
    };

    await mountOptionsPage(container, {
      async loadState() {
        return {
          settings: storedSettings,
          hasApiKey: true,
          maskedApiKey: 'sk-or-••••••••1234',
        };
      },
      async saveState(s) {
        storedSettings = s;
        return { settings: s, hasApiKey: true, maskedApiKey: 'sk-or-••••••••1234' };
      },
      async sendCopilotMessage(params) {
        return {
          ok: true,
          data: {
            reply: `Adjusted weights to focus on ${params.message}`,
            proposedGoals: [
              { id: 'g1', name: 'Rust', description: 'Systems', weight: 3 },
              { id: 'g2', name: 'Japanese', description: 'Language', weight: 1 },
            ],
          },
        };
      },
    });

    // Initial manual share badges: 50% and 50%
    let badges = Array.from(container.querySelectorAll('.pct-badge')).map((b) => b.textContent);
    expect(badges).toEqual(['50% share', '50% share']);

    // Send copilot message via input
    const input = container.querySelector<HTMLInputElement>('#copilot-user-input')!;
    input.value = 'More Rust';
    container.querySelector<HTMLFormElement>('#copilot-form')!.dispatchEvent(new Event('submit'));

    await new Promise((r) => setTimeout(r, 10));

    // Verify user and assistant messages
    const msgs = container.querySelectorAll('.copilot-msg');
    expect(msgs.length).toBe(3); // greeting, user, assistant

    // Verify diff card content
    const diffCard = container.querySelector('.diff-proposal-card')!;
    expect(diffCard).not.toBeNull();
    expect(diffCard.textContent).toContain('Rust (50% → 75%)');
    expect(diffCard.textContent).toContain('Japanese (50% → 25%)');
    expect(diffCard.textContent).toContain('Weight rebalance only — no re-scoring needed');

    // Click Apply Changes
    const applyBtn = container.querySelector<HTMLButtonElement>('.apply-diff-btn')!;
    applyBtn.click();

    // Verify manual list updated immediately to 75% and 25% and cards pulse with confirmation
    badges = Array.from(container.querySelectorAll('.pct-badge')).map((b) => b.textContent);
    expect(badges).toEqual(['75% share', '25% share']);
    expect(container.querySelector('.goal-item')?.classList.contains('is-copilot-applied')).toBe(true);

    // Live typing in a weight input updates share badges and share bar without losing focus
    const firstWeightInput = container.querySelectorAll<HTMLInputElement>('.goal-weight-input')[0]!;
    firstWeightInput.value = '1';
    firstWeightInput.dispatchEvent(new Event('input'));
    badges = Array.from(container.querySelectorAll('.pct-badge')).map((b) => b.textContent);
    expect(badges).toEqual(['50% share', '50% share']);
    expect(container.querySelector<HTMLElement>('[data-share-seg="g1"]')?.style.width).toBe('50%');

    // Verify diff card displays applied status
    expect(container.querySelector('.diff-status-applied')).not.toBeNull();
  });

  it('warns about rescoring when copilot proposes goal additions or modifications, and supports Discard', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);

    let storedSettings: Settings = {
      ...defaultSettings,
      goals: [
        { id: 'g1', name: 'Rust', description: 'Systems', weight: 1 },
      ],
    };

    await mountOptionsPage(container, {
      async loadState() {
        return {
          settings: storedSettings,
          hasApiKey: true,
          maskedApiKey: 'sk-or-••••••••1234',
        };
      },
      async saveState(s) {
        storedSettings = s;
        return { settings: s, hasApiKey: true, maskedApiKey: 'sk-or-••••••••1234' };
      },
      async sendCopilotMessage() {
        return {
          ok: true,
          data: {
            reply: 'Added new Game Dev goal',
            proposedGoals: [
              { id: 'g1', name: 'Rust', description: 'Systems', weight: 1 },
              { id: 'g2', name: 'Game Dev', description: 'Game engine devlogs', weight: 1 },
            ],
          },
        };
      },
    });

    // Click a quick chip to trigger copilot
    const chip = container.querySelector<HTMLButtonElement>('.copilot-chip')!;
    chip.click();

    await new Promise((r) => setTimeout(r, 10));

    // Check rescoring warning badge
    const diffCard = container.querySelector('.diff-proposal-card')!;
    expect(diffCard.textContent).toContain('Modifies goals — unscored videos will be scored against new goals');

    // Click Discard
    const discardBtn = container.querySelector<HTMLButtonElement>('.discard-diff-btn')!;
    discardBtn.click();

    // Verify active goals remain 1
    const goalItems = container.querySelectorAll('.goal-item');
    expect(goalItems).toHaveLength(1);
    expect(container.querySelector('.diff-status-discarded')).not.toBeNull();
  });

  it('completes full flow: copilot proposal -> apply -> manual edit -> master save', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);

    let storedSettings: Settings = {
      ...defaultSettings,
      goals: [
        { id: 'g1', name: 'Rust', description: 'Systems', weight: 1 },
      ],
    };

    await mountOptionsPage(container, {
      async loadState() {
        return {
          settings: storedSettings,
          hasApiKey: true,
          maskedApiKey: 'sk-or-••••••••1234',
        };
      },
      async saveState(s) {
        storedSettings = s;
        return { settings: s, hasApiKey: true, maskedApiKey: 'sk-or-••••••••1234' };
      },
      async sendCopilotMessage() {
        return {
          ok: true,
          data: {
            reply: 'Added TypeScript goal',
            proposedGoals: [
              { id: 'g1', name: 'Rust Systems', description: 'Rust low-level', weight: 2 },
              { id: 'g2', name: 'TypeScript', description: 'Modern TS patterns', weight: 1 },
            ],
          },
        };
      },
    });

    // 1. Submit copilot request
    const form = container.querySelector<HTMLFormElement>('#copilot-form')!;
    container.querySelector<HTMLInputElement>('#copilot-user-input')!.value = 'Add TypeScript';
    form.dispatchEvent(new Event('submit'));
    await new Promise((r) => setTimeout(r, 10));

    // 2. Apply proposed diff
    container.querySelector<HTMLButtonElement>('.apply-diff-btn')!.click();
    expect(container.querySelectorAll('.goal-item')).toHaveLength(2);

    // 3. Manually tweak a goal description in the right pane
    const descInput = container.querySelectorAll<HTMLTextAreaElement>('.goal-desc-input')[1];
    descInput.value = 'TypeScript 5.x performance and generics';
    descInput.dispatchEvent(new Event('input'));

    // 4. Save options
    container.querySelector<HTMLButtonElement>('#save-options-btn')!.click();
    await new Promise((r) => setTimeout(r, 10));

    // 5. Verify stored settings
    expect(storedSettings.goals).toHaveLength(2);
    expect(storedSettings.goals[0].name).toBe('Rust Systems');
    expect(storedSettings.goals[1].description).toBe('TypeScript 5.x performance and generics');
  });

  it('implements smart key auto-detection on paste and provider switching in options', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);

    let storedSettings: Settings = {
      ...defaultSettings,
      provider: 'openrouter',
    };
    let testedProvider: string | undefined;

    await mountOptionsPage(container, {
      async loadState() {
        return {
          settings: storedSettings,
          hasApiKey: false,
          maskedApiKey: '',
        };
      },
      async saveState(s, newKey) {
        storedSettings = s;
        return {
          settings: s,
          hasApiKey: Boolean(newKey),
          maskedApiKey: newKey ? '••••••••' : '',
        };
      },
      async testApiKey(_key, provider) {
        testedProvider = provider;
        return { ok: true, info: 'valid' };
      },
    });

    // Initial provider is openrouter
    const providerSelect = container.querySelector<HTMLSelectElement>('#provider-select')!;
    expect(providerSelect.value).toBe('openrouter');
    expect(container.querySelector('#data-sharing-notice')?.textContent).toContain('OpenRouter');

    // Paste Gemini key starting with AIzaSy
    const apiKeyInput = container.querySelector<HTMLInputElement>('#api-key-input')!;
    apiKeyInput.value = 'AIzaSyGoogleGeminiKey12345';
    apiKeyInput.dispatchEvent(new Event('input'));

    // Verify auto-switched to gemini and displays auto-detect confirmation pill
    expect(container.querySelector<HTMLSelectElement>('#provider-select')?.value).toBe('gemini');
    expect(container.querySelector<HTMLInputElement>('#primary-model-input')?.value).toBe('gemini-3.8-flash');
    expect(container.querySelector<HTMLTextAreaElement>('#fallback-models-input')?.value).toContain('gemini-3.5-flash-lite');
    expect(container.querySelector<HTMLTextAreaElement>('#fallback-models-input')?.value).not.toContain(':free');
    expect(container.querySelector('#data-sharing-notice')?.textContent).toContain('Google Gemini');
    expect(container.querySelector('#provider-autodetect-pill')?.textContent).toContain('Auto-switched to Google Gemini');

    // Test key passes 'gemini' provider
    container.querySelector<HTMLButtonElement>('#test-api-key-btn')!.click();
    await new Promise((r) => setTimeout(r, 10));
    expect(testedProvider).toBe('gemini');

    // Now paste OpenRouter key starting with sk-or-
    const newApiKeyInput = container.querySelector<HTMLInputElement>('#api-key-input')!;
    newApiKeyInput.value = 'sk-or-v1-test-key-56789';
    newApiKeyInput.dispatchEvent(new Event('input'));

    // Verify auto-switched to openrouter
    expect(container.querySelector<HTMLSelectElement>('#provider-select')?.value).toBe('openrouter');
    expect(container.querySelector<HTMLInputElement>('#primary-model-input')?.value).toBe('openrouter/free');
    expect(container.querySelector<HTMLTextAreaElement>('#fallback-models-input')?.value).toContain('liquid/lfm-2.5-2.6b:free');
    expect(container.querySelector('#data-sharing-notice')?.textContent).toContain('OpenRouter');

    // Manually switch back to gemini via dropdown
    const selectEl = container.querySelector<HTMLSelectElement>('#provider-select')!;
    selectEl.value = 'gemini';
    selectEl.dispatchEvent(new Event('change'));

    expect(container.querySelector<HTMLSelectElement>('#provider-select')?.value).toBe('gemini');
    expect(container.querySelector<HTMLInputElement>('#primary-model-input')?.value).toBe('gemini-3.8-flash');
    expect(container.querySelector<HTMLTextAreaElement>('#fallback-models-input')?.value).not.toContain('liquid/lfm-2.5-2.6b:free');
  });
});

