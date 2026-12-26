import { checkText, trimEnd } from './checks';
import { cancelTyping, errorMessage, startTyping, waitForJob, type Target } from './sender';
import { loadSettings } from './settings';
import { $, showChecks } from './ui';

const text = $<HTMLTextAreaElement>('text');
const yes = $<HTMLButtonElement>('yes');

async function main(): Promise<void> {
  const settings = await loadSettings();
  const key = location.hash.slice(1);
  if (!key.startsWith('pending-')) { window.close(); return; }
  const pending = (await chrome.storage.session.get(key))[key] as { text: string; target: Target } | undefined;
  await chrome.storage.session.remove(key);
  if (!pending) { window.close(); return; }
  const target = pending.target;
  let busy = false;
  $('host').textContent = target.vm || target.host;
  $('address').textContent = target.vm ? target.host : '';
  text.value = pending.text;

  const refresh = (): void => {
    const c = checkText(text.value, settings.layout);
    showChecks($('checks'), c, text.value, t => { text.value = t; refresh(); });
    yes.textContent = c.danger.length ? 'Всё равно напечатать' : 'Напечатать';
    yes.classList.toggle('risk', c.danger.length > 0);
  };
  refresh();
  text.addEventListener('input', () => { $('msg').textContent = ''; refresh(); });
  $('no').focus();

  $('no').addEventListener('click', () => { if (busy) void cancelTyping(target); else window.close(); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') $('no').click(); });
  yes.addEventListener('click', async () => {
    const value = trimEnd(text.value);
    if (!value || busy) return;
    busy = true;
    try {
      await startTyping(target, value, settings.layout, settings.speed);
      $('no').textContent = 'Стоп';
      yes.hidden = true;
      const bar = $<HTMLProgressElement>('bar');
      bar.hidden = false;
      const end = await waitForJob(target, s => { bar.max = Math.max(1, s.total); bar.value = s.sent; });
      if (!end.cancelled) { window.close(); return; }
      $('msg').textContent = 'Остановлено. Проверьте, что успело напечататься.';
    } catch (e) {
      $('msg').textContent = errorMessage(e);
    }
    busy = false;
    $('no').textContent = 'Закрыть';
  });
}
void main();
