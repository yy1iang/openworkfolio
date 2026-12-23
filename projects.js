import {button,close,dialog,el,row,space,t} from './ui.js?v=2.2.10';
import {SECTION_SCHEMAS} from './model.js?v=2.2.10';

const projects = [];
export function clearProjects(){ projects.length=0; }

export function openProjects(seed,insert) {
  const title=t('Project Library','项目库');
  const hint=t('Projects stay in this tab until you clear it, reload or leave. Only projects inserted in the résumé are in its JSON backup.',
    '项目仅保留在本标签页，清空、刷新或离开时将移除。简历 JSON 只包含已插入的项目。');
  function list(){
    const rows=projects.map((item,index)=>{
      const entry=el('div','project-row');
      entry.append(el('strong','',item.name),
        button(t('Insert','插入'),()=>{close();insert(structuredClone(item));},'primary'),
        button(t('Edit','编辑'),()=>edit(item,index)),
        button(t('Remove','移除'),()=>{projects.splice(index,1);list();},'danger','trash',true));
      return entry;
    });
    dialog(title,el('p','',hint),...rows,button(t('Add project','新增项目'),()=>edit(SECTION_SCHEMAS.projects.blank()),'','add'));
  }
  function edit(source,index=-1){
    const item=structuredClone(source);
    const fields=SECTION_SCHEMAS.projects.fields.map(({key,label,kind},i)=>{
      const box=el('label','',t(label,['名称','角色','开始','结束','链接','描述'][i]));
      const input=el(kind==='rich'?'textarea':'input');
      if(kind!=='rich') input.type='text';
      else input.rows=5;
      input.autocomplete='off';
      input.spellcheck=false;
      input.maxLength=kind==='rich'?12000:240;
      input.value=item[key] || '';
      input.oninput=()=>{item[key]=input.value;};
      box.append(input);
      return box;
    });
    const save=button(t('Keep in this tab','保留在本页'),()=>{
      if(!item.name?.trim()){ fields[0].querySelector('input').focus();return; }
      if(index<0) projects.push(item);
      else projects[index]=item;
      list();
    },'primary');
    dialog(title,el('p','',hint),...fields,row(button(t('Back','返回'),list),space(),save));
  }
  if(seed) edit(seed);
  else list();
}
