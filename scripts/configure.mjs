// Prepare an isolated Pages artifact. Tokens and the Worker source stay outside docs.
import {cp,readFile,writeFile,mkdir,readdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

export async function prepare(output,endpoint='') {
  if (endpoint && !/^https:\/\/openworkfolio-ai\.[a-z0-9-]+\.workers\.dev\/edit$/.test(endpoint)) {
    throw Error('WORKER_URL must be the OpenWorkfolio workers.dev HTTPS /edit endpoint.');
  }
  await mkdir(output);
  await cp(new URL('../docs/',import.meta.url),output,{recursive:true});
  const index=resolve(output,'index.html');
  const html=await readFile(index,'utf8');
  const policy="connect-src 'self'";
  if (!html.includes(policy)) throw Error('Missing connect-src policy');
  if (endpoint) {
    // Refresh the whole module graph together when Pages updates the Worker config.
    const {version}=JSON.parse(await readFile(new URL('../package.json',import.meta.url),'utf8'));
    const assetURL=path=>path+'?v='+version;
    await writeFile(index,html.replace(policy,policy+' '+new URL(endpoint).origin)
      .replace('./style.css',assetURL).replace('./app.js',assetURL));
    await writeFile(resolve(output,'config.js'),'export const workerURL = '+JSON.stringify(endpoint)+';\nexport const providerName = "Cloudflare Workers AI";\n');
    for (const file of await readdir(output,{recursive:true})) {
      if (!file.endsWith('.js')) continue;
      const path=resolve(output,file);
      const source=await readFile(path,'utf8');
      const updated=source.replace(/(\bfrom\s*['"])(\.{1,2}\/[^'"\s]+\.js)(?=['"])/g,(_,prefix,url)=>prefix+assetURL(url));
      if (source!==updated) await writeFile(path,updated);
    }
  }
}
if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  await prepare(process.argv[2] || '_site',process.env.WORKER_URL || '');
}
