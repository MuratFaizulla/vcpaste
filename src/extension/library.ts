// Command library: built-in commands and import/export.

export interface Command { id: string; name: string; group: string; template: string }

const c = (id: string, group: string, name: string, template: string): Command => ({ id, group, name, template });

// All commands are one line, so nothing runs before the user presses Enter.
// Most only show something. Changes are limited to setting up a new VM (network, VMware Tools,
// SSH/RDP, name). Never add commands that touch disks, delete data, stop services or restart the VM:
// a test refuses them.
// "Статический IP" for Linux keeps the previous files in /root.
const NETPLAN = '/etc/netplan/99-vcpaste.yaml';

export const DEFAULT_COMMANDS: readonly Command[] = [
  c('l2-net', 'Linux', 'Показать сеть', 'ip -br a; ip r'),
  c('l2-os', 'Linux', 'Какая система', 'head -4 /etc/os-release; ls /etc/netplan'),
  c('l2-netplan', 'Linux', 'Статический IP: Ubuntu (netplan)',
    `sudo sh -c 'mkdir -p /root/netplan-old; for f in /etc/netplan/*.yaml; do [ "$f" = ${NETPLAN} ] || mv "$f" /root/netplan-old/; done; `
    + '[ -d /etc/cloud/cloud.cfg.d ] && echo "network: {config: disabled}" > /etc/cloud/cloud.cfg.d/99-vcpaste.cfg; '
    + 'printf "network:\\n  version: 2\\n  ethernets:\\n    {Интерфейс:name=ens192}:\\n      dhcp4: false\\n      addresses: [{IP-адрес:ip}/{Маска:prefix=24}]\\n'
    + '      routes: [{to: 0.0.0.0/0, via: {Шлюз:gw}}]\\n      nameservers: {addresses: [{DNS 1:ip=8.8.8.8}, {DNS 2:ip=1.1.1.1}]}\\n" '
    + `> ${NETPLAN}; chmod 600 ${NETPLAN}; netplan generate && netplan apply; sleep 2; ip -br a; ip r'`),
  c('l2-nmcli', 'Linux', 'Статический IP: RHEL, Rocky, Alma, Oracle (nmcli)',
    'C=$(nmcli -g GENERAL.CONNECTION device show {Интерфейс:name=ens192}); sudo nmcli con mod "$C" ipv4.method manual ipv4.addresses {IP-адрес:ip}/{Маска:prefix=24} '
    + 'ipv4.gateway {Шлюз:gw} ipv4.dns "{DNS 1:ip=8.8.8.8} {DNS 2:ip=1.1.1.1}" connection.autoconnect yes && sudo nmcli con up "$C"; ip -br a; ip r'),
  c('l2-debian', 'Linux', 'Статический IP: Debian (interfaces)',
    `sudo sh -c '[ -f /root/interfaces-old ] || cp /etc/network/interfaces /root/interfaces-old; `
    + 'printf "source /etc/network/interfaces.d/*\\n\\nauto lo\\niface lo inet loopback\\n\\nauto {Интерфейс:name=ens192}\\niface {Интерфейс:name=ens192} inet static\\n'
    + '  address {IP-адрес:ip}/{Маска:prefix=24}\\n  gateway {Шлюз:gw}\\n" > /etc/network/interfaces; '
    + `printf "nameserver {DNS 1:ip=8.8.8.8}\\nnameserver {DNS 2:ip=1.1.1.1}\\n" > /etc/resolv.conf; ip addr flush dev {Интерфейс:name=ens192}; systemctl restart networking; ip -br a; ip r'`),
  c('l2-restore', 'Linux', 'Вернуть прежний netplan (Ubuntu)', `sudo sh -c 'mv /root/netplan-old/*.yaml /etc/netplan/ && rm ${NETPLAN} && netplan apply; ip -br a'`),
  c('l2-tools', 'Linux', 'Установить VMware Tools',
    `sudo sh -c 'if command -v apt-get; then apt-get update; apt-get install -y open-vm-tools; elif command -v dnf; then dnf install -y open-vm-tools; `
    + `elif command -v zypper; then zypper -n install open-vm-tools; else yum install -y open-vm-tools; fi; systemctl enable --now vmtoolsd || systemctl enable --now open-vm-tools; vmware-toolbox-cmd -v'`),
  c('l2-ssh', 'Linux', 'Установить и включить SSH',
    `sudo sh -c 'if command -v apt-get; then apt-get update; apt-get install -y openssh-server; elif command -v dnf; then dnf install -y openssh-server; `
    + `elif command -v zypper; then zypper -n install openssh; else yum install -y openssh-server; fi; systemctl enable --now sshd || systemctl enable --now ssh; ss -tln | grep :22'`),
  c('l2-host', 'Linux', 'Имя ВМ', 'sudo hostnamectl set-hostname {Имя ВМ:name}; hostnamectl'),
  c('l2-df', 'Linux', 'Диски', 'df -h; lsblk'),
  c('l2-load', 'Linux', 'Нагрузка и память', 'uptime; free -h'),
  c('l2-dns', 'Linux', 'Какой DNS', 'cat /etc/resolv.conf'),
  c('l2-ports', 'Linux', 'Открытые порты', 'ss -tuln'),
  c('l2-tools-v', 'Linux', 'Работает ли VMware Tools', 'vmware-toolbox-cmd -v; systemctl status vmtoolsd --no-pager'),
  c('l2-status', 'Linux', 'Состояние службы', 'systemctl status {Служба:name} --no-pager'),
  c('l2-log', 'Linux', 'Журнал службы', 'sudo journalctl -u {Служба:name} -n 50 --no-pager'),

  c('w2-net', 'Windows', 'Показать сеть', 'ipconfig /all'),
  c('w2-ifs', 'Windows', 'Имена сетевых карт', 'netsh interface ipv4 show interfaces'),
  c('w2-static', 'Windows', 'Статический IP и DNS',
    `powershell -NoProfile -Command "netsh interface ipv4 set address name='{Сетевая карта=Ethernet0}' static {IP-адрес:ip} {Маска:mask=255.255.255.0} {Шлюз:gw}; `
    + `netsh interface ipv4 set dnsservers name='{Сетевая карта=Ethernet0}' static {DNS 1:ip=8.8.8.8} validate=no; `
    + `netsh interface ipv4 add dnsservers name='{Сетевая карта=Ethernet0}' {DNS 2:ip=1.1.1.1} validate=no; ipconfig /all"`),
  c('w2-dhcp', 'Windows', 'Вернуть DHCP',
    `powershell -NoProfile -Command "netsh interface ipv4 set address name='{Сетевая карта=Ethernet0}' dhcp; netsh interface ipv4 set dnsservers name='{Сетевая карта=Ethernet0}' dhcp"`),
  c('w2-tools', 'Windows', 'Установить VMware Tools (диск уже подключён)', '{Диск=D}:\\setup64.exe /S /v "/qn REBOOT=R"'),
  c('w2-rdp', 'Windows', 'Включить RDP',
    `powershell -NoProfile -Command "Set-ItemProperty 'HKLM:\\System\\CurrentControlSet\\Control\\Terminal Server' fDenyTSConnections 0; Enable-NetFirewallRule -Group '@FirewallAPI.dll,-28752'"`),
  c('w2-ping', 'Windows', 'Разрешить ping', 'netsh advfirewall firewall add rule name="Ping IPv4" protocol=icmpv4:8,any dir=in action=allow'),
  c('w2-host', 'Windows', 'Имя ВМ (после перезагрузки)', `powershell -NoProfile -Command "Rename-Computer -NewName '{Имя ВМ:name}'"`),
  c('w2-os', 'Windows', 'Какая система', 'powershell -NoProfile -Command "Get-CimInstance Win32_OperatingSystem | Format-List Caption,Version,LastBootUpTime"'),
  c('w2-df', 'Windows', 'Диски', 'powershell -NoProfile -Command "Get-Volume"'),
  c('w2-ports', 'Windows', 'Открытые порты', 'netstat -ano | findstr LISTENING'),
  c('w2-status', 'Windows', 'Состояние службы', `powershell -NoProfile -Command "Get-Service '{Служба:name}'"`),
  c('w2-veeam', 'Windows', 'Службы Veeam', 'powershell -NoProfile -Command "Get-Service Veeam*"'),

  c('n2-nslookup', 'Сеть', 'nslookup: проверить DNS', 'nslookup {Имя=google.com}'),
  c('n2-nslookup-at', 'Сеть', 'nslookup через свой DNS', 'nslookup {Имя=google.com} {DNS-сервер:ip=8.8.8.8}'),
  c('n2-ping-l', 'Сеть', 'Ping (Linux)', 'ping -c 4 {Адрес=8.8.8.8}'),
  c('n2-ping-w', 'Сеть', 'Ping (Windows)', 'ping {Адрес=8.8.8.8}'),
  c('n2-port-l', 'Сеть', 'Открыт ли порт (Linux)', `timeout 3 bash -c '</dev/tcp/{Адрес}/{Порт:port=443}' && echo OPEN || echo CLOSED`),
  c('n2-port-w', 'Сеть', 'Открыт ли порт (Windows)', `powershell -NoProfile -Command "Test-NetConnection '{Адрес}' -Port {Порт:port=443}"`),
  c('n2-trace-l', 'Сеть', 'Маршрут до адреса (Linux)', 'tracepath -n {Адрес=8.8.8.8}'),
  c('n2-trace-w', 'Сеть', 'Маршрут до адреса (Windows)', 'tracert -d {Адрес=8.8.8.8}'),
  c('n2-arp-l', 'Сеть', 'Соседи в сети (Linux)', 'ip neigh'),
  c('n2-arp-w', 'Сеть', 'Соседи в сети (Windows)', 'arp -a'),
];

/** Built-in commands of earlier versions. Copies that the user did not change are replaced. */
const OLD_COMMANDS: Readonly<Record<string, string>> = {
  'l2-restart': 'sudo systemctl restart {Служба:name}; systemctl status {Служба:name} --no-pager',
  'l-ip': 'ip -br a',
  'l-tmpip': 'sudo ip addr add {IP-адрес:ip}/{Префикс:prefix=24} dev {Интерфейс:name=ens192}',
  'l-gw': 'sudo ip route replace default via {Шлюз:ip}',
  'l-df': 'df -h',
  'l-free': 'free -h',
  'l-failed': 'systemctl --failed',
  'l-status': 'systemctl status {Служба:name=ssh} --no-pager',
  'l-enable': 'sudo systemctl enable --now {Служба:name=ssh}',
  'l-restart': 'sudo systemctl restart {Служба:name}',
  'l-log': 'sudo journalctl -u {Служба:name} -n 50 --no-pager',
  'l-host': 'sudo hostnamectl set-hostname {Имя ВМ:name}',
  'l-tools': 'vmware-toolbox-cmd -v',
  'w-ip': 'ipconfig /all',
  'w-ifs': 'netsh interface ipv4 show interfaces',
  'w-setip': 'netsh interface ip set address name="{Интерфейс=Ethernet0}" static {IP-адрес:ip} {Маска:ip=255.255.255.0} {Шлюз:ip}',
  'w-dns': 'netsh interface ip set dns name="{Интерфейс=Ethernet0}" static {DNS:ip}',
  'w-port': 'Test-NetConnection {Адрес} -Port {Порт:port}',
  'w-veeam': 'Get-Service Veeam*',
  'n-ping': 'ping -c 4 {Адрес}',
  'n-port': 'nc -zv {Адрес} {Порт:port}',
  'n-route': 'ip r',
  'n-dns': 'nslookup {Имя сервера}',
};

/** Saved commands with outdated built-in ones exchanged for the current ones. Own and changed commands stay. */
export function upgradeCommands(saved: readonly Command[]): Command[] {
  const kept = saved.filter(cmd => OLD_COMMANDS[cmd.id] !== cmd.template);
  if (kept.length === saved.length) return [...saved];
  const builtIn = new Set(DEFAULT_COMMANDS.map(d => d.id));
  return [...DEFAULT_COMMANDS.map(d => kept.find(k => k.id === d.id) ?? d), ...kept.filter(k => !builtIn.has(k.id))];
}

const str = (v: unknown, max: number): string | null => (typeof v === 'string' && v.trim() && v.length <= max ? v : null);

/** Import files larger than this are refused. */
export const MAX_IMPORT_BYTES = 1_000_000;

/** Validates stored or imported data. Entries that do not fit are left out. */
export function parseCommands(data: unknown): Command[] {
  if (!Array.isArray(data)) return [];
  const out: Command[] = [];
  for (const x of data.slice(0, 1000) as Partial<Command>[]) {
    const name = str(x?.name, 100), group = str(x?.group, 40), template = str(x?.template, 4000);
    if (!name || !group || !template) continue;
    const id = str(x.id, 80) ?? crypto.randomUUID();
    if (!out.some(o => o.id === id)) out.push({ id, name: name.trim(), group: group.trim(), template });
  }
  return out;
}

export function filterCommands(all: readonly Command[], query: string, group: string | null): Command[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return all.filter(cmd => {
    if (group && cmd.group !== group) return false;
    const hay = `${cmd.name} ${cmd.group} ${cmd.template}`.toLowerCase();
    return words.every(w => hay.includes(w));
  });
}
