import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createAudioWindow, createMainWindow, getWindowIconPath } from './windows';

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
  it('the app icon is the .ico on Windows and the PNG elsewhere, next to the main folder', () => {
    expect(getWindowIconPath('win32')).toBe(path.join(__dirname, '..', 'icon.ico'));
    expect(getWindowIconPath('darwin')).toBe(path.join(__dirname, '..', 'icon.png'));
    expect(getWindowIconPath('linux')).toBe(path.join(__dirname, '..', 'icon.png'));
  });

  it('the main window shows the app icon', () => {
    createMainWindow();
    expect(windowOptions[0]?.icon).toBe(getWindowIconPath(process.platform));
  });

  it('the audio window is never shown and has no icon', () => {
    createAudioWindow();
    expect(windowOptions[0]).toMatchObject({ show: false });
    expect(windowOptions[0]?.icon).toBeUndefined();
  });
});
