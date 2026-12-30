import { readFile, writeFile, mkdir, cp, copyFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { icon, symbols } from './icons.mjs';
import { link, validServer } from './feeds.mjs';

const base = 'https://mt.tgproto.online/';
const data = await readFile('data/servers.json','utf8').then(JSON.parse);
const {checkedAt, rows} = data;
if (!rows.length || !Number.isFinite(Date.parse(checkedAt))) throw Error('Empty catalog');
if (rows.some(x => !validServer(x) || !/^[A-Z]{2}$/.test(x.country) || !Number.isInteger(x.ms) || x.ms <= 0))
  throw Error('Invalid entry in catalog');
const countries = new Intl.DisplayNames('ru', {type:'region'});
const label = cc => ({US:'США',AE:'ОАЭ',GB:'Великобритания',KR:'Южная Корея',CZ:'Чехия'})[cc] || countries.of(cc);
const esc = s => String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const codes = Array.from(new Set(rows.map(r => r.country))).sort((a,b)=>label(a).localeCompare(label(b),'ru'));
const groups = Object.groupBy(rows, r => r.country);
// Put the fastest endpoint in each country first, followed by the remaining rows by latency.
const leaders = new Set(Object.values(groups).map(g => g[0]));
const ordered = [...rows.filter(r => leaders.has(r)), ...rows.filter(r => !leaders.has(r))];
function tableRow(row, index) {
  const {country: code,host,port,ms} = row;
  const name = esc(label(code));
  const key = host + ':' + port;
  return `<tr data-country="${code}" data-ms="${ms}" data-port="${port}" data-key="${key}">
    <th scope="row" class="place"><img src="./assets/flags/${code.toLowerCase()}.svg" width="28" height="21" alt=""${index >= 10 ? ' loading="lazy"' : ''}><span>${name}</span></th>
    <td class="address">${host}</td>
    <td class="port">${port}</td>
    <td class="ping"><span class="bars${ms >= 900 ? ' slow' : ms >= 500 ? ' medium' : ms >= 350 ? ' fair' : ''}" aria-hidden="true"><i></i><i></i><i></i><i></i></span>${ms} мс</td>
    <td class="actions"><div>
      <a class="connect btn" href="${esc(link(row))}" target="_blank" rel="noopener noreferrer nofollow" aria-label="Подключить прокси ${name}, ${key}">${icon('telegram')}Подключить</a>
      <button class="tool copy" title="Скопировать ссылку" aria-label="Скопировать ссылку на ${key}">${icon('copy')}${icon('check')}</button>
      <button class="tool save" title="Добавить в избранное" aria-label="Избранное, ${key}" aria-pressed="false">${icon('star')}</button>
    </div></td>
  </tr>`.replace(/>\s+</g,'><');
}

const questions = [
  ['Что такое MTProto-прокси?', 'Это сервер, через который приложение Telegram подключается к сети мессенджера. Прокси действует только в Telegram. Подключение других приложений и браузера не меняется.'],
  ['Как выбрать быстрый прокси для ТГ?', 'Сначала в списке показан сервер с наименьшим пингом из каждой страны. Нажмите на заголовок «Пинг», чтобы сравнить все адреса по задержке. Проверьте два или три варианта в Telegram, поскольку скорость зависит и от вашей сети.'],
  ['Почему Telegram пишет «Соединение…»?', 'Публичный сервер мог отключиться, оказаться перегруженным или стать недоступным у вашего провайдера. Выберите другой адрес или порт, нажмите «Подключить» и дождитесь подтверждения в Telegram.'],
  ['Нужно ли скачивать бесплатные прокси для ТГ?', 'Нет. Для подключения достаточно установленного приложения Telegram и ссылки. Если хотите сохранить запасные адреса, скачайте текстовый список под таблицей. Сохранённый файл не обновляется автоматически.'],
  ['Что видит владелец прокси?', 'Оператор сервера видит ваш IP-адрес и время подключения. Содержимое сообщений защищено шифрованием Telegram. Используйте серверы, владельцам которых доверяете. Для добавления прокси не нужны пароль, код входа или номер телефона.'],
  ['Почему исчез прокси из избранного?', 'Звёздочка сохраняет адрес и порт только в этом браузере. В избранном видны лишь те серверы, которые есть в текущем списке. Если адрес снова пройдёт проверку, он появится в избранном.']
];
const schema = {
  '@context':'https://schema.org',
  '@graph': [
    {'@type':'WebSite', '@id':base+'#website',url:base, name:'TGProto', inLanguage:'ru'},
    {'@type':'CollectionPage', '@id':base+'#catalog',url:base, name:'Бесплатные прокси для Telegram', inLanguage:'ru',dateModified:checkedAt,
     isPartOf:{'@id':base+'#website'},mainEntity:{'@type':'ItemList',name:'Список прокси',numberOfItems:rows.length,
       itemListElement:ordered.slice(0,10).map((r,i) => ({'@type':'ListItem',position:i+1,name:label(r.country)+' — '+r.host+':'+r.port}))}},
    {'@type':'FAQPage', '@id':base+'#faq',inLanguage:'ru',isPartOf:{'@id':base+'#website'},
     mainEntity:questions.map(([name,text])=>({'@type':'Question',name,acceptedAnswer:{'@type':'Answer',text}}))}
  ]
};
const stamp = new Date(checkedAt);
const format = options => new Intl.DateTimeFormat('ru-RU',{timeZone:'Europe/Moscow',...options}).format(stamp);
const html = await readFile('src/index.html','utf8');
const verification = process.env.SITE_VERIFICATION || '';
if (verification && !/^[0-9a-f]{16}$/i.test(verification)) throw Error('Invalid verification value');
const parts = {
  base, checked:checkedAt, symbols, count:rows.length,
  verification: verification ? '\n  <meta name="yandex-verification" content="' + verification + '" />' : '',
  time:format({day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'})+' МСК',
  fullDate:format({dateStyle:'long',timeStyle:'short'})+' МСК',
  countries: codes.map(cc => `<option value="${cc}">${esc(label(cc))} (${groups[cc].length})</option>`).join(''),
  rows: ordered.map(tableRow).join('\n'),
  faq: questions.map(([q,a]) => `<details><summary>${esc(q)}${icon('down')}</summary><p>${esc(a)}</p></details>`).join('\n'),
  schema:JSON.stringify(schema).replace(/</g,'\\u003c')
};
let output = html.replace(/\{\{i:(\w+)\}\}/g,(_,name)=>icon(name))
                 .replace(/\{\{(\w+)\}\}/g,(_,k) => {
                    if (Object.hasOwn(parts,k)) return parts[k];
                    throw Error('Missing template value: '+k);
                 });
await mkdir('dist/assets/flags', {recursive:true});
await cp('src/assets','dist/assets',{recursive:true});
await cp('licenses','dist/licenses',{recursive:true});
for (const name of ['site.css','site.js']) {
  const hash = createHash('sha256').update(await readFile('src/assets/' + name)).digest('hex').slice(0,10);
  output = output.replace('./assets/'+name,'./assets/'+name+'?v='+hash);
}
for (const cc of codes) {
  const file = cc.toLowerCase()+'.svg';
  await copyFile('node_modules/flag-icons/flags/4x3/'+file, 'dist/assets/flags/'+file);
}
const version = createHash('sha256').update(output).digest('hex').slice(0,16);
await Promise.all([
  writeFile('dist/index.html',output.replace('<html lang="ru"','<html lang="ru" data-version="'+version+'"')),
  writeFile('dist/version.json',JSON.stringify({checkedAt,version})+'\n'),
  writeFile('dist/proxies.txt',ordered.map(link).join('\n')+'\n'),
  writeFile('dist/robots.txt',`User-agent: *\nAllow: /\nSitemap: ${base}sitemap.xml\n`),
  writeFile('dist/sitemap.xml',`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>${base}</loc><lastmod>${checkedAt}</lastmod></url></urlset>\n`),
  writeFile('dist/.nojekyll','')
]);
console.log(`TGProto ${version} · ${rows.length} прокси · ${codes.length} стран · ${parts.fullDate}`);
