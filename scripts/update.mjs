import { readFile, writeFile, rename } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import { parseFeed, collect, validate, countryLookup } from './feeds.mjs';

const path = new URL('../data/servers.json', import.meta.url);
const raw = 'https://raw.githubusercontent.com/';
const feeds = [
  raw + 'Therealwh/MTPproxyLIST/main/verified/proxy_all_verified.json',
  raw + 'Therealwh/Web-MTProto-Proxy/main/proxies.txt',
  raw + 'wiki/gfpcom/free-proxy-list/lists/tg.txt'
];
const metadata = [
  raw + 'iwizard7/MTProxy_list/data/proxies/endpoints.json',
  'https://iwizard7.github.io/MTProxy_list/endpoints.json'
];

async function load(url, limit = 5_000_000) {
  const res = await fetch(url, {signal: AbortSignal.timeout(21000), redirect: 'error'});
  if (!res.ok) throw Error(url + ' returned ' + res.status);
  const chunks = [];
  let size = 0;
  for await (const chunk of res.body) {
    size += chunk.length;
    if (size > limit) throw Error('Файл превышает лимит');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

async function verifiedEndpoints() {
  const results = await Promise.allSettled(metadata.map(async url => JSON.parse(await load(url))));
  const documents = results.map(r => r.value).filter(x => Array.isArray(x?.endpoints) && x.endpoints.length && Number.isFinite(Date.parse(x.updated_at)));
  if (!documents.length) throw Error('Нет данных о проверке MTProto');
  return documents.sort((a,b) => Date.parse(b.updated_at) - Date.parse(a.updated_at))[0];
}

async function fetchGeo() {
  const now = new Date();
  for (const offset of [0,1]) {
    const month = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth()-offset, 1)).toISOString().slice(0,7);
    try {
      const res = await fetch(`https://download.db-ip.com/free/dbip-country-lite-${month}.csv.gz`,
        {signal: AbortSignal.timeout(40000), redirect: 'error'});
      if (!res.ok || Number(res.headers.get('content-length')) > 16000000) continue;
      const csv = gunzipSync(Buffer.from(await res.arrayBuffer()), {maxOutputLength: 80_000_000}).toString('utf8');
      if (csv.length > 1_000_000) return countryLookup(csv);
    } catch (e) { console.warn('DB-IP', month, e.message); }
  }
  throw Error('Не удалось получить страны из DB-IP Lite');
}

const previous = await readFile(path,'utf8').then(JSON.parse).catch(err => {
  if (err.code !== 'ENOENT') throw err;
});
async function update() {
  const info = await verifiedEndpoints();
  if (previous?.checkedAt === new Date(info.updated_at).toISOString() && !process.argv.includes('--force')) {
    validate(previous, previous);
    console.log('Данные проверки не изменились.');
    return;
  }
  const [geo, lists] = await Promise.all([fetchGeo(), Promise.all(feeds.map(async url => {
    try { return parseFeed(await load(url)); }
    catch (e) { console.warn(url, e.message); return new Set(); }
  }))]);
  console.log('Публичные IPv4 из исходных списков', lists.map(set => set.size));
  const next = collect(info, lists, geo);
  validate(next, previous);
  const temp = new URL('./servers.tmp', path);
  await writeFile(temp, JSON.stringify(next, null, 2) + '\n');
  await rename(temp, path);
  console.log('Результат', next.checkedAt, next.rows.length, 'прокси', new Set(next.rows.map(v => v.country)).size, 'стран');
}
try { await update(); }
catch (error) {
  if (!previous?.rows?.length) throw error;
  console.warn('::warning::' + error.message + '. Остаётся версия от ' + previous.checkedAt);
  if (Date.now() - Date.parse(previous.checkedAt) > 36*3600000) process.exitCode = 1;
}
