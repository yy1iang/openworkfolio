import {t as translate} from './i18n.js';
import {workerURL} from './config.js';
import {redact,SECTION_SCHEMAS} from './model.js';
import {$,el,t,row,space,dialog,button,close} from './ui.js';

export function assist(input,basics,drawer=null) {
  const title=drawer?translate('tailor.title'):translate('editor.polish');
  if (!workerURL && !drawer) {
    dialog(title,el('p','',t('This copy has no Cloudflare Worker connected. Editing and downloads work without AI.','此版本尚未连接 Cloudflare Worker。编辑和下载功能仍可正常使用。')));
    return;
  }
  const makeField=(label,value,rows,maxLength)=>{
    const box=el('label','',label);
    const area=el('textarea');
    Object.assign(area,{value,rows,maxLength,autocomplete:'off',spellcheck:false});
    box.append(area);
    return {box,area};
  };
  const intro=el('p','',t('Review the text below. Only these two fields go to Cloudflare Workers AI when you press Send. Remove any remaining private details.','请先检查下方内容。点击发送后，仅这两个字段会提交给 Cloudflare Workers AI。请删除残留的隐私信息。'));
  const picker=el('select');
  picker.setAttribute('aria-label',t('Field to tailor','定制字段'));
  const fields=[];
  if(drawer) {
    if(basics.summaryEnabled!==false) fields.push({name:translate('basics.summary'),get:doc=>doc.basics,key:'summary'});
    drawer.state.sections.forEach((s,i)=>s.items.forEach((item,j)=>{
      for(const field of SECTION_SCHEMAS[s.type].fields){
        if(field.kind==='rich') fields.push({
          name:s.title+' · '+(item.company||item.name||item.institution||item.heading||j+1),
          get:doc=>doc.sections[i].items[j], key:field.key
        });
      }
    }));
    fields.forEach((f,i)=>picker.add(new Option(f.name,String(i))));
    if (!fields.length) {
      dialog(title,el('p','',t('Enable Summary or add a section with a description first.','请启用个人简介或新增带描述的栏目。')));
      return null;
    }
  }
  function selected(){
    if(!drawer) return input.getValue();
    const field=fields[picker.selectedIndex];
    return field.get(drawer.state)[field.key]||'';
  }
  function proposed(value){
    const doc=structuredClone(drawer.state);
    const field=fields[picker.selectedIndex];
    field.get(doc)[field.key]=value;
    return doc;
  }
  const text=makeField(t('Selected text','选中内容'),redact(selected(),basics),6,3000);
  picker.onchange=()=>{ text.area.value=redact(selected(),basics);feedback.textContent=''; };
  const job=makeField(t('Job description · optional for tailoring','岗位描述 · 可选，用于定向优化'),'',3,1800);
  const feedback=el('p');
  feedback.setAttribute('role','status');
  const send=button(t('Send to Cloudflare','发送给 Cloudflare'),submit,'solid','ai');
  send.id='send';
  const controller=new AbortController();
  const host=$('tailor-drawer-host');
  const panel=el('div','tailor-panel');
  const body=el('div','tailor-body');
  const keys=e=>{if(e.key==='Escape') finish();};
  function finish(doc){
    controller.abort();
    if(!drawer) return close();
    document.removeEventListener('keydown',keys);
    document.body.classList.remove('tailoring-mode');
    host.hidden=true;
    host.replaceChildren();
    document.querySelector('.topbar').inert=false;
    drawer.done(doc);
  }
  if(drawer){
    document.querySelector('.topbar').inert=true;
    document.addEventListener('keydown',keys);
    host.hidden=false;
    document.body.classList.add('tailoring-mode');
    const head=row(el('strong','',title),space(),button(translate('tailor.close'),()=>finish(),'compact-btn'));
    head.className='tailor-drawer-head';
    panel.append(head,body);
    host.replaceChildren(panel);
  } else $('modal').addEventListener('close',()=>controller.abort(),{once:true});
  function show(...items){
    if(drawer) body.replaceChildren(...items);
    else dialog(title,...items);
  }
  function review() {
    send.disabled=!workerURL;
    if (drawer) drawer.preview(null);
    if (!workerURL) feedback.textContent=t('Cloudflare AI is disconnected in this package.','此版本尚未连接 Cloudflare AI。');
    show(intro,...(drawer?[picker]:[]),text.box,job.box,feedback,row(space(),send));
  }
  function scrub() {
    for (const field of [text,job]) field.area.value=redact(field.area.value,basics);
  }
  for (const field of [text,job]) field.area.oninput=()=>{feedback.textContent='';};
  async function submit() {
    if (!workerURL || send.disabled) return;
    const before=[text.area.value,job.area.value];
    scrub();
    if (before[0]!==text.area.value || before[1]!==job.area.value) {
      feedback.textContent=t('Contact details masked. Review and send again.','已隐藏联系方式。请检查后再次发送。');
      return;
    }
    if (!before[0].trim() || before[0].length>3000) {
      feedback.textContent=t('Select between 1 and 3,000 characters.','请填写 1 至 3000 个字符。');
      return;
    }
    picker.disabled=send.disabled=true;
    text.area.readOnly=job.area.readOnly=true;
    send.setAttribute('aria-busy','true');
    feedback.textContent=t('Writing…','生成中…');
    try {
      const response=await fetch(workerURL,{
        method:'POST',credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',
        headers:{'Content-Type':'application/json'},body:JSON.stringify({action:drawer?'tailor':'polish',text:before[0],job:before[1]}),
        signal:AbortSignal.any([controller.signal,AbortSignal.timeout(45000)])
      });
      if (!response.ok) throw Error(String(response.status));
      const result=await response.json();
      if (!result.suggestion || typeof result.suggestion!=='string') throw Error();
      if (!send.isConnected || (!drawer && !$('modal').open) || controller.signal.aborted) return;
      const edit=makeField(t('Suggestion · edit before applying','修改建议 · 可编辑'),result.suggestion,9,12000);
      feedback.textContent='';
      if (drawer) {
        edit.area.oninput=()=>drawer.preview(proposed(edit.area.value));
        edit.area.oninput();
      }
      show(el('p','',t('Check the facts and replace any […] placeholders before applying.','请核实事实，并替换所有 […] 占位符。')),edit.box,
        row(button(t('Back','返回'),review),space(),button(t('Apply suggestion','应用建议'),()=>{
          if (!edit.area.value.trim()) return;
          if (drawer) return finish(proposed(edit.area.value));
          input.setValue(edit.area.value);
          finish();
        },'solid')));
    } catch(error) {
      feedback.textContent=error.message==='429' ? t('AI limit reached. Try again later.','AI 请求次数已达上限，请稍后再试。') :
        t('AI is unavailable. Your original text is unchanged.','AI 暂不可用，原文已保留。');
    } finally {
      send.removeAttribute('aria-busy');
      picker.disabled=send.disabled=false;
      text.area.readOnly=job.area.readOnly=false;
    }
  }
  review();
  return ()=>finish();
}
