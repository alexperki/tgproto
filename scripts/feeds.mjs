import { isIPv4 } from 'node:net';

export function publicIP(ip) {
  if (typeof ip !== 'string' || !isIPv4(ip)) return false;
  const [a,b,c] = ip.split('.').map(Number);
  return a > 0 && a < 224 && a !== 10 && a !== 127 &&
    !(a === 100 && b >= 64 && b <= 127) &&
    !(a === 169 && b === 254) &&
    !(a === 172 && b >= 16 && b <= 31) &&
    !(a === 192 && (b === 168 || (b === 0 && (c === 0 || c === 2)) || (b === 88 && c === 99))) &&
    !(a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) &&
    !(a === 203 && b === 0 && c === 113);
}

export function validSecret(raw) {
  if (typeof raw !== 'string' || !/^[a-zA-Z0-9_-]{22,540}={0,2}$/.test(raw)) return false;
  const hex = /^[a-f0-9]+$/i.test(raw) && raw.length % 2 === 0 && raw.length >= 32;
  const bytes = Buffer.from(raw, hex ? 'hex' : 'base64url');
  if (!hex && bytes.toString('base64url') !== raw.replace(/=+$/, '')) return false;
  return bytes.length === 16 || (bytes.length === 17 && bytes[0] === 221) ||
    (bytes[0] === 238 && bytes.length > 17 && bytes.length <= 270 &&
     /^[a-z0-9.-]+$/i.test(bytes.subarray(17).toString('latin1')));
}

export function validServer({host, port, secret}) {
  // Keep the published endpoint unambiguous. No DNS lookups or proxy probes.
  return publicIP(host) && Number.isInteger(port) && port > 0 && port <= 65535 && validSecret(secret);
}

export function link({host, port, secret}) {
  return 'https://t.me/proxy?' + new URLSearchParams({server: host, port, secret});
}

export function parseFeed(text) {
  const keys = new Set();
  const add = row => { if (validServer(row)) keys.add(link(row)); };
  if (text.trimStart().startsWith('[')) {
    for (const x of JSON.parse(text)) if (x) add(x);
  } else {
    for (const line of text.split(/\r?\n/)) {
      if (!/^(tg:\/\/proxy|https:\/\/t\.me\/proxy)\?/.test(line) || line.length > 1000) continue;
      const p = new URLSearchParams(line.slice(line.indexOf('?') + 1));
      if (['server','port','secret'].some(key => p.getAll(key).length !== 1)) continue;
      if (!/^\d{1,5}$/.test(p.get('port'))) continue;
      add({host: p.get('server'), port: Number(p.get('port')), secret: p.get('secret')});
    }
  }
  return keys;
}

export function numberOfIP(ip) {
  return ip.split('.').reduce((n, octet) => 256 * n + Number(octet), 0);
}

export function countryLookup(csv) {
  const ranges = [];
  for (const line of csv.split(/\r?\n/)) {
    if (!line || line.includes(':')) continue;
    const [start, end, cc] = line.split(',');
    if (isIPv4(start) && isIPv4(end) && /^[A-Z]{2}$/.test(cc) && cc !== 'ZZ')
      ranges.push([numberOfIP(start), numberOfIP(end), cc]);
  }
  ranges.sort((a,b) => a[0] - b[0]);
  return ip => {
    const n = numberOfIP(ip);
    let lo = 0, hi = ranges.length - 1;
    while (lo <= hi) {
      const i = (lo + hi) >>> 1, [first,last,country] = ranges[i];
      if (n < first) hi = i - 1;
      else if (n > last) lo = i + 1;
      else return country;
    }
  };
}

export function collect(verified, feeds, geo) {
  const byServer = new Map();
  for (const entry of verified.endpoints) {
    if (entry?.verified !== true || !Number.isFinite(entry.rtt_ms) || entry.rtt_ms <= 0 || entry.rtt_ms > 30000) continue;
    const {server: host, port, secret} = entry;
    const row = {host,port,secret};
    if (!validServer(row) || !feeds.some(set => set.has(link(row)))) continue;
    const country = geo(host);
    if (!country) continue;
    const ms = Math.max(1, Math.round(entry.rtt_ms));
    const key = host + ':' + port;
    if (byServer.has(key) && byServer.get(key).ms <= ms) continue;
    byServer.set(key, {...row, country, ms});
  }
  const rows = [...byServer.values()].sort((a,b) => a.ms - b.ms || a.host.localeCompare(b.host) || a.port-b.port);
  return {checkedAt: new Date(verified.updated_at).toISOString(), rows};
}

export function validate(snapshot, previous, now = Date.now()) {
  const then = Date.parse(snapshot.checkedAt);
  if (!Number.isFinite(then) || then > now + 300000 || then < now - 36*3600000)
    throw Error('Нет свежей даты проверки MTProto');
  if (then < Date.parse(previous?.checkedAt)) throw Error('Источник старее сохранённого списка');
  if (snapshot.rows.length < 5 || (snapshot.rows.length < previous?.rows?.length * .15 && then - Date.parse(previous?.checkedAt) < 12*3600000))
    throw Error('Слишком мало совпадений, сохраняем предыдущую версию');
}
