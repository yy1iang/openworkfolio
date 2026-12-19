// Shared DOM, timing, date formatting and modal helpers for the Editorial Studio UI.

export function el(tag, props = {}, children = []) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') node.className = v;
    else if (k === 'value') node.value = v;
    else if (k === 'html') node.innerHTML = v;
    else if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2), v);
    else if (v != null) node.setAttribute(k, v);
  }
  for (const c of [].concat(children)) {
    if (c == null) continue;
    node.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
  }
  return node;
}

export function $(id) {
  return document.getElementById(id);
}

export function debounce(fn, ms) {
  let timer;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), ms);
  };
}

// "Updated 14:03" for CVs touched today, "Updated Jul 10, 2026" otherwise.
export function formatUpdated(ts, locale = 'en') {
  const d = new Date(ts);
  const loc = locale === 'zh' ? 'zh-CN' : 'en-US';
  return d.toDateString() === new Date().toDateString()
    ? d.toLocaleTimeString(loc, { hour: '2-digit', minute: '2-digit' })
    : d.toLocaleDateString(loc, { year: 'numeric', month: 'short', day: 'numeric' });
}

// Shared modal shell: builds the backdrop, wires Escape and click-outside,
// and returns the body element to fill in.
export function modal(titleKey, extraClass, t) {
  const body = el('div', { class: 'modal-body' });
  const panel = el('div', { class: `dialog ${extraClass}`, role: 'dialog', 'aria-modal': 'true' }, [
    el('p', { class: 'dialog-msg' }, t(titleKey)),
    body,
  ]);
  const backdrop = el('div', { class: 'dialog-backdrop' }, [panel]);
  let onClose = null;
  const close = () => {
    document.removeEventListener('keydown', onKey);
    backdrop.remove();
    if (onClose) onClose();
  };
  const onKey = (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      close();
    }
  };
  backdrop.addEventListener('mousedown', (e) => { if (e.target === backdrop) close(); });
  document.addEventListener('keydown', onKey);
  document.body.appendChild(backdrop);
  return { body, panel, close, onClose: (fn) => { onClose = fn; } };
}
