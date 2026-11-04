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
    expect(container.querySelector<HTMLInputElement>('#k-input')?.value).toBe(
      '25'
    );
    expect(
      container.querySelector<HTMLInputElement>('#rel-threshold-input')?.value
    ).toBe('5');
    expect(
      container.querySelector<HTMLInputElement>('#fun-threshold-input')?.value
    ).toBe('6');
    expect(
      container.querySelector<HTMLSelectElement>('#pacing-select')?.value
    ).toBe('Moderate');

    // Add a 3rd goal ("New goal defaults": two goals with equal weights + third -> all three shown at 33% each)
    container.querySelector<HTMLButtonElement>('#add-goal-btn')!.click();
    const badges = Array.from(container.querySelectorAll('.pct-badge')).map(
      (b) => b.textContent
    );
    expect(badges).toEqual(['33% share', '33% share', '33% share']);

    // Enter API key and switch mode to Chill, then save ("Saved key display" & "Changing mode")
    const keyInput = container.querySelector<HTMLInputElement>('#api-key-input')!;
    keyInput.value = 'sk-or-v1-secretkey9876';

    const modeSelect = container.querySelector<HTMLSelectElement>('#mode-select')!;
    modeSelect.value = 'Chill';

    container.querySelector<HTMLButtonElement>('#save-options-btn')!.click();
    await new Promise((r) => setTimeout(r, 10));

    const maskedDisplay = container.querySelector('#masked-key-display')!;
    expect(maskedDisplay.textContent).toBe('sk-or-••••••••9876');
    expect(maskedDisplay.textContent).not.toContain('secretkey');
    expect(storedSettings.mode).toBe('Chill');
    expect(storedSettings.goals).toHaveLength(3);
  });
});

