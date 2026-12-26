// Reads or clears the clipboard, once per request. The text goes only to the background script.

export type ClipboardRequest = { to: 'offscreen'; op: 'read' } | { to: 'offscreen'; op: 'clear'; text: string };

const field = document.getElementById('t') as HTMLTextAreaElement;

function read(): string {
  field.value = '';
  field.focus();
  document.execCommand('paste');
  const text = field.value;
  field.value = '';
  return text;
}

document.addEventListener('copy', e => { e.preventDefault(); e.clipboardData?.setData('text/plain', ''); });

chrome.runtime.onMessage.addListener((msg: ClipboardRequest, sender, reply) => {
  if (msg?.to !== 'offscreen' || sender.id !== chrome.runtime.id || sender.tab) return;
  if (msg.op === 'read') reply(read());
  // Something else may have been copied in the meantime: leave that alone
  if (msg.op === 'clear') reply(read() === msg.text && document.execCommand('copy'));
});
