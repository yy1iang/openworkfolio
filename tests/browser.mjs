// Runs against an isolated WebDriver and a local nested Pages path only.
import {createServer} from 'node:http';
import {readFile,writeFile} from 'node:fs/promises';
import {extname} from 'node:path';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {randomUUID} from 'node:crypto';
import worker from '../worker/index.mjs';

const wd='http://127.0.0.1:'+(process.env.DRIVER_PORT||4476);
const requests=[],payloads=[],models=[];
let allowAI=true, holdResponse;
const api=createServer(async(req,res)=>{
  requests.push(req.url);
  if(req.url==='/edit'){
    const chunks=[];
    for await (const chunk of req) chunks.push(chunk);
    const request=new Request(apiOrigin+'/edit',{method:req.method,headers:req.headers,body:chunks.length?Buffer.concat(chunks):undefined});
    const reply=await worker.fetch(request,{SITE_ORIGIN:origin,LIMITER:{limit:async()=>({success:allowAI})},
      AI:{run:async(model,input)=>{models.push(model);payloads.push(JSON.parse(input.messages[1].content));return {response:'Edited locally.'};}}});
    if(holdResponse) await holdResponse.promise;
    res.writeHead(reply.status,Object.fromEntries(reply.headers));
    res.end(await reply.text());return;
  }
  res.writeHead(404);res.end();
});
await new Promise(resolve=>api.listen(0,'127.0.0.1',resolve));
const apiOrigin='http://127.0.0.1:'+api.address().port;
let connected=true;
const app=createServer(async(req,res)=>{
  requests.push(req.url);
  if(req.url==='/leave'){res.end('Left');return;}
  const path=req.url.slice('/openworkfolio/'.length)||'index.html';
  if(!req.url.startsWith('/openworkfolio/')|| !/^[\w./-]+$/.test(path)||path.includes('..')){res.writeHead(404);res.end();return;}
  try {
    let body=await readFile(new URL('../docs/'+path,import.meta.url));
    if(connected && path==='index.html') body=body.toString().replace("connect-src 'self'","connect-src 'self' "+apiOrigin);
    if(connected && path==='config.js') body='export const workerURL="'+apiOrigin+'/edit"; export const providerName="Test provider";';
    res.setHeader('Content-Type',({'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css','.ttf':'font/ttf','.svg':'image/svg+xml'})[extname(path)]||'text/plain');
    res.end(body);
  }catch{res.writeHead(404);res.end();}
});
await new Promise(resolve=>app.listen(0,'127.0.0.1',resolve));
const origin='http://127.0.0.1:'+app.address().port;
let session='';
async function drive(path,data,method=data?'POST':'GET'){
  const res=await fetch(wd+session+path,{method,body:data?JSON.stringify(data):undefined,headers:{'Content-Type':'application/json'}});
  const {value}=await res.json();
  if (!res.ok) throw Error(value.message);
  return value;
}
const js=(script,...args)=>drive('/execute/sync',{script,args});
const wait=async expr=>{
  for(let i=0;i<180;i++){
    if(await js('return !!('+expr+')'))return;
    await new Promise(r=>setTimeout(r,100));
  }
  throw Error(expr);
};
const shot=async name=>{
  if(!process.env.SHOTS) return;
  await new Promise(r=>setTimeout(r,280));
  await writeFile(process.env.SHOTS+'/'+name+'.png',Buffer.from(await drive('/screenshot'),'base64'));
};
const reducedMotion=process.env.REDUCED_MOTION==='1';
const ready=()=>wait('document.querySelector("#preview svg") && document.fonts.status==="loaded"');
const termsReady=async()=>{
  await wait('document.querySelector("#terms")?.open');
  assert.ok(await js('return document.querySelector(".layout").getClientRects().length===0 && !document.querySelector("#preview svg,#form input")'));
};
const chooseStorage=async()=>{
  await termsReady();
  await js('document.getElementById("terms-accept").click()');
  await termsReady();
  assert.equal(await js('return document.activeElement.id'),'terms-title');
  assert.deepEqual(await js('return [...document.querySelectorAll(".storage-choice")].map(b=>b.id)'),['start-private','start-browser']);
};
const acceptTerms=async()=>{
  await chooseStorage();
  const fade=await js(`
    const terms=document.getElementById('terms');
    const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
    const choose=document.getElementById('start-private');
    choose.click();
    if (reduced) return !terms.open;
    const motion=terms.getAnimations().find(a=>a.animationName==='terms-out');
    if (!motion) return false;
    choose.click();
    terms.dispatchEvent(new Event('cancel',{cancelable:true}));
    return terms.open && terms.inert && motion.effect.getKeyframes().at(-1).opacity==='0';
  `);
  assert.ok(fade,'Private entry fades once, or closes immediately with reduced motion');
  await wait('!document.getElementById("terms").open');
  assert.equal(await js('return document.activeElement.id'),'files');
  await ready();
};
const checkVersion=async()=>{
  const label=await js(`const badge=document.querySelector('#files .wordmark + .edition + #app-version');
    const rect=badge.getBoundingClientRect();
    const storage=document.getElementById('save-indicator').getBoundingClientRect();
    const actions=document.querySelector('.actions').getBoundingClientRect();
    return {text:badge.textContent,visible:rect.width>0 && rect.height>0 &&
      rect.left>=badge.previousElementSibling.getBoundingClientRect().right &&
      rect.right<=storage.left && (storage.right<=actions.left || storage.bottom<=actions.top)};`);
  assert.match(label.text,/^v\d+\.\d+\.\d+$/);
  assert.ok(label.visible);
};
const sizes=(width,height)=>drive('/window/rect',{width,height});
try{
  session='/session/'+(await drive('/session',{capabilities:{alwaysMatch:{browserName:'firefox','moz:firefoxOptions':{args:['-headless'],prefs:{'intl.accept_languages':'en-US','ui.prefersReducedMotion':reducedMotion?1:0}}}}})).sessionId;
  assert.equal(await js("return matchMedia('(prefers-reduced-motion: reduce)').matches"),reducedMotion);
  await sizes(1540,1150);
  await drive('/url',{url:origin+'/openworkfolio/'});
  await termsReady();
  assert.match(await js('return document.querySelector("#terms-content").textContent'), /Test provider/);
  assert.equal(await js('return document.activeElement.id'),'terms-title');
  const clauses=()=>js('return [...document.querySelectorAll("#terms-content section p")].map(p=>p.textContent)');
  assert.deepEqual(await clauses(),[
    'OpenWorkfolio Lite does not store your CV on cloud servers.',
    'When you use AI features, the content you submit is uploaded to Test provider for processing.'
  ]);
  await shot('Terms');
  await js('document.getElementById("terms-language").click()');
  assert.equal(await js('return document.documentElement.lang'), 'zh-CN');
  assert.equal(await js('return document.querySelector("#terms-title").textContent'),'使用条款');
  assert.deepEqual(await clauses(),[
    'OpenWorkfolio Lite 不会将您的简历保存在云端。',
    '使用 AI 功能时，您提交的内容会上传至 Test provider 进行处理。'
  ]);
  await shot('TermsChinese');
  await chooseStorage();
  assert.match(await js('return document.querySelector("#terms-content").textContent'), /私密模式.*内存.*浏览器缓存.*仅保存在此浏览器中/);
  await shot('ChooseStorage');
  await js('document.getElementById("terms").dispatchEvent(new Event("cancel",{cancelable:true}))');
  assert.equal(await js('return document.getElementById("terms-title").textContent'),'使用条款');
  await chooseStorage();
  await js('document.getElementById("terms-language").click()');
  assert.match(await js('return document.querySelector("#terms-content").textContent'), /Private mode.*memory.*Browser cache/);
  await js('document.getElementById("terms-language").click();document.getElementById("terms-decline").click()');
  assert.equal(await js('return document.getElementById("terms-title").textContent'),'使用条款');
  await js('document.getElementById("terms-decline").click()');
  assert.ok(await js('return !document.getElementById("terms").open && document.activeElement.id==="terms-return" && !document.querySelector(".layout").clientWidth'));
  await js('document.getElementById("terms-return").click();document.getElementById("terms-language").click()');
  await termsReady();
  await drive('/actions',{actions:[{type:'key',id:'keyboard',actions:[{type:'keyDown',value:'\uE00C'},{type:'keyUp',value:'\uE00C'}]}]});
  await wait('document.activeElement.id==="terms-return"');
  assert.equal(await js('return localStorage.length+sessionStorage.length+document.cookie.length'),0);
  assert.deepEqual(await drive('/execute/async',{script:'const done=arguments[0]; indexedDB.databases().then(done)',args:[]}),[]);
  assert.equal(payloads.length,0);
  await js('document.getElementById("terms-return").click()');
  await acceptTerms();
  await js('document.getElementById("btn-account-menu").click();document.getElementById("open-terms").click()');
  assert.ok(await js('return document.getElementById("terms").open && document.getElementById("terms-decline").hidden'));
  await js('document.getElementById("terms-accept").click()');
  assert.ok(await js('return !document.querySelector("#terms").open && document.activeElement.id==="btn-account-menu"'));
  console.log('Terms passed: first visit, bilingual copy, decline, Escape, no storage, acceptance transition and review');
  await js(`window.inputFor=key=>document.querySelector('#form [data-src="'+key+'"] input, #form [data-src="'+key+'"] .rich-input');`);
  await ready();
  await js('document.getElementById("btn-export-menu").click()');
  await new Promise(r=>setTimeout(r,300));
  await checkVersion();
  await shot('Export');
  await js('document.getElementById("btn-export-menu").click()');
  assert.equal(await js('return document.querySelectorAll(".outline-pill").length'),6);
  assert.ok(await js('return document.querySelectorAll(".rich-toolbar .rich-btn").length>10'));
  await js('document.getElementById("btn-form-toggle").click()');
  assert.ok(await js('return document.body.classList.contains("form-collapsed")'));
  await js(`document.querySelector('#preview [data-src="basics.name"]').dispatchEvent(new MouseEvent('click',{bubbles:true}));`);
  assert.ok(await js('return document.activeElement===inputFor("basics.name") && !document.body.classList.contains("form-collapsed")'));
  await js(`document.querySelector('[data-zoom="1.25"]').click();`);
  assert.ok(await js('return document.querySelector(".page").style.width.endsWith("px")'));
  await js(`document.querySelector('[data-zoom="fit"]').click();`);
  await new Promise(r=>setTimeout(r,300));
  assert.equal(await js('return document.querySelectorAll("#preview svg").length'),1);
  await js('document.getElementById("tab-design").click()');
  assert.equal(await js('return document.querySelectorAll(".template-card").length'),5);
  await shot('Design');
  await js('document.getElementById("btn-theme").click()');
  await shot('Dark');
  await js('document.getElementById("btn-theme").click()');
  await js('document.getElementById("btn-language").click();document.getElementById("tab-content").click()');
  await ready();
  // A workspace switch must not translate even the untouched example.
  const firstTitle=()=>js('return document.querySelector(".section-head .section-title").value');
  const rename=async(title,selector='.section-head .rename-section')=>{
    await js('document.querySelector(arguments[0]).click()',selector);
    assert.ok(await js('const f=document.activeElement;return f.matches(".section-title") && f.selectionStart===0 && f.selectionEnd===f.value.length'));
    await js('const f=document.activeElement;f.value=arguments[0];f.dispatchEvent(new Event("input",{bubbles:true}))',title);
  };
  assert.equal(await firstTitle(),'Experience');
  assert.equal(await js('return inputFor("basics.name").value'),'Alex Chen');
  assert.equal(await js('return document.documentElement.lang'),'zh-CN');
  await shot('Chinese');
  await rename('Career history');
  assert.match(await js('return document.querySelector(".outline-pill[draggable]").textContent'),/Career history/);
  await js('document.querySelector(".section-head").scrollIntoView({block:"start"})');
  await shot('Rename');
  await js('document.getElementById("save-indicator").click()');
  assert.match(await js('return document.getElementById("modal").textContent'),/保存在此浏览器/);
  await shot('ChineseStorage');
  await js('document.querySelector("#modal button").click()');
  await js('document.getElementById("btn-language").click();document.getElementById("tab-design").click()');
  assert.equal(await firstTitle(),'Career history');
  // Changing the language can rebuild the toolbar before the debounced history update.
  await wait('!document.getElementById("btn-undo").disabled');
  await js('document.getElementById("btn-undo").click()');
  assert.equal(await firstTitle(),'Experience');
  await js('document.getElementById("btn-redo").click()');
  assert.equal(await firstTitle(),'Career history');
  for(let n=0;n<5;n++){
    await js('document.querySelectorAll(".template-card")[arguments[0]].click()',n);
    assert.ok(await js('return document.querySelector("#preview svg").textContent.includes("Alex Chen")'));
    assert.match(await js('return document.getElementById("preview").textContent'),/career history/i);
    if (await js(`return !!document.querySelector('[data-src="basics.contactTitle"].section-title')`)) {
      await js('document.getElementById("tab-content").click()');
      await rename('联系方式','.panel-body-content > .section-name .rename-section');
      assert.match(await js('return document.getElementById("preview").textContent'),/联系方式/);
      await js('document.getElementById("tab-design").click()');
    }
  }
  await js('document.getElementById("btn-language").click();document.getElementById("btn-sample").click();document.getElementById("dialog-confirm").click()');
  await ready();
  const exportPDF=()=>drive('/execute/async',{script:`
    const done=arguments[0];
    const make=URL.createObjectURL;
    URL.createObjectURL=blob=>{
      URL.createObjectURL=make;
      const reader=new FileReader();
      reader.onload=()=>done(reader.result.split(',')[1]);
      reader.readAsDataURL(blob);
      return make.call(URL,blob);
    };
    HTMLAnchorElement.prototype.click=()=>{};
    document.getElementById('btn-pdf').click();`,args:[]});
  assert.equal(await firstTitle(),'工作经历');
  await rename('职业履历');
  await js('document.getElementById("btn-language").click()');
  assert.equal(await firstTitle(),'职业履历');
  const bytes=await exportPDF();
  for(const [id,signature] of [['docx','UEsD'],['eps','JSFQ'],['png','iVBO'],['svg','PHN2']]){
    const output=await drive('/execute/async',{script:`
      const done=arguments[1], make=URL.createObjectURL;
      URL.createObjectURL=blob=>{
        if (arguments[0]==='png' && blob.type==='image/svg+xml') return make.call(URL,blob);
        URL.createObjectURL=make;
        const reader=new FileReader();
        reader.onload=()=>done(reader.result.split(',')[1].slice(0,4));
        reader.readAsDataURL(blob);
        return make.call(URL,blob);
      };
      document.getElementById('btn-'+arguments[0]).click();`,args:[id]});
    assert.equal(output,signature,id);
  }
  const pdf=tmpdir()+'/'+randomUUID()+'.pdf';
  await writeFile(pdf,Buffer.from(bytes,'base64'));
  const pdfText=execFileSync('pdftotext',[pdf,'-'],{encoding:'utf8'}).replace(/\s/g,'');
  assert.match(pdfText,/陈思远/);
  assert.match(pdfText,/职业履历/);
  const defaultFonts=execFileSync('pdffonts',[pdf],{encoding:'utf8'});
  assert.match(defaultFonts,/NotoSansSC-Regular/);
  assert.match(defaultFonts,/NotoSansSC-Bold/);
  assert.ok(!requests.some(url=>/fonts\/(IBMPlex|LXGW|NotoSerif)/.test(url)));
  console.log('Searchable Noto Sans SC PDF verified',pdf);
  await js("document.getElementById('tab-design').click()");
  assert.equal(await js("return document.getElementById('font-select-zh').value"),'zh-noto-sans');
  for (const [id,name,weight] of [
    ['zh-noto-serif','Noto Serif SC','Bold'],['zh-wenkai','LXGW WenKai','Medium'],
    ['sc','IBM Plex Sans SC','Bold'],['tc','IBM Plex Sans TC','Bold']
  ]) {
    await js(`const face=document.getElementById('font-select-zh');
      face.value=arguments[0];face.dispatchEvent(new Event('change'));`,id);
    await wait(`document.querySelector('#preview tspan[lang=zh]')?.getAttribute('font-family')?.startsWith("${name}")`);
    await ready();
    assert.equal(await js(`return [...document.fonts].filter(f=>f.family.replaceAll('"','')===arguments[0] && f.status==='loaded').length`,name),2);
    const input=Buffer.from(await exportPDF(),'base64');
    const fonts=execFileSync('pdffonts',['-'],{input,encoding:'utf8'});
    for(const suffix of ['Regular',weight]) assert.ok(fonts.includes(name.replaceAll(' ','')+'-'+suffix),fonts);
    const text=execFileSync('pdftotext',['-','-'],{input,encoding:'utf8'}).replace(/\s/g,'');
    assert.match(text,/陈思远/);
    assert.match(text,/职业履历/);
    console.log('Preview and searchable PDF verified',name);
  }
  await js("document.getElementById('tab-content').click()");
  await js(`window.edit=(id,value)=>{const field=inputFor(id);if (field.isContentEditable) field.textContent=value;else field.value=value;field.dispatchEvent(new Event('input',{bubbles:true}));};
    edit('basics.name','Private Draft');
    edit('basics.summary','Private Draft alex@example.com +86 138 0000 0000 Designed a dashboard.');
    document.querySelector('button[aria-label="AI polish"]').click();`);
  assert.equal(payloads.length,0);
  assert.match(await js('return document.querySelector("dialog").textContent'), /Test provider/);
  assert.equal(await js('return document.querySelector("dialog textarea").value.includes("Private Draft")'),false);
  const ring=()=>js(`const style=getComputedStyle(document.getElementById('modal'));
    return {animated:style.animationName==='polish-sweep',colorful:style.backgroundImage.includes('conic-gradient')};`);
  const idle={animated:false,colorful:false};
  assert.deepEqual(await ring(),idle);
  holdResponse=Promise.withResolvers();
  try {
    await js('document.querySelectorAll("dialog textarea")[1].value="UI design";document.getElementById("send").click()');
    assert.deepEqual(await ring(),{animated:!reducedMotion,colorful:true});
    await shot('Polishing');
  } finally {
    holdResponse.resolve();
    holdResponse=null;
  }
  await wait('document.querySelector("dialog textarea")?.value==="Edited locally."');
  assert.deepEqual(await ring(),idle);
  assert.equal(payloads.length,1);
  assert.deepEqual(Object.keys(payloads[0]).sort(),['job','text']);
  assert.equal(payloads[0].job,'UI design');
  assert.equal(models[0],'@cf/google/gemma-4-26b-a4b-it');
  assert.doesNotMatch(payloads[0].text,/Private|@|138/);
  assert.match(await js('return inputFor("basics.summary").textContent'),/Private Draft/);
  await js('document.querySelector("dialog .solid").click()');
  assert.equal(await js('return inputFor("basics.summary").textContent'),'Edited locally.');
  allowAI=false;
  await js(`document.querySelector('button[aria-label="AI polish"]').click();document.getElementById('send').click()`);
  await wait('document.querySelector("dialog").textContent.includes("AI limit reached")');
  assert.deepEqual(await ring(),idle);
  holdResponse=Promise.withResolvers();
  try {
    await js("document.getElementById('send').click()");
    assert.deepEqual(await ring(),{animated:!reducedMotion,colorful:true});
    await js('document.querySelector("dialog button").click()');
    assert.deepEqual(await ring(),idle);
  } finally {
    holdResponse.resolve();
    holdResponse=null;
  }
  console.log('AI polish ring verified during writing, after success, on error, retry and cancellation');
  assert.equal(payloads.length,1);
  assert.equal(await js('return inputFor("basics.summary").textContent'),'Edited locally.');
  assert.equal(await js('return localStorage.length+sessionStorage.length+document.cookie.length'),0);
  assert.ok(!requests.some(url=>url.includes('?')||url.includes('Private')||url.includes('/api/')));
  await js(`document.getElementById('files').click();
    URL.createObjectURL=blob=>{window.backup=blob;return 'blob:dummy';};
    document.getElementById('storage-save').click();`);
  const saved=await drive('/execute/async',{script:'const done=arguments[0];window.backup.text().then(done)',args:[]});
  assert.equal(JSON.parse(saved).basics.summary,'Edited locally.');
  assert.equal(JSON.parse(saved).sections[0].title,'职业履历');
  await js(`const backup=arguments[0];
    document.getElementById('files').click();
    HTMLInputElement.prototype.click=function(){
      const data=new DataTransfer();
      data.items.add(new File([backup],'synthetic.json',{type:'application/json'}));
      this.files=data.files;
      this.dispatchEvent(new Event('change'));
    };
    edit('basics.name','Overwritten');
    document.getElementById('btn-load').click();`,saved);
  await wait('!document.getElementById("dialog").hidden');
  await js('document.getElementById("dialog-confirm").click()');
  assert.equal(await js('return inputFor("basics.name").value'),'Private Draft');
  assert.equal(await firstTitle(),'职业履历');
  await js(`edit('basics.name','Undo me');document.getElementById('btn-undo').click()`);
  assert.equal(await js('return inputFor("basics.name").value'),'Private Draft');
  await js('document.getElementById("btn-redo").click()');
  assert.equal(await js('return inputFor("basics.name").value'),'Undo me');
  allowAI=true;
  await js(`document.getElementById('btn-tailor').click();document.getElementById('send').click();`);
  await wait('document.querySelector(".tailor-panel .solid")?.textContent.includes("Apply")');
  await js(`const suggestion=document.querySelector('.tailor-panel textarea'); suggestion.value='Tailored version';suggestion.dispatchEvent(new Event('input'));`);
  assert.equal(models[1],'@cf/google/gemma-4-26b-a4b-it');
  assert.ok(await js('return document.getElementById("preview").textContent.includes("Tailored version")'));
  assert.equal(await js('return inputFor("basics.summary").textContent'),'Edited locally.');
  await js('document.querySelector(".tailor-panel .solid").click()');
  assert.equal(await js('return inputFor("basics.summary").textContent'),'Tailored version');
  await js(`const target=inputFor("basics.summary");
    target.focus();
    const range=document.createRange();
    range.selectNodeContents(target);
    const sel=getSelection();sel.removeAllRanges();sel.addRange(range);
    document.querySelector('[data-src="basics.summary"] .rich-btn[title="Bold"]').click();`);
  assert.ok(await js('return !!inputFor("basics.summary").querySelector("b,strong")'));
  await js(`const pills=[...document.querySelectorAll('.outline-pill[draggable]')];
     const dt=new DataTransfer();
     for(const [node,name] of [[pills[0],'dragstart'],[pills[1],'dragover'],[pills[1],'drop']])
       node.dispatchEvent(new DragEvent(name,{bubbles:true,dataTransfer:dt}));`);
  assert.match(await js('return document.querySelector(".outline-pill[draggable]").textContent'),/项目经历/i);
  connected=false;
  await drive('/refresh',{});
  await acceptTerms();
  await js(`window.inputFor=key=>document.querySelector('#form [data-src="'+key+'"] input, #form [data-src="'+key+'"] .rich-input');`);
  await ready();
  assert.equal(await js('return inputFor("basics.name").value'),'Alex Chen');
  await shot('Editor');
  await js(`const canvas=document.createElement('canvas');
    canvas.width=300;canvas.height=400;
    canvas.getContext('2d').fillRect(0,0,150,200);
    canvas.toBlob(blob=>{
      const list=new DataTransfer();
      list.items.add(new File([blob],'synthetic.png',{type:'image/png'}));
      const picker=document.querySelector('.photo-field input[type=file]');
      picker.files=list.files;
      picker.dispatchEvent(new Event('change'));
    });`);
  await wait('document.querySelector(".photo-crop-panel .primary")');
  await js('document.querySelector(".photo-crop-panel .primary").click()');
  await wait('document.querySelector(".photo-thumb img")?.src.startsWith("data:image/jpeg")');
  await js('document.querySelector(".photo-field .danger").click()');
  assert.equal(await js('return document.querySelector(".photo-thumb img")'),null);

  await js(`document.querySelector('button[aria-label="AI polish"]').click()`);
  assert.match(await js('return document.querySelector("dialog").textContent'),/AI is off/);
  await js('document.querySelector("dialog button").click()');
  await js('document.querySelector(".library-save-cv").click();document.querySelector("dialog .primary").click()');
  assert.equal(await js('return document.querySelectorAll(".project-row").length'),1);
  await js('document.querySelector("dialog button").click();document.getElementById("btn-clear").click();document.getElementById("dialog-confirm").click()');
  assert.equal(await js('return inputFor("basics.name").value'),'');
  assert.ok(await js('return document.getElementById("btn-undo").disabled && document.getElementById("btn-redo").disabled'));
  await js('document.getElementById("btn-library").click()');
  assert.equal(await js('return document.querySelectorAll(".project-row").length'),0);
  await js('document.querySelector("dialog button").click();document.getElementById("btn-language").click();document.querySelector(".add-section .add-btn").click()');
  assert.equal(await js('return document.querySelectorAll(".item-card").length'),1);
  assert.equal(await firstTitle(),'Experience');
  assert.ok(await js('return document.activeElement.matches(".section-title")'));
  await rename('职业发展');
  await js('document.getElementById("btn-language").click()');
  assert.equal(await firstTitle(),'职业发展');
  console.log('Section names passed across workspace languages, all templates, undo, JSON and PDF');
  await js('document.getElementById("btn-sample").click();document.getElementById("dialog-confirm").click()');
  await ready();
  // No database access on a private visit, even after editing.
  const click = selector=>js('document.querySelector(arguments[0]).click()',selector);
  const mode = ()=>js('return document.getElementById("save-indicator").dataset.mode');
  const savedCV = ()=>wait('document.getElementById("save-indicator").dataset.state==="saved"');
  const setName = name=>js(`const field=document.querySelector('#form [data-src="basics.name"] input');
    field.value=arguments[0];field.dispatchEvent(new Event("input",{bubbles:true}));`,name);
  const nameValue = ()=>js(`return document.querySelector('#form [data-src="basics.name"] input').value`);
  const openGallery = async()=>{
    await click('#save-indicator');
    await wait('document.getElementById("browser-gallery")');
    await click('#browser-gallery');
    await wait('document.querySelector(".cv-grid")');
  };
  assert.equal(await mode(),'private');
  await rename('Work highlights');
  await setName('Browser CV');
  const databases=()=>drive('/execute/async',{script:'const done=arguments[0]; indexedDB.databases().then(items=>done(items.map(x=>x.name)))',args:[]});
  assert.deepEqual(await databases(),[]);
  await click('#save-indicator');
  await shot('Storage');
  await click('#save-browser');
  await savedCV();
  assert.equal(await mode(),'browser');
  await setName('First');
  await setName('First CV');
  await savedCV();
  await click('#btn-undo');
  await savedCV();
  await click('#btn-redo');
  await savedCV();
  await drive('/refresh',{});
  await acceptTerms();
  await ready();
  assert.equal(await mode(),'private');
  assert.equal(await nameValue(),'Alex Chen');
  await openGallery();
  assert.equal(await js('return document.querySelector(".cv-open strong").textContent'),'First CV');
  await wait('document.querySelector(".cv-open img")?.naturalWidth>0');
  await click('.cv-tile .row button');
  await wait('document.querySelectorAll(".cv-tile").length===2');
  await click('.cv-open');
  await click('#dialog-confirm');
  await savedCV();
  assert.equal(await nameValue(),'First CV');
  assert.equal(await firstTitle(),'Work highlights');
  await setName('Second CV');
  await savedCV();
  await openGallery();
  await shot('Gallery');
  assert.deepEqual(await js('return [...document.querySelectorAll(".cv-open strong")].map(s=>s.textContent)'),['Second CV','First CV']);
  await click('.cv-tile .danger');
  await click('#delete-confirm');
  await wait('document.querySelectorAll(".cv-tile").length===1');
  assert.equal(await mode(),'private');
  await click('#browser-new');
  await click('#dialog-confirm');
  await savedCV();
  await setName('Another CV');
  await savedCV();
  await click('#save-indicator');
  await click('#use-private');
  await setName('Never stored');
  await openGallery();
  assert.deepEqual(await js('return [...document.querySelectorAll(".cv-open strong")].map(s=>s.textContent)'),['Another CV','First CV']);
  await click('#modal button');
  await click('#save-indicator');
  await click('#erase-data');
  await click('#erase-confirm');
  await wait('!document.getElementById("modal").open');
  assert.equal(await nameValue(),'');
  assert.equal(await mode(),'private');
  await openGallery();
  assert.equal(await js('return document.querySelectorAll(".cv-tile").length'),0);
  await click('#modal button');
  // Two connections may edit the same browser CV. Reject stale updates/deletes and
  // never resurrect a record after another tab has cleared the gallery.
  const collisions=await drive('/execute/async',{script:`
    const done=arguments[0];
    import('./storage.js').then(async ({browserStore})=>{
      const a=browserStore(),b=browserStore();
      const first=await a.create('first');
      const stale=(await b.list())[0];
      const second=await a.save(first,'next');
      const attempts=[];
      for(const action of [()=>b.save(stale,'stale'),()=>b.remove(stale)]){
        try {await action();attempts.push('bad');} catch(e){attempts.push(e.message);}
      }
      attempts.push((await a.list())[0].data);
      await b.clear();
      try {await a.save(second,'stale');} catch(e){attempts.push(e.message);}
      attempts.push((await a.list()).length);
      a.disconnect();b.disconnect();done(attempts);
    }).catch(e=>done(e.message));`,args:[]});
  assert.deepEqual(collisions,['conflict','conflict','next','conflict',0]);
  // Firefox has no native writable picker. Exercise a round-trip using the downloaded file.
  await setName('Manual file');
  await js('URL.createObjectURL=blob=>{window.savedFile=blob;return "blob:test"}');
  await click('#save-indicator');
  await click('#save-file');
  assert.equal(await mode(),'file');
  const savedFile=await drive('/execute/async',{script:'const done=arguments[0];window.savedFile.text().then(done)',args:[]});
  assert.equal(JSON.parse(savedFile).basics.name,'Manual file');
  await click('#save-indicator');
  await click('#use-private');
  await setName('Private edit');
  await js(`const data=new DataTransfer();
    data.items.add(new File([arguments[0]],'sample.json',{type:'application/json'}));
    const picker=document.getElementById('storage-import');
    picker.files=data.files;
    picker.dispatchEvent(new Event('change'));`,savedFile);
  await wait('!document.getElementById("dialog").hidden');
  await click('#dialog-confirm');
  assert.equal(await mode(),'file');
  assert.equal(await nameValue(),'Manual file');
  assert.ok(!requests.some(url=>url.includes('Manual')||url.includes('Another')||url.includes('/api/')));
  await drive('/refresh',{});
  await acceptTerms();
  await ready();
  assert.equal(await mode(),'private');
  assert.equal(await nameValue(),'Alex Chen');
  const enterBrowser = async()=>{
    await chooseStorage();
    await click('#start-browser');
    await wait('!document.getElementById("terms").open');
    await ready();
    assert.equal(await mode(),'browser');
  };
  await drive('/refresh',{});
  await enterBrowser();
  await setName('Cached locally');
  await savedCV();
  await drive('/refresh',{});
  await enterBrowser();
  assert.equal(await nameValue(),'Cached locally');
  await click('#btn-new');
  await click('#dialog-confirm');
  await wait(`document.querySelector('#form [data-src="basics.name"] input').value===""`);
  assert.equal(await mode(),'browser');
  await setName('New browser CV');
  await savedCV();
  await openGallery();
  assert.deepEqual(await js('return [...document.querySelectorAll(".cv-open strong")].map(s=>s.textContent)'),['New browser CV','Cached locally']);
  await click('#modal button');
  await drive('/refresh',{});
  await acceptTerms();
  assert.equal(await mode(),'private');
  assert.equal(await nameValue(),'Alex Chen');
  await setName('Memory only');
  await drive('/refresh',{});
  await enterBrowser();
  assert.equal(await nameValue(),'New browser CV');
  await drive('/refresh',{});
  await chooseStorage();
  await js('Object.defineProperty(window,"indexedDB",{value:undefined})');
  await click('#start-browser');
  await wait('document.querySelector(".choice-status").textContent.includes("Try again")');
  await termsReady();
  await click('#start-private');
  await wait('!document.getElementById("terms").open');
  await ready();
  assert.equal(await mode(),'private');
  assert.ok(!requests.some(url=>url.includes('Cached')||url.includes('Memory')));
  console.log('Entry mode passed: browser resume, new CV, private isolation and unavailable storage');
  console.log('Storage passed: private, IndexedDB, thumbnails, copy, autosave, deletion, file fallback and reload');
  await js('document.getElementById("btn-tailor").click()');
  await shot('Tailor');
  await js('document.querySelector(".tailor-panel button").click()');
  await sizes(965,900);
  await checkVersion();
  await sizes(480,900);
  await new Promise(r=>setTimeout(r,300));
  assert.ok(await js('return document.getElementById("tab-preview").getBoundingClientRect().right <= innerWidth && document.getElementById("btn-account-menu").getBoundingClientRect().right<=innerWidth'));
  await checkVersion();
  await shot('Mobile');
  await click('#save-indicator');
  await shot('MobileStorage');
  await click('#modal button');
  await js('document.getElementById("tab-design").click()');
  assert.ok(await js('return document.querySelector(".template-card").getBoundingClientRect().width>0'));
  await js('document.getElementById("tab-preview").click()');
  assert.ok(await js('return document.querySelector(".preview-wrap").clientWidth>0 && document.documentElement.scrollWidth<=innerWidth'));
  await shot('MobilePreview');
  await click('#tab-content');
  await setName('Leave me');
  await drive('/url',{url:origin+'/leave'});
  await drive('/back',{});
  await acceptTerms();
  assert.notEqual(await js(`return document.querySelector('#form [data-src="basics.name"] input').value`),'Leave me');
  console.log('Firefox smoke tests passed, including refresh, navigation, mobile, AI consent and redaction');
}finally{
  if(session) await drive('',null,'DELETE').catch(()=>{});
  app.close();api.close();
}
