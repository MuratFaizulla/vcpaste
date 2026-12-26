import type { Confirmed } from './background';
import { checkText, maybeSecret, trimEnd } from './checks';
import { errorMessage } from './sender';
import { loadSettings } from './settings';
import { $, showChecks } from './ui';

/** The text may be a password: an abandoned window does not keep it. */
const FORGET_MS = 120_000;

const text = $<HTMLTextAreaElement>('text');
const yes = $<HTMLButtonElement>('yes');
const hide = $<HTMLInputElement>('hide');

async function main(): Promise<void> {
  const settings = await loadSettings();
  const key = location.hash.slice(1);
  if (!key.startsWith('pending-')) { window.close(); return; }
  const pending = (await chrome.storage.session.get(key))[key] as Confirmed | undefined;
  await chrome.storage.session.remove(key);
  if (!pending) { window.close(); return; }
  const { target, original } = pending;
  let busy = false;
  $('host').textContent = target.vm || target.host;
  $('address').textContent = target.vm ? target.host : '';
  text.value = pending.text;
  hide.checked = maybeSecret(pending.text);

  const refresh = (): void => {
    text.classList.toggle('masked', hide.checked);
    const c = checkText(text.value, settings.layout);
    showChecks($('checks'), c, text.value, t => { text.value = t; refresh(); }, false, hide.checked);
    yes.textContent = c.danger.length ? 'Всё равно напечатать' : 'Напечатать';
    yes.classList.toggle('risk', c.danger.length > 0);
  };
  refresh();
  hide.addEventListener('change', refresh);
  text.addEventListener('input', () => { $('msg').textContent = ''; refresh(); });
  $('no').focus();

  let forget = setTimeout(() => window.close(), FORGET_MS);
  for (const type of ['input', 'pointerdown', 'keydown']) {
    document.addEventListener(type, () => { clearTimeout(forget); forget = setTimeout(() => window.close(), FORGET_MS); });
  }

  $('no').addEventListener('click', () => window.close());
  document.addEventListener('keydown', e => { if (e.key === 'Escape') window.close(); });
  yes.addEventListener('click', async () => {
    const value = trimEnd(text.value);
    if (!value || busy) return;
    busy = true;
    try {
      // The background types, so this window can go away and does not cover the console
      const confirmed: Confirmed = { target, text: value, original };
      const { error } = await chrome.runtime.sendMessage({ to: 'background', type: 'confirmed', confirmed }) as { error?: string };
      if (!error) { window.close(); return; }
      $('msg').textContent = error;
    } catch (e) {
      $('msg').textContent = errorMessage(e);
    }
    busy = false;
  });
}
void main();
