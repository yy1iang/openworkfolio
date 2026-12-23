import {t as translate} from './i18n.js?v=2.2.10';
import {workerURL,providerName} from './config.js?v=2.2.10';
import {redact,SECTION_SCHEMAS} from './model.js?v=2.2.10';
import {$,el,t,row,space,dialog,button,close} from './ui.js?v=2.2.10';

export function aiPrivacy() {
  if (!workerURL) return t('AI is off. Editing and exports work in this browser.',
    'AI 未启用。编辑和导出均在此浏览器中完成。');
  return t(`Only the selected text and optional job description go to ${providerName} when you press Send.`,
    `点击“发送”后，系统仅向 ${providerName} 提交您选中的文字和职位描述（选填）。`);
}

export function assist(input,basics,drawer=null) {
  const title=drawer?translate('tailor.title'):translate('editor.polish');
  if (!workerURL && !drawer) {
    dialog(title,el('p','',t('AI is off. For a local copy, run npm run setup and restart the editor. Editing and downloads work without AI.','AI 未启用。本地部署请运行 npm run setup 并重启编辑器。编辑和下载仍可正常使用。')));
    return;
  }
  const makeField=(label,value,rows,maxLength)=>{
    const box=el('label','',label);
    const area=el('textarea');
    Object.assign(area,{value,rows,maxLength,autocomplete:'off',spellcheck:false});
    box.append(area);
    return {box,area};
  };
  const intro=el('p','',aiPrivacy()+' '+t('Review both fields and remove any private details.','请核对两项内容并删除隐私信息。'));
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
  const send=button(t('Send','发送'),submit,'solid','ai');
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
    if (!workerURL) feedback.textContent=t('AI is off. For a local copy, run npm run setup and restart the editor.','AI 未启用。本地部署请运行 npm run setup 并重启编辑器。');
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
      feedback.textContent=error.message==='405' ? t('The server settings changed. Save your CV before refreshing this page.','服务设置已更改，请先保存简历再刷新页面。') :
        error.message==='429' ? t('AI limit reached. Try again later.','AI 请求次数已达上限，请稍后再试。') :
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
