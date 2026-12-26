// Settings in chrome.storage.local. Pasted text is never stored there.

import { LAYOUT_CHOICES, NO_CONVERSION } from './layout';
import { DEFAULT_COMMANDS, parseCommands, upgradeCommands, type Command } from './library';
import { isSpeed, type Speed } from './script';

export interface Settings { layout: string; speed: Speed; confirmAlways: boolean; floating: boolean; clearClipboard: boolean; commands: Command[] }

export async function loadSettings(): Promise<Settings> {
  const s = await chrome.storage.local.get(['layout', 'speed', 'confirmAlways', 'floating', 'clearClipboard', 'commands']) as Record<string, unknown>;
  return {
    layout: LAYOUT_CHOICES.some(l => l.id === s.layout) ? s.layout as string : NO_CONVERSION,
    speed: isSpeed(s.speed) ? s.speed : 'normal',
    confirmAlways: s.confirmAlways === true,
    floating: s.floating !== false,
    clearClipboard: s.clearClipboard === true,
    commands: Array.isArray(s.commands) ? upgradeCommands(parseCommands(s.commands)) : [...DEFAULT_COMMANDS],
  };
}

export const saveSettings = (patch: Partial<Settings>): Promise<void> => chrome.storage.local.set(patch);

/** Changes the saved commands. Reads them again first: another console tab may have changed them. */
export async function updateCommands(change: (now: Command[]) => Command[]): Promise<Command[]> {
  return navigator.locks.request('commands', async () => {
    const commands = change((await loadSettings()).commands);
    await saveSettings({ commands });
    return commands;
  });
}
