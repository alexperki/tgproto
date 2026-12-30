import { test } from 'node:test';
import {runInNewContext} from 'node:vm';
import assert from 'node:assert/strict';
import { readFileSync as file } from 'node:fs';
import { countryLookup, parseFeed, publicIP, validSecret, collect, validate, link } from '../scripts/feeds.mjs';

const server = {host:'8.8.8.8',port:443,secret:'0102030405060708090a0b0c0d0e0f10'};

test('Site verification is included once inside the head when configured',()=>{
  const html = file('dist/index.html','utf8');
  const head = html.match(/<head>([\s\S]*?)<\/head>/)[1];
  const value = process.env.SITE_VERIFICATION;
  assert.equal(html.split('name="yandex-verification"').length-1, value ? 1 : 0);
  if (value) assert.ok(head.includes('<meta name="yandex-verification" content="'+value+'" />'));
});

test('One Yandex Metrika tag with the expected options and a no-script fallback',()=>{
  const html = file('dist/index.html','utf8');
  const parts = [...html.matchAll(/<script type="text\/javascript">([\s\S]*?)<\/script>/g)];
  assert.equal(parts.length,1);
  const tags = [];
  const first = {parentNode:{insertBefore:tag=>tags.push(tag)}};
  const document = {scripts:tags, createElement:()=>({}),getElementsByTagName:()=>[first],referrer:'https://example.org/'};
  const context = {document,location:{href:'https://mt.tgproto.online/'}};
  context.window = context;
  runInNewContext(parts[0][1],context,{timeout:1000});
  assert.equal(tags.length,1);
  assert.equal(tags[0].src,'https://mc.yandex.ru/metrika/tag.js?id=116445829');
  assert.ok(tags[0].async);
  assert.equal(context.ym.a.length,1);
  const [id,kind,config]=context.ym.a[0];
  assert.equal(id,116445829);
  assert.equal(kind,'init');
  assert.deepEqual({...config},{ssr:true,clickmap:true,ecommerce:'dataLayer',referrer:document.referrer,
    url:context.location.href,accurateTrackBounce:true,trackLinks:true});
  assert.match(html,/<noscript>[^]*?src="https:\/\/mc\.yandex\.ru\/watch\/116445829"[^]*?<\/noscript>/);
});

test('Only public IPv4 endpoints and well-formed Telegram links are accepted',()=>{
  for (const address of ['127.0.0.1','10.1.1.1','172.16.0.2','169.254.169.254','100.64.0.1','0.0.0.0','192.0.2.1','198.18.2.3','224.1.1.1','::1','localhost','0xffffffff','123.2.2.2/','1.2.3.4?x=1']) {
    assert.equal(publicIP(address),false,address);
  }
  assert.equal(publicIP('1.1.1.1'),true);
  const good = link(server);
  const malformed = ['javascript:alert(1)',good+'&secret=abc',good.replace('443','0'),good.replace('443','65536'),good.replace('8.8.8.8','10.0.0.1'),good.replace('t.me/','t.me.example.com/')];
  assert.equal(parseFeed(malformed.join('\n')).size,0);
  assert.deepEqual([...parseFeed(good+'\n'+good.replace('https://t.me/','tg://'))],[good]);
  assert.ok(validSecret('dd'+server.secret));
  assert.ok(validSecret('ee'+server.secret+'746573742e6f7267'));
  assert.ok(!validSecret(server.secret+'<script>'));
  assert.ok(!validSecret('1234'));
});

test('Published links must agree across the public feed and successful MTProto check',()=>{
  const data = {server:server.host,port:server.port,secret:server.secret,rtt_ms:123.9,verified:true};
  const verified = {updated_at:'2026-01-03T00:00:00Z',endpoints:[data,{...data,rtt_ms:180},{...data,rtt_ms:45,verified:false}]};
  const source = parseFeed(JSON.stringify([server]));
  const geo = countryLookup('1.0.0.0,1.255.255.255,AU\n8.8.8.8,8.8.8.8,US');
  assert.equal(geo('8.8.8.9'),undefined);
  assert.equal(geo('1.255.255.255'),'AU');
  assert.deepEqual(collect(verified,[source],geo).rows,[{...server,country:'US',ms:124}]);
  assert.equal(collect(verified,[new Set()],geo).rows.length,0);
  assert.equal(collect({...verified,endpoints:[{...data,verified:false}]},[source],geo).rows.length,0);
});

test('Incomplete, stale or older data cannot overwrite the saved snapshot',()=>{
  const now = Date.now(), age = hours=>new Date(now-hours*3600000).toISOString();
  const previous = {checkedAt:age(2),rows:Array(80)};
  for (const next of [{checkedAt:age(1),rows:[]},{checkedAt:age(1),rows:Array(6)},{checkedAt:age(3),rows:Array(80)},{checkedAt:age(37),rows:Array(80)},{checkedAt:age(-5),rows:Array(80)}]) {
    assert.throws(()=>validate(next,previous,now));
  }
  assert.doesNotThrow(()=>validate({checkedAt:age(1),rows:Array(75)},previous,now));
});

test('Static HTML, Telegram links, text export and metadata stay consistent',()=>{
  const html = file('dist/index.html','utf8');
  const data = JSON.parse(file('data/servers.json'));
  const list = file('dist/proxies.txt','utf8').trim().split('\n');
  const rendered = Array.from(html.matchAll(/class="connect btn" href="([^"]+)"/g),x=>x[1].replaceAll('&amp;','&'));
  assert.equal(rendered.length,data.rows.length);
  assert.deepEqual(rendered,list);
  assert.deepEqual(new Set(rendered),new Set(data.rows.map(link)));
  assert.equal(new Set(list.map(s=>s.split('&secret=')[0])).size,list.length);
  assert.equal((html.match(/<h1 /g)||[]).length,1);
  assert.ok(!html.includes('{{'));
  assert.match(html,/rel="canonical" href="https:\/\/mt\.tgproto\.online\/"/);
  assert.match(html,/href="https:\/\/t.me\/MTProto22"/);
  assert.match(html,/href="https:\/\/t.me\/heartvpn_robot"/);
  assert.ok(file('dist/robots.txt','utf8').includes('https://mt.tgproto.online/sitemap.xml'));
  assert.ok(file('dist/sitemap.xml','utf8').includes('<loc>https://mt.tgproto.online/</loc>'));
  const schema = JSON.parse(html.match(/<script type="application\/ld\+json">(.+?)<\/script>/)[1]);
  assert.equal(schema['@graph'][1].dateModified,data.checkedAt);
  for (const q of schema['@graph'][2].mainEntity) assert.ok(html.includes(q.name) && html.includes(q.acceptedAnswer.text));
  for (const [,path] of html.matchAll(/(?:src|href)="\.\/([^"?]+)(?:\?[^"]*)?"/g)) assert.ok(file('dist/'+path).length);
});
