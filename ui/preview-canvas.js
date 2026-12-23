// Interactive CV Preview Canvas: renders SVG pages, zoom controls, page-budget
// fill indicator, and hover-to-edit provenance navigation.
import { docToPages } from '../core/render-svg.js?v=2.2.10';
import { el } from './dom.js?v=2.2.10';

function estimateLastPageFill(doc) {
  const pages = doc?.pages || [];
  if (!pages.length) return 0;
  const last = pages[pages.length - 1];
  let maxY = 0;
  for (const p of last) {
    if (p.type === 'rect') {
      if (p.y === 0 && p.h >= doc.pageH - 1) continue; // full-page sidebar background
      maxY = Math.max(maxY, (p.y || 0) + (p.h || 0));
    } else if (p.type === 'line') {
      maxY = Math.max(maxY, p.y1 || 0, p.y2 || 0);
    } else if (p.type === 'image') {
      maxY = Math.max(maxY, (p.y || 0) + (p.h || 0));
    } else if (p.type === 'text') {
      maxY = Math.max(maxY, p.y || 0);
    } else if (p.type === 'path' && Array.isArray(p.segs)) {
      for (const s of p.segs) {
        if (s[0] === 'M' || s[0] === 'L') maxY = Math.max(maxY, s[2] || 0);
        else if (s[0] === 'C') maxY = Math.max(maxY, s[2] || 0, s[4] || 0, s[6] || 0);
      }
    }
  }
  const usable = Math.max(1, doc.pageH - 46);
  return Math.max(1, Math.min(100, Math.round((maxY / usable) * 100)));
}

export function createPreviewCanvas({ previewEl, wrapEl, barEl, budgetEl, metaEl, topMetaEl, t, onJumpToSrc }) {
  let zoom = 'fit';
  let lastDoc = null;
  let lastMeta = null;
  let srcOverlay = null;
  let srcOverlaySrc = null;

  function ensureSrcOverlay() {
    if (srcOverlay) return srcOverlay;
    srcOverlay = el('button', { class: 'src-highlight', type: 'button' });
    srcOverlay.addEventListener('click', () => { if (srcOverlaySrc) onJumpToSrc(srcOverlaySrc); });
    srcOverlay.addEventListener('mouseleave', hideSrcHighlight);
    document.body.appendChild(srcOverlay);
    return srcOverlay;
  }

  function hideSrcHighlight() {
    srcOverlaySrc = null;
    if (srcOverlay) srcOverlay.classList.remove('visible');
  }

  function showSrcHighlight(target) {
    const src = target.getAttribute('data-src');
    const page = target.closest('.page');
    if (!src || !page) return;
    if (src === srcOverlaySrc) return;
    let left = Infinity; let top = Infinity; let right = -Infinity; let bottom = -Infinity;
    for (const part of page.querySelectorAll(`[data-src="${CSS.escape(src)}"]`)) {
      const r = part.getBoundingClientRect();
      if (!r.width && !r.height) continue;
      left = Math.min(left, r.left); top = Math.min(top, r.top);
      right = Math.max(right, r.right); bottom = Math.max(bottom, r.bottom);
    }
    if (!isFinite(left)) return;
    const pad = 4;
    const box = ensureSrcOverlay();
    box.style.left = `${left - pad}px`;
    box.style.top = `${top - pad}px`;
    box.style.width = `${right - left + pad * 2}px`;
    box.style.height = `${bottom - top + pad * 2}px`;
    box.title = t('preview.clickToEdit');
    srcOverlaySrc = src;
    box.classList.add('visible');
  }

  function applyZoomToPages(doc) {
    const pages = previewEl.querySelectorAll('.page');
    const baseW = doc ? Math.round(doc.pageW * 1.22) : 720;
    for (const page of pages) {
      if (zoom === 'fit') {
        page.style.width = '';
      } else {
        const scale = Number(zoom) || 1;
        page.style.width = `${Math.round(baseW * scale)}px`;
      }
    }
  }

  function updateStatusBar(doc, meta) {
    if (!doc) return;
    const pages = doc.pages.length;
    const pct = estimateLastPageFill(doc);
    if (budgetEl) {
      budgetEl.classList.remove('is-healthy', 'is-overflow');
      if (pages === 1) {
        budgetEl.textContent = t('canvas.pageSingle', { pct });
        budgetEl.classList.add('is-healthy');
      } else if (pct < 35) {
        budgetEl.textContent = t('canvas.pageOverflow', { pages, pct });
        budgetEl.classList.add('is-overflow');
      } else {
        budgetEl.textContent = t('canvas.pageMulti', { pages, pct });
      }
    }
    if (meta) {
      const tplName = t(`template.${meta.template || 'classic'}`);
      const sizeName = (meta.pageSize || 'A4') === 'Letter' ? t('style.letter') : 'A4';
      const label = `${sizeName} · ${tplName}`;
      if (metaEl) metaEl.textContent = label;
      if (topMetaEl) topMetaEl.textContent = label;
    }
  }

  function renderDoc(doc, meta, opts = {}) {
    lastDoc = doc;
    lastMeta = meta;
    const pages = docToPages(doc, { scale: 1, tagSources: !opts.readonly });
    previewEl.innerHTML = pages.map((svg) => `<div class="page">${svg}</div>`).join('');
    previewEl.classList.toggle('is-tailor-preview', !!opts.readonly);
    applyZoomToPages(doc);
    updateStatusBar(doc, meta);
    hideSrcHighlight();
  }

  function renderError(message) {
    previewEl.replaceChildren(el('div', { class:'error' }, message));
    hideSrcHighlight();
  }

  function setZoom(mode) {
    zoom = mode || 'fit';
    if (barEl) {
      for (const btn of barEl.querySelectorAll('.canvas-zoom-btn')) {
        const active = btn.dataset.zoom === zoom;
        btn.classList.toggle('active', active);
        btn.setAttribute('aria-pressed', String(active));
      }
    }
    applyZoomToPages(lastDoc);
    hideSrcHighlight();
  }

  function refreshLabels() {
    updateStatusBar(lastDoc, lastMeta);
  }

  // Bind events
  if (barEl) {
    barEl.addEventListener('click', (e) => {
      const btn = e.target.closest('.canvas-zoom-btn');
      if (btn) setZoom(btn.dataset.zoom);
    });
  }
  if (budgetEl) {
    budgetEl.addEventListener('click', () => {
      const pages = previewEl.querySelectorAll('.page');
      const target = pages[pages.length - 1];
      if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }

  previewEl.addEventListener('click', e => {
    if (previewEl.classList.contains('is-tailor-preview') || e.target.closest('a')) return;
    const part = e.target.closest('[data-src]');
    if (part) onJumpToSrc(part.dataset.src);
  });
  previewEl.addEventListener('mouseover', (e) => {
    if (previewEl.classList.contains('is-tailor-preview')) { hideSrcHighlight(); return; }
    if (e.target.closest?.('a[href]')) { hideSrcHighlight(); return; }
    const tagged = e.target.closest?.('[data-src]');
    if (tagged) showSrcHighlight(tagged);
    else hideSrcHighlight();
  });
  document.addEventListener('mouseover', (e) => {
    if (!srcOverlaySrc) return;
    if (srcOverlay?.contains(e.target) || previewEl.contains(e.target)) return;
    hideSrcHighlight();
  });
  if (wrapEl) wrapEl.addEventListener('scroll', hideSrcHighlight, { passive: true });
  window.addEventListener('resize', hideSrcHighlight);

  return {
    renderDoc,
    renderError,
    setZoom,
    refreshLabels,
    hideSrcHighlight,
  };
}
