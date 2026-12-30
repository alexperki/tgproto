import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {extname, resolve, sep} from 'node:path';

const base = resolve('dist');
const types = {'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8','.json':'application/json','.svg':'image/svg+xml','.png':'image/png','.woff2':'font/woff2','.txt':'text/plain; charset=utf-8','.xml':'application/xml'};
const port = Number(process.env.PORT || 4173);
createServer(async (req,res)=>{
  try {
    const path = decodeURIComponent(new URL(req.url,'http://localhost/').pathname);
    const file = resolve(base, path==='/' ? 'index.html' : '.'+path);
    if (!file.startsWith(base+sep) || !Object.hasOwn(types,extname(file))) throw Error();
    const body = await readFile(file);
    res.writeHead(200,{'content-type':types[extname(file)],'cache-control':'no-cache'});
    res.end(body);
  } catch { res.writeHead(404);res.end('Not found'); }
}).listen(port,'127.0.0.1',()=>console.log('http://127.0.0.1:'+port+'/'));
