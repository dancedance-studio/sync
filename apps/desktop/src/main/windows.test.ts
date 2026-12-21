import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createAudioWindow, createMainWindow } from './windows';

const { windowOptions } = vi.hoisted(() => ({ windowOptions: [] as { icon?: string; show?: boolean }[] }));

vi.mock('electron', () => ({
  shell: {},
  BrowserWindow: class {
    readonly webContents = { setWindowOpenHandler: vi.fn(), on: vi.fn() };
    readonly once = vi.fn();
    readonly loadFile = vi.fn(() => Promise.resolve());

    constructor(options: { icon?: string; show?: boolean }) {
      windowOptions.push(options);
    }
  },
}));

beforeEach(() => {
  windowOptions.length = 0;
});

describe('the windows', () => {
  it('the main window shows the app icon the build puts next to the main folder', () => {
    createMainWindow();
    expect(windowOptions[0]?.icon).toBe(path.join(__dirname, '..', 'icon.png'));
  });

  it('the audio window is never shown and has no icon', () => {
    createAudioWindow();
    expect(windowOptions[0]).toMatchObject({ show: false });
    expect(windowOptions[0]?.icon).toBeUndefined();
  });
});
