import { describe, it, expect, vi } from 'vitest';
import { handleActionClick, WATCH_LATER_URL, ActionLauncherChromeApi } from '../src/background/action-launcher';

describe('Action Launcher', () => {
  it('activates existing Watch Later tab when already open in the same window', async () => {
    const openMock = vi.fn().mockResolvedValue(undefined);
    const queryMock = vi.fn().mockResolvedValue([
      { id: 1, url: 'https://www.google.com' },
      { id: 2, url: 'https://www.youtube.com/playlist?list=WL' },
      { id: 3, url: 'https://www.youtube.com/watch?v=abc' },
    ]);
    const updateMock = vi.fn().mockResolvedValue({ id: 2, active: true });
    const createMock = vi.fn();

    const mockApi: ActionLauncherChromeApi = {
      sidePanel: { open: openMock },
      tabs: {
        query: queryMock,
        update: updateMock,
        create: createMock,
      },
    };

    const res = await handleActionClick({ id: 99, windowId: 123 }, mockApi);

    expect(openMock).toHaveBeenCalledWith({ windowId: 123 });
    expect(queryMock).toHaveBeenCalledWith({ windowId: 123 });
    expect(updateMock).toHaveBeenCalledWith(2, { active: true });
    expect(createMock).not.toHaveBeenCalled();
    expect(res).toEqual({
      sidePanelOpened: true,
      tabAction: 'activated',
      tabId: 2,
    });
  });

  it('creates a new Watch Later tab when not open in the same window', async () => {
    const openMock = vi.fn().mockResolvedValue(undefined);
    const queryMock = vi.fn().mockResolvedValue([
      { id: 1, url: 'https://www.google.com' },
      { id: 2, url: 'https://www.youtube.com/playlist?list=PL12345678' },
      { id: 3, url: 'https://www.youtube.com/watch?v=abc' },
    ]);
    const updateMock = vi.fn();
    const createMock = vi.fn().mockResolvedValue({ id: 10, url: WATCH_LATER_URL });

    const mockApi: ActionLauncherChromeApi = {
      sidePanel: { open: openMock },
      tabs: {
        query: queryMock,
        update: updateMock,
        create: createMock,
      },
    };

    const res = await handleActionClick({ id: 1, windowId: 456 }, mockApi);

    expect(openMock).toHaveBeenCalledWith({ windowId: 456 });
    expect(queryMock).toHaveBeenCalledWith({ windowId: 456 });
    expect(updateMock).not.toHaveBeenCalled();
    expect(createMock).toHaveBeenCalledWith({
      windowId: 456,
      url: WATCH_LATER_URL,
      active: true,
    });
    expect(res).toEqual({
      sidePanelOpened: true,
      tabAction: 'created',
      tabId: 10,
    });
  });

  it('handles missing windowId and gracefully ignores sidePanel errors', async () => {
    const openMock = vi.fn().mockRejectedValue(new Error('Side panel already open'));
    const queryMock = vi.fn().mockResolvedValue([]);
    const createMock = vi.fn().mockResolvedValue({ id: 5 });

    const mockApi: ActionLauncherChromeApi = {
      sidePanel: { open: openMock },
      tabs: {
        query: queryMock,
        update: vi.fn(),
        create: createMock,
      },
    };

    const res = await handleActionClick({}, mockApi);

    expect(openMock).not.toHaveBeenCalled();
    expect(queryMock).toHaveBeenCalledWith({ currentWindow: true });
    expect(createMock).toHaveBeenCalledWith({
      url: WATCH_LATER_URL,
      active: true,
    });
    expect(res).toEqual({
      sidePanelOpened: false,
      tabAction: 'created',
      tabId: 5,
    });
  });
});

