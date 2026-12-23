import {SECTION_SCHEMAS, uid, empty, keywords} from './model.js?v=2.2.10';
import {setupTerms} from './terms.js?v=2.2.10';
import {setupStorage} from './storage-ui.js?v=2.2.10';
import {serializeCV,readCV,openBrowserCV} from './storage.js?v=2.2.10';
import {sample} from './sample.js?v=2.2.10';
import {assist,aiPrivacy} from './ai.js?v=2.2.10';
import {openProjects, clearProjects} from './projects.js?v=2.2.10';
import {dialog, close, button, icon, el as node, t as label} from './ui.js?v=2.2.10';
import { CHINESE_FONT_PRESETS } from './core/fonts.js?v=2.2.10';
import { TEMPLATES, buildDoc } from './core/templates.js?v=2.2.10';
import { PAGE_SIZES } from './core/layout.js?v=2.2.10';
import { docToPages, docToSVG } from './core/render-svg.js?v=2.2.10';
import { buildPDF } from './core/render-pdf.js?v=2.2.10';
import { buildDOCX } from './core/render-docx.js?v=2.2.10';
import { buildEPS } from './core/render-eps.js?v=2.2.10';
import { buildPNG } from './core/render-png.js?v=2.2.10';
import { getLocale, setLocale, t } from './i18n.js?v=2.2.10';
import { createRichEditor } from './core/editor.js?v=2.2.10';
import { el, $, debounce } from './ui/dom.js?v=2.2.10';
import { initTheme, toggleTheme, syncThemeButton } from './ui/theme.js?v=2.2.10';
import { createHistory } from './ui/history.js?v=2.2.10';
import { renderDesignPane } from './ui/design-pane.js?v=2.2.10';
import { createPreviewCanvas } from './ui/preview-canvas.js?v=2.2.10';

const sampleData = () => sample(getLocale() === 'zh');
const newSection = type => ({type, id:uid(), title:SECTION_SCHEMAS[type].label, items:[SECTION_SCHEMAS[type].blank()]});
let state;
let generation = 0;
let editorTab = 'content';
let previewCanvas, storage;
const history = createHistory(50);
const commitHistory = debounce(() => {
  history.push(state);
  syncHistoryButtons();
}, 350);
function pushDebouncedHistory() {
  storage.changed();
  $('btn-undo').disabled = false;
  $('btn-redo').disabled = true;
  commitHistory();
}
function schemaLabel(type) { return t(`schema.${type}.label`); }
function schemaItemLabel(type) { return t(`schema.${type}.item`); }
function schemaFieldLabel(type, key) { return t(`schema.${type}.${key}`); }
function syncDocIdentity() {
  const titleEl = $('doc-title-name');
  if (titleEl) titleEl.textContent = state.basics?.name || t('docs.untitled');
  const labelInput = $('doc-label-input');
  if (labelInput && document.activeElement !== labelInput) {
    labelInput.value = state.meta?.label || '';
  }
}

function syncHistoryButtons() {
  const u = $('btn-undo');
  const r = $('btn-redo');
  if (u) u.disabled = !history.canUndo();
  if (r) r.disabled = !history.canRedo();
}

function applyShellLocale() {
  const locale = getLocale();
  document.documentElement.lang = locale === 'zh' ? 'zh-CN' : 'en';
  document.title = t('page.title');
  document.querySelectorAll('[data-i18n]').forEach((node) => { node.textContent = t(node.dataset.i18n); });
  document.querySelectorAll('[data-i18n-title]').forEach((node) => { node.title = t(node.dataset.i18nTitle); });
  document.querySelectorAll('[data-i18n-aria]').forEach((node) => { node.setAttribute('aria-label', t(node.dataset.i18nAria)); });
  document.querySelectorAll('[data-i18n-placeholder]').forEach((node) => { node.placeholder = t(node.dataset.i18nPlaceholder); });
  syncDocIdentity();
  syncThemeButton($('btn-theme'), t);
  const button = $('btn-language');
  button.textContent = locale === 'zh' ? 'EN' : '中文';
  button.title = t('toolbar.switchLanguage');
  button.setAttribute('aria-label', t('toolbar.switchLanguage'));
  $('open-pro').textContent = label('Sign in to Pro ↗', '登录专业版 Pro ↗');
  $('open-terms').textContent = label('Terms & Conditions', '使用条款');
  $('privacy').textContent = label('Privacy', '隐私说明');
  previewCanvas?.refreshLabels();
  storage?.sync();
}
function currentDoc(data = state) {
  const target = data && data.meta ? data : state;
  const ps = PAGE_SIZES[target.meta.pageSize] || PAGE_SIZES.A4;
  return buildDoc(target, ps.w, ps.h);
}

function renderPreview(data = state, opts = {}) {
  const target = data && data.meta ? data : state;
  let doc;
  try {
    doc = currentDoc(target);
  } catch (e) {
    previewCanvas?.renderError(t('preview.error', { message: e.message }));
    return;
  }
  previewCanvas?.renderDoc(doc, target.meta, opts);
}
const onEdit = () => {
  syncDocIdentity();
  renderPreview();
  pushDebouncedHistory();
};

function onStructure(recordHistory = true) {
  storage.changed();
  if (recordHistory) {
    history.push(state);
    syncHistoryButtons();
  }
  syncDocIdentity();
  buildForm();
  renderPreview();
}

function applyHistorySnapshot(snap) {
  if (!snap) return;
  state = snap;
  storage.changed();
  syncDocIdentity();
  syncHistoryButtons();
  buildForm();
  renderPreview();
}

function undoDoc() { history.push(state); applyHistorySnapshot(history.undo(state)); }
function redoDoc() { applyHistorySnapshot(history.redo()); }

// ---- field widgets --------------------------------------------------------
function field(label, input, half = false, src = null) {
  return el('label', { class: 'field' + (half ? ' half' : ''), 'data-src': src }, [
    el('span', { class: 'field-label' }, label),
    input,
  ]);
}

function fieldBlock(label, input, src = null) {
  return el('div', { class: 'field', 'data-src': src }, [
    el('span', { class: 'field-label' }, label),
    input,
  ]);
}

function textField(obj, key, label, opts = {}) {
  const input = el('input', { type: 'text', value: obj[key] ?? '', placeholder: opts.placeholder || '' });
  input.addEventListener('input', () => { obj[key] = input.value; onEdit(); });
  return field(label, input, opts.half, opts.src);
}

const PHOTO_W = 480;
const PHOTO_H = 640;

function photoCropDialog(img) {
  return new Promise((resolve) => {
    const VW = 240;
    const VH = 320;
    const pic = el('img', { alt: '', src: img.src });
    const view = el('div', { class: 'photo-crop-view' }, [pic]);
    const zoom = el('input', { type: 'range', min: '1', max: '3', step: '0.01', value: '1' });

    const s0 = Math.max(VW / img.naturalWidth, VH / img.naturalHeight);
    let z = 1;
    let ox = (VW - img.naturalWidth * s0) / 2;
    let oy = (VH - img.naturalHeight * s0) / 2;
    const layout = () => {
      const s = s0 * z;
      const dw = img.naturalWidth * s;
      const dh = img.naturalHeight * s;
      ox = Math.min(0, Math.max(VW - dw, ox));
      oy = Math.min(0, Math.max(VH - dh, oy));
      pic.style.width = dw + 'px';
      pic.style.left = ox + 'px';
      pic.style.top = oy + 'px';
    };
    layout();
    zoom.addEventListener('input', () => {
      const f = parseFloat(zoom.value) / z;
      z = parseFloat(zoom.value);
      ox = VW / 2 - (VW / 2 - ox) * f;
      oy = VH / 2 - (VH / 2 - oy) * f;
      layout();
    });
    let drag = null;
    view.addEventListener('pointerdown', (e) => {
      drag = { x: e.clientX, y: e.clientY, ox, oy };
      view.setPointerCapture(e.pointerId);
    });
    view.addEventListener('pointermove', (e) => {
      if (!drag) return;
      ox = drag.ox + (e.clientX - drag.x);
      oy = drag.oy + (e.clientY - drag.y);
      layout();
    });
    view.addEventListener('pointerup', () => { drag = null; });

    const done = (result) => {
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('pagehide', cancelCrop);
      backdrop.remove();
      resolve(result);
    };
    const cancelCrop = () => done(null);
    window.addEventListener('pagehide', cancelCrop);
    const onKey = (e) => { if (e.key === 'Escape') done(null); };
    const apply = () => {
      const s = s0 * z;
      const canvas = document.createElement('canvas');
      canvas.width = PHOTO_W;
      canvas.height = PHOTO_H;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, PHOTO_W, PHOTO_H);
      ctx.drawImage(img, -ox / s, -oy / s, VW / s, VH / s, 0, 0, PHOTO_W, PHOTO_H);
      done(canvas.toDataURL('image/jpeg', 0.85));
    };
    const backdrop = el('div', { class: 'dialog-backdrop' }, [
      el('div', { class: 'dialog photo-crop-panel', role: 'dialog', 'aria-modal': 'true' }, [
        el('p', { class: 'dialog-msg' }, t('basics.photoAdjust')),
        view,
        el('div', { class: 'photo-crop-zoom' }, [zoom]),
        el('p', { class: 'photo-crop-hint' }, t('basics.photoHint')),
        el('div', { class: 'dialog-actions' }, [
          el('button', { class: 'btn', type: 'button', onclick: () => done(null) }, t('dialog.cancel')),
          el('button', { class: 'btn primary', type: 'button', onclick: apply }, t('basics.photoApply')),
        ]),
      ]),
    ]);
    document.addEventListener('keydown', onKey);
    document.body.appendChild(backdrop);
  });
}

function photoField(b) {
  const wrap = el('div', { class: 'field photo-field', 'data-src': 'basics.photo' });
  wrap.appendChild(el('span', { class: 'field-label' }, t('basics.photo')));
  const thumb = el('div', { class: 'photo-thumb' });
  const file = el('input', { type: 'file', accept: 'image/*' });
  file.hidden = true;
  const upload = el('button', { class: 'btn ghost', type: 'button' });
  const remove = el('button', { class: 'btn ghost danger', type: 'button' }, t('basics.photoRemove'));
  const sync = () => {
    thumb.innerHTML = '';
    thumb.classList.toggle('empty', !b.photo);
    if (b.photo) {
      const img = el('img', { alt: '' });
      img.src = b.photo;
      thumb.appendChild(img);
    }
    upload.textContent = b.photo ? t('basics.photoReplace') : t('basics.photoUpload');
    remove.hidden = !b.photo;
  };
  upload.addEventListener('click', () => file.click());
  thumb.addEventListener('click', () => file.click());
  file.addEventListener('change', async () => {
    const f = file.files && file.files[0];
    file.value = '';
    if (!f) return;
    if (f.size > 8000000 || !['image/png','image/jpeg','image/webp'].includes(f.type)) return flash(t('basics.photoError'));
    const url = URL.createObjectURL(f);
    try {
      const img = new Image();
      await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = url; });
      if (state.basics !== b) return;
      const cropped = await photoCropDialog(img);
      if (cropped) {
        b.photo = cropped;
        sync();
        onEdit();
      }
    } catch {
      flash(t('basics.photoError'));
    } finally {
      URL.revokeObjectURL(url);
    }
  });
  remove.addEventListener('click', () => {
    b.photo = '';
    sync();
    onEdit();
  });
  sync();
  wrap.appendChild(el('div', { class: 'photo-row' }, [thumb, upload, remove, file]));
  return wrap;
}

function richLabels() {
  return {
    undo: t('editor.undo'), redo: t('editor.redo'),
    bold: t('editor.bold'), italic: t('editor.italic'),
    bulletList: t('editor.bulletList'), numberList: t('editor.numberList'),
    outdent: t('editor.outdent'), indent: t('editor.indent'),
    link: t('editor.link'), clear: t('editor.clear'),
    linkPrompt: t('editor.linkPrompt'), applyLink: t('editor.applyLink'),
    cancelLink: t('dialog.cancel'),
  };
}

function fieldFontOptions() {
  return {
    en: [
      { value: '', label: t('font.customLatin') },
      { value: 'sans', label: 'Helvetica' },
      { value: 'serif', label: 'Times' },
      { value: 'mono', label: 'Courier' },
    ],
    zh: [
      { value: '', label: t('font.customChinese') },
      ...CHINESE_FONT_PRESETS.map((p) => ({ value: p.id, label: p.label })),
    ],
  };
}

function richField(obj, key, label, opts = {}) {
  const options = fieldFontOptions();
  const commitFonts = (sel) => {
    if (!sel.en && !sel.zh) {
      if (obj.fieldFonts) {
        delete obj.fieldFonts[key];
        if (!Object.keys(obj.fieldFonts).length) delete obj.fieldFonts;
      }
    } else {
      if (!obj.fieldFonts) obj.fieldFonts = {};
      obj.fieldFonts[key] = sel;
    }
    onEdit();
  };
  const editor = createRichEditor({
    value: obj[key] ?? '',
    placeholder: opts.placeholder || '',
    labels: richLabels(),
    onChange: (md) => { obj[key] = md; onEdit(); },
    polish: {
      title: t('editor.polish'),
      label: t('editor.polishShort'),
      onClick: (api) => assist(api, state.basics),
    },
    fonts: {
      value: (obj.fieldFonts && obj.fieldFonts[key]) || {},
      enOptions: options.en,
      zhOptions: options.zh,
      enTitle: t('editor.fontEn'),
      zhTitle: t('editor.fontZh'),
      onChange: commitFonts,
    },
  });
  return fieldBlock(label, editor, opts.src);
}

function csvField(obj, key, label, opts = {}) {
  const input = el('input', { type: 'text', class:'csv', value: (obj[key] || []).join(', '), placeholder: t('field.csvPlaceholder') });
  input.addEventListener('input', () => {
    obj[key] = keywords(input.value);
    onEdit();
  });
  return field(label, input, false, opts.src);
}

function doiField(obj, key, label, opts = {}) {
  const wrap = el('div', { class: 'field doi-field', 'data-src': opts.src });
  const checkbox = el('input', { type: 'checkbox' });
  checkbox.checked = obj.doiEnabled === true || (obj.doiEnabled == null && !!obj[key]);
  checkbox.addEventListener('change', () => {
    obj.doiEnabled = checkbox.checked;
    onStructure();
  });
  wrap.appendChild(el('label', { class: 'optional-toggle doi-toggle' }, [
    checkbox,
    el('span', {}, t('schema.publication.doiEnable')),
  ]));
  if (checkbox.checked) {
    const input = el('input', {
      type: 'url',
      value: obj[key] ?? '',
      placeholder: t('schema.publication.doiPlaceholder'),
    });
    input.addEventListener('input', () => { obj[key] = input.value; onEdit(); });
    wrap.append(el('span', { class: 'field-label' }, label), input);
  }
  return wrap;
}

function renderField(type, item, f, srcPrefix) {
  const label = schemaFieldLabel(type, f.key);
  const src = srcPrefix ? `${srcPrefix}.${f.key}` : null;
  if (f.kind === 'rich') return richField(item, f.key, label, { placeholder: t('field.richPlaceholder'), src });
  if (f.kind === 'csv') return csvField(item, f.key, label, { src });
  if (f.kind === 'doi') return doiField(item, f.key, label, { src });
  return textField(item, f.key, label, { half: f.half, src });
}

function iconBtn(label, title, fn, cls = '') {
  return el('button', { class: 'icon-btn ' + cls, type: 'button', title, onclick: fn }, label);
}

function move(arr, i, dir) {
  const j = i + dir;
  if (j < 0 || j >= arr.length) return;
  [arr[i], arr[j]] = [arr[j], arr[i]];
}
const AVATAR_PLACEHOLDER = 'data:image/svg+xml;utf8,' + encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 60 80">' +
  '<rect width="60" height="80" fill="#e5e7eb"/>' +
  '<circle cx="30" cy="32" r="13" fill="#9ca3af"/>' +
  '<path d="M6 80c0-15 11-23 24-23s24 8 24 23z" fill="#9ca3af"/></svg>');
const templateThumbCache = new Map();

function renderTemplateThumb(tpl) {
  if (!templateThumbCache.has(tpl)) {
    const data = sampleData();
    data.meta.template = tpl;
    data.basics.photo = AVATAR_PLACEHOLDER;
    const ps = PAGE_SIZES[data.meta.pageSize] || PAGE_SIZES.A4;
    try {
      templateThumbCache.set(tpl, docToPages(buildDoc(data, ps.w, ps.h), { scale: 1 })[0]);
    } catch {
      templateThumbCache.set(tpl, '');
    }
  }
  return templateThumbCache.get(tpl);
}

function buildDesignPane() {
  const container = $('design-pane');
  if (!container) return;
  renderDesignPane(container, {
    state,
    t,
    TEMPLATES,
    renderTemplateThumb,
    onTemplateChange: (tplId) => {
      state.meta.template = tplId;
      onStructure();
    },
    onStyleEdit: () => onEdit(),
    onFontPick: () => {
      onEdit();
    },
  });
}

function setEditorTab(tab) {
  editorTab = tab === 'design' ? 'design' : 'content';
  const contentBtn = $('tab-content');
  const designBtn = $('tab-design');
  const contentPane = $('content-pane');
  const designPane = $('design-pane');
  contentBtn?.classList.toggle('active', editorTab === 'content');
  contentBtn?.setAttribute('aria-selected', String(editorTab === 'content'));
  designBtn?.classList.toggle('active', editorTab === 'design');
  designBtn?.setAttribute('aria-selected', String(editorTab === 'design'));
  document.body.classList.remove('mobile-preview');
  $('tab-preview').classList.remove('active');
  $('tab-preview').setAttribute('aria-selected','false');
  if (contentPane) contentPane.hidden = editorTab !== 'content';
  if (designPane) designPane.hidden = editorTab !== 'design';
}

// ---- Section Outline & Form Builders --------------------------------------
const collapsedPanels = new Set();
function collapseButton(key, wrap, body) {
  const btn = el('button', { class: 'icon-btn collapse-btn', type: 'button' });
  const apply = () => {
    const collapsed = collapsedPanels.has(key);
    wrap.classList.toggle('collapsed', collapsed);
    body.toggleAttribute('inert', collapsed);
    body.setAttribute('aria-hidden', String(collapsed));
    btn.title = t(collapsed ? 'action.expandPanel' : 'action.collapsePanel');
    btn.setAttribute('aria-label', btn.title);
    btn.setAttribute('aria-expanded', String(!collapsed));
  };
  btn.addEventListener('click', () => {
    collapsedPanels.has(key) ? collapsedPanels.delete(key) : collapsedPanels.add(key);
    apply();
  });
  apply();
  return btn;
}

let activeOutlineKey = 'basics';
function setActiveOutline(key) {
  if (!key) return;
  activeOutlineKey = key;
  const nav = $('section-outline');
  if (!nav) return;
  for (const pill of nav.querySelectorAll('.outline-pill')) {
    pill.classList.toggle('active', pill.dataset.key === key);
  }
}

function buildSectionOutline() {
  const nav = $('section-outline');
  if (!nav) return;
  nav.innerHTML = '';

  const reveal = (src, key) => {
    setActiveOutline(key || src);
    const panel = $('form')?.querySelector(`[data-src="${CSS.escape(src)}"]`);
    if (!panel) return;
    panel.closest('.panel.collapsed')?.querySelector('.collapse-btn')?.click();
    panel.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  let dragIndex = -1;
  const pills = [
    el('button', {
      type: 'button',
      class: 'outline-pill is-static' + (activeOutlineKey === 'basics' ? ' active' : ''),
      'data-key': 'basics',
      onclick: () => reveal('basics', 'basics'),
    }, t('basics.title')),
  ];

  if (state.basics?.summaryEnabled !== false) {
    pills.push(el('button', {
      type: 'button',
      class: 'outline-pill is-static' + (activeOutlineKey === 'basics.summary' ? ' active' : ''),
      'data-key': 'basics.summary',
      onclick: () => reveal('basics.summary', 'basics.summary'),
    }, t('basics.summary')));
  }

  state.sections.forEach((sec, idx) => {
    const key = `sec.${sec.id}`;
    const pill = el('button', {
      type: 'button',
      class: 'outline-pill' + (activeOutlineKey === key ? ' active' : ''),
      'data-key': key,
      draggable: 'true',
      title: t('outline.dragHint'),
      onclick: () => reveal(key, key),
    }, [
      el('span', { class: 'outline-grip', 'aria-hidden': 'true' }, '⋮⋮'),
      el('span', {}, sec.title || SECTION_SCHEMAS[sec.type].label),
    ]);

    pill.addEventListener('dragstart', (e) => {
      dragIndex = idx;
      pill.classList.add('dragging');
      if (e.dataTransfer) {
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', String(idx));
      }
    });
    pill.addEventListener('dragend', () => {
      dragIndex = -1;
      for (const p of nav.querySelectorAll('.outline-pill')) p.classList.remove('dragging', 'drop-target');
    });
    pill.addEventListener('dragover', (e) => {
      if (dragIndex < 0 || dragIndex === idx) return;
      e.preventDefault();
      pill.classList.add('drop-target');
    });
    pill.addEventListener('dragleave', () => pill.classList.remove('drop-target'));
    pill.addEventListener('drop', (e) => {
      e.preventDefault();
      pill.classList.remove('drop-target');
      if (dragIndex < 0 || dragIndex === idx) return;
      const [moved] = state.sections.splice(dragIndex, 1);
      state.sections.splice(idx, 0, moved);
      dragIndex = -1;
      onStructure();
    });
    pills.push(pill);
  });

  nav.append(
    el('div', { class: 'outline-heading' }, t('outline.heading')),
    el('div', { class: 'outline-row' }, pills),
  );
}

function sectionTitleField(value, src, rename) {
  const name = label('Section name', '版块名称');
  const input = el('input', {
    class: 'section-title', type: 'text', value, 'data-src': src,
    'aria-label': name, placeholder: name, maxlength: 80,
  });
  input.addEventListener('input', () => {
    rename(input.value);
    onEdit();
  });
  const edit = label('Rename section', '重命名版块');
  const pencil = el('button', {
    type: 'button', class: 'rename-section', title: edit, 'aria-label': edit,
    onclick: () => { input.focus(); input.select(); },
  }, icon('pen'));
  return el('div', { class: 'section-name' }, [input, pencil]);
}

function basicsPanel() {
  const wrap = el('div', { class: 'panel', 'data-src': 'basics' });
  const body = el('div', { class: 'panel-body' });
  const content = el('div', { class: 'panel-body-content' });
  wrap.appendChild(el('div', { class: 'panel-head' }, [
    collapseButton('basics', wrap, body),
    el('h2', {}, t('basics.title')),
  ]));
  const b = state.basics;
  content.appendChild(photoField(b));
  content.appendChild(textField(b, 'name', t('basics.name'), { placeholder: t('basics.namePlaceholder'), src: 'basics.name' }));
  content.appendChild(textField(b, 'title', t('basics.headline'), { placeholder: t('basics.headlinePlaceholder'), src: 'basics.title' }));
  if (state.meta.template === 'modern') {
    content.appendChild(sectionTitleField(b.contactTitle ?? 'Contact', 'basics.contactTitle', value => {
      b.contactTitle = value;
    }));
  }
  const row = el('div', { class: 'field-row' });
  row.appendChild(textField(b, 'email', t('basics.email'), { half: true, src: 'basics.email' }));
  row.appendChild(textField(b, 'phone', t('basics.phone'), { half: true, src: 'basics.phone' }));
  content.appendChild(row);
  const row2 = el('div', { class: 'field-row' });
  row2.appendChild(textField(b, 'location', t('basics.location'), { half: true, src: 'basics.location' }));
  row2.appendChild(textField(b, 'website', t('basics.website'), { half: true, src: 'basics.website' }));
  content.appendChild(row2);
  content.appendChild(el('div', { class: 'basics-subhead' }, t('basics.profiles')));
  const row3 = el('div', { class: 'field-row' });
  row3.appendChild(textField(b, 'github', t('basics.github'), { half: true, placeholder: t('basics.githubPlaceholder'), src: 'basics.github' }));
  row3.appendChild(textField(b, 'linkedin', t('basics.linkedin'), { half: true, placeholder: t('basics.linkedinPlaceholder'), src: 'basics.linkedin' }));
  content.appendChild(row3);
  content.appendChild(textField(b, 'scholar', t('basics.scholar'), { placeholder: t('basics.scholarPlaceholder'), src: 'basics.scholar' }));
  const summaryToggle = el('input', { type: 'checkbox' });
  summaryToggle.checked = b.summaryEnabled !== false;
  summaryToggle.addEventListener('change', () => {
    b.summaryEnabled = summaryToggle.checked;
    onStructure();
  });
  content.appendChild(el('label', { class: 'optional-toggle' }, [
    summaryToggle,
    el('span', {}, t('basics.summaryInclude')),
  ]));
  if (b.summaryEnabled !== false) {
    content.appendChild(richField(b, 'summary', t('basics.summary'), { placeholder: t('field.summaryPlaceholder'), src: 'basics.summary' }));
  }
  body.appendChild(content);
  wrap.appendChild(body);
  return wrap;
}

function itemCard(section, item, idx) {
  const schema = SECTION_SCHEMAS[section.type];
  const itemLabel = schemaItemLabel(section.type);
  const card = el('div', { class: 'item-card', 'data-src': `sec.${section.id}.${idx}` });
  const head = el('div', { class: 'item-head' }, [
    el('span', { class: 'item-title' }, t('item.numbered', { item: itemLabel, number: idx + 1 })),
    el('div', { class: 'item-actions' }, [
      iconBtn('↑', t('action.moveUp'), () => { move(section.items, idx, -1); onStructure(); }),
      iconBtn('↓', t('action.moveDown'), () => { move(section.items, idx, 1); onStructure(); }),
      iconBtn('✕', t('action.remove'), async () => {
        if (!await confirmDialog(t('item.deleteConfirm', { item: itemLabel, number: idx + 1 }))) return;
        section.items.splice(idx, 1);
        onStructure();
      }, 'danger'),
    ]),
  ]);
  card.appendChild(head);
  if (section.type === 'projects') {
    card.appendChild(el('button', { class: 'btn ghost library-save-cv', type: 'button', onclick: () => library(item) }, t('library.saveFromCv')));
  }

  const srcPrefix = `sec.${section.id}.${idx}`;
  const fields = schema.fields;
  let i = 0;
  while (i < fields.length) {
    if (fields[i].half) {
      const row = el('div', { class: 'field-row' });
      while (i < fields.length && fields[i].half) { row.appendChild(renderField(section.type, item, fields[i], srcPrefix)); i++; }
      card.appendChild(row);
    } else {
      card.appendChild(renderField(section.type, item, fields[i], srcPrefix));
      i++;
    }
  }
  return card;
}

function sectionPanel(section, index) {
  const schema = SECTION_SCHEMAS[section.type];
  const wrap = el('div', { class: 'panel section-panel', 'data-src': `sec.${section.id}` });
  const body = el('div', { class: 'panel-body' });
  const content = el('div', { class: 'panel-body-content' });

  const head = el('div', { class: 'section-head' }, [
    collapseButton(`section:${section.id}`, wrap, body),
    sectionTitleField(section.title, `sec.${section.id}.title`, value => {
      section.title = value;
      buildSectionOutline();
    }),
    el('div', { class: 'item-actions' }, [
      iconBtn('↑', t('action.moveSectionUp'), () => { move(state.sections, index, -1); onStructure(); }),
      iconBtn('↓', t('action.moveSectionDown'), () => { move(state.sections, index, 1); onStructure(); }),
      iconBtn('✕', t('action.deleteSection'), async () => {
        if (!await confirmDialog(t('section.deleteConfirm', { title: section.title || schema.label }))) return;
        state.sections.splice(index, 1);
        onStructure();
      }, 'danger'),
    ]),
  ]);
  wrap.appendChild(head);

  section.items.forEach((item, idx) => content.appendChild(itemCard(section, item, idx)));

  content.appendChild(
    el('button', {
      class: 'add-btn',
      type: 'button',
      disabled: section.items.length >= 60 ? '' : null,
      onclick: () => { section.items.push(schema.blank()); onStructure(); },
    }, `+ ${t('action.addItem', { item: schemaItemLabel(section.type) })}`),
  );
  body.appendChild(content);
  wrap.appendChild(body);
  return wrap;
}

function addSectionPanel() {
  const wrap = el('div', { class: 'panel add-section' });
  const sel = el('select', {}, Object.entries(SECTION_SCHEMAS).map(
    ([type]) => el('option', { value: type }, schemaLabel(type)),
  ));
  wrap.appendChild(field(t('action.addSectionLabel'), sel));
  wrap.appendChild(
    el('button', {
      class: 'add-btn primary',
      type: 'button',
      onclick: () => {
        if (state.sections.length >= 35) return flash(label('Section limit reached','已达栏目数量上限'));
        const section = newSection(sel.value);
        state.sections.push(section);
        onStructure();
        const title = $('form').querySelector(`[data-src="sec.${section.id}.title"]`);
        title.focus();
        title.select();
      },
    }, `+ ${t('action.addSection')}`),
  );
  return wrap;
}

function buildForm() {
  buildDesignPane();
  buildSectionOutline();
  const form = $('form');
  form.innerHTML = '';
  form.appendChild(basicsPanel());
  state.sections.forEach((s, i) => form.appendChild(sectionPanel(s, i)));
  form.appendChild(addSectionPanel());
  for (const input of form.querySelectorAll('input')) {
    input.autocomplete = 'off';
    if (!input.hasAttribute('maxlength') && (input.type==='text' || input.type==='url')) input.maxLength = input.matches('.csv') ? 12000 : 240;
  }
  syncDocIdentity();
  syncHistoryButtons();
}

// ---- exports --------------------------------------------------------------
function slug() {
  const clean = (value) => String(value || '')
    .normalize('NFKC')
    .trim()
    .replace(/\s+/gu, '-')
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^[.-]+|[.-]+$/g, '');
  return [state.basics.name, state.meta.label].map(clean).filter(Boolean).join('-') || 'cv';
}

function download(content, filename, mime) {
  const blob = content instanceof Blob ? content : new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = el('a', { href: url, download: filename });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function flash(msg) {
  const n = $('toast');
  n.textContent = msg;
  n.classList.add('show');
  clearTimeout(flash._t);
  flash._t = setTimeout(() => n.classList.remove('show'), 1800);
}

function confirmDialog(message, confirmLabel = t('dialog.delete')) {
  return new Promise((resolve) => {
    const backdrop = $('dialog');
    const confirmBtn = $('dialog-confirm');
    const cancelBtn = $('dialog-cancel');
    $('dialog-msg').textContent = message;
    confirmBtn.textContent = confirmLabel;
    cancelBtn.textContent = t('dialog.cancel');
    backdrop.hidden = false;
    const prevFocus = document.activeElement;
    const done = (ok) => {
      backdrop.hidden = true;
      $('dialog-msg').textContent = '';
      confirmBtn.removeEventListener('click', onConfirm);
      cancelBtn.removeEventListener('click', onCancel);
      backdrop.removeEventListener('mousedown', onBackdrop);
      document.removeEventListener('keydown', onKey);
      if (prevFocus && prevFocus.focus) prevFocus.focus();
      resolve(ok);
    };
    const onConfirm = () => done(true);
    const onCancel = () => done(false);
    const onBackdrop = (e) => { if (e.target === backdrop) done(false); };
    const onKey = (e) => { if (e.key === 'Escape') { e.preventDefault(); done(false); } };
    confirmBtn.addEventListener('click', onConfirm);
    cancelBtn.addEventListener('click', onCancel);
    backdrop.addEventListener('mousedown', onBackdrop);
    document.addEventListener('keydown', onKey);
    cancelBtn.focus();
  });
}

async function exportPDF() {
  flash(t('export.buildingPdf'));
  try {
    const run = generation;
    await document.fonts.ready;
    if (run !== generation) return;
    const blob = await buildPDF(currentDoc());
    if (run !== generation) return;
    download(blob, slug() + '.pdf', 'application/pdf');
    flash(t('export.pdfDone'));
  } catch (e) {
    flash(t('export.pdfFailed', { message: e.message }));
  }
}
function exportDOCX() {
  try {
    download(buildDOCX(state), slug() + '.docx');
    flash(t('export.docxDone'));
  } catch (e) {
    flash(t('export.docxFailed', { message: e.message }));
  }
}
function exportSVG() { download(docToSVG(currentDoc()), slug() + '.svg', 'image/svg+xml'); flash(t('export.svgDone')); }
function exportEPS() { download(buildEPS(currentDoc()), slug() + '.eps'); flash(t('export.epsDone')); }
function exportPNG() {
  const run = generation;
  buildPNG(currentDoc())
    .then((b) => { if (run !== generation) return; download(b, slug() + '.png'); flash(t('export.pngDone')); })
    .catch((e) => flash(t('export.pngFailed', { message: e.message })));
}

function initLayoutDivider() {
  const divider = $('layout-divider');
  const toggle = $('btn-form-toggle');
  const layout = divider.closest('.layout');
  const MIN = 340;
  const clampW = (w) => Math.max(MIN, Math.min(Math.round(w), Math.round(window.innerWidth * 0.58)));

  const applyWidth = (w) => {
    document.documentElement.style.setProperty('--form-col', `${clampW(w)}px`);
  };
  const resetWidth = () => {
    document.documentElement.style.removeProperty('--form-col');
  };
  const setCollapsed = (on) => {
    document.body.classList.toggle('form-collapsed', on);
    toggle.setAttribute('aria-expanded', String(!on));
    toggle.dataset.i18nTitle = on ? 'sidebar.expand' : 'sidebar.collapse';
    toggle.title = t(toggle.dataset.i18nTitle);
  };
  expandFormPane = () => setCollapsed(false);


  toggle.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    e.stopPropagation();
    setCollapsed(!document.body.classList.contains('form-collapsed'));
  });
  toggle.addEventListener('click', (e) => {
    e.stopPropagation();
    if (e.detail === 0) setCollapsed(!document.body.classList.contains('form-collapsed'));
  });
  divider.addEventListener('click', () => {
    if (document.body.classList.contains('form-collapsed')) setCollapsed(false);
  });
  divider.addEventListener('dblclick', (e) => {
    if (!toggle.contains(e.target)) resetWidth();
  });

  divider.addEventListener('pointerdown', (e) => {
    if (toggle.contains(e.target) || document.body.classList.contains('form-collapsed')) return;
    e.preventDefault();
    divider.setPointerCapture(e.pointerId);
    document.body.classList.add('form-resizing');
    let width = null;
    const left = layout.getBoundingClientRect().left;
    const onMove = (ev) => {
      width = clampW(ev.clientX - left);
      applyWidth(width);
    };
    const onUp = () => {
      divider.removeEventListener('pointermove', onMove);
      divider.removeEventListener('pointerup', onUp);
      divider.removeEventListener('pointercancel', onUp);
      document.body.classList.remove('form-resizing');
    };
    divider.addEventListener('pointermove', onMove);
    divider.addEventListener('pointerup', onUp);
    divider.addEventListener('pointercancel', onUp);
  });
}

let expandFormPane = null;
function jumpToSrc(src) {
  previewCanvas?.hideSrcHighlight();
  setEditorTab('content');
  if (src === 'basics.summary') setActiveOutline('basics.summary');
  else if (src.startsWith('basics')) setActiveOutline('basics');
  else if (src.startsWith('sec.')) {
    const secId = src.split('.')[1];
    if (secId) setActiveOutline(`sec.${secId}`);
  }
  const form = $('form');
  let target = null;
  let path = src;
  while (path && !(target = form.querySelector(`[data-src="${CSS.escape(path)}"]`))) {
    const dot = path.lastIndexOf('.');
    path = dot > 0 ? path.slice(0, dot) : '';
  }
  if (!target) return;
  if (document.body.classList.contains('form-collapsed') && expandFormPane) expandFormPane();
  target.closest('.panel.collapsed')?.querySelector('.collapse-btn')?.click();
  target.scrollIntoView({ behavior: 'smooth', block: 'center' });
  const input = target.matches('input, [contenteditable]')
    ? target
    : target.querySelector('input, textarea, [contenteditable]');
  if (input) input.focus({ preventScroll: true });
  target.classList.remove('src-flash');
  void target.offsetWidth;
  target.classList.add('src-flash');
  setTimeout(() => target.classList.remove('src-flash'), 1800);
}

function init(session) {
  state = session?.doc ?? sampleData();
  initTheme($('btn-theme'), t);
  history.reset(state);
  previewCanvas = createPreviewCanvas({
    previewEl: $('preview'),
    wrapEl: document.querySelector('.preview-wrap'),
    barEl: $('canvas-bar'),
    budgetEl: $('page-budget'),
    metaEl: $('canvas-meta'),
    topMetaEl: $('canvas-top-meta'),
    t,
    onJumpToSrc: jumpToSrc,
  });

  storage = setupStorage({
    getCV:()=>state, reset, slug, flash, clearTab, confirm:confirmDialog,
    downloadJSON:saveJSON, thumbnail:doc=>docToPages(currentDoc(doc))[0]
  }, session);
  applyShellLocale();
  initMenus();
  initLayoutDivider();

  $('tab-content')?.addEventListener('click', () => setEditorTab('content'));
  $('tab-design')?.addEventListener('click', () => setEditorTab('design'));
  $('form')?.addEventListener('focusin', (e) => {
    const hit = e.target.closest?.('[data-src]');
    if (!hit) return;
    const src = hit.getAttribute('data-src') || '';
    if (src === 'basics.summary') setActiveOutline('basics.summary');
    else if (src.startsWith('basics')) setActiveOutline('basics');
    else if (src.startsWith('sec.')) {
      const secId = src.split('.')[1];
      if (secId) setActiveOutline(`sec.${secId}`);
    }
  });
  $('doc-label-input')?.addEventListener('input', (e) => {
    const val = e.target.value.trim().slice(0, 80);
    if (val) state.meta.label = val;
    else delete state.meta.label;
    pushDebouncedHistory();
  });

  $('btn-undo')?.addEventListener('click', undoDoc);
  $('btn-redo')?.addEventListener('click', redoDoc);
  $('btn-pdf').addEventListener('click', exportPDF);
  $('btn-docx').addEventListener('click', exportDOCX);
  $('btn-svg').addEventListener('click', exportSVG);
  $('btn-eps').addEventListener('click', exportEPS);
  $('btn-png').addEventListener('click', exportPNG);
  $('btn-print').addEventListener('click', printDoc);
  $('btn-save').addEventListener('click', storage.backup);
  $('btn-sample').addEventListener('click', loadSample);
  $('btn-clear').addEventListener('click', clearAll);
  $('btn-tailor').addEventListener('click', openTailor);
  $('btn-library').onclick = () => library();
  $('btn-language').onclick = () => {
    setLocale(getLocale() === 'zh' ? 'en' : 'zh');
    templateThumbCache.clear();
    applyShellLocale();
    buildForm();
    renderPreview();
  };
  $('btn-theme').onclick = () => toggleTheme($('btn-theme'), t);
  $('tab-preview').onclick = () => {
    document.body.classList.add('mobile-preview');
    for (const btn of document.querySelectorAll('.pane-tab')) {
      btn.classList.toggle('active',btn.id==='tab-preview');
      btn.setAttribute('aria-selected',String(btn.id==='tab-preview'));
    }
  };
  matchMedia('(max-width:960px)').addEventListener('change', () => {
    expandFormPane();
    setEditorTab(editorTab);
  });
  $('btn-new').onclick = () => replaceWith(empty());
  $('btn-load').onclick = () => $('file-load').click();
  $('file-load').onchange = async e => {
    const file=e.target.files[0];
    e.target.value='';
    if (!file) return;
    const run=generation;
    try {
      const {doc}=await readCV(file);
      if (run===generation) await replaceWith(doc);
    } catch {
      flash(label('Use a valid résumé JSON under 2 MB.','请选择 2 MB 以下的有效简历 JSON 文件。'));
    }
  };
  $('privacy').onclick=()=>dialog(label('Privacy','隐私说明'),
    node('p','',label('Lite does not store your CV in the cloud. Choose private mode, browser autosave or a local file. Projects outside the CV and undo history stay in this tab.','Lite 不会将您的简历保存在云端。您可以选择私密模式、浏览器自动保存或本地文件。简历之外的项目及撤销历史仅保留在当前标签页。')),
    node('p','',label('Browser CVs are unencrypted and shared with pages on this same origin. Use Storage & CVs to delete them. Delete downloaded files separately on your device.','浏览器简历未加密，同源页面可以访问。请在“存储与简历”中删除它们。下载的文件需在设备上另行删除。')),
    node('p','',aiPrivacy()));
  document.addEventListener('keydown',e=>{
    if ((!e.ctrlKey && !e.metaKey) || $('terms').open || $('modal').open || document.querySelector('.dialog-backdrop:not([hidden])') || activeTailor) return;
    if(e.key.toLowerCase()==='s'){ e.preventDefault(); storage.save(); }
    if(e.key.toLowerCase()==='z' && !e.target.closest('input, textarea, select, [contenteditable]')) {
      e.preventDefault();
      if(e.shiftKey) redoDoc(); else undoDoc();
    }
  });
  const fontsReady=()=>{
    $('font-pie').hidden=false;
    $('font-pie').classList.toggle('done',document.fonts.status==='loaded');
    $('font-pie-tip').textContent=document.fonts.status==='loaded'?t('fontpie.done'):t('fontpie.loading',{done:0,total:1});
    refreshPreview();
  };
  document.fonts.onloadingdone=fontsReady;
  document.fonts.onloading=()=>{$('font-pie').classList.remove('done');};
  window.addEventListener('pagehide',()=>{
    storage.detach();
    $('dialog-cancel').click();
    close();
    clearProjects();
    reset(empty());
    $('toast').textContent='';
    $('doc-label-input').value='';
  });
  applyShellLocale();
  buildForm();
  fontsReady();
}

function initMenus(){
  const groups = [...document.querySelectorAll('.export-menu,.account-menu')];
  function hide() {
    for (const group of groups) {
      group.classList.remove('open');
      group.querySelector('button').setAttribute('aria-expanded','false');
    }
  }
  for (const group of groups) {
    const trigger=group.querySelector('button');
    trigger.addEventListener('click',()=>{
      const wasOpen=group.classList.contains('open');
      hide();
      if (!wasOpen) {
        group.classList.add('open');
        trigger.setAttribute('aria-expanded','true');
      }
    });
  }
  document.addEventListener('click',e=>{
    if (!e.target.closest('.account-menu,.export-menu') || e.target.closest('.menu-item,#btn-language,#btn-theme')) hide();
  });
  document.addEventListener('keydown',e=>{if(e.key==='Escape') hide();});
}

function reset(next){
  generation++;
  activeTailor?.();
  state=next;
  history.reset(state);
  collapsedPanels.clear();
  activeOutlineKey='basics';
  expandFormPane();
  setEditorTab('content');
  previewCanvas.setZoom('fit');
  buildForm();
  renderPreview();
  $('form').scrollTop=0;
  document.querySelector('.preview-wrap').scrollTop=0;
}
function replaceWith(doc){return storage.replace(doc);}
function loadSample(){return replaceWith(sampleData());}
function clearTab(){
  clearProjects();
  reset(empty());
}
async function clearAll(){
  if (await confirmDialog(label('Clear the CV, projects and history in this tab? Saved copies will remain.','清空当前标签页的简历、项目和历史记录？已保存的副本仍会保留。'),t('toolbar.clear')) && await storage.leave()) {
    storage.detach();
    clearTab();
  }
}
function saveJSON(){
  try {
    download(serializeCV(state),slug()+'.json','application/json');
    flash(t('export.jsonDone'));
    return true;
  } catch {
    flash(label('Shorten the résumé or remove its photo before saving.','请缩短简历或移除照片后再保存。'));
    return false;
  }
}
function printDoc(){
  const style=el('style',{},'@page{size:'+state.meta.pageSize+';margin:0}');
  document.head.appendChild(style);
  window.print();
  style.remove();
}

function library(project) {
  openProjects(project, item=>{
    let section=state.sections.find(s=>s.type==='projects');
    if (!section) {
      section={...newSection('projects'),items:[]};
      state.sections.push(section);
    }
    section.items.push(item);
    onStructure();
    jumpToSrc('sec.'+section.id+'.'+(section.items.length-1)+'.name');
  });
}

let activeTailor=null;
let previewDraft=null;
function refreshPreview(){
  if (previewDraft) renderPreview(previewDraft,{readonly:true});
  else renderPreview();
}
function openTailor(){
  if (activeTailor) return;
  expandFormPane();
  setEditorTab('content');
  activeTailor=assist(null,state.basics,{
    state,
    preview:doc=>{previewDraft=doc;refreshPreview();},
    done:doc=>{
      activeTailor=null;
      previewDraft=null;
      if(doc) {history.push(state);state=doc;onStructure();}
      else renderPreview();
      syncHistoryButtons();
    }
  });
}
setupTerms(init, () => openBrowserCV(sampleData));
