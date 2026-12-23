// Hand-written, zero-dependency Word (.docx / OOXML) writer for OpenWorkfolio.
// Produces a standard editable Office Open XML package (STORED ZIP with IEEE
// CRC-32) that opens natively in Microsoft Word, Apple Pages, WPS Office, and
// LibreOffice Writer — preserving layout hierarchy, right-aligned dates via
// native tab stops, rich markdown formatting, clickable hyperlinks, and the
// embedded profile photo.
import { parseBlocks, parseInline } from './markdown.js?v=2.2.10';
import { parseJpegDataURL } from './jpeg.js?v=2.2.10';
import { DEFAULT_CJK, getResolvedEmbedFamily } from './fonts.js?v=2.2.10';
import { normalizeDoiUrl, normalizeProfileUrl, displayProfileText, safeLinkUrl } from './url.js?v=2.2.10';

// ---- minimal pure-JS ZIP writer (STORED, UTF-8 filenames) -----------------
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    t[i] = c >>> 0;
  }
  return t;
})();

function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function makeZip(entries) {
  const enc = new TextEncoder();
  const locals = [];
  const centrals = [];
  let offset = 0;

  for (const { name, data } of entries) {
    const nameBytes = enc.encode(name);
    const body = typeof data === 'string' ? enc.encode(data) : data;
    const crc = crc32(body);

    const lh = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(lh.buffer);
    lv.setUint32(0, 0x04034b50, true); // local file header
    lv.setUint16(4, 20, true);         // version needed 2.0
    lv.setUint16(6, 0x0800, true);     // UTF-8 filename flag
    lv.setUint16(8, 0, true);          // STORED (no compression)
    lv.setUint32(14, crc, true);
    lv.setUint32(18, body.length, true);
    lv.setUint32(22, body.length, true);
    lv.setUint16(26, nameBytes.length, true);
    lh.set(nameBytes, 30);
    locals.push(lh, body);

    const ch = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(ch.buffer);
    cv.setUint32(0, 0x02014b50, true); // central directory header
    cv.setUint16(4, 20, true);         // version made by
    cv.setUint16(6, 20, true);         // version needed
    cv.setUint16(8, 0x0800, true);     // UTF-8 flag
    cv.setUint16(10, 0, true);         // STORED
    cv.setUint32(16, crc, true);
    cv.setUint32(20, body.length, true);
    cv.setUint32(24, body.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint32(42, offset, true);
    ch.set(nameBytes, 46);
    centrals.push(ch);

    offset += lh.length + body.length;
  }

  const cdStart = offset;
  let cdSize = 0;
  for (const c of centrals) cdSize += c.length;

  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, cdSize, true);
  ev.setUint32(16, cdStart, true);

  const total = cdStart + cdSize + eocd.length;
  const out = new Uint8Array(total);
  let pos = 0;
  for (const part of locals) { out.set(part, pos); pos += part.length; }
  for (const part of centrals) { out.set(part, pos); pos += part.length; }
  out.set(eocd, pos);
  return out;
}

// ---- XML helpers ----------------------------------------------------------
function esc(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function hex6(color, fallback = '0066CC') {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(String(color || '').trim());
  if (!m) return fallback;
  let h = m[1];
  if (h.length === 3) h = h.replace(/./g, (c) => c + c);
  return h.toUpperCase();
}

function dateStr(it) {
  return [it.start, it.end].filter(Boolean).join(' – ');
}

function resolveWordFonts(meta = {}) {
  const fam = meta.font || 'sans';
  const cjk = meta.cjkFont || DEFAULT_CJK;
  const latinMap = { sans: 'Calibri', serif: 'Georgia', mono: 'Consolas' };
  const latin = latinMap[fam] || getResolvedEmbedFamily(fam) || 'Calibri';
  const eastAsia = getResolvedEmbedFamily(cjk) || 'Microsoft YaHei';
  return { latin, eastAsia };
}

function accentFor(meta = {}) {
  if (meta.template === 'mono') return '111111';
  if (meta.template === 'crimson') return hex6(meta.crimsonColor, '8C1D24');
  return hex6(meta.accent, '0066CC');
}

// ---- OOXML document builder -----------------------------------------------
export function buildDOCXBytes(data) {
  const meta = data?.meta || {};
  const b = data?.basics || {};
  const sections = Array.isArray(data?.sections) ? data.sections : [];
  const accent = accentFor(meta);
  const ink = '111827';
  const sub = '334155';
  const muted = '64748B';
  const rule = 'CBD5E1';
  const { latin, eastAsia } = resolveWordFonts(meta);

  const isLetter = meta.pageSize === 'Letter';
  const pageW = isLetter ? 12240 : 11906; // twips
  const pageH = isLetter ? 15840 : 16838;
  const margin = 1000; // 50pt
  const contentW = pageW - margin * 2;

  const rels = [
    { id: 'rId1', type: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles', target: 'styles.xml' },
  ];
  let relSeq = 1;
  const addLinkRel = (url) => {
    const safe = safeLinkUrl(url);
    if (!safe) return '';
    const existing = rels.find((r) => r.external && r.target === safe);
    if (existing) return existing.id;
    const id = 'rId' + (++relSeq);
    rels.push({
      id,
      type: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink',
      target: safe,
      external: true,
    });
    return id;
  };

  const photo = b.photo ? parseJpegDataURL(b.photo) : null;
  let photoRelId = '';
  if (photo) {
    photoRelId = 'rId' + (++relSeq);
    rels.push({
      id: photoRelId,
      type: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/image',
      target: 'media/photo.jpg',
    });
  }

  const rFonts = `<w:rFonts w:ascii="${esc(latin)}" w:hAnsi="${esc(latin)}" w:eastAsia="${esc(eastAsia)}" w:cs="${esc(latin)}"/>`;

  const run = (text, opts = {}) => {
    if (!text) return '';
    const sz = Math.round((opts.size || 9.5) * 2);
    const props = [
      rFonts,
      opts.bold ? '<w:b/><w:bCs/>' : '',
      opts.italic ? '<w:i/><w:iCs/>' : '',
      opts.underline ? '<w:u w:val="single"/>' : '',
      `<w:color w:val="${opts.color || ink}"/>`,
      `<w:sz w:val="${sz}"/><w:szCs w:val="${sz}"/>`,
    ].join('');
    const inner = `<w:r><w:rPr>${props}</w:rPr><w:t xml:space="preserve">${esc(text)}</w:t></w:r>`;
    if (opts.href) {
      const rId = addLinkRel(opts.href);
      if (rId) return `<w:hyperlink r:id="${rId}">${inner}</w:hyperlink>`;
    }
    return inner;
  };

  const tabRun = () => '<w:r><w:tab/></w:r>';

  const para = (runsXml, opts = {}) => {
    const pPr = [];
    if (opts.keepNext) pPr.push('<w:keepNext/>');
    if (opts.align) pPr.push(`<w:jc w:val="${opts.align}"/>`);
    if (opts.borderBottom) {
      pPr.push(`<w:pBdr><w:bottom w:val="single" w:sz="${opts.borderSz || 6}" w:space="${opts.borderSpace || 4}" w:color="${opts.borderBottom}"/></w:pBdr>`);
    }
    if (opts.borderTop) {
      pPr.push(`<w:pBdr><w:top w:val="single" w:sz="${opts.borderSz || 6}" w:space="${opts.borderSpace || 6}" w:color="${opts.borderTop}"/></w:pBdr>`);
    }
    if (opts.rightTab) {
      pPr.push(`<w:tabs><w:tab w:val="right" w:pos="${opts.rightTab}"/></w:tabs>`);
    }
    const before = opts.before != null ? opts.before : 0;
    const after = opts.after != null ? opts.after : 40;
    const line = opts.line != null ? opts.line : 276; // ~1.15x
    pPr.push(`<w:spacing w:before="${before}" w:after="${after}" w:line="${line}" w:lineRule="auto"/>`);
    if (opts.indentLeft != null || opts.hanging != null) {
      const attrs = [];
      if (opts.indentLeft != null) attrs.push(`w:left="${opts.indentLeft}"`);
      if (opts.hanging != null) attrs.push(`w:hanging="${opts.hanging}"`);
      pPr.push(`<w:ind ${attrs.join(' ')}/>`);
    }
    return `<w:p><w:pPr>${pPr.join('')}</w:pPr>${runsXml}</w:p>`;
  };

  const inlineRuns = (text, baseOpts = {}) => parseInline(text).map((seg) => run(seg.text, {
    ...baseOpts,
    bold: baseOpts.bold || !!seg.bold,
    italic: baseOpts.italic || !!seg.italic,
    href: seg.href || baseOpts.href || '',
    color: seg.href ? (baseOpts.linkColor || accent) : (baseOpts.color || sub),
    underline: !!seg.href,
  })).join('');

  const body = [];

  const pushRichBody = (md, size = 9.5, color = sub) => {
    const blocks = parseBlocks(md);
    for (const blk of blocks) {
      if (blk.type === 'bullet' || blk.type === 'number') {
        const marker = blk.type === 'bullet' ? '• ' : `${blk.num}. `;
        const left = 320 + (blk.level || 0) * 240;
        body.push(para(
          run(marker, { size, bold: true, color: accent }) + inlineRuns(blk.text, { size, color }),
          { indentLeft: left, hanging: 200, before: 0, after: 45, line: 288 },
        ));
      } else {
        body.push(para(
          inlineRuns(blk.text, { size, color }),
          { before: 0, after: 60, line: 288 },
        ));
      }
    }
  };

  // ---- Header (name, title, 2-row contact/profiles + optional photo) ------
  const contactRow = [
    { text: b.email, href: b.email ? `mailto:${b.email.trim()}` : '' },
    { text: b.phone, href: '' },
    { text: b.location, href: '' },
    { text: displayProfileText('website', b.website), href: normalizeProfileUrl('website', b.website) },
  ].filter((it) => it.text);

  const profileRow = [
    { text: displayProfileText('github', b.github), href: normalizeProfileUrl('github', b.github) },
    { text: displayProfileText('linkedin', b.linkedin), href: normalizeProfileUrl('linkedin', b.linkedin) },
    { text: displayProfileText('scholar', b.scholar), href: normalizeProfileUrl('scholar', b.scholar) },
  ].filter((it) => it.text);

  const formatMetaRow = (items) => items.map((it, i) => (
    (i ? run('  •  ', { size: 9, color: muted }) : '') +
    run(it.text, { size: 9, color: it.href ? accent : muted, href: it.href })
  )).join('');

  const headerParas = [];
  headerParas.push(para(
    run(b.name || 'Your Name', { size: 19, bold: true, color: ink }),
    { before: 0, after: 40, line: 240 },
  ));
  if (b.title) {
    headerParas.push(para(
      run(b.title, { size: 10.5, color: accent }),
      { before: 0, after: 100, line: 240 },
    ));
  }
  if (contactRow.length) {
    headerParas.push(para(formatMetaRow(contactRow), { before: 0, after: profileRow.length ? 60 : 40, line: 240 }));
  }
  if (profileRow.length) {
    headerParas.push(para(formatMetaRow(profileRow), { before: 0, after: 40, line: 240 }));
  }

  if (photo && photoRelId) {
    const photoColW = 1360; // ~68pt column
    const textColW = contentW - photoColW;
    const cx = Math.round(56 * 12700); // 56pt wide
    const cy = Math.round(74 * 12700); // 74pt tall
    const photoPara = para(
      `<w:r><w:drawing>` +
      `<wp:inline distT="0" distB="0" distL="0" distR="0">` +
      `<wp:extent cx="${cx}" cy="${cy}"/>` +
      `<wp:docPr id="1" name="Profile Photo"/>` +
      `<wp:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect="1"/></wp:cNvGraphicFramePr>` +
      `<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">` +
      `<pic:pic>` +
      `<pic:nvPicPr><pic:cNvPr id="1" name="photo.jpg"/><pic:cNvPicPr/></pic:nvPicPr>` +
      `<pic:blipFill><a:blip r:embed="${photoRelId}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>` +
      `<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>` +
      `</pic:pic>` +
      `</a:graphicData></a:graphic>` +
      `</wp:inline></w:drawing></w:r>`,
      { align: 'right', before: 0, after: 0, line: 240 },
    );
    const noBorders =
      '<w:tblBorders>' +
      '<w:top w:val="none"/><w:left w:val="none"/><w:bottom w:val="none"/>' +
      '<w:right w:val="none"/><w:insideH w:val="none"/><w:insideV w:val="none"/>' +
      '</w:tblBorders>';
    body.push(
      `<w:tbl>` +
      `<w:tblPr><w:tblW w:w="${contentW}" w:type="dxa"/><w:tblLayout w:type="fixed"/>${noBorders}` +
      `<w:tblCellMar><w:top w:w="0" w:type="dxa"/><w:left w:w="0" w:type="dxa"/><w:bottom w:w="0" w:type="dxa"/><w:right w:w="0" w:type="dxa"/></w:tblCellMar>` +
      `</w:tblPr>` +
      `<w:tblGrid><w:gridCol w:w="${textColW}"/><w:gridCol w:w="${photoColW}"/></w:tblGrid>` +
      `<w:tr>` +
      `<w:tc><w:tcPr><w:tcW w:w="${textColW}" w:type="dxa"/><w:vAlign w:val="top"/></w:tcPr>${headerParas.join('')}</w:tc>` +
      `<w:tc><w:tcPr><w:tcW w:w="${photoColW}" w:type="dxa"/><w:vAlign w:val="top"/></w:tcPr>${photoPara}</w:tc>` +
      `</w:tr></w:tbl>`,
    );
  } else {
    body.push(...headerParas);
  }

  // ---- Professional Summary -----------------------------------------------
  if (b.summaryEnabled !== false && b.summary) {
    body.push(para('', { borderTop: rule, borderSz: 4, borderSpace: 4, before: 120, after: 40, line: 120 }));
    pushRichBody(b.summary, 9.5, sub);
  }

  // ---- Sections -----------------------------------------------------------
  for (const sec of sections) {
    body.push(para(
      run((sec.title || '').toUpperCase(), { size: 10, bold: true, color: accent }),
      { borderBottom: rule, borderSz: 6, borderSpace: 3, keepNext: true, before: 200, after: 100, line: 240 },
    ));

    const items = Array.isArray(sec.items) ? sec.items : [];
    if (sec.type === 'experience') {
      for (const it of items) {
        const title = it.position || it.company || '';
        const dates = dateStr(it);
        const org = it.position ? [it.company, it.department].filter(Boolean).join(' · ') : '';
        if (title || dates) {
          body.push(para(
            run(title, { size: 10.2, bold: true, color: ink }) +
            (dates ? tabRun() + run(dates, { size: 9, color: muted }) : ''),
            { rightTab: contentW, keepNext: true, before: 80, after: 20, line: 260 },
          ));
        }
        if (org || it.location) {
          body.push(para(
            run(org, { size: 9.2, italic: true, color: accent }) +
            (it.location ? tabRun() + run(it.location, { size: 9, italic: true, color: accent }) : ''),
            { rightTab: contentW, keepNext: !!it.highlights, before: 0, after: 50, line: 250 },
          ));
        }
        if (it.highlights) pushRichBody(it.highlights, 9.5, sub);
      }
    } else if (sec.type === 'education') {
      for (const it of items) {
        const title = [it.major, it.degree].filter(Boolean).join(' · ') || it.institution || '';
        const dates = dateStr(it);
        const inst = title !== it.institution ? (it.institution || '') : '';
        if (title || dates) {
          body.push(para(
            run(title, { size: 10, bold: true, color: ink }) +
            (dates ? tabRun() + run(dates, { size: 9, color: muted }) : ''),
            { rightTab: contentW, keepNext: true, before: 80, after: 20, line: 260 },
          ));
        }
        if (inst || it.location) {
          body.push(para(
            run(inst, { size: 9.2, italic: true, color: accent }) +
            (it.location ? tabRun() + run(it.location, { size: 9, italic: true, color: accent }) : ''),
            { rightTab: contentW, keepNext: !!it.details, before: 0, after: 45, line: 250 },
          ));
        }
        if (it.details) pushRichBody(it.details, 9, sub);
      }
    } else if (sec.type === 'projects') {
      for (const it of items) {
        const dates = dateStr(it);
        if (it.name || dates) {
          body.push(para(
            run(it.name || '', { size: 10, bold: true, color: ink }) +
            (dates ? tabRun() + run(dates, { size: 9, color: muted }) : ''),
            { rightTab: contentW, keepNext: true, before: 80, after: 20, line: 260 },
          ));
        }
        if (it.role) {
          body.push(para(run(it.role, { size: 9.2, italic: true, color: accent }), { keepNext: true, before: 0, after: 30, line: 240 }));
        }
        if (it.url) {
          const href = normalizeProfileUrl('website', it.url);
          body.push(para(run(it.url, { size: 9, color: accent, href, underline: !!href }), { before: 0, after: 40, line: 240 }));
        }
        if (it.description) pushRichBody(it.description, 9.5, sub);
      }
    } else if (sec.type === 'publication') {
      for (const it of items) {
        const doiEnabled = it.doiEnabled === true || (it.doiEnabled == null && !!it.doiUrl);
        const href = doiEnabled ? normalizeDoiUrl(it.doiUrl) : '';
        const parts = [];
        const addPart = (text, opts = {}) => {
          if (!text) return;
          if (parts.length) parts.push(run('. ', { size: 9.5, color: ink, ...(href ? { href } : {}) }));
          parts.push(run(text, { size: 9.5, color: ink, ...(href ? { href } : {}), ...opts }));
        };
        const addAuthors = (text) => {
          if (!text) return;
          if (parts.length) parts.push(run('. ', { size: 9.5, color: ink, ...(href ? { href } : {}) }));
          const s = String(text);
          const re = /\*\*([^*]+)\*\*/g;
          let last = 0;
          let m;
          while ((m = re.exec(s)) !== null) {
            if (m.index > last) parts.push(run(s.slice(last, m.index), { size: 9.5, color: ink, ...(href ? { href } : {}) }));
            parts.push(run(m[1], { size: 9.5, color: ink, bold: true, ...(href ? { href } : {}) }));
            last = m.index + m[0].length;
          }
          if (last < s.length) parts.push(run(s.slice(last), { size: 9.5, color: ink, ...(href ? { href } : {}) }));
        };
        addAuthors(it.authors);
        addPart(it.title, { bold: true });
        addPart(it.venue, { italic: true });
        addPart(it.date);
        if (parts.length) body.push(para(parts.join(''), { before: 40, after: 70, line: 280 }));
      }
    } else if (sec.type === 'skills') {
      for (const it of items) {
        const kws = (it.keywords || []).filter(Boolean);
        if (!it.name && !kws.length) continue;
        body.push(para(
          (it.name ? run(it.name + (kws.length ? ': ' : ''), { size: 9.5, bold: true, color: ink }) : '') +
          (kws.length ? run(kws.join(', '), { size: 9.5, color: sub }) : ''),
          { before: 20, after: 55, line: 270 },
        ));
      }
    } else {
      for (const it of items) {
        if (it.heading) {
          body.push(para(run(it.heading, { size: 10, bold: true, color: ink }), { keepNext: true, before: 80, after: 20, line: 260 }));
        }
        if (it.subheading) {
          body.push(para(run(it.subheading, { size: 9.2, italic: true, color: muted }), { keepNext: !!it.body, before: 0, after: 40, line: 250 }));
        }
        if (it.body) pushRichBody(it.body, 9.5, sub);
      }
    }
  }

  const documentXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<w:document' +
    ' xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"' +
    ' xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"' +
    ' xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"' +
    ' xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"' +
    ' xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture">' +
    '<w:body>' +
    body.join('') +
    `<w:sectPr><w:pgSz w:w="${pageW}" w:h="${pageH}"/><w:pgMar w:top="${margin}" w:right="${margin}" w:bottom="${margin}" w:left="${margin}" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr>` +
    '</w:body></w:document>';

  const stylesXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
    '<w:docDefaults><w:rPrDefault><w:rPr>' +
    rFonts +
    `<w:color w:val="${ink}"/><w:sz w:val="19"/><w:szCs w:val="19"/>` +
    '</w:rPr></w:rPrDefault>' +
    '<w:pPrDefault><w:pPr><w:spacing w:before="0" w:after="40" w:line="276" w:lineRule="auto"/></w:pPr></w:pPrDefault>' +
    '</w:docDefaults>' +
    '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>' +
    '</w:styles>';

  const docRelsXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    rels.map((r) => (
      `<Relationship Id="${r.id}" Type="${r.type}" Target="${esc(r.target)}"${r.external ? ' TargetMode="External"' : ''}/>`
    )).join('') +
    '</Relationships>';

  const rootRelsXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>' +
    '</Relationships>';

  const contentTypesXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
    '<Default Extension="xml" ContentType="application/xml"/>' +
    (photo ? '<Default Extension="jpg" ContentType="image/jpeg"/>' : '') +
    '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
    '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>' +
    '</Types>';

  const entries = [
    { name: '[Content_Types].xml', data: contentTypesXml },
    { name: '_rels/.rels', data: rootRelsXml },
    { name: 'word/document.xml', data: documentXml },
    { name: 'word/styles.xml', data: stylesXml },
    { name: 'word/_rels/document.xml.rels', data: docRelsXml },
  ];
  if (photo) entries.push({ name: 'word/media/photo.jpg', data: photo.bytes });
  return makeZip(entries);
}

export function buildDOCX(data) {
  const bytes = buildDOCXBytes(data);
  return new Blob([bytes], {
    type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  });
}
