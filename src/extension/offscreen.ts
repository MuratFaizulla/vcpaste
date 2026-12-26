// Reads the clipboard once per request. The text goes only to the background script.
chrome.runtime.onMessage.addListener((msg: { to?: string }, _sender, reply) => {
  if (msg?.to !== 'offscreen') return;
  const t = document.getElementById('t') as HTMLTextAreaElement;
  t.value = '';
  t.focus();
  document.execCommand('paste');
  reply(t.value);
  t.value = '';
});
