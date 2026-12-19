import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createApp} from '../local/server.mjs';
import {createProvider,endpointFor,loadProvider} from '../local/ai.mjs';

async function listen(t, server) {
  await new Promise((resolve,reject)=>server.once('error',reject).listen(0,'127.0.0.1',resolve));
  t.after(()=>server.close());
  return 'http://127.0.0.1:'+server.address().port;
}

const key='test-private-key';
const messages=[{role:'system',content:'Edit.'},{role:'user',content:'Sample.'}];
const signal=new AbortController().signal;

test('No settings starts a private editor without an AI connection', async t=>{
  const provider=await loadProvider({},join(tmpdir(),'owf-missing-'+crypto.randomUUID()));
  assert.equal(provider,null);
  const site=await listen(t,createApp(provider));
  const config=await (await fetch(site+'/config.js')).text();
  assert.match(config,/workerURL = ""/);
  assert.doesNotMatch(config,/https?:/);
  assert.equal((await fetch(site+'/edit',{method:'POST'})).status,405);
});

test('Self-hosted Polish and Tailor send only confirmed fields and keep the key server-side',async t=>{
  const requests=[];
  const remote=await listen(t,createServer(async(req,res)=>{
    const chunks=[];
    for await (const part of req) chunks.push(part);
    requests.push({path:req.url,headers:req.headers,body:JSON.parse(Buffer.concat(chunks))});
    res.setHeader('Content-Type','application/json');
    res.end(JSON.stringify({choices:[{finish_reason:'stop',message:{content:'Edited.'}}]}));
  }));
  const provider=createProvider({provider:'Custom',baseURL:remote+'/v1/',model:'custom/name',apiKey:key});
  const site=await listen(t,createApp(provider));
  for(const path of ['/','/app.js','/core/editor.js','/fonts/IBMPlexSansSC-Regular.ttf','/mark.svg']){
    const response=await fetch(site+path);
    assert.equal(response.status,200,path);
    await response.body.cancel();
  }
  for(const path of ['/ai.local.json','/local/server.mjs','/.git/config','/..%2fai.local.json','/.env']){
    assert.equal((await fetch(site+path)).status,404);
  }
  const config=await (await fetch(site+'/config.js')).text();
  assert.ok(config.includes(new URL(remote).host));
  assert.ok(!config.includes(key));
  const route=config.match(/workerURL = "([^"]+)"/)[1];
  const post=(payload,origin=site)=>fetch(site+route,{
    method:'POST',headers:{'Content-Type':'application/json',Origin:origin},body:JSON.stringify(payload)
  });
  const input={text:'Draft.',job:'Analyst'};
  assert.equal((await post(input,'https://example.org')).status,403);
  assert.equal((await post({...input,model:'other'})).status,400);
  assert.equal((await post({...input,text:'a'.repeat(19000)})).status,400);
  assert.equal(requests.length,0);
  for(const action of ['polish','tailor']){
    const reply=await post({...input,action});
    assert.equal(reply.status,200);
    assert.equal(reply.headers.get('cache-control'),'no-store');
    assert.equal(reply.headers.get('X-OpenWorkfolio-Model'),null);
    assert.deepEqual(await reply.json(),{suggestion:'Edited.'});
    const {path,headers,body}=requests.at(-1);
    assert.equal(headers.authorization,'Bearer '+key);
    assert.equal(path,'/v1/chat/completions');
    assert.equal(body.model,'custom/name');
    assert.deepEqual(JSON.parse(body.messages[1].content),input);
  }
  assert.equal(requests.length,2);
  const restarted=await listen(t,createApp(provider));
  assert.equal((await fetch(restarted+route,{method:'POST',headers:{Origin:restarted}})).status,405);
  assert.equal(requests.length,2);
});

test('Provider presets use their own endpoints and authentication conventions',async()=>{
  const urls={
    OpenAI:'https://api.openai.com/v1/chat/completions',
    OpenRouter:'https://openrouter.ai/api/v1/chat/completions',
    DeepSeek:'https://api.deepseek.com/chat/completions',
    Gemini:'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',
    Ollama:'http://127.0.0.1:11434/v1/chat/completions',
    Anthropic:'https://api.anthropic.com/v1/messages'
  };
  for(const [provider,url] of Object.entries(urls)){
    const client=createProvider({provider,model:'my-model',apiKey:provider==='Ollama'?'':key},async(endpoint,options)=>{
      assert.equal(endpoint.href,url);
      assert.equal(options.redirect,'error');
      const body=JSON.parse(options.body);
      assert.equal(body.model,'my-model');
      if(provider==='Anthropic'){
        assert.equal(options.headers['x-api-key'],key);
        assert.equal(body.system,'Edit.');
        assert.deepEqual(body.messages,messages.slice(1));
        return Response.json({stop_reason:'end_turn',content:[{type:'thinking',thinking:'skip'},{type:'text',text:'Done.'}]});
      }
      assert.equal(options.headers.Authorization,provider==='Ollama'?undefined:'Bearer '+key);
      assert.deepEqual(body.messages,messages);
      return Response.json({choices:[{message:{content:'Done.'}}]});
    });
    assert.equal(await client.generate(messages,signal),'Done.');
  }
  assert.equal(endpointFor('Custom',urls.OpenAI).href,urls.OpenAI);
  for(const bad of ['http://example.com/v1','https://user:pass@example.com','https://a.test/?token=secret','file:///tmp/test']) {
    assert.throws(()=>endpointFor('Custom',bad));
  }
});

test('Settings stay isolated across provider changes and support disabling AI',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'owf-config-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const file=join(dir,'ai.local.json');
  await writeFile(file,JSON.stringify({provider:'OpenAI',model:'example',apiKey:key}));
  assert.equal((await loadProvider({},file)).name,'OpenAI');
  await assert.rejects(loadProvider({OWF_PROVIDER:'DeepSeek',OWF_MODEL:'other'},file),/API key/);
  assert.equal((await loadProvider({OWF_PROVIDER:'Ollama',OWF_MODEL:'offline'},file)).name,'Ollama');
  await writeFile(file,'{"provider":"Off"}');
  assert.equal(await loadProvider({},file),null);
});

test('No provider errors, incomplete suggestions or credentials reach the editor',async t=>{
  const settings={provider:'OpenAI',model:'test',apiKey:key};
  for(const [status,expected] of [[401,503],[429,429],[200,502]]){
    const provider=createProvider(settings,async()=>Response.json({
      error:key,choices:[{finish_reason:'length',message:{content:key}}]
    },{status}));
    const site=await listen(t,createApp(provider));
    const config=await (await fetch(site+'/config.js')).text();
    const path=config.match(/workerURL = "([^"]+)"/)[1];
    const response=await fetch(site+path,{method:'POST',headers:{Origin:site,'Content-Type':'application/json'},
      body:JSON.stringify({text:'Draft.',job:''})});
    assert.equal(response.status,expected);
    assert.equal(await response.text(),'');
  }
});
