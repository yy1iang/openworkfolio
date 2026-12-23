import {browserStore, readCV, serializeCV, writeCV} from './storage.js?v=2.2.10';
import {empty,fromJSON} from './model.js?v=2.2.10';
import {$,button,close,dialog,el,icon,row,space,t} from './ui.js?v=2.2.10';

const picker = {types:[{description:'OpenWorkfolio JSON',accept:{'application/json':['.json']}}]};
const names = () => ({
  private:t('Private mode','私密模式'),
  browser:t('Browser cache','浏览器缓存'),
  file:t('Computer file','本地文件')
});

function errorText(error) {
  if (error.message==='conflict') return t('The saved copy changed or was deleted. Save a new copy to keep your edits.','原件已更改或删除。请另存副本以保留修改。');
  if (error.message==='size') return t('Check field lengths and photo size. The editable file must be under 2 MB.','请检查字段长度和照片大小，可编辑文件不能超过 2 MB。');
  if (error.name==='QuotaExceededError') return t('Browser storage is full. Download a copy.','浏览器存储空间不足，请下载副本。');
  return t('Storage unavailable. Check your permissions or download a JSON copy.','存储不可用，请检查权限或下载 JSON 副本。');
}

function action(id,text,fn,style='',symbol) {
  const control = button(text,fn,style,symbol);
  control.id = id;
  return control;
}

export function setupStorage({getCV,reset,thumbnail,slug,downloadJSON,clearTab,flash,confirm}, session) {
  const store = session?.store ?? browserStore();
  const native = typeof window.showSaveFilePicker==='function' && typeof window.showOpenFilePicker==='function';
  let target = session ? {mode:'browser',entry:session.entry} : {mode:'private'};
  let timer, operation = 0;
  const automatic = () => !!(target.entry || target.handle);

  function sync() {
    const {mode,error,dirty,writing,handle} = target;
    const key = error ? 'error' : writing || (dirty && automatic()) ? 'saving' :
      mode==='private' ? 'private' : automatic() ? 'saved' : 'manual';
    const status = $('save-indicator');
    status.dataset.state = key;
    status.dataset.mode = mode;
    $('storage-name').textContent = names()[mode];
    const info = {
      error:t('Unsaved','未保存'),saving:t('Saving…','保存中…'),saved:t('Saved','已保存'),
      manual:dirty?t('Unsaved','未保存'):t('Manual','手动保存'),private:''
    }[key];
    $('storage-status').textContent = info;
    status.title = t('Storage & CVs','存储与简历') + (handle?' · '+handle.name:'');
    $('storage-notice').textContent = error ? errorText(error) :
      mode==='private' ? t('Private mode. Save a copy before refreshing or closing.','当前为私密模式，刷新或关闭前请保存副本。') :
      mode==='browser' ? t('Browser autosave is on. Reopen from Storage & CVs → Gallery.','已开启浏览器自动保存。通过“存储与简历 → 简历库”重新打开。') :
      handle ? t('Autosave to ','自动保存至 ')+handle.name :
      t('Download a JSON copy after editing. This browser requires manual file saves.','此浏览器需要手动保存文件，编辑后请下载 JSON 副本。');
    $('storage-menu').textContent = t('Storage & CVs','存储与简历');
    $('storage-save').textContent = automatic()?t('Save now','立即保存'):t('Download editable JSON','下载可编辑 JSON');
  }

  // A destination belongs to the open document. Switching never deletes a saved copy.
  function attach(next={mode:'private'}) {
    clearTimeout(timer);
    target = next;
    if (next.mode!=='browser') store.disconnect();
    sync();
  }

  function changed() {
    if (target.mode==='private') return;
    target.dirty = true;
    if (!automatic() || target.error?.message==='conflict') return sync();
    if (target.entry) void flush();
    else {
      clearTimeout(timer);
      timer = setTimeout(flush,600);
      sync();
    }
  }

  // One writer per destination. Changes made during a write get a fresh snapshot.
  async function flush() {
    clearTimeout(timer);
    const dest = target;
    if (dest.writing) return dest.writing;
    if (!automatic() || !dest.dirty) return !dest.error;
    async function drain() {
      try {
        while (target===dest && dest.dirty) {
          dest.dirty = false;
          dest.error = null;
          const data = serializeCV(getCV());
          if (dest.entry) dest.entry = await store.save(dest.entry,data);
          else {
            await writeCV(dest.handle,data,dest.previous);
            dest.previous = data;
          }
        }
        return true;
      } catch (error) {
        dest.error = error;
        dest.dirty = true;
        if (target===dest) flash(errorText(error));
        return false;
      }
    }
    dest.writing = drain().finally(()=>{
      dest.writing = null;
      if (target===dest) sync();
    });
    sync();
    return dest.writing;
  }

  function backup() {
    if (downloadJSON() && target.mode==='file' && !target.handle) {
      target.dirty=false;
      sync();
    }
  }

  function save() {
    if (!automatic()) return backup();
    const dest = target;
    flush().then(ok=>{if (ok && target===dest) flash(t('Saved','已保存'));});
  }

  async function leave() {
    const dest = target;
    const ok = await flush();
    if (target!==dest) return false;
    if (!ok || dest.dirty) {
      if (!await confirm(t('Discard unsaved changes to this CV?','放弃此简历未保存的修改？'),t('Discard','放弃'))) return false;
    }
    return target===dest;
  }

  async function replace(doc,next) {
    const dest = target;
    if (!await confirm(t('Replace the open CV? Save any private changes first.','替换当前简历？请先保存私密模式中的修改。'),t('Replace','替换'))) return;
    if (target!==dest || !await leave()) return;
    // Starting or importing a CV in browser mode must not overwrite the previous CV.
    if (!next && dest.mode==='browser') {
      try {
        next = {mode:'browser',entry:await store.create(serializeCV(doc))};
      } catch (error) { flash(errorText(error)); return; }
      if (target!==dest) return;
    }
    attach(next);
    reset(doc);
  }

  function show(title,...nodes) {
    const body=el('div','storage-body');
    body.append(...nodes);
    dialog(title,body);
  }
  function problem(error) {
    if (error.name==='AbortError') return;
    show(t('Could not save or open','无法保存或打开'),el('p','',errorText(error)),
      row(button(t('Back','返回'),choose),space(),button(t('Download JSON','下载 JSON'),()=>{close();downloadJSON();},'primary','download')));
  }
  function task(fn) {
    return async()=>{
      const token=++operation;
      const active=()=>token===operation && $('modal').open;
      const panel=$('dialogBody');
      if(panel.inert) return;
      panel.inert=true;
      try { await fn(active); }
      catch (error) { if(active()) problem(error); }
      finally { panel.inert=false; }
    };
  }

  function saved(next,doc) {
    close();
    attach(next);
    if (doc) reset(doc);
    flash(t('Autosave enabled','已开启自动保存'));
  }

  // Prevent Escape from dismissing a storage transaction while it commits.
  $('modal').addEventListener('cancel',e=>{
    if ($('dialogBody').inert) {e.preventDefault();e.stopImmediatePropagation();}
  },true);

  const saveBrowser = task(async active=>{
    const entry=await store.create(serializeCV(getCV()));
    if(active()) saved({mode:'browser',entry});
  });

  const saveFile = task(async active=>{
    if (!native) {
      if (downloadJSON()) { close(); attach({mode:'file'}); }
      return;
    }
    const data=serializeCV(getCV());
    const handle=await window.showSaveFilePicker({...picker,suggestedName:slug()+'.json'});
    if (!active()) return;
    await writeCV(handle,data);
    if(active()) saved({mode:'file',handle,previous:data});
  });

  const openFile = task(async active=>{
    if (!native) { close(); $('storage-import').click(); return; }
    const [handle]=await window.showOpenFilePicker({...picker,multiple:false});
    const {data,doc}=await readCV(await handle.getFile());
    if (!active()) return;
    show(t('Open file','打开文件'),el('strong','file-name',handle.name),
      el('p','',t('Allow autosave to update this file as you edit, or open a private copy. The file connection ends when you leave.','允许编辑时自动写入原文件，或打开私密副本。离开页面后断开文件连接。')),
      row(button(t('Private copy','私密副本'),()=>{close();replace(doc,{mode:'private'});}),
        action('allow-file',t('Allow autosave','允许自动保存'),task(async current=>{
          if (await handle.requestPermission({mode:'readwrite'})!=='granted') throw Error('permission');
          if (current()) {close();await replace(doc,{mode:'file',handle,previous:data});}
        }),'primary')));
  });

  $('storage-import').onchange=async e=>{
    const file=e.target.files[0], dest=target;
    e.target.value='';
    if (!file) return;
    try {
      const {doc}=await readCV(file);
      if (dest===target) await replace(doc,{mode:'file'});
    } catch { flash(t('Choose a valid OpenWorkfolio JSON file under 2 MB.','请选择 2 MB 以内的有效 OpenWorkfolio JSON 文件。')); }
  };

  function card(mode,symbol,title,description,...controls) {
    const box=el('section','mode-card');
    const heading=row(icon(symbol),el('strong','',title),space());
    if (target.mode===mode) {
      box.classList.add('current');
      heading.append(el('span','active-label',t('Current','当前')));
    }
    box.append(heading,el('p','',description),row(...controls));
    return box;
  }
  function choose() {
    const browser = target.mode==='browser';
    const file = target.mode==='file';
    const currentFile=target.handle?.name;
    const privateCard=card('private','lock',t('Private mode','私密模式'),
      t('Keep edits in memory in this tab only. Switching here leaves existing copies intact.','修改仅保留在当前标签页的内存中。切换到私密模式不会删除已有副本。'),
      ...(browser||file?[action('use-private',t('Switch to private','切换至私密模式'),()=>{close();attach();})]:[]));
    const browserCard=card('browser','preview',t('Save in this browser','保存在此浏览器'),
      t('Autosave without encryption. Anyone using this browser profile can open saved CVs. Clearing site data can erase them.','自动保存在本机，未加密。使用同一浏览器配置的人可查看简历。清除站点数据可能会删除简历。'),
      action('browser-gallery',t('Gallery','简历库'),gallery),
      action('save-browser',browser?t('Save a copy','保存副本'):t('Save here','保存到此处'),saveBrowser,'primary'));
    const fileCard=card('file','file',t('Save on my computer','保存在我的电脑'),
      native ? t('Choose an editable JSON file. Autosave writes to it while this tab is open.','选择可编辑的 JSON 文件。仅在此标签页打开期间自动写入。') :
        t('This browser supports manual saves. Download a JSON copy after editing, then open it next time.','此浏览器支持手动保存。编辑后请下载 JSON 副本，下次打开即可。'),
      action('open-file',t('Open file','打开文件'),openFile),
      action('save-file',native?t('Save as…','另存为…'):t('Download JSON','下载 JSON'),saveFile,'primary'));
    if (currentFile) fileCard.append(el('small','file-name',currentFile));
    show(t('Storage & CVs','存储与简历'),privateCard,browserCard,fileCard,
      el('p','storage-hint',t('Saving never uploads your CV. Only text you review and send for AI is shared.','保存简历不会上传内容。仅在使用 AI 时发送你确认的文字。')),
      action('erase-data',t('Delete all local data','删除所有本地数据'),erasePrompt,'ghost danger','trash'));
  }

  function erasePrompt() {
    show(t('Delete all local data?','删除所有本地数据？'),
      el('p','',t('This permanently removes all OpenWorkfolio CVs saved in this browser and clears this tab, including projects and history. Files on your computer are untouched.','这将永久删除此浏览器中保存的所有 OpenWorkfolio 简历，并清空当前标签页的简历、项目和历史记录。电脑中的文件不受影响。')),
      row(button(t('Cancel','取消'),choose),space(),action('erase-confirm',t('Delete all local data','删除所有本地数据'),task(async active=>{
        await store.clear();
        if (!active()) return;
        close(); attach(); clearTab();
        flash(t('Browser CVs and this tab cleared','浏览器简历和当前标签页已清空'));
      }),'danger','trash')));
  }

  async function renderGallery(active) {
    const entries=await store.list();
    if (!active()) return;
    const grid=el('div','cv-grid');
    for (const entry of entries) {
      const tile=el('article','cv-tile');
      const open=el('button','cv-open');
      let doc;
      try { doc=fromJSON(entry.data); } catch { open.disabled=true; }
      const title=doc ? [doc.basics.name||t('Untitled CV','未命名简历'),doc.meta.label].filter(Boolean).join(' · ') :
        t('Unreadable CV','无法读取的简历');
      const preview=el('div','cv-thumbnail');
      if (doc) {
        try {
          const img=el('img');
          img.alt='';
          img.loading='lazy';
          img.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(thumbnail(doc));
          preview.append(img);
        } catch { /* An unavailable thumbnail must not block access to the CV. */ }
      }
      open.append(preview,el('strong','',title),el('small','',new Date(entry.updated).toLocaleString()));
      open.onclick=()=>{close(); replace(doc,{mode:'browser',entry});};
      const duplicate=button(t('Duplicate','复制'),task(async current=>{
        await store.create(serializeCV(doc));
        if (current()) await renderGallery(current);
      }),'ghost');
      duplicate.disabled=!doc;
      const remove=button(t('Delete','删除'),()=>{
        show(t('Delete saved CV?','删除已保存的简历？'),el('strong','file-name',title),
          el('p','',t('The saved copy will be removed. If it is open, editing will continue in private.','将删除已保存的副本。如果该简历已打开，将切换为私密模式。')),
          row(button(t('Cancel','取消'),gallery),space(),action('delete-confirm',t('Delete','删除'),task(async current=>{
            await store.remove(entry);
            if (!current()) return;
            if (target.entry?.id===entry.id) attach();
            await renderGallery(current);
          }),'danger','trash')));
      },'danger ghost','trash',true);
      tile.append(open,row(duplicate,space(),remove));
      grid.append(tile);
    }
    if (!entries.length) grid.append(el('p','gallery-empty',t('No saved CVs in this browser yet.','此浏览器中尚未保存简历。')));
    show(t('Browser gallery','浏览器简历库'),
      row(button(t('Back','返回'),choose),space(),action('browser-new',t('New browser CV','新建浏览器简历'),async()=>{
        close();
        const dest=target;
        if (!await confirm(t('Start a blank CV with browser autosave? Save any private changes first.','新建自动保存到浏览器的简历？请先保存私密模式中的修改。'),t('Create','新建')) || dest!==target) return;
        const doc=empty();
        try {
          const entry=await store.create(serializeCV(doc));
          if (dest===target) saved({mode:'browser',entry},doc);
        } catch(error) { if(dest===target) problem(error); }
      },'primary','add')),grid);
  }
  const gallery = task(renderGallery);

  async function open() {
    const dest=target;
    if (automatic() && !dest.error) await flush();
    if (dest===target) choose();
  }
  $('save-indicator').onclick = $('storage-menu').onclick = open;
  $('storage-save').onclick=save;
  window.addEventListener('beforeunload',e=>{
    if (target.dirty || target.writing) {e.preventDefault();e.returnValue=true;}
  });
  document.addEventListener('visibilitychange',()=>{
    if (document.hidden && automatic() && !target.error) void flush();
  });
  return {changed,sync,save,backup,replace,leave,detach:()=>{operation++;attach();}};
}
