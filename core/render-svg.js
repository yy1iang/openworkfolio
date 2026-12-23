// SVG renderer. The on-screen preview and the .svg export both come from here,
// so what you see is exactly what you export.
import { cjkFontSpec, svgFontAttrs } from './fonts.js?v=2.2.10';
import { flatten } from './layout.js?v=2.2.10';
import { safeLinkUrl } from './url.js?v=2.2.10';

function esc(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function n(v) {
  return Math.round(v * 100) / 100;
}

function attr(f) {
  return `font-family="${esc(f.family)}" font-weight="${f.weight}" font-style="${f.style}"`;
}

function isCJKChar(ch) {
  const cp = ch.codePointAt(0);
  return (
    (cp >= 0x2e80 && cp <= 0x303f) ||   // CJK radicals, symbols and punctuation
    (cp >= 0x3400 && cp <= 0x9fff) ||   // CJK unified ideographs
    (cp >= 0xf900 && cp <= 0xfaff) ||   // CJK compatibility ideographs
    (cp >= 0xff00 && cp <= 0xffef) ||   // fullwidth forms
    (cp >= 0x20000 && cp <= 0x2ebef) || // CJK extension planes
    (cp >= 0x3040 && cp <= 0x30ff) ||   // Japanese kana
    (cp >= 0xac00 && cp <= 0xd7af)      // Korean hangul
  );
}

function scriptRuns(text) {
  const runs = [];
  let cur = null;
  for (const ch of String(text ?? '')) {
    const cjk = isCJKChar(ch);
    if (cur && cur.cjk === cjk) cur.text += ch;
    else runs.push((cur = { text: ch, cjk }));
  }
  return runs;
}

let clipSeq = 0; // unique clipPath ids — several SVGs can share the document

function primSVG(p, tagSources) {
  // Preview-only provenance hook: which form field produced this primitive.
  const src = tagSources && p.src ? ` data-src="${esc(p.src)}"` : '';
  if (p.type === 'image') {
    const id = 'imclip' + (++clipSeq);
    const clip = p.shape === 'circle'
      ? `<circle cx="${n(p.x + p.w / 2)}" cy="${n(p.y + p.h / 2)}" r="${n(Math.min(p.w, p.h) / 2)}"/>`
      : `<rect x="${n(p.x)}" y="${n(p.y)}" width="${n(p.w)}" height="${n(p.h)}"/>`;
    return (
      `<defs><clipPath id="${id}">${clip}</clipPath></defs>` +
      `<image x="${n(p.x)}" y="${n(p.y)}" width="${n(p.w)}" height="${n(p.h)}" href="${esc(p.href)}"` +
      ` preserveAspectRatio="xMidYMid slice" clip-path="url(#${id})"${src}/>`
    );
  }
  if (p.type === 'rect') {
    return `<rect x="${n(p.x)}" y="${n(p.y)}" width="${n(p.w)}" height="${n(p.h)}" fill="${p.color}"${src}/>`;
  }
  if (p.type === 'path') {
    const d = p.segs.map((s) => s[0] + s.slice(1).map(n).join(' ')).join(' ');
    return `<path d="${d}" fill="${p.color}"${src}/>`;
  }
  if (p.type === 'line') {
    return `<line x1="${n(p.x1)}" y1="${n(p.y1)}" x2="${n(p.x2)}" y2="${n(p.y2)}" stroke="${p.color}" stroke-width="${n(p.width)}"${src}/>`;
  }
  if (p.type === 'text') {
    const f = svgFontAttrs(p.spec);
    const runs = scriptRuns(p.text);
    let node;
    if (!runs.some((r) => r.cjk)) {
      node = `<text x="${n(p.x)}" y="${n(p.y)}" ${attr(f)} font-size="${n(p.size)}" fill="${p.color}"${src}>${esc(p.text)}</text>`;
    } else {
      // SVG font fallback can vary by browser, so make CJK runs explicit. Latin
      // keeps the selected body face; Han/Kana/Hangul/fullwidth runs use either
      // the selected CJK face or the shared CJK fallback stack.
      const cjk = svgFontAttrs(cjkFontSpec(p.spec));
      const body = runs.map((r) => {
        const a = r.cjk ? ` ${attr(cjk)} lang="zh"` : '';
        return `<tspan${a}>${esc(r.text)}</tspan>`;
      }).join('');
      node = `<text x="${n(p.x)}" y="${n(p.y)}" ${attr(f)} font-size="${n(p.size)}" fill="${p.color}"${src}>${body}</text>`;
    }
    const href = safeLinkUrl(p.href);
    return href ? `<a href="${esc(href)}" target="_blank" rel="noopener noreferrer">${node}</a>` : node;
  }
  return '';
}

// One page → standalone SVG string. `tagSources` adds data-src provenance
// attributes for the interactive preview; exports leave it off.
export function pageToSVG(prims, pageW, pageH, { scale = 1, withShadow = false, tagSources = false } = {}) {
  const body = prims.map((p) => primSVG(p, tagSources)).join('\n');
  const W = n(pageW * scale);
  const H = n(pageH * scale);
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${n(pageW)} ${n(pageH)}">` +
    `<rect x="0" y="0" width="${n(pageW)}" height="${n(pageH)}" fill="#ffffff"/>` +
    body +
    `</svg>`
  );
}

// Whole document stacked vertically into one SVG file (for .svg export).
export function docToSVG(doc) {
  const { prims, w, h } = flatten(doc);
  const pageBg = doc.pages
    .map((_, i) => `<rect x="0" y="${n(i * doc.pageH)}" width="${n(w)}" height="${n(doc.pageH)}" fill="#ffffff"/>`)
    .join('');
  const body = prims.map((p) => primSVG(p, false)).join('\n');
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${n(w)}" height="${n(h)}" viewBox="0 0 ${n(w)} ${n(h)}">` +
    pageBg +
    body +
    `</svg>`
  );
}

// Per-page SVG strings, used by the live preview (each page is its own element).
export function docToPages(doc, opts) {
  return doc.pages.map((prims) => pageToSVG(prims, doc.pageW, doc.pageH, opts));
}
