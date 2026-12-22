import test from 'node:test';
import assert from 'node:assert/strict';
import {readdir,readFile,mkdtemp} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {sample} from '../docs/sample.js';
import {buildDOCXBytes} from '../docs/core/render-docx.js';
import {empty,fromJSON,redact} from '../docs/model.js';
import {prepare} from '../scripts/configure.mjs';
import {provision} from '../worker/setup.mjs';
import worker from '../worker/index.mjs';

const origin='https://example.github.io';
const payload={text:'原型设计',job:'Product designer'};
const request=(input=payload,method='POST',site=origin,path='/edit')=>new Request('https://example.workers.dev'+path,{
  headers:{'Content-Type':'application/json',Origin:site},method,
  body:method==='POST'?(typeof input==='string'?input:JSON.stringify(input)):undefined
});
const env={SITE_ORIGIN:origin,LIMITER:{limit:async()=>({success:true})}};
test('Worker allows only explicit, bounded, same-site calls through the limiter',async()=>{
  let calls=0;
  const mock={...env,AI:{run:async(model,input)=>{
    calls++;
    assert.equal(model,'@cf/google/gemma-4-26b-a4b-it');
    assert.deepEqual(JSON.parse(input.messages[1].content),payload);
    return {response:' 改进原型设计 '};
  }}};
  for (const [r,status] of [
    [request({},'OPTIONS'),204],[request({},'GET'),405],[request(payload,'POST','https://other.github.io'),403],
    [request(payload,'POST','null'),403],[request(payload,'POST',origin,'/edit?name=A'),404],
    [request('bad'),400],[request('x'.repeat(20000)),400],[request({...payload,text:'x'.repeat(3001)}),400],
    [request({...payload,job:'x'.repeat(1801)}),400],[request({...payload,basics:{}}),400],
    [request({...payload,action:'rewrite'}),400],[request({...payload,action:null}),400],
    [request({...payload,model:'custom'}),400]
  ]) {
    const reply=await worker.fetch(r,mock);
    assert.equal(reply.status,status);
    if(status===403) assert.equal(reply.headers.get('access-control-allow-origin'),null);
  }
  assert.equal((await worker.fetch(request(),{...mock,LIMITER:{limit:async()=>({success:false})}})).status,429);
  assert.equal(calls,0);
  const response=await worker.fetch(request(),mock);
  assert.equal(response.headers.get('access-control-allow-origin'),origin);
  assert.equal(response.headers.get('cache-control'),'no-store');
  assert.deepEqual(await response.json(),{suggestion:'改进原型设计'});
  assert.equal(calls,1);
});
test('AI failure does not leak provider errors or user content',async()=>{
  const r=await worker.fetch(request(),{...env,AI:{run:()=>{throw Error(payload.text);}}});
  assert.equal(r.status,503);
  assert.equal(await r.text(),'');
});
test('JSON round trip, unsafe properties, field limits and contact masking',()=>{
  const cv=sample(true);
  const original=fromJSON(JSON.stringify(cv));
  assert.equal(original.basics.name,'陈思远');
  assert.deepEqual(original.sections[3].items,cv.sections[3].items);
  assert.equal(redact('陈思远 test@example.org 132 7777 8888 https://x.example',cv.basics),'[…] […] […] […]');
  cv.basics.photo='https://example.org/pixel';
  cv.meta.accent='" onclick="';
  cv.sections[0].items[0].fonts={evil:true};
  const clean=fromJSON(JSON.stringify(cv));
  assert.equal(clean.basics.photo,undefined);
  assert.equal(clean.meta.accent,'#0b7164');
  assert.equal(clean.sections[0].items[0].fonts,undefined);
  assert.throws(()=>fromJSON('{"basics":{},"sections":[{"type":"__proto__","items":[]}]}'));
  cv.basics.summary='x'.repeat(12001);
  assert.throws(()=>fromJSON(JSON.stringify(cv)));
});
test('Pro JSON backups preserve IBM Plex choices on the CV and individual fields',()=>{
  const cv = empty();
  cv.meta.cjkFont='zh-ibm-plex-sc';
  cv.basics.fieldFonts={summary:{zh:'zh-ibm-plex-tc'}};
  const imported=fromJSON(JSON.stringify(cv));
  assert.equal(imported.meta.cjkFont,'sc');
  assert.equal(imported.basics.fieldFonts.summary.zh,'tc');
});
test('Pages artifact contains only the static application and optional Worker URL',async()=>{
  const {version}=JSON.parse(await readFile(new URL('../package.json',import.meta.url),'utf8'));
  const root=await mkdtemp(join(tmpdir(),'owf-test-'));
  const endpoint='https://openworkfolio-ai.example.workers.dev/edit';
  for (const url of ['',endpoint]) {
    const dir=join(root,url?'connected':'standalone');
    await prepare(dir,url);
    const html=await readFile(join(dir,'index.html'),'utf8');
    assert.equal(html.includes('https://openworkfolio-ai.example.workers.dev'),!!url);
    assert.match(html,/class="edition">Lite<\/span>/);
    assert.ok(html.includes(`id="app-version">v${version}</span>`));
    if (url) {
      assert.ok(html.includes('./app.js?v='+version));
      assert.ok((await readFile(join(dir,'ai.js'),'utf8')).includes('./config.js?v='+version));
    }
    const files=await readdir(dir,{recursive:true});
    assert.ok(files.includes('fonts/LICENSE.txt'));
    for(const file of files) {
      assert.doesNotMatch(file,/worker\/|tests\/|\.env|\.cv-|server\.js|\.git\/|^data\//);
      if(file!=='storage.js' && /\.(js|html)$/.test(file)) assert.doesNotMatch(await readFile(join(dir,file),'utf8'),/indexedDB/);
      if(/\.(js|html)$/.test(file)) assert.doesNotMatch(await readFile(join(dir,file),'utf8'),/localStorage|sessionStorage|document\.cookie|\/api\/|CLOUDFLARE_API_TOKEN|serviceWorker/);
    }
  }
  await assert.rejects(prepare(join(root,'bad'),'https://evil.test/edit'));
});
test('Setup requires Free confirmation and guards existing Workers. No live requests.',async()=>{
  const config={CLOUDFLARE_ACCOUNT_ID:'1'.repeat(32),CLOUDFLARE_API_TOKEN:'fixture',SITE_ORIGIN:origin};
  let existing=true, writes=0;
  const mock=async(url,options)=>{
    const path=new URL(url).pathname.split('/workers/')[1];
    if(options.method==='GET') return Response.json({success:true,result:path==='subdomain'?{subdomain:'example'}:existing?[{id:'openworkfolio-ai'}]:[]});
    writes++;
    if(options.method==='PUT') {
      const data=JSON.parse(options.body.get('metadata'));
      assert.equal(data.bindings[0].type,'ai');
      assert.equal(data.bindings[1].text,origin);
      assert.equal(data.bindings[2].type,'ratelimit');
      assert.equal(data.observability.enabled,false);
      assert.ok(options.body.has(data.main_module));
    }
    return Response.json({success:true,result:{}});
  };
  await assert.rejects(provision(config,mock),/Free/);
  config.WORKERS_FREE_CONFIRMED='yes';
  await assert.rejects(provision(config,mock),/already exists/);
  assert.equal(writes,0);
  existing=false;
  assert.equal(await provision(config,mock),'https://openworkfolio-ai.example.workers.dev/edit');
  assert.equal(writes,2);
});

test('editor choices survive portable backup while invalid style data is ignored',()=>{
  const cv=sample(true);
  Object.assign(cv.meta,{label:'Senior',sidebarBg:'#112233',crimsonColor:'#bb5544'});
  cv.basics.summaryEnabled=false;
  cv.basics.fieldFonts={summary:{en:'serif',zh:'tc'}};
  cv.sections[0].items[0].fieldFonts={highlights:{en:'mono',zh:'sc'}};
  const doc=fromJSON(JSON.stringify(cv));
  assert.deepEqual(doc.meta,cv.meta);
  assert.equal(doc.basics.summaryEnabled,false);
  assert.deepEqual(doc.basics.fieldFonts,cv.basics.fieldFonts);
  assert.deepEqual(doc.sections[0].items[0].fieldFonts,cv.sections[0].items[0].fieldFonts);
  cv.basics.fieldFonts.summary={en:'url(https://example.org)',zh:'ABC'};
  cv.meta.sidebarBg='" onload="';
  const clean=fromJSON(JSON.stringify(cv));
  assert.equal(clean.basics.fieldFonts,undefined);
  assert.equal(clean.meta.sidebarBg,undefined);
});

test('Polish follows the selected field language and rejects an English translation of a Chinese field',async()=>{
  const prompts=[];
  const mock={...env,AI:{run:async(model,input)=>{
    prompts.push(input.messages[0].content);
    return {response:'Reviewed 12 reports.'};
  }}};
  assert.equal((await worker.fetch(request({action:'polish',text:'整理了12份用户反馈。',job:'Designer'}),mock)).status,502);
  assert.equal((await worker.fetch(request({action:'polish',text:'I reviewed 12 reports.',job:'设计师'}),mock)).status,200);
  assert.match(prompts[0],/用中文润色/);
  assert.match(prompts[1],/Do not translate text/);
  const translated={...env,AI:{run:async()=>({choices:[{message:{content:'为12个团队编写报告。'}}]})}};
  const response=await worker.fetch(request({action:'polish',text:'I prepared reports for 12 teams.',job:'产品经理'}),translated);
  assert.equal(response.status,502);
});

import {serializeCV, readCV, writeCV} from '../docs/storage.js';

test('file mode validates snapshots and refuses external changes',async()=>{
  const data=serializeCV(sample(true));
  assert.equal((await readCV(new Blob([data]))).doc.basics.name,'陈思远');
  await assert.rejects(readCV(new Blob(['bad'])));
  await assert.rejects(readCV(new Blob(['x'.repeat(2000001)])),/size/);
  const cv=sample(false);
  cv.basics.photo='invalid image';
  assert.throws(()=>serializeCV(cv),/size/);
  let contents='',staged,aborts=0;
  const handle={getFile:async()=>new Blob([contents]),createWritable:async({mode})=>{
    assert.equal(mode,'exclusive');
    return {write:async x=>{staged=x;},close:async()=>{contents=staged;},abort:async()=>{aborts++;}};
  }};
  await writeCV(handle,data);
  assert.equal(contents,data);
  const next=serializeCV(sample(false));
  await writeCV(handle,next,data);
  assert.equal(contents,next);
  contents='other edit';
  await assert.rejects(writeCV(handle,data,next),/conflict/);
  assert.equal(aborts,1);
  assert.equal(contents,'other edit');
});

test('Polish, Tailor and legacy requests always use Gemma 4 26B',async()=>{
  const gemma='@cf/google/gemma-4-26b-a4b-it';
  for (const [action,text,job] of [
    ['polish','Designed a dashboard for the 上海 team.','产品设计师'],
    ['polish','负责 React、TypeScript 和 PostgreSQL 开发。','Software engineer'],
    ['polish','統籌跨部門合作，改善客戶體驗。',''],
    ['tailor','整理用户反馈。',''],
    ['tailor','Reviewed applications.','Analyst'],
    ['tailor','Coordonné les activités de douze équipes.','Team lead'],
    [undefined,'Supported the design team.',''],
    [undefined,'整理用户反馈。',''],
    [undefined,'整理用户反馈。','Designer']
  ]) {
    const mock={...env,AI:{run:async(model,input)=>{
      assert.equal(model,gemma);
      assert.deepEqual(JSON.parse(input.messages[1].content),{text,job});
      if (text.startsWith('Coordonné')) assert.match(input.messages[0].content,/language of the original text/);
      assert.equal(input.max_completion_tokens,1200);
      assert.equal(input.chat_template_kwargs.enable_thinking,false);
      return {choices:[{finish_reason:'stop',message:{content:text,reasoning_content:'ignored'}}]};
    }}};
    const response=await worker.fetch(request({action,text,job}),mock);
    assert.equal(response.status,200);
    assert.equal(response.headers.get('X-OpenWorkfolio-Model'),gemma);
    assert.deepEqual(await response.json(),{suggestion:text});
  }
});
test('Polish rejects incomplete or refused model responses',async()=>{
  for (const choice of [
    {finish_reason:'length',message:{content:'partial'}},
    {message:{refusal:'declined',content:'incomplete'}},
    {message:{content:null,reasoning_content:'ignored'}}
  ]) {
    const mock={...env,AI:{run:async()=>({choices:[choice]})}};
    const response=await worker.fetch(request({action:'polish',text:'Drafted reports.',job:''}),mock);
    assert.equal(response.status,502);
    assert.equal(await response.text(),'');
  }
});

test('User headings survive JSON import and DOCX export with the existing title limit',()=>{
  const cv=sample(false);
  cv.sections[0].title='职业经历 & Consulting';
  cv.basics.contactTitle='联系方式';
  const copy=fromJSON(serializeCV(cv));
  assert.equal(copy.sections[0].title,cv.sections[0].title);
  assert.equal(copy.basics.contactTitle,cv.basics.contactTitle);
  assert.match(new TextDecoder().decode(buildDOCXBytes(copy)),/职业经历 &amp; CONSULTING/);
  cv.basics.contactTitle='X'.repeat(81);
  assert.throws(()=>fromJSON(JSON.stringify(cv)),/Invalid field/);
});

test('new CVs default to Noto Sans SC and backups preserve Chinese font selections',()=>{
  assert.equal(empty().meta.cjkFont,'zh-noto-sans');
  const cv=sample(true);
  assert.equal(cv.meta.cjkFont,'zh-noto-sans');
  for(const id of ['sc','tc','zh-noto-sans','zh-noto-serif','zh-wenkai']){
    cv.meta.cjkFont=id;
    cv.basics.fieldFonts={summary:{en:'',zh:id}};
    const restored=fromJSON(JSON.stringify(cv));
    assert.equal(restored.meta.cjkFont,id);
    assert.deepEqual(restored.basics.fieldFonts,cv.basics.fieldFonts);
  }
  cv.meta.cjkFont='zh-ibm-plex-sc';
  assert.equal(fromJSON(JSON.stringify(cv)).meta.cjkFont,'sc');
  cv.meta.cjkFont='unknown';
  assert.equal(fromJSON(JSON.stringify(cv)).meta.cjkFont,'zh-noto-sans');
});
