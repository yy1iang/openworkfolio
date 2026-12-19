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
const requests=[],payloads=[];
let allowAI=true;
const api=createServer(async(req,res)=>{
  requests.push(req.url);
  if(req.url==='/edit'){
    const chunks=[];
    for await (const chunk of req) chunks.push(chunk);
    const request=new Request(apiOrigin+'/edit',{method:req.method,headers:req.headers,body:chunks.length?Buffer.concat(chunks):undefined});
    const reply=await worker.fetch(request,{SITE_ORIGIN:origin,LIMITER:{limit:async()=>({success:allowAI})},
      AI:{run:async(model,input)=>{payloads.push(JSON.parse(input.messages[1].content));return {response:'Edited locally.'};}}});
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
  const path=req.url.slice('/OpenWorkfolio/'.length)||'index.html';
  if(!req.url.startsWith('/OpenWorkfolio/')|| !/^[\w./-]+$/.test(path)||path.includes('..')){res.writeHead(404);res.end();return;}
  try {
    let body=await readFile(new URL('../docs/'+path,import.meta.url));
    if(connected && path==='index.html') body=body.toString().replace("connect-src 'self'","connect-src 'self' "+apiOrigin);
    if(connected && path==='config.js') body='export const workerURL="'+apiOrigin+'/edit";';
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
const ready=()=>wait('document.querySelector("#preview svg") && document.fonts.status==="loaded"');
const sizes=(width,height)=>drive('/window/rect',{width,height});
try{
  session='/session/'+(await drive('/session',{capabilities:{alwaysMatch:{browserName:'firefox','moz:firefoxOptions':{args:['-headless'],prefs:{'intl.accept_languages':'en-US'}}}}})).sessionId;
  await sizes(1540,1150);
  await drive('/url',{url:origin+'/OpenWorkfolio/'});
  await js(`window.inputFor=key=>document.querySelector('#form [data-src="'+key+'"] input, #form [data-src="'+key+'"] .rich-input');`);
  await ready();
  await js('document.getElementById("btn-export-menu").click()');
  await new Promise(r=>setTimeout(r,300));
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
  await shot('Chinese');
  await js('document.getElementById("btn-language").click();document.getElementById("tab-design").click()');
  for(let n=0;n<5;n++){
    await js('document.querySelectorAll(".template-card")[arguments[0]].click()',n);
    assert.ok(await js('return document.querySelector("#preview svg").textContent.includes("Alex Chen")'));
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
  assert.match(execFileSync('pdftotext',[pdf,'-'],{encoding:'utf8'}).replace(/\s/g,''),/陈思远/);
  assert.match(execFileSync('pdffonts',[pdf],{encoding:'utf8'}),/IBMPlexSansSC/);
  console.log('Searchable PDF verified',pdf);
  await js(`document.getElementById('tab-design').click();
    const face=document.getElementById('font-select-zh');face.value='tc';face.dispatchEvent(new Event('change'));
    document.getElementById('tab-content').click();`);
  await ready();
  const tc=await exportPDF();
  assert.match(execFileSync('pdffonts',['-'],{input:Buffer.from(tc,'base64'),encoding:'utf8'}),/IBMPlexSansTC/);
  await js(`document.getElementById('btn-language').click();
    window.edit=(id,value)=>{const field=inputFor(id);if (field.isContentEditable) field.textContent=value;else field.value=value;field.dispatchEvent(new Event('input',{bubbles:true}));};
    edit('basics.name','Private Draft');
    edit('basics.summary','Private Draft alex@example.com +86 138 0000 0000 Designed a dashboard.');
    document.querySelector('button[aria-label="AI polish"]').click();`);
  assert.equal(payloads.length,0);
  assert.equal(await js('return document.querySelector("dialog textarea").value.includes("Private Draft")'),false);
  await js('document.querySelectorAll("dialog textarea")[1].value="UI design";document.getElementById("send").click()');
  await wait('document.querySelector("dialog textarea")?.value==="Edited locally."');
  assert.equal(payloads.length,1);
  assert.deepEqual(Object.keys(payloads[0]).sort(),['job','text']);
  assert.equal(payloads[0].job,'UI design');
  assert.doesNotMatch(payloads[0].text,/Private|@|138/);
  assert.match(await js('return inputFor("basics.summary").textContent'),/Private Draft/);
  await js('document.querySelector("dialog .solid").click()');
  assert.equal(await js('return inputFor("basics.summary").textContent'),'Edited locally.');
  allowAI=false;
  await js(`document.querySelector('button[aria-label="AI polish"]').click();document.getElementById('send').click()`);
  await wait('document.querySelector("dialog").textContent.includes("AI limit reached")');
  await js('document.querySelector("dialog button").click()');
  assert.equal(payloads.length,1);
  assert.equal(await js('return inputFor("basics.summary").textContent'),'Edited locally.');
  assert.equal(await js('return localStorage.length+sessionStorage.length+document.cookie.length'),0);
  assert.ok(!requests.some(url=>url.includes('?')||url.includes('Private')||url.includes('/api/')));
  await js(`document.getElementById('files').click();
    URL.createObjectURL=blob=>{window.backup=blob;return 'blob:dummy';};
    document.getElementById('btn-backup').click();`);
  const saved=await drive('/execute/async',{script:'const done=arguments[0];window.backup.text().then(done)',args:[]});
  assert.equal(JSON.parse(saved).basics.summary,'Edited locally.');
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
  await js(`edit('basics.name','Undo me');document.getElementById('btn-undo').click()`);
  assert.equal(await js('return inputFor("basics.name").value'),'Private Draft');
  await js('document.getElementById("btn-redo").click()');
  assert.equal(await js('return inputFor("basics.name").value'),'Undo me');
  allowAI=true;
  await js(`document.getElementById('btn-tailor').click();document.getElementById('send').click();`);
  await wait('document.querySelector(".tailor-panel .solid")?.textContent.includes("Apply")');
  await js(`const suggestion=document.querySelector('.tailor-panel textarea'); suggestion.value='Tailored version';suggestion.dispatchEvent(new Event('input'));`);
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
  assert.match(await js('return document.querySelector("dialog").textContent'),/no Cloudflare Worker/);
  await js('document.querySelector("dialog button").click()');
  await js('document.querySelector(".library-save-cv").click();document.querySelector("dialog .primary").click()');
  assert.equal(await js('return document.querySelectorAll(".project-row").length'),1);
  await js('document.querySelector("dialog button").click();document.getElementById("btn-clear").click();document.getElementById("dialog-confirm").click()');
  assert.equal(await js('return inputFor("basics.name").value'),'');
  assert.ok(await js('return document.getElementById("btn-undo").disabled && document.getElementById("btn-redo").disabled'));
  await js('document.getElementById("btn-library").click()');
  assert.equal(await js('return document.querySelectorAll(".project-row").length'),0);
  await js('document.querySelector("dialog button").click();document.querySelector(".add-section .add-btn").click()');
  assert.equal(await js('return document.querySelectorAll(".item-card").length'),1);
  await js('document.getElementById("btn-sample").click();document.getElementById("dialog-confirm").click()');
  await ready();
  await js('document.getElementById("btn-tailor").click()');
  await shot('Tailor');
  await js('document.querySelector(".tailor-panel button").click()');
  await sizes(480,900);
  await new Promise(r=>setTimeout(r,300));
  assert.ok(await js('return document.getElementById("tab-preview").getBoundingClientRect().right <= innerWidth && document.getElementById("btn-account-menu").getBoundingClientRect().right<=innerWidth'));
  await shot('Mobile');
  await js('document.getElementById("tab-design").click()');
  assert.ok(await js('return document.querySelector(".template-card").getBoundingClientRect().width>0'));
  await js('document.getElementById("tab-preview").click()');
  assert.ok(await js('return document.querySelector(".preview-wrap").clientWidth>0 && document.documentElement.scrollWidth<=innerWidth'));
  await shot('MobilePreview');
  await js('document.getElementById("tab-content").click();inputFor("basics.name").value="Leave me"');
  await drive('/url',{url:origin+'/leave'});
  await drive('/back',{});
  await ready();
  assert.notEqual(await js(`return document.querySelector('#form [data-src="basics.name"] input').value`),'Leave me');
  console.log('Firefox smoke tests passed, including refresh, navigation, mobile, AI consent and redaction');
}finally{
  if(session) await drive('',null,'DELETE').catch(()=>{});
  app.close();api.close();
}
