// A small WYSIWYG editor for CV body fields. It edits rich text in a
// contenteditable surface (bold / italic / links / bullet + numbered lists,
// with indent) and stores plain **markdown** in the data model, so the export
// pipeline (markdown.js → layout.js → renderers) stays the single source of
// truth. Formatting uses document.execCommand, which every current browser
// still supports for contenteditable and gives us native undo/redo for free.
import { safeLinkUrl } from './url.js?v=2.2.10';
import { parseInline, parseBlocks } from './markdown.js?v=2.2.10';

// ---- markdown → HTML (populate the editor) --------------------------------

function esc(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
function escAttr(s) {
  return esc(s).replace(/"/g, '&quot;');
}

function inlineHtml(text) {
  return parseInline(text).map((seg) => {
    const t = esc(seg.text);
    if (safeLinkUrl(seg.href)) return `<a href="${escAttr(seg.href)}">${t || esc(seg.href)}</a>`;
    if (seg.bold && seg.italic) return `<strong><em>${t}</em></strong>`;
    if (seg.bold) return `<strong>${t}</strong>`;
    if (seg.italic) return `<em>${t}</em>`;
    return t;
  }).join('') || '<br>';
}

// Build one list (and its nested children) from a flat run of list blocks.
function buildList(items, pos, level, type) {
  const tag = type === 'ol' ? 'ol' : 'ul';
  let html = `<${tag}>`;
  while (pos < items.length && items[pos].level >= level) {
    const it = items[pos];
    if (it.level !== level || it.type !== type) break;
    let li = '<li>' + inlineHtml(it.text);
    pos++;
    if (pos < items.length && items[pos].level > level) {
      const child = buildList(items, pos, items[pos].level, items[pos].type);
      li += child.html;
      pos = child.pos;
    }
    html += li + '</li>';
  }
  return { html: html + `</${tag}>`, pos };
}

export function mdToHtml(md) {
  const blocks = parseBlocks(md);
  let html = '';
  let i = 0;
  while (i < blocks.length) {
    const b = blocks[i];
    if (b.type === 'p') { html += '<div>' + inlineHtml(b.text) + '</div>'; i++; }
    else if (b.type === 'space') { html += '<div><br></div>'; i++; }
    else { const r = buildList(blocks, i, b.level, b.type); html += r.html; i = r.pos; }
  }
  return html;
}

// ---- HTML → markdown (serialize on every edit) ----------------------------

function styleFlag(node, re) {
  return node.getAttribute && re.test(node.getAttribute('style') || '');
}

// Inline subtree → markdown, wrapping bold/italic and rebuilding links.
function inlineMd(node) {
  if (node.nodeType === 3) return node.nodeValue;
  if (node.nodeType !== 1) return '';
  const tag = node.tagName;
  if (tag === 'BR') return '\n';
  let inner = '';
  node.childNodes.forEach((c) => { inner += inlineMd(c); });
  if (tag === 'A') {
    const href = node.getAttribute('href') || '';
    return href ? `[${inner}](${href})` : inner;
  }
  const bold = tag === 'B' || tag === 'STRONG' || styleFlag(node, /font-weight\s*:\s*(bold|[6-9]00)/i);
  const italic = tag === 'I' || tag === 'EM' || styleFlag(node, /font-style\s*:\s*italic/i);
  let s = inner;
  if (italic && s.trim()) s = `*${s}*`;
  if (bold && s.trim()) s = `**${s}**`;
  return s;
}

function serializeList(listEl, out, depth) {
  const ordered = listEl.tagName === 'OL';
  let n = 1;
  listEl.childNodes.forEach((li) => {
    if (li.nodeType !== 1 || li.tagName !== 'LI') return;
    let text = '';
    const nested = [];
    li.childNodes.forEach((c) => {
      if (c.nodeType === 1 && (c.tagName === 'UL' || c.tagName === 'OL')) nested.push(c);
      else text += inlineMd(c);
    });
    const marker = ordered ? `${n++}. ` : '- ';
    out.push('  '.repeat(depth) + marker + text.replace(/\n/g, ' ').trim());
    nested.forEach((nl) => serializeList(nl, out, depth + 1));
  });
}

// Walk block-level children, emitting one markdown line per paragraph/list item.
function serializeBlocks(container, out) {
  let buf = '';
  const flush = () => { if (buf.trim()) out.push(buf.replace(/\n/g, ' ').trim()); buf = ''; };
  container.childNodes.forEach((node) => {
    if (node.nodeType === 3) { buf += node.nodeValue; return; }
    if (node.nodeType !== 1) return;
    const tag = node.tagName;
    if (tag === 'BR') { flush(); return; }
    if (tag === 'UL' || tag === 'OL') { flush(); serializeList(node, out, 0); return; }
    if (tag === 'DIV' || tag === 'P') {
      flush();
      const before = out.length;
      serializeBlocks(node, out);
      if (out.length === before) out.push(''); // preserve empty lines / paragraph gaps
      return;
    }
    buf += inlineMd(node); // inline element on the current line
  });
  flush();
}

export function htmlToMd(root) {
  const out = [];
  serializeBlocks(root, out);
  return out.join('\n').replace(/\n{3,}/g, '\n\n').replace(/^\n+|\n+$/g, '');
}

// ---- toolbar icons --------------------------------------------------------

const svg = (inner) =>
  `<svg viewBox="0 0 20 20" width="17" height="17" fill="none" stroke="currentColor" ` +
  `stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${inner}</svg>`;

const ICONS = {
  undo: svg('<path d="M7 6.5 3.5 10l3.5 3.5"/><path d="M3.5 10H12a4.5 4.5 0 1 1 0 9h-2"/>'),
  redo: svg('<path d="M13 6.5 16.5 10 13 13.5"/><path d="M16.5 10H8a4.5 4.5 0 1 0 0 9h2"/>'),
  bold: '<span class="rich-glyph" style="font-weight:800">B</span>',
  italic: '<span class="rich-glyph" style="font-style:italic;font-weight:600">I</span>',
  ul: svg('<circle cx="4" cy="6" r="1.15" fill="currentColor" stroke="none"/><circle cx="4" cy="10" r="1.15" fill="currentColor" stroke="none"/><circle cx="4" cy="14" r="1.15" fill="currentColor" stroke="none"/><path d="M8 6h9M8 10h9M8 14h9"/>'),
  ol: svg('<path d="M8 6h9M8 10h9M8 14h9"/><text x="1.4" y="7.6" font-size="6" fill="currentColor" stroke="none" font-family="sans-serif">1</text><text x="1.4" y="16" font-size="6" fill="currentColor" stroke="none" font-family="sans-serif">2</text>'),
  outdent: svg('<path d="M8 6h9M8 14h9"/><path d="M14 10H8"/><path d="M6 7.5 3 10l3 2.5z" fill="currentColor" stroke="none"/>'),
  indent: svg('<path d="M8 6h9M8 14h9"/><path d="M8 10h6"/><path d="M3 7.5 6 10l-3 2.5z" fill="currentColor" stroke="none"/>'),
  link: svg('<path d="M8.6 11.4 11.4 8.6"/><path d="M9 7.4 7 5.4a2.8 2.8 0 0 0-4 4l2 2"/><path d="M11 12.6l2 2a2.8 2.8 0 0 0 4-4l-2-2"/>'),
  clear: svg('<path d="M4 6h8M8 6v9"/><path d="M13 11l4 4M17 11l-4 4"/>'),
};

// ---- the widget -----------------------------------------------------------

// createRichEditor({ value, placeholder, labels, onChange, fonts, polish }) → wrapper.
// `labels` supplies localized button titles + link controls so this module stays
// i18n-free. `onChange(markdown)` fires on every edit. Optional `fonts` adds
// per-field font selects to the toolbar:
//   { value: { en, zh }, enOptions: [{ value, label }], zhOptions: [...],
//     enTitle, zhTitle, onChange({ en, zh }) }
// Optional `polish` = { title, onClick({ getValue, setValue, button }) } adds
// an AI button whose handler owns the whole polish flow.
export function createRichEditor({ value = '', placeholder = '', labels = {}, onChange, fonts = null, polish = null } = {}) {
  const wrap = document.createElement('div');
  wrap.className = 'rich-editor';

  const bar = document.createElement('div');
  bar.className = 'rich-toolbar';

  const input = document.createElement('div');
  input.className = 'rich-input';
  input.contentEditable = 'true';
  input.spellcheck = false;
  input.addEventListener('drop', e => e.preventDefault());
  input.setAttribute('role', 'textbox');
  input.setAttribute('aria-multiline', 'true');
  input.setAttribute('data-placeholder', placeholder);
  input.innerHTML = mdToHtml(value);

  const isEmpty = () => input.textContent.trim() === '' && !input.querySelector('li, img');
  const refreshEmpty = () => input.classList.toggle('is-empty', isEmpty());

  const exec = (cmd, arg = null) => {
    try { document.execCommand('styleWithCSS', false, false); } catch { /* older browsers */ }
    document.execCommand(cmd, false, arg);
  };

  const sync = () => {
    refreshEmpty();
    if (onChange) onChange(htmlToMd(input));
  };

  // Link entry lives in the top layer of the page so it is not clipped by the
  // editor's scrolling surface or a folding sidebar panel.
  const linkPopover = el('div', 'rich-link-popover');
  linkPopover.setAttribute('role', 'dialog');
  linkPopover.setAttribute('aria-label', labels.linkPrompt || 'Link URL');
  const linkInput = document.createElement('input');
  linkInput.className = 'rich-link-input';
  linkInput.autocomplete = 'off';
  linkInput.type = 'url';
  linkInput.placeholder = 'https://example.com';
  linkInput.setAttribute('aria-label', labels.linkPrompt || 'Link URL');
  const linkApply = el('button', 'rich-link-apply');
  linkApply.type = 'button';
  linkApply.textContent = labels.applyLink || 'Apply';
  const linkCancel = el('button', 'rich-link-cancel');
  linkCancel.type = 'button';
  linkCancel.textContent = '×';
  linkCancel.title = labels.cancelLink || 'Cancel';
  linkCancel.setAttribute('aria-label', linkCancel.title);
  linkPopover.append(linkInput, linkApply, linkCancel);

  let linkRange = null;
  let linkButton = null;

  const restoreLinkRange = () => {
    if (!linkRange) return false;
    input.focus();
    const selection = window.getSelection();
    selection.removeAllRanges();
    selection.addRange(linkRange);
    return true;
  };

  const closeLinkPopover = (restore = false) => {
    if (restore) restoreLinkRange();
    linkPopover.remove();
    window.removeEventListener('pagehide', onLinkScroll);
    document.removeEventListener('mousedown', onLinkOutside);
    document.removeEventListener('scroll', onLinkScroll, true);
    window.removeEventListener('resize', onLinkScroll);
    linkRange = null;
    linkButton = null;
  };

  const onLinkOutside = (e) => {
    if (!linkPopover.contains(e.target) && !linkButton?.contains(e.target)) closeLinkPopover();
  };
  const onLinkScroll = (e) => {
    // Long URLs scroll the input horizontally as the caret moves. That does
    // not move the selected text or invalidate the popup's page position.
    if (e.type === 'scroll' && linkPopover.contains(e.target)) return;
    closeLinkPopover();
  };

  const openLinkPopover = (btn) => {
    const selection = window.getSelection();
    if (!selection.rangeCount) return;
    const range = selection.getRangeAt(0);
    if (range.collapsed || !input.contains(range.commonAncestorContainer)) return;

    closeLinkPopover();
    linkRange = range.cloneRange();
    linkButton = btn;

    let node = range.commonAncestorContainer;
    if (node.nodeType !== 1) node = node.parentElement;
    const anchor = node?.closest?.('a');
    linkInput.value = anchor && input.contains(anchor) ? anchor.getAttribute('href') || '' : 'https://';

    document.body.appendChild(linkPopover);
    const rects = range.getClientRects();
    const rect = rects.length ? rects[rects.length - 1] : range.getBoundingClientRect();
    const gap = 7;
    const margin = 8;
    const popW = linkPopover.offsetWidth;
    const popH = linkPopover.offsetHeight;
    const left = Math.max(margin, Math.min(rect.left, window.innerWidth - popW - margin));
    let top = rect.bottom + gap;
    if (top + popH > window.innerHeight - margin) top = Math.max(margin, rect.top - popH - gap);
    linkPopover.style.left = `${left}px`;
    linkPopover.style.top = `${top}px`;

    window.addEventListener('pagehide', onLinkScroll, {once:true});
    document.addEventListener('mousedown', onLinkOutside);
    document.addEventListener('scroll', onLinkScroll, true);
    window.addEventListener('resize', onLinkScroll);
    linkInput.focus();
    linkInput.select();
  };

  const applyLink = () => {
    const url = safeLinkUrl(linkInput.value);
    if (!url || !restoreLinkRange()) return;
    exec('createLink', url);
    sync();
    updateStates();
    closeLinkPopover();
  };

  linkApply.addEventListener('click', applyLink);
  linkCancel.addEventListener('click', () => closeLinkPopover(true));
  linkInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); applyLink(); }
    else if (e.key === 'Escape') { e.preventDefault(); closeLinkPopover(true); }
  });

  // Toolbar layout mirrors the reference: history · emphasis · lists · indent · link · clear.
  const buttons = [
    { key: 'undo', cmd: 'undo', label: labels.undo },
    { key: 'redo', cmd: 'redo', label: labels.redo },
    { sep: true },
    { key: 'bold', cmd: 'bold', label: labels.bold, state: 'bold' },
    { key: 'italic', cmd: 'italic', label: labels.italic, state: 'italic' },
    { sep: true },
    { key: 'ul', cmd: 'insertUnorderedList', label: labels.bulletList, state: 'insertUnorderedList' },
    { key: 'ol', cmd: 'insertOrderedList', label: labels.numberList, state: 'insertOrderedList' },
    { key: 'outdent', cmd: 'outdent', label: labels.outdent },
    { key: 'indent', cmd: 'indent', label: labels.indent },
    { sep: true },
    { key: 'link', cmd: 'link', label: labels.link },
    { key: 'clear', cmd: 'clear', label: labels.clear },
  ];

  const stateBtns = [];
  for (const b of buttons) {
    if (b.sep) { bar.appendChild(el('span', 'rich-sep')); continue; }
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'rich-btn';
    btn.title = b.label || b.key;
    btn.setAttribute('aria-label', b.label || b.key);
    btn.innerHTML = ICONS[b.key];
    if (b.state) stateBtns.push({ btn, state: b.state });
    // mousedown (not click) so the editor keeps its selection while we act.
    btn.addEventListener('mousedown', (e) => {
      e.preventDefault();
      if (b.cmd === 'link') {
        openLinkPopover(btn);
        return;
      }
      input.focus();
      if (b.cmd === 'clear') {
        exec('removeFormat');
        exec('unlink');
      } else {
        exec(b.cmd);
      }
      sync();
      updateStates();
    });
    btn.addEventListener('click', e => {
      if (e.detail === 0) btn.dispatchEvent(new MouseEvent('mousedown', {cancelable:true}));
    });
    bar.appendChild(btn);
  }

  // Optional AI polish button — present only when the server has an LLM
  // configured; the handler owns the whole flow (request, preview, apply) and
  // gets this field's markdown accessors plus the button for a busy state.
  if (polish) {
    bar.appendChild(el('span', 'rich-sep'));
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'rich-btn rich-polish';
    btn.title = polish.title || 'AI polish';
    btn.setAttribute('aria-label', btn.title);
    const labelSpan = el('span', 'rich-glyph rich-ai');
    labelSpan.textContent = '✦ ' + (polish.label || 'AI');
    btn.appendChild(labelSpan);
    btn.addEventListener('mousedown', (e) => {
      e.preventDefault();
      if (!polish.onClick || btn.disabled) return;
      polish.onClick({
        getValue: () => htmlToMd(input),
        setValue: (md) => { input.innerHTML = mdToHtml(md); sync(); },
        button: btn,
        frame: wrap,
      });
    });
    btn.addEventListener('click', e => {
      if (e.detail === 0) btn.dispatchEvent(new MouseEvent('mousedown', {cancelable:true}));
    });
    bar.appendChild(btn);
  }

  // Per-field font selects, pinned to the right end of the toolbar. Empty
  // values make that script follow the document font.
  if (fonts) {
    const spacer = el('span', 'rich-flex-spacer');
    bar.appendChild(spacer);
    const current = { en: fonts.value?.en || '', zh: fonts.value?.zh || '' };
    const addFontSelect = (half, options, title) => {
      const sel = document.createElement('select');
      sel.className = 'rich-font-select';
      sel.title = title || '';
      sel.setAttribute('aria-label', sel.title);
      for (const opt of options || []) {
        const o = document.createElement('option');
        o.value = opt.value;
        o.textContent = opt.label;
        sel.appendChild(o);
      }
      sel.value = current[half];
      sel.classList.toggle('overridden', !!current[half]);
      sel.addEventListener('change', () => {
        current[half] = sel.value;
        sel.classList.toggle('overridden', !!sel.value);
        if (fonts.onChange) fonts.onChange({ ...current });
      });
      bar.appendChild(sel);
      return sel;
    };
    addFontSelect('en', fonts.enOptions, fonts.enTitle);
    addFontSelect('zh', fonts.zhOptions, fonts.zhTitle);
  }

  function updateStates() {
    for (const { btn, state } of stateBtns) {
      let on = false;
      try { on = document.queryCommandState(state); } catch { /* ignore */ }
      btn.classList.toggle('active', on);
    }
  }

  input.addEventListener('input', sync);
  input.addEventListener('keyup', updateStates);
  input.addEventListener('mouseup', updateStates);
  input.addEventListener('focus', updateStates);
  // Paste as plain text so external formatting can't smuggle in unknown markup.
  input.addEventListener('paste', (e) => {
    e.preventDefault();
    const text = (e.clipboardData || window.clipboardData).getData('text/plain');
    document.execCommand('insertText', false, text);
  });

  wrap.appendChild(bar);
  wrap.appendChild(input);
  refreshEmpty();
  return wrap;
}

function el(tag, className) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  return node;
}
