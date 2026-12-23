// Vector PDF with local TrueType subsetting and searchable text.
import { DEFAULT_CJK, cjkFontSpec, psName, presetGeneric } from './fonts.js?v=2.2.10';
import { toRgb } from './color.js?v=2.2.10';
import { runWidth } from './measure.js?v=2.2.10';
import { loadCJK, loadEmbeddable } from './cjk-embed.js?v=2.2.10';
import { parseJpegDataURL } from './jpeg.js?v=2.2.10';
import { safeLinkUrl } from './url.js?v=2.2.10';

const BASE14 = new Set(['sans', 'serif', 'mono']);

const WIN = new Map([
  [0x2022, 0x95], [0x2013, 0x96], [0x2014, 0x97], [0x2018, 0x91], [0x2019, 0x92],
  [0x201c, 0x93], [0x201d, 0x94], [0x2026, 0x85], [0x2122, 0x99], [0x2030, 0x89],
  [0x20ac, 0x80], [0x2039, 0x8b], [0x203a, 0x9b],
]);

// Characters the base-14 WinAnsi fonts can render.
const winAnsiCovers = (cp) => cp <= 0xff || WIN.has(cp);

function fmt(x) {
  if (!isFinite(x)) x = 0;
  let r = Math.round(x * 100) / 100;
  if (Object.is(r, -0)) r = 0;
  return String(r);
}

function pdfString(s) {
  let out = '';
  for (const ch of String(s)) {
    let code = ch.codePointAt(0);
    if (WIN.has(code)) code = WIN.get(code);
    if (code > 255) { out += '?'; continue; }
    if (code === 0x28) out += '\\(';
    else if (code === 0x29) out += '\\)';
    else if (code === 0x5c) out += '\\\\';
    else if (code < 32) out += ' ';
    else if (code > 126) out += '\\' + code.toString(8).padStart(3, '0');
    else out += String.fromCharCode(code);
  }
  return out;
}

const rgb = (color) => { const c = toRgb(color); return `${fmt(c.r)} ${fmt(c.g)} ${fmt(c.b)}`; };

function latin1(s) {
  const a = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) a[i] = s.charCodeAt(i) & 0xff;
  return a;
}

const styleOf = (spec) =>
  spec.bold && spec.italic ? 'bolditalic' : spec.bold ? 'bold' : spec.italic ? 'italic' : 'regular';
// Keep the preset's flavor (serif stays serif) when degrading to base-14.
const latinFallback = (spec) => ({ fam: presetGeneric(spec.fam) || 'sans', bold: !!spec.bold, italic: !!spec.italic });
const keyOf = (spec) => `${spec.fam}|${styleOf(spec)}`;

function isCJKCodePoint(cp) {
  return (
    (cp >= 0x2e80 && cp <= 0x303f) ||
    (cp >= 0x3400 && cp <= 0x9fff) ||
    (cp >= 0xf900 && cp <= 0xfaff) ||
    (cp >= 0xff00 && cp <= 0xffef) ||
    (cp >= 0x20000 && cp <= 0x2ebef) ||
    (cp >= 0x3040 && cp <= 0x30ff) ||
    (cp >= 0xac00 && cp <= 0xd7af)
  );
}

export async function buildPDF(doc) {
  const { pageW, pageH } = doc;

  // --- Pass A: load the chosen (non base-14) fonts so we can query coverage. ---
  const primaries = new Map(); // 'family|style' -> { covers, subset, fontName } | null
  async function getPrimary(spec) {
    const key = keyOf(spec);
    if (primaries.has(key)) return primaries.get(key);
    const entry = await loadEmbeddable(spec.fam, styleOf(spec));
    primaries.set(key, entry);
    return entry;
  }
  const specsNeeded = new Map();
  for (const prims of doc.pages) {
    for (const p of prims) {
      if (p.type !== 'text') continue;
      if (!BASE14.has(p.spec.fam)) specsNeeded.set(keyOf(p.spec), p.spec);
      const cSpec = cjkFontSpec(p.spec);
      if ([...p.text].some(ch => !winAnsiCovers(ch.codePointAt(0))) && cSpec.fam !== 'cjk' && !BASE14.has(cSpec.fam)) specsNeeded.set(keyOf(cSpec), cSpec);
    }
  }
  await Promise.all([...specsNeeded.values()].map((spec) => getPrimary(spec)));
  const needsFallback = doc.pages.some(page => page.some(p => {
    if (p.type !== 'text' || p.spec.cjkFam === DEFAULT_CJK) return false;
    const selected = primaries.get(keyOf(cjkFontSpec(p.spec)));
    return [...p.text].some(ch => !winAnsiCovers(ch.codePointAt(0)) && !selected?.covers(ch.codePointAt(0)));
  }));
  const cjkFallback = needsFallback ? await loadCJK() : null;
  const cjkCovers = cp => cjkFallback?.covers(cp);

  // --- Pass B: resolve every text primitive into per-font runs. ---
  // dest: { t:'base14', mspec } | { t:'embed', key, mspec } | { t:'cjk', mspec }
  const embedCps = new Map(); // key -> Set of code points
  const addCp = (key, cp) => { let s = embedCps.get(key); if (!s) embedCps.set(key, (s = new Set())); s.add(cp); };

  function resolveRuns(text, spec) {
    const isB14 = BASE14.has(spec.fam);
    const primKey = isB14 ? null : keyOf(spec);
    const prim = isB14 ? null : primaries.get(primKey);
    const cSpec = cjkFontSpec(spec);
    const cKey = cSpec.fam === 'cjk' || BASE14.has(cSpec.fam) ? 'cjk' : keyOf(cSpec);
    const cPrim = cKey === 'cjk' ? null : primaries.get(cKey);
    const runs = [];
    let cur = null;
    const emit = (ch, t, key, mspec) => {
      if (cur && cur.t === t && cur.key === key) cur.text += ch;
      else runs.push((cur = { text: ch, t, key, mspec }));
    };
    // Fallback runs keep the requested weight/style so synthetic bold/italic
    // can be applied to them too.
    const cjkMspec = { fam: 'cjk', bold: !!spec.bold, italic: !!spec.italic };
    for (let i = 0; i < text.length; ) {
      const cp = text.codePointAt(i);
      const ch = String.fromCodePoint(cp);
      i += cp > 0xffff ? 2 : 1;
      const isCJK = isCJKCodePoint(cp);
      if (isCJK && cPrim && cPrim.covers(cp)) { emit(ch, 'embed', cKey, cSpec); addCp(cKey, cp); }
      else if (isCJK && cjkCovers(cp)) { emit(ch, 'cjk', 'cjk', cjkMspec); addCp('cjk', cp); }
      else if (!isB14 && prim && prim.covers(cp)) { emit(ch, 'embed', primKey, spec); addCp(primKey, cp); }
      else if (winAnsiCovers(cp)) emit(ch, 'base14', null, isB14 ? spec : latinFallback(spec));
      else if (cPrim && cPrim.covers(cp)) { emit(ch, 'embed', cKey, cSpec); addCp(cKey, cp); }
      else if (cjkCovers(cp)) { emit(ch, 'cjk', 'cjk', cjkMspec); addCp('cjk', cp); }
      // Nothing loaded covers it: an explicit '?' from base-14 beats an
      // invisible or boxed glyph 0 from a font that lacks the character.
      else emit(ch, 'base14', null, latinFallback(spec));
    }
    return runs;
  }

  const runsByPrim = new Map();
  for (const prims of doc.pages) {
    for (const p of prims) if (p.type === 'text') runsByPrim.set(p, resolveRuns(p.text, p.spec));
  }

  // --- Subset every embedded font with the code points assigned to it. ---
  const embeds = new Map(); // key -> { sub } | null
  for (const [key, cps] of embedCps) {
    try {
      if (key === 'cjk') {
        const l = cjkFallback;
        const sub = l.subset([...cps]); sub.fontName = l.fontName;
        embeds.set(key, { sub });
      } else {
        const prim = primaries.get(key);
        if (!prim) { embeds.set(key, null); continue; }
        const sub = prim.subset([...cps]); sub.fontName = prim.fontName;
        embeds.set(key, { sub });
      }
    } catch { throw new Error("Could not embed typeface"); }
  }
  let ei = 0;
  for (const emb of embeds.values()) if (emb) emb.res = 'Fe' + (++ei);

  // --- Content streams. ---
  const base14 = new Map(); // psName -> { res, objNum }
  const base14Res = (spec) => {
    const name = psName(spec);
    if (!base14.has(name)) base14.set(name, { res: 'F' + (base14.size + 1) });
    return base14.get(name).res;
  };
  const showLatin = (spec, size, color, x, yb, text) =>
    `BT /${base14Res(spec)} ${fmt(size)} Tf ${rgb(color)} rg 1 0 0 1 ${fmt(x)} ${fmt(yb)} Tm (${pdfString(text)}) Tj ET\n`;
  // synthBold strokes the glyphs with the fill color (Tr 2) and synthItalic
  // shears the text matrix — used when the family has no real bold/italic
  // face, so embedded CJK matches the browser's synthesized rendering.
  const showEmbed = (emb, size, color, x, yb, text, synthBold, synthItalic) => {
    let hex = '';
    for (let i = 0; i < text.length; ) {
      const cp = text.codePointAt(i);
      hex += (emb.sub.gidOf.get(cp) || 0).toString(16).padStart(4, '0');
      i += cp > 0xffff ? 2 : 1;
    }
    const tm = `1 0 ${synthItalic ? '0.21' : '0'} 1 ${fmt(x)} ${fmt(yb)} Tm`;
    const boldOn = synthBold ? ` ${rgb(color)} RG ${fmt(size * 0.028)} w 2 Tr` : '';
    const boldOff = synthBold ? ' 0 Tr' : '';
    return `BT /${emb.res} ${fmt(size)} Tf ${rgb(color)} rg${boldOn} ${tm} <${hex}> Tj${boldOff} ET\n`;
  };

  const widthCache = new Map();
  const cachedRunWidth = (text, spec, size) => {
    const k = `${text}\0${keyOf(spec)}\0${spec.cjkFam || ''}\0${size}`;
    if (!widthCache.has(k)) widthCache.set(k, runWidth(text, spec, size));
    return widthCache.get(k);
  };

  const embeddedRunWidth = (text, emb, size) => {
    let width = 0;
    for (const ch of text) {
      const gid = emb.sub.gidOf.get(ch.codePointAt(0)) || 0;
      width += emb.sub.widths[gid];
    }
    return width * size / 1000;
  };
  const paintedWidths = new Map();

  // Active text links become standard URI annotations. Their rectangles use
  // the painted PDF widths collected below, so CJK and custom fonts remain
  // clickable across exactly the visible title/text.
  const pageLinks = doc.pages.map((prims) => prims.flatMap((p) => {
    if (p.type !== 'text') return [];
    const url = safeLinkUrl(p.href);
    return url ? [{ p, url }] : [];
  }));

  // --- Images (profile photo): JPEG data URLs pass through as DCTDecode
  // XObjects. Uploads are normalized to JPEG in the form, so anything else
  // (a hand-imported PNG) is skipped rather than failing the export.
  const images = new Map(); // href -> { bytes, w, h, comps, res, objNum }
  for (const prims of doc.pages) {
    for (const p of prims) {
      if (p.type !== 'image' || images.has(p.href)) continue;
      const im = parseJpegDataURL(p.href);
      if (im) images.set(p.href, im);
    }
  }
  let ii = 0;
  for (const im of images.values()) im.res = 'Im' + (++ii);

  // Clip to the slot (circle via four beziers), then cover-fill it with the
  // image, centered — same crop as the preview's preserveAspectRatio slice.
  const K = 0.5523; // bezier circle constant
  const drawImage = (p) => {
    const im = images.get(p.href);
    if (!im) return '';
    const yTop = pageH - p.y;
    const sc = Math.max(p.w / im.w, p.h / im.h);
    const dw = im.w * sc;
    const dh = im.h * sc;
    const dx = p.x - (dw - p.w) / 2;
    const dyTop = yTop + (dh - p.h) / 2;
    let clip;
    if (p.shape === 'circle') {
      const r = Math.min(p.w, p.h) / 2;
      const cx = p.x + p.w / 2;
      const cy = yTop - p.h / 2;
      const k = K * r;
      clip =
        `${fmt(cx + r)} ${fmt(cy)} m ` +
        `${fmt(cx + r)} ${fmt(cy + k)} ${fmt(cx + k)} ${fmt(cy + r)} ${fmt(cx)} ${fmt(cy + r)} c ` +
        `${fmt(cx - k)} ${fmt(cy + r)} ${fmt(cx - r)} ${fmt(cy + k)} ${fmt(cx - r)} ${fmt(cy)} c ` +
        `${fmt(cx - r)} ${fmt(cy - k)} ${fmt(cx - k)} ${fmt(cy - r)} ${fmt(cx)} ${fmt(cy - r)} c ` +
        `${fmt(cx + k)} ${fmt(cy - r)} ${fmt(cx + r)} ${fmt(cy - k)} ${fmt(cx + r)} ${fmt(cy)} c `;
    } else {
      clip = `${fmt(p.x)} ${fmt(yTop - p.h)} ${fmt(p.w)} ${fmt(p.h)} re `;
    }
    return `q ${clip}W n ${fmt(dw)} 0 0 ${fmt(dh)} ${fmt(dx)} ${fmt(dyTop - dh)} cm /${im.res} Do Q\n`;
  };

  const contents = doc.pages.map((prims) => {
    let s = '';
    for (const p of prims) {
      if (p.type === 'rect') {
        s += `${rgb(p.color)} rg ${fmt(p.x)} ${fmt(pageH - (p.y + p.h))} ${fmt(p.w)} ${fmt(p.h)} re f\n`;
      } else if (p.type === 'line') {
        s += `${rgb(p.color)} RG ${fmt(p.width)} w ${fmt(p.x1)} ${fmt(pageH - p.y1)} m ${fmt(p.x2)} ${fmt(pageH - p.y2)} l S\n`;
      } else if (p.type === 'path') {
        let ops = '';
        for (const seg of p.segs) {
          if (seg[0] === 'M') ops += `${fmt(seg[1])} ${fmt(pageH - seg[2])} m `;
          else if (seg[0] === 'L') ops += `${fmt(seg[1])} ${fmt(pageH - seg[2])} l `;
          else if (seg[0] === 'C') ops += `${fmt(seg[1])} ${fmt(pageH - seg[2])} ${fmt(seg[3])} ${fmt(pageH - seg[4])} ${fmt(seg[5])} ${fmt(pageH - seg[6])} c `;
          else if (seg[0] === 'Z') ops += 'h ';
        }
        s += `${rgb(p.color)} rg ${ops}f\n`;
      } else if (p.type === 'image') {
        s += drawImage(p);
      } else if (p.type === 'text') {
        const yb = pageH - p.y;
        let x = p.x;
        for (const r of runsByPrim.get(p)) {
          let emb = r.t === 'base14' ? null : embeds.get(r.key);
          let entry = r.t === 'cjk' ? cjkFallback : r.t === 'embed' ? primaries.get(r.key) : null;
          if (!emb && r.t === 'embed') { emb = embeds.get('cjk'); entry = cjkFallback; }
          if (emb) {
            const served = (entry && entry.style) || 'regular';
            const synthBold = !!r.mspec.bold && !served.includes('bold');
            const synthItalic = !!r.mspec.italic && !served.includes('italic');
            s += showEmbed(emb, p.size, p.color, x, yb, r.text, synthBold, synthItalic);
            // Tj advances by the embedded /W glyph widths, without the
            // browser's shaping or fallback-font metrics. Use those same
            // widths at font switches so the next run cannot start inside
            // the preceding Chinese/Latin glyphs.
            x += embeddedRunWidth(r.text, emb, p.size);
          } else {
            const spec = r.t === 'base14' ? r.mspec : latinFallback(r.mspec);
            s += showLatin(spec, p.size, p.color, x, yb, r.text);
            x += cachedRunWidth(r.text, spec, p.size);
          }
        }
        paintedWidths.set(p, x - p.x);
      }
    }
    return s;
  });

  // --- Allocate object numbers. ---
  let num = 0;
  const next = () => ++num;
  const nCatalog = next();
  const nPages = next();
  const pageNums = doc.pages.map(() => next());
  const contentNums = doc.pages.map(() => next());
  for (const info of base14.values()) info.objNum = next();
  for (const emb of embeds.values()) if (emb) emb.obj = { type0: next(), cid: next(), fd: next(), ff: next(), touni: next() };
  for (const im of images.values()) im.objNum = next();
  for (const links of pageLinks) for (const link of links) link.objNum = next();
  const maxNum = num;

  const fontParts = [];
  for (const info of base14.values()) fontParts.push(`/${info.res} ${info.objNum} 0 R`);
  for (const emb of embeds.values()) if (emb) fontParts.push(`/${emb.res} ${emb.obj.type0} 0 R`);
  const xobjParts = [];
  for (const im of images.values()) xobjParts.push(`/${im.res} ${im.objNum} 0 R`);
  const xobjects = xobjParts.length ? ` /XObject << ${xobjParts.join(' ')} >>` : '';
  const resources = `<< /Font << ${fontParts.join(' ')} >>${xobjects} >>`;

  // --- Object bodies. ---
  const body = [];
  body[nCatalog] = { body: `<< /Type /Catalog /Pages ${nPages} 0 R >>` };
  body[nPages] = { body: `<< /Type /Pages /Count ${doc.pages.length} /Kids [${pageNums.map((n) => n + ' 0 R').join(' ')}] >>` };
  doc.pages.forEach((_, i) => {
    const annots = pageLinks[i].length
      ? ` /Annots [${pageLinks[i].map((link) => `${link.objNum} 0 R`).join(' ')}]`
      : '';
    body[pageNums[i]] = { body: `<< /Type /Page /Parent ${nPages} 0 R /MediaBox [0 0 ${fmt(pageW)} ${fmt(pageH)}] /Resources ${resources} /Contents ${contentNums[i]} 0 R${annots} >>` };
    body[contentNums[i]] = { dict: `<< /Length ${latin1(contents[i]).length} >>`, stream: latin1(contents[i]) };
  });
  for (const [name, info] of base14) {
    body[info.objNum] = { body: `<< /Type /Font /Subtype /Type1 /BaseFont /${name} /Encoding /WinAnsiEncoding >>` };
  }
  for (const emb of embeds.values()) {
    if (!emb) continue;
    const { sub, obj } = emb;
    const bf = `AAAAAA+${sub.fontName}`;
    body[obj.type0] = { body: `<< /Type /Font /Subtype /Type0 /BaseFont /${bf} /Encoding /Identity-H /DescendantFonts [${obj.cid} 0 R] /ToUnicode ${obj.touni} 0 R >>` };
    body[obj.cid] = { body: `<< /Type /Font /Subtype /CIDFontType2 /BaseFont /${bf} /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /FontDescriptor ${obj.fd} 0 R /CIDToGIDMap /Identity /DW 1000 /W [0 [${sub.widths.join(' ')}]] >>` };
    body[obj.fd] = { body: `<< /Type /FontDescriptor /FontName /${bf} /Flags 4 /FontBBox [${sub.bbox.join(' ')}] /ItalicAngle 0 /Ascent ${sub.ascent} /Descent ${sub.descent} /CapHeight 700 /StemV 80 /FontFile2 ${obj.ff} 0 R >>` };
    body[obj.ff] = { dict: `<< /Length ${sub.ttf.length} /Length1 ${sub.ttf.length} >>`, stream: sub.ttf };
    const cmap = toUnicode(sub);
    body[obj.touni] = { dict: `<< /Length ${latin1(cmap).length} >>`, stream: latin1(cmap) };
  }
  for (const im of images.values()) {
    const cs = im.comps === 1 ? '/DeviceGray' : im.comps === 4 ? '/DeviceCMYK' : '/DeviceRGB';
    body[im.objNum] = {
      dict: `<< /Type /XObject /Subtype /Image /Width ${im.w} /Height ${im.h} /ColorSpace ${cs} /BitsPerComponent 8 /Filter /DCTDecode /Length ${im.bytes.length} >>`,
      stream: im.bytes,
    };
  }
  for (const links of pageLinks) {
    for (const { p, url, objNum } of links) {
      const yb = pageH - p.y;
      const x2 = p.x + paintedWidths.get(p);
      const rect = [p.x, yb - p.size * 0.25, x2, yb + p.size].map(fmt).join(' ');
      body[objNum] = {
        body: `<< /Type /Annot /Subtype /Link /Rect [${rect}] /Border [0 0 0] /A << /S /URI /URI (${pdfString(url)}) >> >>`,
      };
    }
  }

  // --- Assemble bytes with a cross-reference table. ---
  const chunks = [];
  let len = 0;
  const put = (x) => { const b = x instanceof Uint8Array ? x : latin1(x); chunks.push(b); len += b.length; };
  const offsets = [];
  put('%PDF-1.4\n');
  for (let n = 1; n <= maxNum; n++) {
    offsets[n] = len;
    const o = body[n];
    if (o.stream !== undefined) { put(`${n} 0 obj\n${o.dict}\nstream\n`); put(o.stream); put('\nendstream\nendobj\n'); }
    else put(`${n} 0 obj\n${o.body}\nendobj\n`);
  }
  const xref = len;
  put(`xref\n0 ${maxNum + 1}\n0000000000 65535 f \n`);
  for (let n = 1; n <= maxNum; n++) put(String(offsets[n]).padStart(10, '0') + ' 00000 n \n');
  put(`trailer\n<< /Size ${maxNum + 1} /Root ${nCatalog} 0 R >>\nstartxref\n${xref}\n%%EOF`);

  return new Blob(chunks, { type: 'application/pdf' });
}

// ToUnicode CMap so embedded text stays copy-pasteable / searchable.
function toUnicode(sub) {
  let bf = '';
  for (const [cp, gid] of sub.gidOf) {
    let u;
    if (cp > 0xffff) {
      const c = cp - 0x10000;
      u = (0xd800 + (c >> 10)).toString(16).padStart(4, '0') + (0xdc00 + (c & 0x3ff)).toString(16).padStart(4, '0');
    } else {
      u = cp.toString(16).padStart(4, '0');
    }
    bf += `<${gid.toString(16).padStart(4, '0')}> <${u}>\n`;
  }
  return (
    '/CIDInit /ProcSet findresource begin 12 dict begin begincmap ' +
    '/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def ' +
    '/CMapName /Adobe-Identity-UCS def /CMapType 2 def ' +
    '1 begincodespacerange <0000> <FFFF> endcodespacerange\n' +
    `${sub.gidOf.size} beginbfchar\n${bf}endbfchar\n` +
    'endcmap CMapName currentdict /CMap defineresource pop end end'
  );
}
