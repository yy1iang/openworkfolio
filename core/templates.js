// Templates turn the CV data model into laid-out vector primitives via a Doc.
// Shared low-level drawers keep the templates short and visually consistent.
import { Doc } from './layout.js?v=2.2.10';
import { DEFAULT_CJK, font } from './fonts.js?v=2.2.10';
import { textWidth } from './measure.js?v=2.2.10';
import { parseInline, parseBlocks } from './markdown.js?v=2.2.10';
import { normalizeDoiUrl, normalizeProfileUrl, displayProfileText } from './url.js?v=2.2.10';

// ---- small helpers --------------------------------------------------------

function dateStr(it) {
  return [it.start, it.end].filter(Boolean).join(' – ');
}

function bodyFont(th, opts = {}) {
  return font(th.fam, { ...opts, cjkFam: th.cjkFam });
}

// Per-field font override: rich body fields (summary, highlights, details, …)
// may carry `obj.fieldFonts[key] = { en, zh }` chosen in their editor toolbar.
// Unset halves inherit the document fonts from the toolbar.
function fieldTheme(th, obj, key) {
  const o = obj && obj.fieldFonts && obj.fieldFonts[key];
  if (!o || (!o.en && !o.zh)) return th;
  return { ...th, fam: o.en || th.fam, cjkFam: o.zh || th.cjkFam };
}

// Section heading: uppercase label, optional underline rule.
function heading(doc, title, th) {
  doc.gap(16);
  const size = 10;
  doc.ensure(size + 18);
  const baseline = doc.y + size;
  doc.textAt((title || '').toUpperCase(), doc.colX, baseline, bodyFont(th, { bold: true }), size, th.headingColor || th.accent);
  doc.y += size + 7;
  if (th.headingRule !== false) {
    doc.line(doc.colX, doc.y, doc.colX + doc.colW, doc.y, th.line, 0.75);
    doc.y += 9;
  } else {
    doc.y += 4;
  }
}

// "Title ............ dates" row with bold title and right-aligned dates.
// In a column too narrow for the pair (e.g. the modern template's sidebar)
// the title wraps at full width and the dates drop to their own line.
function rowTitleDates(doc, title, dates, th, opts = {}) {
  const size = opts.size || 10;
  const lh = size * 1.42;
  const tspec = bodyFont(th, { bold: true });
  const dspec = bodyFont(th);
  const dsize = Math.min(size - 0.5, 9.2);
  const tw = title ? textWidth(title, tspec, size) : 0;
  const dw = dates ? textWidth(dates, dspec, dsize) : 0;
  if (title && tw > doc.colW - (dates ? dw + 10 : 0)) {
    doc.text(title, tspec, size, opts.titleColor || th.ink, { lineHeight: lh, href: opts.href });
    if (dates) {
      doc.ensure(dsize * 1.4);
      doc.textAt(dates, doc.colX, doc.y + dsize, dspec, dsize, th.muted);
      doc.y += dsize * 1.4;
    }
    return;
  }
  doc.ensure(lh);
  const baseline = doc.y + size;
  if (title) doc.textAt(title, doc.colX, baseline, tspec, size, opts.titleColor || th.ink, 'left', opts.href);
  if (dates) doc.textAt(dates, doc.colX + doc.colW, baseline, dspec, dsize, th.muted, 'right');
  doc.y += lh;
}

function subLine(doc, text, th, color, italic = true, topGap = 1.5, href = '') {
  if (!text) return;
  const size = 9.5;
  const lh = size * 1.38;
  doc.gap(topGap);
  doc.ensure(lh);
  const baseline = doc.y + size;
  doc.textAt(text, doc.colX, baseline, bodyFont(th, { italic }), size, color || th.sub, 'left', href);
  doc.y += lh;
}

// Secondary organization row with location aligned under the date range.
// Stacks the two sides when the column is too narrow for both on one line.
function subLineSides(doc, left, right, th, color, italic = true) {
  if (!left && !right) return;
  const size = 9.5;
  const lh = size * 1.38;
  const spec = bodyFont(th, { italic });
  const c = color || th.sub;
  doc.gap(1.5);
  const lw = left ? textWidth(left, spec, size) : 0;
  const rw = right ? textWidth(right, spec, size) : 0;
  if (lw + rw + (left && right ? 10 : 0) > doc.colW) {
    if (left) doc.text(left, spec, size, c, { lineHeight: lh });
    if (right) {
      doc.ensure(lh);
      doc.textAt(right, doc.colX, doc.y + size, spec, size, c);
      doc.y += lh;
    }
    return;
  }
  doc.ensure(lh);
  const baseline = doc.y + size;
  if (left) doc.textAt(left, doc.colX, baseline, spec, size, c);
  if (right) doc.textAt(right, doc.colX + doc.colW, baseline, spec, size, c, 'right');
  doc.y += lh;
}

// Markdown list markers by nesting depth (unordered lists alternate glyphs).
const UL_MARKS = ['•', '◦', '‣'];

// Render a markdown string as laid-out blocks: bullet lists ("- "), numbered
// lists ("1. ", indent two spaces per level) and plain paragraphs, all with
// inline **bold** / *italic* / [links]. Bullets appear only where the author
// typed a list marker — there is no automatic per-line bullet.
function richBody(doc, md, th, size, color, opts = {}) {
  const lh = opts.lineHeight != null ? opts.lineHeight : size * 1.55;
  const indentUnit = 13;
  const ink = color || th.ink;
  const inlineOpts = { lineHeight: lh, linkColor: th.accent };
  for (const blk of parseBlocks(md)) {
    if (blk.type === 'space') { doc.gap(size * 0.55); continue; }
    if (blk.type === 'p') {
      doc.richText(parseInline(blk.text), bodyFont(th), size, ink, { ...inlineOpts, align: opts.align });
      doc.gap(3.5);
      continue;
    }
    // List item: draw the marker, then wrap the text in a hanging-indent column.
    const bx = doc.colX;
    const bw = doc.colW;
    const pad = blk.level * indentUnit;
    const marker = blk.type === 'ol' ? blk.ordinal + '.' : UL_MARKS[blk.level % UL_MARKS.length];
    const hang = blk.type === 'ol' ? 15 : 11;
    doc.ensure(lh);
    doc.textAt(marker, bx + pad + 1, doc.y + size, bodyFont(th, { bold: true }), size, th.accent);
    doc.startColumn(bx + pad + hang, bw - pad - hang, doc.y, doc.bottom);
    doc.richText(parseInline(blk.text), bodyFont(th), size, ink, inlineOpts);
    doc.startColumn(bx, bw, doc.y, doc.bottom);
    doc.gap(3.2);
  }
}

function contactItems(b) {
  return [
    { kind: 'email', group: 'contact', text: b.email, href: b.email ? `mailto:${b.email.trim()}` : '' },
    { kind: 'phone', group: 'contact', text: b.phone, href: '' },
    { kind: 'location', group: 'contact', text: b.location, href: '' },
    { kind: 'website', group: 'contact', text: displayProfileText('website', b.website), href: normalizeProfileUrl('website', b.website) },
    { kind: 'github', group: 'profile', text: displayProfileText('github', b.github), href: normalizeProfileUrl('github', b.github) },
    { kind: 'linkedin', group: 'profile', text: displayProfileText('linkedin', b.linkedin), href: normalizeProfileUrl('linkedin', b.linkedin) },
    { kind: 'scholar', group: 'profile', text: displayProfileText('scholar', b.scholar), href: normalizeProfileUrl('scholar', b.scholar) },
  ].filter((it) => it.text);
}

function contactIcon(doc, kind, x, baseline, size, color) {
  const top = baseline - size + 2;
  const w = 8;
  const h = 6;
  const lw = 0.65;
  if (kind === 'email') {
    doc.line(x, top, x + w, top, color, lw);
    doc.line(x + w, top, x + w, top + h, color, lw);
    doc.line(x + w, top + h, x, top + h, color, lw);
    doc.line(x, top + h, x, top, color, lw);
    doc.line(x, top + 1, x + w / 2, top + h - 1, color, lw);
    doc.line(x + w, top + 1, x + w / 2, top + h - 1, color, lw);
  } else if (kind === 'phone') {
    const px = x + 1.5;
    doc.line(px, top - 1, px + 5, top - 1, color, lw);
    doc.line(px + 5, top - 1, px + 5, top + h + 1, color, lw);
    doc.line(px + 5, top + h + 1, px, top + h + 1, color, lw);
    doc.line(px, top + h + 1, px, top - 1, color, lw);
    doc.line(px + 2, top + h, px + 3, top + h, color, lw);
  } else if (kind === 'location') {
    doc.line(x + 4, top - 1, x + 7, top + 2.5, color, lw);
    doc.line(x + 7, top + 2.5, x + 4, top + h + 2, color, lw);
    doc.line(x + 4, top + h + 2, x + 1, top + 2.5, color, lw);
    doc.line(x + 1, top + 2.5, x + 4, top - 1, color, lw);
    doc.line(x + 3.25, top + 2.5, x + 4.75, top + 2.5, color, lw);
  } else if (kind === 'website') {
    doc.line(x + 1, top + 2, x + 1, top + h + 1, color, lw);
    doc.line(x + 1, top + h + 1, x + 6, top + h + 1, color, lw);
    doc.line(x + 6, top + h + 1, x + 6, top + 4, color, lw);
    doc.line(x + 1, top + 2, x + 3.5, top + 2, color, lw);
    doc.line(x + 3.5, top + h - 1, x + 7, top, color, lw);
    doc.line(x + 4.5, top, x + 7, top, color, lw);
    doc.line(x + 7, top, x + 7, top + 2.5, color, lw);
  } else if (kind === 'github') {
    // Minimal git-branch glyph: trunk + branch + three commit nodes
    doc.line(x + 2, top + 0.5, x + 2, top + h + 0.5, color, lw);
    doc.line(x + 2, top + h - 1.2, x + 6, top + 1.8, color, lw);
    doc.rect(x + 1.1, top - 0.4, 1.8, 1.8, color);
    doc.rect(x + 1.1, top + h - 0.6, 1.8, 1.8, color);
    doc.rect(x + 5.1, top + 0.6, 1.8, 1.8, color);
  } else if (kind === 'linkedin') {
    // Minimal framed "in" badge
    doc.line(x + 0.5, top - 0.5, x + 7.5, top - 0.5, color, lw);
    doc.line(x + 7.5, top - 0.5, x + 7.5, top + h + 0.8, color, lw);
    doc.line(x + 7.5, top + h + 0.8, x + 0.5, top + h + 0.8, color, lw);
    doc.line(x + 0.5, top + h + 0.8, x + 0.5, top - 0.5, color, lw);
    // "i" dot + stem
    doc.rect(x + 1.9, top + 0.8, 0.9, 0.9, color);
    doc.line(x + 2.35, top + 2.5, x + 2.35, top + h - 0.3, color, lw);
    // "n" stem + arch
    doc.line(x + 3.9, top + 2.5, x + 3.9, top + h - 0.3, color, lw);
    doc.line(x + 3.9, top + 2.7, x + 5.9, top + 2.7, color, lw);
    doc.line(x + 5.9, top + 2.7, x + 5.9, top + h - 0.3, color, lw);
  } else if (kind === 'scholar') {
    // Minimal graduation cap (mortarboard) + tassel
    doc.line(x + 4, top - 0.6, x + 7.8, top + 1.8, color, lw);
    doc.line(x + 7.8, top + 1.8, x + 4, top + 4.2, color, lw);
    doc.line(x + 4, top + 4.2, x + 0.2, top + 1.8, color, lw);
    doc.line(x + 0.2, top + 1.8, x + 4, top - 0.6, color, lw);
    doc.line(x + 1.8, top + 3.1, x + 1.8, top + h - 0.2, color, lw);
    doc.line(x + 1.8, top + h - 0.2, x + 6.2, top + h - 0.2, color, lw);
    doc.line(x + 6.2, top + h - 0.2, x + 6.2, top + 3.1, color, lw);
    doc.line(x + 7.2, top + 2.2, x + 7.2, top + h + 0.4, color, lw);
  }
}

function contactItemWidth(it, spec, size) {
  return 12 + textWidth(it.text, spec, size);
}

function contactLine(doc, items, th, opts = {}) {
  if (!items.length) return;
  const size = opts.size || 9;
  const lineHeight = opts.lineHeight || 12;
  const rowGap = opts.rowGap != null ? opts.rowGap : 4.5;
  const spec = bodyFont(th);
  const color = opts.color || th.muted;
  const iconColor = opts.iconColor || th.accent;
  const x0 = opts.x != null ? opts.x : doc.colX;
  const maxW = opts.width != null ? opts.width : doc.colW;
  const align = opts.align || 'left';
  const sep = '•';
  const sepW = textWidth(sep, spec, size);
  const sepGap = 7;
  const rows = [];
  let row = [];
  let rowW = 0;

  for (const it of items) {
    const w = contactItemWidth(it, spec, size);
    const groupBreak = row.length && row[0].group !== it.group;
    const addW = row.length ? sepGap + sepW + sepGap + w : w;
    if (groupBreak || (row.length && rowW + addW > maxW)) {
      rows.push({ items: row, width: rowW });
      row = [it];
      rowW = w;
    } else {
      row.push(it);
      rowW += addW;
    }
  }
  if (row.length) rows.push({ items: row, width: rowW });

  for (let ri = 0; ri < rows.length; ri++) {
    const r = rows[ri];
    if (ri > 0) doc.y += rowGap;
    doc.ensure(lineHeight);
    const baseline = doc.y + size;
    let x = x0;
    if (align === 'center') x = x0 + (maxW - r.width) / 2;
    else if (align === 'right') x = x0 + maxW - r.width;
    for (let i = 0; i < r.items.length; i++) {
      const it = r.items[i];
      if (i) {
        x += sepGap;
        doc.textAt(sep, x, baseline, spec, size, color);
        x += sepW + sepGap;
      }
      doc.source(`basics.${it.kind}`);
      contactIcon(doc, it.kind, x, baseline, size, iconColor);
      x += 12;
      doc.textAt(it.text, x, baseline, spec, size, color, 'left', it.href || '');
      x += textWidth(it.text, spec, size);
      doc.source(null);
    }
    doc.y += lineHeight;
  }
}

function contactList(doc, items, th, opts = {}) {
  const size = opts.size || 9;
  const lineHeight = opts.lineHeight || 12.5;
  const spec = bodyFont(th);
  const color = opts.color || th.sub;
  const iconColor = opts.iconColor || th.accent;
  for (const it of items) {
    doc.ensure(lineHeight);
    const indent = 12;
    doc.source(`basics.${it.kind}`);
    contactIcon(doc, it.kind, doc.colX, doc.y + size, size, iconColor);
    doc.text(it.text, spec, size, color, { x: doc.colX + indent, width: doc.colW - indent, lineHeight, href: it.href || '' });
    doc.source(null);
    doc.gap(2);
  }
}

// ---- per-item drawers -----------------------------------------------------
// Each drawer tags what it draws with a source path ("sec.<id>.<index>.<field>")
// so the interactive preview can jump back to the matching form field.

function expItem(doc, it, th, src) {
  const tag = (f) => doc.source(src && `${src}.${f}`);
  const title = it.position || it.company;
  tag('position');
  rowTitleDates(doc, title, dateStr(it), th, { size: 10.2 });
  const organization = it.position ? [it.company, it.department].filter(Boolean).join(' · ') : '';
  tag('company');
  subLineSides(doc, organization, it.location, th, th.accent);
  if ((organization || it.location) && it.highlights) doc.gap(4.5);
  tag('highlights');
  richBody(doc, it.highlights, fieldTheme(th, it, 'highlights'), 9.5);
  doc.source(null);
  doc.gap(11);
}

function eduItem(doc, it, th, src) {
  const tag = (f) => doc.source(src && `${src}.${f}`);
  const title = [it.major, it.degree].filter(Boolean).join(' · ') || it.institution;
  tag('major');
  rowTitleDates(doc, title, dateStr(it), th);
  const institution = title !== it.institution ? it.institution : '';
  tag('institution');
  subLineSides(doc, institution, it.location, th, th.accent);
  if ((institution || it.location) && it.details) doc.gap(4);
  tag('details');
  richBody(doc, it.details, fieldTheme(th, it, 'details'), 9);
  doc.source(null);
  doc.gap(9);
}

function projItem(doc, it, th, src) {
  const tag = (f) => doc.source(src && `${src}.${f}`);
  tag('name');
  rowTitleDates(doc, it.name, dateStr(it), th);
  tag('role');
  if (it.role) subLine(doc, it.role, th, th.accent);
  tag('url');
  if (it.url) subLine(doc, it.url, th, th.accent, false);
  if ((it.role || it.url) && it.description) doc.gap(3.5);
  tag('description');
  richBody(doc, it.description, fieldTheme(th, it, 'description'), 9.5, th.sub);
  doc.source(null);
  doc.gap(9);
}

function publicationItem(doc, it, th, src) {
  const doiEnabled = it.doiEnabled === true || (it.doiEnabled == null && !!it.doiUrl);
  const href = doiEnabled ? normalizeDoiUrl(it.doiUrl) : '';
  const segments = [];
  const add = (text, style = {}) => {
    if (!text) return;
    if (segments.length) segments.push({ text: '. ', ...(href ? { href } : {}) });
    segments.push({ text, ...(href ? { href } : {}), ...style });
  };
  // Support **bold** author highlights without letting corresponding-author `*`
  // markers (e.g. "Rui Xia*, Yi Liao*") trigger italic parsing.
  const addAuthors = (text) => {
    if (!text) return;
    if (segments.length) segments.push({ text: '. ', ...(href ? { href } : {}) });
    const s = String(text);
    const re = /\*\*([^*]+)\*\*/g;
    let last = 0;
    let m;
    while ((m = re.exec(s)) !== null) {
      if (m.index > last) segments.push({ text: s.slice(last, m.index), ...(href ? { href } : {}) });
      segments.push({ text: m[1], bold: true, ...(href ? { href } : {}) });
      last = m.index + m[0].length;
    }
    if (last < s.length) segments.push({ text: s.slice(last), ...(href ? { href } : {}) });
  };
  addAuthors(it.authors);
  add(it.title, { bold: true });
  add(it.venue, { italic: true });
  add(it.date);
  doc.source(src);
  if (segments.length) {
    doc.richText(segments, bodyFont(th), 9.5, '#000000', {
      lineHeight: 13.5,
      linkColor: '#000000',
    });
  }
  doc.source(null);
  doc.gap(6);
}

function customItem(doc, it, th, src) {
  const tag = (f) => doc.source(src && `${src}.${f}`);
  tag('heading');
  rowTitleDates(doc, it.heading, '', th);
  tag('subheading');
  subLine(doc, it.subheading, th);
  tag('body');
  richBody(doc, it.body, fieldTheme(th, it, 'body'), 9.5);
  doc.source(null);
  doc.gap(9);
}

function skillsBlock(doc, items, th, opts = {}, src) {
  const labelColor = opts.labelColor || th.ink;
  const textColor = opts.textColor || th.sub;
  (items || []).forEach((it, i) => {
    const kws = (it.keywords || []).filter(Boolean);
    if (it.name) {
      doc.source(src && `${src}.${i}.name`);
      doc.ensure(13);
      const baseline = doc.y + 9.5;
      doc.textAt(it.name, doc.colX, baseline, bodyFont(th, { bold: true }), 9.5, labelColor);
      doc.y += 13;
    }
    if (it.name && kws.length) doc.gap(2);
    if (kws.length) {
      doc.source(src && `${src}.${i}.keywords`);
      doc.text(kws.join(', '), bodyFont(th), 9.5, textColor, { lineHeight: 13 });
    }
    doc.gap(5);
  });
  doc.source(null);
}

function renderSectionBody(doc, section, th) {
  const base = `sec.${section.id}`;
  switch (section.type) {
    case 'experience':
      section.items.forEach((it, i) => expItem(doc, it, th, `${base}.${i}`));
      break;
    case 'education':
      section.items.forEach((it, i) => eduItem(doc, it, th, `${base}.${i}`));
      break;
    case 'projects':
      section.items.forEach((it, i) => projItem(doc, it, th, `${base}.${i}`));
      break;
    case 'publication':
      section.items.forEach((it, i) => publicationItem(doc, it, th, `${base}.${i}`));
      break;
    case 'skills':
      skillsBlock(doc, section.items, th, {}, base);
      break;
    case 'custom':
    default:
      section.items.forEach((it, i) => customItem(doc, it, th, `${base}.${i}`));
      break;
  }
}

// Whether a hex color reads as dark (so light text is needed on top of it).
// Unparseable values count as dark, keeping the template's classic light-text
// sidebar for anything unexpected.
function isDarkColor(hex) {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(String(hex || '').trim());
  if (!m) return true;
  let h = m[1];
  if (h.length === 3) h = h.replace(/./g, (c) => c + c);
  const r = parseInt(h.slice(0, 2), 16);
  const g = parseInt(h.slice(2, 4), 16);
  const b = parseInt(h.slice(4, 6), 16);
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255 < 0.55;
}

// Mix a hex color toward white by t (0..1) — light rules/tints derived from a
// configurable theme color. Unparseable values pass through unchanged.
function tint(hex, t) {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(String(hex || '').trim());
  if (!m) return hex;
  let h = m[1];
  if (h.length === 3) h = h.replace(/./g, (c) => c + c);
  const ch = (i) => parseInt(h.slice(i, i + 2), 16);
  const mix = (v) => Math.round(v + (255 - v) * t).toString(16).padStart(2, '0');
  return `#${mix(ch(0))}${mix(ch(2))}${mix(ch(4))}`;
}

// The body font: one of the logical keys ('sans'/'serif'/'mono') or the name of
// any installed family. fonts.js resolves it for measurement and rendering.
function familyOf(meta) {
  return {
    fam: meta.font || 'sans',
    cjkFam: meta.cjkFont || DEFAULT_CJK,
  };
}

// ---- templates ------------------------------------------------------------

function classic(data, pageW, pageH) {
  const { fam, cjkFam } = familyOf(data.meta);
  const accent = data.meta.accent || '#2563eb';
  const th = { fam, cjkFam, accent, ink: '#18181b', sub: '#3f3f46', muted: '#71717a', line: '#e4e4e7', headingColor: accent };
  const M = 50;
  const doc = new Doc({ pageW, pageH });
  doc.setFlowTop(M);
  doc.startColumn(M, pageW - 2 * M, M, pageH - M);

  const b = data.basics;
  // Photo sits top-right (3:4 portrait); the header text flows in a narrowed
  // column beside it, then the flow widens again below whichever ends lower.
  const PW = 56;
  const PH = 74;
  if (b.photo) {
    doc.source('basics.photo');
    doc.imageAt(pageW - M - PW, M - 2, PW, PH, b.photo, 'rect');
    doc.source(null);
    doc.startColumn(M, pageW - 2 * M - PW - 18, M, pageH - M);
  }
  doc.source('basics.name');
  doc.text(b.name || 'Your Name', bodyFont(th, { bold: true }), 19, th.ink, { lineHeight: 24 });
  if (b.title) {
    doc.gap(2);
    doc.source('basics.title');
    doc.text(b.title, bodyFont(th), 10.5, accent, { lineHeight: 15 });
  }
  doc.source(null);
  doc.gap(7);
  contactLine(doc, contactItems(b), th, { size: 9, lineHeight: 13, color: th.muted });
  if (b.photo) {
    doc.startColumn(M, pageW - 2 * M, Math.max(doc.y, M - 2 + PH + 6), pageH - M);
  }
  if (b.summaryEnabled !== false && b.summary) {
    doc.gap(10);
    doc.source('basics.summary');
    doc.line(M, doc.y, pageW - M, doc.y, th.line, 0.75);
    doc.y += 12;
    richBody(doc, b.summary, fieldTheme(th, b, 'summary'), 9.5, th.sub, { lineHeight: 15.5 });
    doc.source(null);
  }

  for (const s of data.sections) {
    doc.source(`sec.${s.id}.title`);
    heading(doc, s.title, th);
    doc.source(null);
    renderSectionBody(doc, s, th);
  }
  return doc;
}

function minimal(data, pageW, pageH) {
  const { fam, cjkFam } = familyOf(data.meta);
  const accent = data.meta.accent || '#2563eb';
  const th = { fam, cjkFam, accent, ink: '#18181b', sub: '#3f3f46', muted: '#71717a', line: '#e4e4e7', headingColor: '#18181b', headingRule: false };
  const M = 64;
  const colW = pageW - 2 * M;
  const doc = new Doc({ pageW, pageH });
  doc.setFlowTop(M);
  doc.startColumn(M, colW, M, pageH - M);

  const b = data.basics;
  if (b.photo) {
    const PW = 57;
    const PH = 76;
    doc.source('basics.photo');
    doc.imageAt((pageW - PW) / 2, doc.y, PW, PH, b.photo, 'rect');
    doc.source(null);
    doc.y += PH + 12;
  }
  doc.source('basics.name');
  doc.text(b.name || 'Your Name', bodyFont(th), 21, th.ink, { align: 'center', lineHeight: 26 });
  if (b.title) {
    doc.gap(2);
    doc.source('basics.title');
    doc.text(b.title.toUpperCase(), bodyFont(th), 10.5, accent, { align: 'center', lineHeight: 15 });
  }
  doc.source(null);
  doc.gap(8);
  contactLine(doc, contactItems(b), th, { size: 9, lineHeight: 13, color: th.muted, align: 'center' });
  if (b.summaryEnabled !== false && b.summary) {
    doc.gap(10);
    doc.source('basics.summary');
    doc.line(M + colW * 0.3, doc.y, pageW - M - colW * 0.3, doc.y, accent, 1.2);
    doc.y += 12;
    richBody(doc, b.summary, fieldTheme(th, b, 'summary'), 9.5, th.sub, { align: 'center', lineHeight: 15.5 });
    doc.source(null);
  }

  for (const s of data.sections) {
    doc.source(`sec.${s.id}.title`);
    heading(doc, s.title, th);
    doc.source(null);
    renderSectionBody(doc, s, th);
  }
  return doc;
}

function modern(data, pageW, pageH) {
  const { fam, cjkFam } = familyOf(data.meta);
  const accent = data.meta.accent || '#2563eb';
  const SIDE_BG = data.meta.sidebarBg || '#111827';
  const SW = 196; // sidebar width
  const P = 22; // sidebar inner padding
  const T = 46; // top margin
  const mainX = SW + 28;
  const mainW = pageW - mainX - 42;

  const thMain = { fam, cjkFam, accent, ink: '#18181b', sub: '#3f3f46', muted: '#71717a', line: '#e4e4e7', headingColor: accent };
  const thSide = isDarkColor(SIDE_BG)
    ? { fam, cjkFam, accent, ink: '#ffffff', sub: '#cbd5e1', muted: '#9ca3af', line: 'rgba(255,255,255,0.18)', headingColor: accent }
    : { fam, cjkFam, accent, ink: '#18181b', sub: '#3f3f46', muted: '#71717a', line: 'rgba(0,0,0,0.14)', headingColor: accent };

  const doc = new Doc({
    pageW,
    pageH,
    onNewPage: (d) => d.pageRect(0, 0, SW, pageH, SIDE_BG),
  });

  // Sidebar column ---------------------------------------------------------
  const b = data.basics;
  doc.gotoPage(0);
  doc.startColumn(P, SW - 2 * P, T, pageH - T);
  if (b.photo) {
    const PW = 66;
    const PH = 88;
    doc.source('basics.photo');
    doc.imageAt(P + (SW - 2 * P - PW) / 2, doc.y, PW, PH, b.photo, 'rect');
    doc.source(null);
    doc.y += PH + 10;
  }
  // Contact
  doc.source('basics.contactTitle');
  heading(doc, b.contactTitle ?? 'Contact', thSide);
  doc.source(null);
  contactList(doc, contactItems(b), thSide, { size: 9, lineHeight: 13, color: thSide.sub });
  // Sidebar sections: skills + education
  for (const s of data.sections.filter((x) => x.type === 'skills' || x.type === 'education')) {
    doc.source(`sec.${s.id}.title`);
    heading(doc, s.title, thSide);
    doc.source(null);
    if (s.type === 'skills') skillsBlock(doc, s.items, thSide, { labelColor: thSide.ink, textColor: thSide.sub }, `sec.${s.id}`);
    else renderSectionBody(doc, s, thSide);
  }

  // Main column ------------------------------------------------------------
  doc.gotoPage(0);
  doc.setFlowTop(T);
  doc.startColumn(mainX, mainW, T, pageH - T);
  doc.source('basics.name');
  doc.text(b.name || 'Your Name', bodyFont(thMain, { bold: true }), 20, accent, { lineHeight: 25 });
  if (b.title) {
    doc.gap(2);
    doc.source('basics.title');
    doc.text(b.title, bodyFont(thMain), 10.5, thMain.sub, { lineHeight: 15 });
  }
  doc.source(null);
  doc.gap(7);
  if (b.summaryEnabled !== false && b.summary) {
    doc.source('basics.summary');
    richBody(doc, b.summary, fieldTheme(thMain, b, 'summary'), 9.5, thMain.sub, { lineHeight: 15.5 });
    doc.source(null);
  }

  for (const s of data.sections.filter((x) => x.type !== 'skills' && x.type !== 'education')) {
    doc.source(`sec.${s.id}.title`);
    heading(doc, s.title, thMain);
    doc.source(null);
    renderSectionBody(doc, s, thMain);
  }
  return doc;
}

// Monochrome: pure black-and-gray typographic design. The accent color is
// deliberately ignored — hierarchy comes from weight and rules alone, with a
// heavy bar over the header and hairline rules under bold uppercase headings.
function monochrome(data, pageW, pageH) {
  const { fam, cjkFam } = familyOf(data.meta);
  const ink = '#111111';
  const th = { fam, cjkFam, accent: ink, ink, sub: '#333333', muted: '#555555', line: ink, headingColor: ink };
  const M = 54;
  const doc = new Doc({ pageW, pageH });
  doc.setFlowTop(M);
  doc.startColumn(M, pageW - 2 * M, M, pageH - M);

  const b = data.basics;
  doc.rect(M, M - 16, pageW - 2 * M, 4, ink);
  // Photo top-right (3:4), header text beside it — same flow as Classic.
  const PW = 56;
  const PH = 74;
  if (b.photo) {
    doc.source('basics.photo');
    doc.imageAt(pageW - M - PW, M - 4, PW, PH, b.photo, 'rect');
    doc.source(null);
    doc.startColumn(M, pageW - 2 * M - PW - 18, M, pageH - M);
  }
  doc.source('basics.name');
  doc.text(b.name || 'Your Name', bodyFont(th, { bold: true }), 20, ink, { lineHeight: 25 });
  if (b.title) {
    doc.gap(2);
    doc.source('basics.title');
    doc.text(b.title.toUpperCase(), bodyFont(th), 10.5, th.sub, { lineHeight: 15 });
  }
  doc.source(null);
  doc.gap(8);
  contactLine(doc, contactItems(b), th, { size: 9, lineHeight: 13, color: th.muted, iconColor: ink });
  if (b.photo) {
    doc.startColumn(M, pageW - 2 * M, Math.max(doc.y, M - 4 + PH + 6), pageH - M);
  }
  if (b.summaryEnabled !== false && b.summary) {
    doc.gap(10);
    doc.source('basics.summary');
    doc.line(M, doc.y, pageW - M, doc.y, '#d4d4d8', 0.75);
    doc.y += 12;
    richBody(doc, b.summary, fieldTheme(th, b, 'summary'), 9.5, th.sub, { lineHeight: 15.5 });
    doc.source(null);
  }

  for (const s of data.sections) {
    doc.source(`sec.${s.id}.title`);
    heading(doc, s.title, th);
    doc.source(null);
    renderSectionBody(doc, s, th);
  }
  return doc;
}

// Crimson: the classic Chinese résumé look — a deep-red header band with a
// centered circular photo overlapping it, name and contact centered below,
// and section titles on color bands over a full-width rule. The deep red is
// only the default: meta.crimsonColor (its own toolbar control; the generic
// accent stays ignored) recolors the bands, rules and accents together.
function crimson(data, pageW, pageH) {
  const { fam, cjkFam } = familyOf(data.meta);
  const BAND = data.meta.crimsonColor || '#9b2335';
  const bandText = isDarkColor(BAND) ? '#ffffff' : '#262626';
  const th = { fam, cjkFam, accent: BAND, ink: '#18181b', sub: '#3f3f46', muted: '#71717a', line: tint(BAND, 0.72), headingColor: BAND };
  const M = 46;
  const colW = pageW - 2 * M;
  const doc = new Doc({ pageW, pageH });
  doc.setFlowTop(M);
  doc.startColumn(M, colW, M, pageH - M);

  const b = data.basics;
  // Header band across the page: flat top, bottom edge a symmetric circular
  // arc — equal height at both sides (EDGE), deepest at the center (MID) —
  // with the photo disc straddling the curve. The cubic's control height is
  // solved so the midpoint of the bezier lands exactly on MID.
  const EDGE = 44;
  const MID = 68;
  const ctrlY = (MID * 8 - EDGE * 2) / 6;
  doc.path([
    ['M', 0, 0],
    ['L', pageW, 0],
    ['L', pageW, EDGE],
    ['C', pageW * (2 / 3), ctrlY, pageW / 3, ctrlY, 0, EDGE],
    ['Z'],
  ], BAND);
  if (b.photo) {
    const D = 66;
    doc.source('basics.photo');
    doc.imageAt((pageW - D) / 2, 16, D, D, b.photo, 'circle');
    doc.source(null);
    doc.startColumn(M, colW, 16 + D + 10, pageH - M);
  } else {
    doc.startColumn(M, colW, MID + 14, pageH - M);
  }
  doc.source('basics.name');
  doc.text(b.name || 'Your Name', bodyFont(th, { bold: true }), 17, th.ink, { align: 'center', lineHeight: 21 });
  if (b.title) {
    doc.gap(2);
    doc.source('basics.title');
    doc.text(b.title, bodyFont(th), 10.5, BAND, { align: 'center', lineHeight: 14.5 });
  }
  doc.source(null);
  doc.gap(8);
  contactLine(doc, contactItems(b), th, { size: 9, lineHeight: 13, color: th.muted, align: 'center' });
  if (b.summaryEnabled !== false && b.summary) {
    doc.gap(9);
    doc.source('basics.summary');
    doc.line(M, doc.y, pageW - M, doc.y, th.line, 0.75);
    doc.y += 11;
    richBody(doc, b.summary, fieldTheme(th, b, 'summary'), 9.5, th.sub, { lineHeight: 15.5 });
    doc.source(null);
  }

  // Section title: bold on a theme-color band, rule running to the margin.
  const bandHeading = (title) => {
    doc.gap(15);
    const size = 10.5;
    const padX = 9;
    const h = 18;
    doc.ensure(h + 10);
    const w = textWidth(String(title || ''), bodyFont(th, { bold: true }), size) + padX * 2;
    doc.rect(M, doc.y, w, h, BAND);
    doc.line(M, doc.y + h - 0.5, pageW - M, doc.y + h - 0.5, BAND, 1);
    doc.textAt(title, M + padX, doc.y + h / 2 + size * 0.36, bodyFont(th, { bold: true }), size, bandText);
    doc.y += h + 9;
  };
  for (const s of data.sections) {
    doc.source(`sec.${s.id}.title`);
    bandHeading(s.title);
    doc.source(null);
    renderSectionBody(doc, s, th);
  }
  return doc;
}

export const TEMPLATES = [
  { id: 'mono', name: 'Monochrome', build: monochrome },
  { id: 'classic', name: 'Classic', build: classic },
  { id: 'modern', name: 'Modern Sidebar', build: modern },
  { id: 'minimal', name: 'Minimal', build: minimal },
  { id: 'crimson', name: 'Crimson', build: crimson },
];

export function buildDoc(data, pageW, pageH) {
  // Unknown/legacy template ids keep falling back to Classic regardless of
  // the menu order above.
  const tpl = TEMPLATES.find((t) => t.id === data.meta.template) || TEMPLATES.find((t) => t.id === 'classic');
  return tpl.build(data, pageW, pageH);
}
