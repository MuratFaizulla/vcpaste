// Settings in chrome.storage.local. Pasted text is never stored there.

import { LAYOUT_CHOICES, NO_CONVERSION } from './layout';
import { DEFAULT_COMMANDS, parseCommands, type Command } from './library';
import { isSpeed, type Speed } from './script';

export interface Settings { layout: string; speed: Speed; confirmAlways: boolean; floating: boolean; commands: Command[] }

export async function loadSettings(): Promise<Settings> {
  const s = await chrome.storage.local.get(['layout', 'speed', 'confirmAlways', 'floating', 'commands']) as Record<string, unknown>;
  return {
    layout: LAYOUT_CHOICES.some(l => l.id === s.layout) ? s.layout as string : NO_CONVERSION,
    speed: isSpeed(s.speed) ? s.speed : 'normal',
    confirmAlways: s.confirmAlways === true,
    floating: s.floating !== false,
    commands: Array.isArray(s.commands) ? parseCommands(s.commands) : [...DEFAULT_COMMANDS],
  };
}

export const saveSettings = (patch: Partial<Settings>): Promise<void> => chrome.storage.local.set(patch);
