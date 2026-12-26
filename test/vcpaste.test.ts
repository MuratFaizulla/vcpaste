import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MAX_CHARS, checkText, fixLookalikes, needsConfirm, plural, trimEnd } from '../src/extension/checks';
import { DEFAULT_COMMANDS, filterCommands, parseCommands } from '../src/extension/library';
import { TYPES, fieldError, parseFields, render } from '../src/extension/template';

test('fields: names, types, defaults, repeats', () => {
  assert.deepEqual(parseFields('nc {Адрес:ip} {Порт:port=443} {Адрес:ip}'), [
    { name: 'Адрес', type: 'ip', def: '' }, { name: 'Порт', type: 'port', def: '443' }]);
  assert.equal(render('nc {Адрес:ip} {Порт:port=443}', { Адрес: '10.0.0.1', Порт: '22' }), 'nc 10.0.0.1 22');
});
test('shell braces stay as they are', () => {
  for (const t of ["awk '{print $1}'", 'echo ${HOME}', 'echo {1..5}', 'cp a.{txt,bak}']) {
    assert.equal(parseFields(t).length, 0, t);
    assert.equal(render(t, {}), t);
  }
  assert.equal(render('a {{b}}', {}), 'a {b}');
});
test('values are not read as templates', () => assert.equal(render('echo {a}', { a: '{b} $&' }), 'echo {b} $&'));
test('field validation', () => {
  assert.ok(TYPES.ip.test('10.0.0.15'));
  for (const v of ['10.0.0', '10.0.0.256', '10.0.0.015', '10.0.0.1;ls', '']) assert.ok(!TYPES.ip.test(v), v);
  assert.ok(!TYPES.prefix.test('33') && !TYPES.port.test('65536') && !TYPES.port.test('0'));
  for (const v of ['a b', 'nginx;reboot', '$(id)', 'сервис', '-x']) assert.ok(!TYPES.name.test(v), v);
  assert.ok(fieldError({ name: 'x', type: 'text', def: '' }, 'a\nb'));
});
test('look-alike letters', () => {
  const c = checkText('сd /еtс', 'us');
  assert.deepEqual(c.bad, ['с', 'е']);
  assert.ok(c.fixable && needsConfirm(c));
  assert.equal(fixLookalikes('сd /еtс – “x”'), 'cd /etc - "x"');
});
test('lines and final Enter', () => {
  assert.equal(trimEnd('ls\r\n\r\n'), 'ls');
  assert.ok(!needsConfirm(checkText('ls -la\n', 'us')));
  assert.equal(checkText('a\nb\n', 'us').lines, 2);
});
test('dangerous commands', () => {
  for (const t of ['rm -rf /', 'sudo rm -fr x', 'rm -v -r x', 'mkfs.ext4 /dev/sdb', 'dd if=a of=/dev/sda', 'reboot', 'del /f /s C:\\x', 'Remove-Item x -Recurse', 'DROP TABLE a'])
    assert.ok(checkText(t, 'us').danger.length, t);
  for (const t of ['rm file.txt', 'ls -r', 'df -h', 'systemctl status ssh', 'git format-patch']) assert.equal(checkText(t, 'us').danger.length, 0, t);
});
test('built-in commands are valid and typeable', () => {
  assert.equal(parseCommands([...DEFAULT_COMMANDS]).length, DEFAULT_COMMANDS.length);
  for (const cmd of DEFAULT_COMMANDS) {
    const fields = parseFields(cmd.template);
    for (const f of fields) if (f.def) assert.equal(fieldError(f, f.def), null, cmd.id);
    const c = checkText(render(cmd.template, Object.fromEntries(fields.map(f => [f.name, TYPES[f.type].example || 'x']))), 'us');
    assert.ok(!needsConfirm(c), cmd.id);
  }
});
test('import rejects junk', () => {
  assert.equal(parseCommands({}).length, 0);
  assert.equal(parseCommands([null, { name: 'a' }, { name: 'a', group: 'b', template: 'c' }]).length, 1);
});
test('search and plural', () => {
  assert.ok(filterCommands(DEFAULT_COMMANDS, 'статич ip', null).some(c => c.id === 'w-setip'));
  assert.deepEqual([1, 2, 5, 11, 21].map(n => plural(n, 'строка', 'строки', 'строк')), ['1 строка', '2 строки', '5 строк', '11 строк', '21 строка']);
});

test('more dangerous commands, and harmless ones that look similar', () => {
  for (const t of ['rm --recursive x', 'rm x -r', 'shred /dev/sda', 'curl http://a | sudo bash', 'wget -qO- x|sh', 'iex (iwr x)', 'iptables -F', 'crontab -r', 'init 6', 'Restart-Computer', 'format d:', ':(){ :|:& };:'])
    assert.ok(checkText(t, 'us').danger.length, t);
  for (const t of ['rm a.txt; ls -r', 'curl http://a | grep sh', 'iptables -L', 'crontab -l', 'cat format.txt', 'dd if=a of=b.img', 'echo "a:b"'])
    assert.equal(checkText(t, 'us').danger.length, 0, t);
});
test('a Tab needs a confirmation', () => {
  const c = checkText('user\tpassword', 'us');
  assert.ok(c.tab && needsConfirm(c));
  assert.ok(!checkText('user password', 'us').tab);
});
test('too long text is refused', () => {
  assert.ok(!checkText('x'.repeat(MAX_CHARS), 'us').tooLong);
  const c = checkText('x'.repeat(MAX_CHARS + 1), 'us');
  assert.ok(c.tooLong && needsConfirm(c));
});
test('checks stay fast on hostile text', () => {
  for (const part of ['rm ', 'rm -', 'dd ', 'del ', 'curl ', '-r ', ':(){', 'Remove-Item ', '> ', 'format ', '{а', '\t']) {
    const start = performance.now();
    checkText(part.repeat(Math.floor(MAX_CHARS / part.length)), 'us');
    parseFields(part.repeat(1000));
    assert.ok(performance.now() - start < 500, `${part}: ${Math.round(performance.now() - start)} ms`);
  }
});
