import {createServer} from 'node:http';
import {readFile, realpath} from 'node:fs/promises';
import {extname, join, sep} from 'node:path';
import {pathToFileURL} from 'node:url';
import {randomUUID} from 'node:crypto';
import {handleEdit} from '../worker/index.mjs';
import {loadProvider, requestError} from './ai.mjs';

const root = await realpath(new URL('../docs/', import.meta.url));
const types = new Map(Object.entries({
  '.html':'text/html; charset=utf-8', '.js':'text/javascript; charset=utf-8',
  '.css':'text/css; charset=utf-8', '.svg':'image/svg+xml', '.ttf':'font/ttf', '.txt':'text/plain'
}));

export function createApp(provider) {
  // Stale tabs must reload the consent text before using a different provider.
  const editPath = provider ? '/edit/'+randomUUID() : '';
  const config = 'export const workerURL = '+JSON.stringify(editPath)+';\n'+
    'export const providerName = '+JSON.stringify(provider?.name || '')+';\n';
  return createServer(async (req,res)=>{
    res.setHeader('Cache-Control','no-store');
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('X-Frame-Options','DENY');
    res.setHeader('Cross-Origin-Resource-Policy','same-origin');
    const fail = code => { res.writeHead(code); res.end(); };
    const host = '127.0.0.1:'+req.socket.localPort;
    if (req.headers.host !== host) return fail(403);
    const origin = 'http://'+host;
    if (provider && req.url === editPath) {
      if (req.method !== 'POST') return fail(405);
      if (req.headers.origin !== origin) return fail(403);
      const controller = new AbortController();
      res.on('close',()=>controller.abort());
      try {
        const request = new Request(origin+'/edit', {
          method:'POST', headers:req.headers, body:req, duplex:'half', signal:controller.signal
        });
        const reply = await handleEdit(request, {siteOrigin:origin, generate:provider.generate});
        res.writeHead(reply.status,Object.fromEntries(reply.headers));
        res.end(await reply.text());
      } catch { fail(503); }
      return;
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') return fail(405);
    const path = req.url === '/' ? 'index.html' : req.url.slice(1);
    const type = types.get(extname(path));
    if (!type || !/^[\w/-]+\.[a-z]+$/.test(path)) return fail(404);
    try {
      let body = config;
      if (path !== 'config.js') {
        const file = await realpath(join(root,path));
        if (!file.startsWith(root+sep)) return fail(404);
        body = await readFile(file);
      }
      res.writeHead(200,{'Content-Type':type});
      res.end(req.method==='HEAD' ? undefined : body);
    } catch { fail(404); }
  });
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.PORT || 8145);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    console.error('Choose a PORT between 1 and 65535.');
    process.exit(1);
  }
  const provider = await loadProvider().catch(error=>{
    console.error('AI disabled. '+error.message);
    return null;
  });
  const app = createApp(provider && {
    name:provider.name,
    async generate(messages,signal) {
      try {
        return await provider.generate(messages,signal);
      } catch (error) {
        if (!signal.aborted) console.error('AI request failed.', requestError(error.status));
        throw error;
      }
    }
  });
  app.on('error',error=>{
    console.error('Cannot start OpenWorkfolio on port '+port+' ('+error.code+').');
    process.exitCode = 1;
  });
  app.listen(port,'127.0.0.1',()=>{
    console.log('OpenWorkfolio  http://127.0.0.1:'+port+'/');
    console.log(provider ? 'AI provider    '+provider.name : 'AI is off. To enable it, stop the server and run npm run setup.');
  });
}
