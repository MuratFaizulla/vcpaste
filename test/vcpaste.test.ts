import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MAX_CHARS, checkText, fixLookalikes, needsConfirm, plural, trimEnd } from '../src/extension/checks';
import { DEFAULT_COMMANDS, filterCommands, parseCommands, upgradeCommands } from '../src/extension/library';
import { TYPES, fieldError, networkErrors, normalize, parseFields, render } from '../src/extension/template';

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
  assert.ok(filterCommands(DEFAULT_COMMANDS, 'статич ubuntu', null).some(c => c.id === 'l2-netplan'));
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

test('masks in either form', () => {
  assert.equal(normalize('prefix', '255.255.252.0'), '22');
  assert.equal(normalize('prefix', '/24'), '24');
  assert.equal(normalize('mask', '26'), '255.255.255.192');
  assert.deepEqual([1, 8, 17, 32].map(n => normalize('mask', String(n))), ['128.0.0.0', '255.0.0.0', '255.255.128.0', '255.255.255.255']);
  assert.ok(!TYPES.mask.test('255.0.255.0') && !TYPES.mask.test('0.0.0.0'));
});
test('address, mask and gateway fit together', () => {
  const fields = parseFields('{IP:ip} {М:prefix} {Ш:gw}');
  const check = (IP: string, М: string, Ш: string) => networkErrors(fields, { IP, М, Ш });
  assert.deepEqual(check('10.0.0.15', '24', '10.0.0.1'), {});
  assert.deepEqual(check('10.0.1.15', '23', '10.0.0.1'), {});
  assert.deepEqual(check('192.168.255.2', '31', '192.168.255.3'), {});
  assert.match(check('10.0.0.15', '24', '10.0.1.1').Ш, /не из сети/);
  assert.match(check('10.0.0.1', '24', '10.0.0.1').Ш, /Совпадает/);
  assert.match(check('10.0.0.0', '24', '10.0.0.1').IP, /самой сети/);
  assert.match(check('10.0.0.255', '24', '10.0.0.1').IP, /широковещ/);
});
test('upgrade replaces old built-in commands and keeps own and changed ones', () => {
  const own = { id: 'my', name: 'Моя', group: 'Мои', template: 'date' };
  const changed = { id: 'l-df', name: 'Диск', group: 'Linux', template: 'df -hT' };
  const up = upgradeCommands([{ id: 'l-ip', name: 'Показать IP', group: 'Linux', template: 'ip -br a' }, changed, own]);
  assert.ok(up.includes(own) && up.includes(changed) && up.some(c => c.id === 'l2-netplan') && !up.some(c => c.id === 'l-ip'));
  assert.deepEqual(upgradeCommands([own]), [own]);
  assert.deepEqual(upgradeCommands([...DEFAULT_COMMANDS]), [...DEFAULT_COMMANDS]);
});
test('built-in commands: three groups, one line each, unique ids', () => {
  assert.deepEqual([...new Set(DEFAULT_COMMANDS.map(c => c.group))], ['Linux', 'Windows', 'Сеть']);
  assert.equal(new Set(DEFAULT_COMMANDS.map(c => c.id)).size, DEFAULT_COMMANDS.length);
  for (const c of DEFAULT_COMMANDS) assert.ok(!c.template.includes('\n'), c.id);
});

test('built-in commands never touch disks, delete data, stop services or restart the VM', () => {
  const forbidden = new RegExp([
    String.raw`\brm\b(?! /etc/netplan/99-vcpaste\.yaml )`, // only the file this command set wrote itself
    String.raw`\b(mkfs|wipefs|shred|dd|fdisk|sfdisk|gdisk|parted|mkswap|umount|truncate|diskpart|chkdsk|bcdedit|kill|pkill|userdel|passwd)\b`,
    String.raw`\b(pv|vg|lv)(remove|reduce|create)\b`,
    String.raw`\b(shutdown|poweroff|halt|reboot(?!=R\b))\b|\binit [06]\b`,
    String.raw`\bsystemctl (stop|disable|mask|kill|restart (?!networking;))`, // Debian applies the address this way
    String.raw`\b(Restart|Stop|Remove|Clear|Initialize|Uninstall|Disable)-\w+|\bFormat-Volume\b|\b(del|erase|rd|rmdir|format)\s`,
    String.raw`\b(apt-get|dnf|yum|zypper)( -\w+)* (remove|purge|erase|autoremove|upgrade)\b`,
  ].join('|'), 'i');
  for (const bad of ['rm -rf /srv', 'mkfs.ext4 /dev/sdb', 'dd if=a of=/dev/sda', 'lvremove vg/a', 'reboot', 'systemctl stop ssh',
    'systemctl restart nginx', 'Restart-Computer', 'Remove-Item a', 'Clear-Disk 1', 'format d:', 'diskpart', 'apt-get -y remove a']) assert.match(bad, forbidden);
  for (const c of DEFAULT_COMMANDS) {
    assert.doesNotMatch(c.template, forbidden, c.id);
    assert.deepEqual(checkText(c.template.replace(/\{[^{}]*:?[^{}]*\}/g, 'x'), 'us').danger, [], c.id);
  }
});
test('the removed service restart disappears from saved commands, the order stays', () => {
  const saved = DEFAULT_COMMANDS.filter(c => c.id !== 'l2-status');
  const up = upgradeCommands([...saved, { id: 'l2-restart', name: 'Перезапустить службу', group: 'Linux',
    template: 'sudo systemctl restart {Служба:name}; systemctl status {Служба:name} --no-pager' }]);
  assert.deepEqual(up, [...DEFAULT_COMMANDS]);
});
