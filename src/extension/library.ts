// Command library: built-in commands and import/export.

export interface Command { id: string; name: string; group: string; template: string }

const c = (id: string, group: string, name: string, template: string): Command => ({ id, group, name, template });

export const DEFAULT_COMMANDS: readonly Command[] = [
  c('l-ip', 'Linux', 'Показать IP', 'ip -br a'),
  c('l-tmpip', 'Linux', 'Временный IP', 'sudo ip addr add {IP-адрес:ip}/{Префикс:prefix=24} dev {Интерфейс:name=ens192}'),
  c('l-gw', 'Linux', 'Временный шлюз', 'sudo ip route replace default via {Шлюз:ip}'),
  c('l-df', 'Linux', 'Место на дисках', 'df -h'),
  c('l-free', 'Linux', 'Память', 'free -h'),
  c('l-failed', 'Linux', 'Службы с ошибками', 'systemctl --failed'),
  c('l-status', 'Linux', 'Состояние службы', 'systemctl status {Служба:name=ssh} --no-pager'),
  c('l-enable', 'Linux', 'Включить службу', 'sudo systemctl enable --now {Служба:name=ssh}'),
  c('l-restart', 'Linux', 'Перезапустить службу', 'sudo systemctl restart {Служба:name}'),
  c('l-log', 'Linux', 'Журнал службы', 'sudo journalctl -u {Служба:name} -n 50 --no-pager'),
  c('l-host', 'Linux', 'Сменить имя ВМ', 'sudo hostnamectl set-hostname {Имя ВМ:name}'),
  c('l-tools', 'Linux', 'Версия VMware Tools', 'vmware-toolbox-cmd -v'),
  c('w-ip', 'Windows', 'Показать IP', 'ipconfig /all'),
  c('w-ifs', 'Windows', 'Список интерфейсов', 'netsh interface ipv4 show interfaces'),
  c('w-setip', 'Windows', 'Статический IP', 'netsh interface ip set address name="{Интерфейс=Ethernet0}" static {IP-адрес:ip} {Маска:ip=255.255.255.0} {Шлюз:ip}'),
  c('w-dns', 'Windows', 'DNS-сервер', 'netsh interface ip set dns name="{Интерфейс=Ethernet0}" static {DNS:ip}'),
  c('w-port', 'Windows', 'Проверить порт (PowerShell)', 'Test-NetConnection {Адрес} -Port {Порт:port}'),
  c('w-veeam', 'Windows', 'Службы Veeam (PowerShell)', 'Get-Service Veeam*'),
  c('n-ping', 'Сеть', 'Ping из Linux', 'ping -c 4 {Адрес}'),
  c('n-port', 'Сеть', 'Проверить порт из Linux', 'nc -zv {Адрес} {Порт:port}'),
  c('n-route', 'Сеть', 'Маршруты Linux', 'ip r'),
  c('n-dns', 'Сеть', 'Проверить DNS', 'nslookup {Имя сервера}'),
];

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
