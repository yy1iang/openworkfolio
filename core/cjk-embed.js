import { chinesePreset, DEFAULT_CJK } from './fonts.js?v=2.2.10';

// The subset is a valid sfnt containing only the glyphs actually used, suitable
// for a PDF CIDFontType2 / Identity-H descendant font with CIDToGIDMap=Identity.
// ---- low level readers ----------------------------------------------------
function u16(b, o) { return (b[o] << 8) | b[o + 1]; }
function i16(b, o) { const v = u16(b, o); return v & 0x8000 ? v - 0x10000 : v; }
function u32(b, o) { return ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0; }
function tagAt(b, o) { return String.fromCharCode(b[o], b[o + 1], b[o + 2], b[o + 3]); }

function w16(b, o, v) { b[o] = (v >>> 8) & 0xff; b[o + 1] = v & 0xff; }
function w32(b, o, v) { b[o] = (v >>> 24) & 0xff; b[o + 1] = (v >>> 16) & 0xff; b[o + 2] = (v >>> 8) & 0xff; b[o + 3] = v & 0xff; }

// ---- font parsing ---------------------------------------------------------
export function parse(buf, faceIndex = 0) {
  let base = 0;
  if (tagAt(buf, 0) === 'ttcf') base = u32(buf, 12 + faceIndex * 4); // face within a collection
  const numTables = u16(buf, base + 4);
  const tables = {};
  let p = base + 12;
  for (let i = 0; i < numTables; i++) {
    tables[tagAt(buf, p)] = { off: u32(buf, p + 8), len: u32(buf, p + 12) };
    p += 16;
  }
  if (!tables.glyf || !tables.loca || !tables.head) {
    throw new Error('Font has no TrueType (glyf) outlines — cannot subset');
  }

  const head = tables.head.off;
  const unitsPerEm = u16(buf, head + 18);
  const locFormat = i16(buf, head + 50); // 0 = short, 1 = long
  const bbox = [i16(buf, head + 36), i16(buf, head + 38), i16(buf, head + 40), i16(buf, head + 42)];

  const maxp = tables.maxp.off;
  const numGlyphs = u16(buf, maxp + 4);

  const hhea = tables.hhea.off;
  const ascent = i16(buf, hhea + 4);
  const descent = i16(buf, hhea + 6);
  const numHMetrics = u16(buf, hhea + 34);
  const hmtx = tables.hmtx.off;

  // advance width + left side bearing for a glyph id
  function metrics(gid) {
    if (gid < numHMetrics) return { aw: u16(buf, hmtx + gid * 4), lsb: i16(buf, hmtx + gid * 4 + 2) };
    const aw = u16(buf, hmtx + (numHMetrics - 1) * 4);
    const lsbOff = hmtx + numHMetrics * 4 + (gid - numHMetrics) * 2;
    return { aw, lsb: i16(buf, lsbOff) };
  }

  // glyph byte range within glyf
  const loca = tables.loca.off;
  function glyphRange(gid) {
    let start;
    let end;
    if (locFormat === 0) { start = u16(buf, loca + gid * 2) * 2; end = u16(buf, loca + (gid + 1) * 2) * 2; }
    else { start = u32(buf, loca + gid * 4); end = u32(buf, loca + (gid + 1) * 4); }
    return { start: tables.glyf.off + start, end: tables.glyf.off + end };
  }

  const cmapLookup = buildCmap(buf, tables.cmap.off);

  return { buf, tables, unitsPerEm, locFormat, bbox, numGlyphs, ascent, descent, metrics, glyphRange, cmap: cmapLookup };
}

// Build a code-point -> glyph-id lookup from the best available cmap subtable.
function buildCmap(buf, cmapOff) {
  const n = u16(buf, cmapOff + 2);
  let best = null;
  let bestScore = -1;
  for (let i = 0; i < n; i++) {
    const rp = cmapOff + 4 + i * 8;
    const plat = u16(buf, rp);
    const enc = u16(buf, rp + 2);
    const sub = cmapOff + u32(buf, rp + 4);
    const fmt = u16(buf, sub);
    // prefer full-Unicode (format 12) then BMP Unicode (format 4)
    let score = -1;
    if (fmt === 12 && ((plat === 3 && enc === 10) || (plat === 0))) score = 5;
    else if (fmt === 4 && ((plat === 3 && enc === 1) || (plat === 0))) score = 4;
    else if (fmt === 12) score = 3;
    else if (fmt === 4) score = 2;
    if (score > bestScore) { bestScore = score; best = { sub, fmt }; }
  }
  if (!best) return () => 0;

  if (best.fmt === 4) {
    const sub = best.sub;
    const segX2 = u16(buf, sub + 6);
    const segCount = segX2 / 2;
    const endO = sub + 14;
    const startO = endO + segX2 + 2;
    const deltaO = startO + segX2;
    const rangeO = deltaO + segX2;
    return (cp) => {
      if (cp > 0xffff) return 0;
      for (let s = 0; s < segCount; s++) {
        const end = u16(buf, endO + s * 2);
        if (cp > end) continue;
        const start = u16(buf, startO + s * 2);
        if (cp < start) return 0;
        const delta = u16(buf, deltaO + s * 2);
        const range = u16(buf, rangeO + s * 2);
        if (range === 0) return (cp + delta) & 0xffff;
        const gidOff = rangeO + s * 2 + range + (cp - start) * 2;
        const g = u16(buf, gidOff);
        return g === 0 ? 0 : (g + delta) & 0xffff;
      }
      return 0;
    };
  }
  // format 12
  const sub = best.sub;
  const groups = u32(buf, sub + 12);
  const gBase = sub + 16;
  return (cp) => {
    let lo = 0;
    let hi = groups - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      const g = gBase + mid * 12;
      const sc = u32(buf, g);
      const ec = u32(buf, g + 4);
      if (cp < sc) hi = mid - 1;
      else if (cp > ec) lo = mid + 1;
      else return (u32(buf, g + 8) + (cp - sc)) >>> 0;
    }
    return 0;
  };
}

// Composite glyph component glyph-ids and the byte offset of each component's
// glyphIndex field (relative to glyph start), so they can be remapped.
function components(buf, start, end) {
  if (start === end) return [];
  if (i16(buf, start) >= 0) return []; // simple glyph
  const out = [];
  let p = start + 10;
  for (;;) {
    const flags = u16(buf, p);
    const gid = u16(buf, p + 2);
    out.push({ pos: p + 2 - start, gid });
    p += 4;
    p += flags & 0x0001 ? 4 : 2;       // ARG_1_AND_2_ARE_WORDS
    if (flags & 0x0008) p += 2;        // WE_HAVE_A_SCALE
    else if (flags & 0x0040) p += 4;   // X_AND_Y_SCALE
    else if (flags & 0x0080) p += 8;   // 2x2
    if (!(flags & 0x0020)) break;      // MORE_COMPONENTS
  }
  return out;
}

// ---- subsetting -----------------------------------------------------------
function pad4(arr) {
  const r = arr.length % 4;
  return r === 0 ? arr : concat([arr, new Uint8Array(4 - r)]);
}
function concat(list) {
  let len = 0;
  for (const a of list) len += a.length;
  const out = new Uint8Array(len);
  let o = 0;
  for (const a of list) { out.set(a, o); o += a.length; }
  return out;
}
function checksum(arr) {
  let sum = 0;
  for (let i = 0; i < arr.length; i += 4) sum = (sum + u32(arr, i)) >>> 0;
  return sum >>> 0;
}

export function subset(font, codepoints) {
  const { buf } = font;
  // map codepoints -> original gids
  const cpToOld = new Map();
  for (const cp of codepoints) {
    const g = font.cmap(cp);
    if (g) cpToOld.set(cp, g);
  }
  // collect glyph set, expanding composite components
  const used = new Set([0]);
  const stack = [...cpToOld.values()];
  while (stack.length) {
    const g = stack.pop();
    if (used.has(g)) continue;
    used.add(g);
    const { start, end } = font.glyphRange(g);
    for (const c of components(buf, start, end)) stack.push(c.gid);
  }
  const order = [0, ...[...used].filter((g) => g !== 0).sort((a, b) => a - b)];
  const newOf = new Map();
  order.forEach((old, i) => newOf.set(old, i));

  // build glyf + loca, remapping composite component ids
  const glyphChunks = [];
  const offsets = [0];
  let total = 0;
  for (const old of order) {
    const { start, end } = font.glyphRange(old);
    let g = buf.slice(start, end);
    if (g.length) {
      for (const c of components(buf, start, end)) w16(g, c.pos, newOf.get(c.gid));
    }
    g = pad4(g);
    glyphChunks.push(g);
    total += g.length;
    offsets.push(total);
  }
  const glyf = concat(glyphChunks);

  // loca (long format)
  const loca = new Uint8Array((order.length + 1) * 4);
  offsets.forEach((o, i) => w32(loca, i * 4, o));

  // hmtx + width table (per-mille for the PDF /W array)
  const hmtx = new Uint8Array(order.length * 4);
  const widths = [];
  order.forEach((old, i) => {
    const m = font.metrics(old);
    w16(hmtx, i * 4, m.aw);
    w16(hmtx, i * 4 + 2, m.lsb & 0xffff);
    widths.push(Math.round((m.aw * 1000) / font.unitsPerEm));
  });

  // head (copy, force long loca, zero checksum adjustment)
  const head = buf.slice(font.tables.head.off, font.tables.head.off + 54);
  w32(head, 8, 0);
  w16(head, 50, 1);

  // maxp (copy, set numGlyphs)
  const maxpLen = u32(buf, font.tables.maxp.off) === 0x00010000 ? 32 : 6;
  const maxp = buf.slice(font.tables.maxp.off, font.tables.maxp.off + maxpLen);
  w16(maxp, 4, order.length);

  // hhea (copy, set numberOfHMetrics)
  const hhea = buf.slice(font.tables.hhea.off, font.tables.hhea.off + 36);
  w16(hhea, 34, order.length);

  // cmap over the code points we mapped (format 4 for the BMP, plus format 12
  // when astral characters are present) — keeps the sfnt valid and lets a
  // consumer of the subset (FontFace, or a re-subset for PDF) still map them.
  const cmap = buildCmapTables([...cpToOld.entries()].map(([cp, old]) => [cp, newOf.get(old)]));

  // Keep the metadata tables that are independent of glyph ids. They are not
  // needed to map CIDs, but make the subset acceptable to stricter PDF/font
  // engines (notably some built-in browser and OS PDF viewers).
  const copyTable = (tag) => {
    const table = font.tables[tag];
    return table ? { [tag]: buf.slice(table.off, table.off + table.len) } : {};
  };
  // A format-2 `post` table contains one glyph-name entry per glyph, so copying
  // it would leave it inconsistent with the renumbered subset. Format 3 keeps
  // the stable metrics fields while explicitly declaring that glyph names are
  // unavailable.
  const post = font.tables.post
    ? buf.slice(font.tables.post.off, font.tables.post.off + Math.min(font.tables.post.len, 32))
    : new Uint8Array(32);
  if (post.length === 32) w32(post, 0, 0x00030000);
  const out = assemble({
    'cmap': cmap, 'glyf': glyf, 'head': head, 'hhea': hhea, 'hmtx': hmtx, 'loca': loca, 'maxp': maxp,
    ...copyTable('name'),
    ...copyTable('OS/2'),
    ...(post.length === 32 ? { post } : {}),
    ...copyTable('gasp'),
  });

  // per-mille font metrics for the descriptor
  const s = 1000 / font.unitsPerEm;
  return {
    ttf: out,
    gidOf: new Map([...cpToOld.entries()].map(([cp, old]) => [cp, newOf.get(old)])),
    widths,
    cids: order.length,
    bbox: font.bbox.map((v) => Math.round(v * s)),
    ascent: Math.round(font.ascent * s),
    descent: Math.round(font.descent * s),
  };
}

// cmap wrapper with a format-4 subtable (BMP) and, when any code point lies
// beyond the BMP, a format-12 subtable covering everything.
function buildCmapTables(pairs) {
  pairs = pairs.slice().sort((a, b) => a[0] - b[0]);
  const bmp = pairs.filter(([cp]) => cp <= 0xffff);
  const fmt4 = buildCmap4Sub(bmp);
  const hasAstral = pairs.length > bmp.length;
  const fmt12 = hasAstral ? buildCmap12Sub(pairs) : null;
  const numTables = fmt12 ? 2 : 1;
  const head = new Uint8Array(4 + numTables * 8);
  w16(head, 0, 0);              // version
  w16(head, 2, numTables);
  let off = head.length;
  w16(head, 4, 3); w16(head, 6, 1); w32(head, 8, off); // (3,1) -> format 4
  off += fmt4.length;
  if (fmt12) { w16(head, 12, 3); w16(head, 14, 10); w32(head, 16, off); } // (3,10) -> format 12
  return concat(fmt12 ? [head, fmt4, fmt12] : [head, fmt4]);
}

function buildCmap12Sub(pairs) {
  // contiguous cp+gid runs collapse into one group
  const groups = [];
  for (const [cp, gid] of pairs) {
    const last = groups[groups.length - 1];
    if (last && cp === last.end + 1 && gid === last.gid + (cp - last.start)) last.end = cp;
    else groups.push({ start: cp, end: cp, gid });
  }
  const sub = new Uint8Array(16 + groups.length * 12);
  w16(sub, 0, 12);                    // format
  w32(sub, 4, sub.length);            // length
  w32(sub, 12, groups.length);        // nGroups
  groups.forEach((g, i) => {
    const o = 16 + i * 12;
    w32(sub, o, g.start); w32(sub, o + 4, g.end); w32(sub, o + 8, g.gid);
  });
  return sub;
}

function buildCmap4Sub(pairs) {
  // one segment per char + the mandatory 0xFFFF terminator
  const segs = pairs.map(([cp, gid]) => ({ start: cp, end: cp, delta: (gid - cp) & 0xffff }));
  segs.push({ start: 0xffff, end: 0xffff, delta: 1 });
  const segCount = segs.length;
  const len = 16 + segCount * 8; // header + 4 arrays (end,start,delta,range) + reservedPad
  const sub = new Uint8Array(len);
  w16(sub, 0, 4);              // format
  w16(sub, 2, len);           // length
  w16(sub, 4, 0);             // language
  w16(sub, 6, segCount * 2);  // segCountX2
  // OpenType requires entrySelector = floor(log2(segCount)). Starting at 2
  // undercounted it by one, which made Chromium's OTS reject every subset and
  // forced FontFace to download the full fallback file instead.
  let sr = 1; let es = 0;
  while (sr * 2 <= segCount) { sr *= 2; es++; }
  w16(sub, 8, sr * 2);        // searchRange
  w16(sub, 10, es);           // entrySelector
  w16(sub, 12, segCount * 2 - sr * 2); // rangeShift
  const endO = 14;
  const startO = endO + segCount * 2 + 2;
  const deltaO = startO + segCount * 2;
  const rangeO = deltaO + segCount * 2;
  segs.forEach((s, i) => {
    w16(sub, endO + i * 2, s.end);
    w16(sub, startO + i * 2, s.start);
    w16(sub, deltaO + i * 2, s.delta);
    w16(sub, rangeO + i * 2, 0);
  });
  return sub;
}

function assemble(tablesObj) {
  const tags = Object.keys(tablesObj).sort();
  const numTables = tags.length;
  let sr = 1; let es = 0;
  while (sr * 2 <= numTables) { sr *= 2; es++; }
  const header = new Uint8Array(12 + numTables * 16);
  w32(header, 0, 0x00010000);   // sfnt version
  w16(header, 4, numTables);
  w16(header, 6, sr * 16);
  w16(header, 8, es);
  w16(header, 10, numTables * 16 - sr * 16);

  const padded = {};
  for (const t of tags) padded[t] = pad4(tablesObj[t]);

  let offset = header.length;
  const order = [];
  tags.forEach((t, i) => {
    const data = padded[t];
    const rp = 12 + i * 16;
    for (let k = 0; k < 4; k++) header[rp + k] = t.charCodeAt(k) || 0x20;
    w32(header, rp + 4, checksum(tablesObj[t]));
    w32(header, rp + 8, offset);
    w32(header, rp + 12, tablesObj[t].length);
    order.push(data);
    offset += data.length;
  });

  const file = concat([header, ...order]);
  // head.checkSumAdjustment = 0xB1B0AFBA - checksum(whole file)
  const headIdx = tags.indexOf('head');
  if (headIdx >= 0) {
    const headOff = u32(header, 12 + headIdx * 16 + 8);
    const adj = (0xb1b0afba - checksum(file)) >>> 0;
    w32(file, headOff + 8, adj);
  }
  return file;
}

// Fetch only static, fixed names. No glyph lists or user text go into URLs.
// Retain the unmodified font, never a per-document subset.
const faces = new Map();
export function loadEmbeddable(family, style) {
  const preset = chinesePreset(family) || chinesePreset(DEFAULT_CJK);
  const bold = style.startsWith('bold');
  const weight = bold ? (preset.emphasis || 'Bold') : 'Regular';
  const fontName = preset.name.replaceAll(' ', '') + '-' + weight;
  if (!faces.has(fontName)) {
    const url = new URL('../fonts/' + fontName + '.ttf', import.meta.url);
    faces.set(fontName, fetch(url, {credentials: 'omit'}).then(async response => {
      if (!response.ok) throw new Error('Font unavailable');
      const font = parse(new Uint8Array(await response.arrayBuffer()));
      return {
        fontName, style: bold ? 'bold' : 'regular',
        covers: cp => font.cmap(cp) !== 0,
        subset: cps => subset(font, cps),
      };
    }).catch(error => { faces.delete(fontName); throw error; }));
  }
  return faces.get(fontName);
}
export const loadCJK = () => loadEmbeddable(DEFAULT_CJK, 'regular');
