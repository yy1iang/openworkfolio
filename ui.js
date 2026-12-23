import {getLocale} from './i18n.js?v=2.2.10';
export const $ = id => document.getElementById(id);
export const el = (name,cls='',text='') => {
  const node = document.createElement(name);
  node.className=cls;
  node.textContent=text;
  return node;
};
const paths = {
  browser:'M3 4h18v16H3z M3 9h18 M6 6.5h.1 M9 6.5h.1',
  lock:'M5 10h14v11H5z M8 10V7a4 4 0 0 1 8 0v3 M12 14v3',
  file:'M5 3h6l3 3h7v14H3V3z',
  pen:'M4 16L16 4l4 4L8 20H4z M14 6l4 4',
  design:'M4 4h16v16H4z M4 10h16 M11 10v10',
  preview:'M2 12Q12 -3 22 12Q12 27 2 12 M15 12a3 3 0 1 1-6 0a3 3 0 0 1 6 0',
  download:'M12 3v12m-5-5 5 5 5-5 M4 15v5h16v-5',
  ai:'M10 4q0 9 8 9-8 0-8 9 0-9-8-9 8 0 8-9 M19 2v6m-3-3h6',
  profile:'M16 7a4 4 0 1 0-8 0 4 4 0 0 0 8 0 M4 21v-2a8 6 0 0 1 16 0v2z',
  experience:'M3 7h18v13H3z M8 7V4h8v3 M3 12h18 M12 11v3',
  education:'M2 9l10-5 10 5-10 5z M6 12v5q6 4 12 0v-5 M22 9v8',
  projects:'M4 4h7v7H4z M14 4h6v7h-6z M4 14h7v6H4z M14 14h6v6h-6z',
  skills:'M4 6l2 2 3-4 M12 6h8 M4 13l2 2 3-4 M12 13h8 M4 20h16',
  trash:'M3 6h18 M6 6l1 15h10l1-15 M9 6V3h6v3 M10 10v7 M14 10v7',
  add:'M5 12h14 M12 5v14',
  close:'M5 5l14 14M5 19 19 5',
  up:'M12 19V5m-6 6 6-6 6 6',
  down:'M12 5v14m-6-6 6 6 6-6'
};
export function icon(key) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg','svg');
  svg.setAttribute('viewBox','0 0 24 24');
  svg.setAttribute('aria-hidden','true');
  svg.innerHTML='<path d="'+(paths[key]||paths.file)+'" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>';
  return svg;
}
export function setButton(btn,label,action,key,iconOnly=false) {
  btn.type='button';
  btn.setAttribute('aria-label',label);
  btn.replaceChildren();
  if (key) btn.append(icon(key));
  if (iconOnly) btn.title=label;
  else btn.append(el('span','',label));
  btn.onclick=action;
  return btn;
}
export const button=(label,action,cls='',key,iconOnly)=>setButton(el('button','btn '+(cls==='solid'?'solid primary':cls)),label,action,key,iconOnly);
export function row(...nodes) {
  const box=el('div','row');
  box.append(...nodes);
  return box;
}
export const space=()=>el('div','spacer');
export const t=(en,cn)=>getLocale()==='zh' ? cn : en;
export function close() {
  $('modal').close();
  $('dialogBody').replaceChildren();
}
export function dialog(title,...nodes) {
  const header=row(el('h2','',title),space(),button(t('Close','关闭'),close,'','close',true));
  $('dialogBody').replaceChildren(header,...nodes);
  if (!$('modal').open) $('modal').showModal();
}
$('modal').oncancel=e=>{e.preventDefault();close();};
