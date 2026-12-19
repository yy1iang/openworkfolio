// Optional release-time provisioning. Never run during local tests or Pages builds.
import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';

const name='openworkfolio-ai';
export async function provision(config,request=fetch) {
  const {CLOUDFLARE_ACCOUNT_ID:id,CLOUDFLARE_API_TOKEN:token,SITE_ORIGIN:site,WORKERS_FREE_CONFIRMED:confirmed}=config;
  if (confirmed!=='yes') throw Error('Confirm Workers Free in the dashboard first. Paid plans can incur overages.');
  if (!/^[a-f0-9]{32}$/i.test(id||'') || !token) throw Error('Missing Cloudflare account ID or API token.');
  if (!/^https:\/\/[a-z0-9-]+\.github\.io$/.test(site||'')) throw Error('Set SITE_ORIGIN to https://OWNER.github.io in lowercase without a path.');
  const base='https://api.cloudflare.com/client/v4/accounts/'+id+'/workers/';
  async function api(path,method='GET',body) {
    const headers={Authorization:'Bearer '+token};
    if (typeof body==='string') headers['Content-Type']='application/json';
    const response=await request(base+path,{method,headers,body,redirect:'error'});
    const data=await response.json();
    if (!response.ok || !data.success) throw Error('Cloudflare '+method+' '+path+' failed ('+response.status+'). Check account permissions and bindings.');
    return data.result;
  }
  const {subdomain}=await api('subdomain');
  if (!subdomain) throw Error('Create a workers.dev subdomain in Cloudflare first.');
  const scripts=await api('scripts');
  if (scripts.some(s=>s.id===name) && config.UPDATE_OPENWORKFOLIO!=='yes') {
    throw Error('Worker already exists. Verify ownership before explicitly opting into an update.');
  }
  const metadata={
    main_module:'index.mjs',compatibility_date:'2026-12-12',
    observability:{enabled:false},
    bindings:[
      {type:'ai',name:'AI'},
      {type:'plain_text',name:'SITE_ORIGIN',text:site},
      {type:'ratelimit',name:'LIMITER',namespace_id:'7420691',simple:{limit:4,period:60}}
    ]
  };
  const form=new FormData();
  form.set('metadata',JSON.stringify(metadata));
  const source=await readFile(new URL('./index.mjs',import.meta.url));
  form.set('index.mjs',new Blob([source],{type:'application/javascript+module'}),'index.mjs');
  await api('scripts/'+name,'PUT',form);
  await api('scripts/'+name+'/subdomain','POST',JSON.stringify({enabled:true,previews_enabled:false}));
  return 'https://'+name+'.'+subdomain+'.workers.dev/edit';
}
if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  console.log(await provision(process.env));
}
