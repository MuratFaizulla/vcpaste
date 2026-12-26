import { plural } from './checks';
import { DEFAULT_COMMANDS, MAX_IMPORT_BYTES, parseCommands } from './library';
import { loadSettings, saveSettings, updateCommands } from './settings';
import type { Speed } from './script';
import { $, fillSelect, h, layoutItems, speedItems } from './ui';

const layout = $<HTMLSelectElement>('layout'), speed = $<HTMLSelectElement>('speed');
const clearClipboard = $<HTMLInputElement>('clearClipboard');
const floating = $<HTMLInputElement>('floating');
const always = $<HTMLInputElement>('confirmAlways'), site = $<HTMLInputElement>('site'), file = $<HTMLInputElement>('file');

async function drawSites(): Promise<void> {
  const origins = (await chrome.permissions.getAll()).origins ?? [];
  $('sites').replaceChildren(...origins.map(o => {
    const li = h('li', 'row between');
    const b = h('button', 'link act red', 'Убрать');
    b.addEventListener('click', () => { void chrome.permissions.remove({ origins: [o] }).then(drawSites); });
    li.append(h('code', '', o.replace(/^https:\/\/|\/\*$/g, '')), b);
    return li;
  }));
  if (!origins.length) $('sites').append(h('li', 'hint', 'Пока нигде. Добавьте адрес vCenter или vCloud.'));
}

async function init(): Promise<void> {
  const s = await loadSettings();
  fillSelect(layout, layoutItems, s.layout);
  fillSelect(speed, speedItems, s.speed);
  always.checked = s.confirmAlways;
  floating.checked = s.floating;
  clearClipboard.checked = s.clearClipboard;
  await drawSites();
}
layout.addEventListener('change', () => void saveSettings({ layout: layout.value }));
speed.addEventListener('change', () => void saveSettings({ speed: speed.value as Speed }));
clearClipboard.addEventListener('change', () => void saveSettings({ clearClipboard: clearClipboard.checked }));
floating.addEventListener('change', () => void saveSettings({ floating: floating.checked }));
always.addEventListener('change', () => void saveSettings({ confirmAlways: always.checked }));

site.addEventListener('input', () => { $('siteError').textContent = ''; });
$('siteForm').addEventListener('submit', async e => {
  e.preventDefault();
  let host = '';
  try { host = new URL(site.value.includes('://') ? site.value.trim() : `https://${site.value.trim()}`).hostname; } catch { /* shown below */ }
  if (!host || host.includes('*')) { $('siteError').textContent = 'Введите адрес, например vcenter.example.kz'; return; }
  if (await chrome.permissions.request({ origins: [`https://${host}/*`] })) { site.value = ''; await drawSites(); }
});

$('export').addEventListener('click', async () => {
  const { commands } = await loadSettings();
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(commands, null, 2)], { type: 'application/json' }));
  a.download = 'vcpaste-commands.json';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
});
$('import').addEventListener('click', () => file.click());
file.addEventListener('change', async () => {
  const f = file.files?.[0];
  file.value = '';
  if (!f) return;
  try {
    if (f.size > MAX_IMPORT_BYTES) throw new Error('too big');
    const added = parseCommands(JSON.parse(await f.text()));
    if (!added.length) throw new Error('empty');
    let count = 0;
    await updateCommands(commands => {
      const isNew = added.filter(a => !commands.some(c => c.name === a.name && c.template === a.template))
        .map(a => (commands.some(c => c.id === a.id) ? { ...a, id: crypto.randomUUID() } : a));
      count = isNew.length;
      return [...commands, ...isNew];
    });
    $('cmdMsg').textContent = `Добавлено: ${plural(count, 'команда', 'команды', 'команд')}. Проверьте их перед использованием.`;
  } catch { $('cmdMsg').textContent = 'В этом файле нет команд vCPaste.'; }
});
$('reset').addEventListener('click', async () => {
  const ids = new Set(DEFAULT_COMMANDS.map(c => c.id));
  await updateCommands(commands => [...DEFAULT_COMMANDS, ...commands.filter(c => !ids.has(c.id))]);
  $('cmdMsg').textContent = 'Стандартные команды восстановлены, ваши остались.';
});
void init();
