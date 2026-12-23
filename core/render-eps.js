// EPS (Encapsulated PostScript) renderer — a third, genuinely vector format.
// The whole document is emitted as one tall page (pages stacked), with fonts
// re-encoded to ISO Latin-1 so accents render. Origin is flipped to bottom-left.
import { flatten } from './layout.js?v=2.2.10';
import { psName } from './fonts.js?v=2.2.10';
import { toRgb } from './color.js?v=2.2.10';
import { parseJpegDataURL } from './jpeg.js?v=2.2.10';

// EPS only supports the base-14 PostScript fonts. Map any other family (custom
// installed fonts, CJK) to the nearest base-14 face so EPS export never fails;
// CJK characters become "?" (documented limitation of the EPS format).
const BASE14 = new Set(['sans', 'serif', 'mono']);
function epsSpec(spec) {
  if (BASE14.has(spec.fam)) return spec;
  return { fam: 'sans', bold: !!spec.bold, italic: !!spec.italic };
}

function fmt(x) {
  if (!isFinite(x)) x = 0;
  let r = Math.round(x * 100) / 100;
  if (Object.is(r, -0)) r = 0;
  return String(r);
}

function epsString(s) {
  let out = '';
  for (const ch of String(s)) {
    const code = ch.codePointAt(0);
    if (code === 0x2022 || code === 0x00b7) { out += '\\267'; continue; } // bullet / middot
    if (code === 0x2013) { out += '-'; continue; }
    if (code === 0x2014) { out += '--'; continue; }
    if (code === 0x2018 || code === 0x2019) { out += "'"; continue; }
    if (code === 0x201c || code === 0x201d) { out += '"'; continue; }
    if (code === 0x2026) { out += '...'; continue; }
    if (ch === '(') { out += '\\('; continue; }
    if (ch === ')') { out += '\\)'; continue; }
    if (ch === '\\') { out += '\\\\'; continue; }
    if (code < 32) { out += ' '; continue; }
    if (code > 255) { out += '?'; continue; }
    if (code > 126) { out += '\\' + code.toString(8).padStart(3, '0'); continue; }
    out += ch;
  }
  return out;
}

function rgb(color) {
  const c = toRgb(color);
  return `${fmt(c.r)} ${fmt(c.g)} ${fmt(c.b)}`;
}

export function buildEPS(doc) {
  const { prims, w, h } = flatten(doc);

  // Collect fonts and create re-encoded aliases.
  const used = new Map(); // psName -> alias
  for (const p of prims) {
    if (p.type === 'text') {
      const name = psName(epsSpec(p.spec));
      if (!used.has(name)) used.set(name, 'RF' + used.size);
    }
  }

  let s = '';
  s += '%!PS-Adobe-3.0 EPSF-3.0\n';
  s += `%%BoundingBox: 0 0 ${Math.ceil(w)} ${Math.ceil(h)}\n`;
  s += '%%Pages: 1\n%%LanguageLevel: 2\n%%EndComments\n';
  s += '/RE { findfont dup length dict copy begin /Encoding ISOLatin1Encoding def currentdict end definefont pop } bind def\n';
  for (const [name, alias] of used) s += `/${alias} /${name} RE\n`;
  s += '%%EndProlog\n';
  s += `1 1 1 setrgbcolor 0 0 ${fmt(w)} ${fmt(h)} rectfill\n`;

  for (const p of prims) {
    if (p.type === 'rect') {
      s += `${rgb(p.color)} setrgbcolor ${fmt(p.x)} ${fmt(h - (p.y + p.h))} ${fmt(p.w)} ${fmt(p.h)} rectfill\n`;
    } else if (p.type === 'path') {
      let ops = 'newpath ';
      for (const seg of p.segs) {
        if (seg[0] === 'M') ops += `${fmt(seg[1])} ${fmt(h - seg[2])} moveto `;
        else if (seg[0] === 'L') ops += `${fmt(seg[1])} ${fmt(h - seg[2])} lineto `;
        else if (seg[0] === 'C') ops += `${fmt(seg[1])} ${fmt(h - seg[2])} ${fmt(seg[3])} ${fmt(h - seg[4])} ${fmt(seg[5])} ${fmt(h - seg[6])} curveto `;
        else if (seg[0] === 'Z') ops += 'closepath ';
      }
      s += `${rgb(p.color)} setrgbcolor ${ops}fill\n`;
    } else if (p.type === 'line') {
      s += `${rgb(p.color)} setrgbcolor ${fmt(p.width)} setlinewidth ${fmt(p.x1)} ${fmt(h - p.y1)} moveto ${fmt(p.x2)} ${fmt(h - p.y2)} lineto stroke\n`;
    } else if (p.type === 'text') {
      const alias = used.get(psName(epsSpec(p.spec)));
      s += `${rgb(p.color)} setrgbcolor /${alias} findfont ${fmt(p.size)} scalefont setfont ${fmt(p.x)} ${fmt(h - p.y)} moveto (${epsString(p.text)}) show\n`;
    } else if (p.type === 'image') {
      // JPEG passes through as Level-2 DCTDecode data (photos are normalized
      // to JPEG at upload); clip to the slot and cover-fill it, centered.
      const im = parseJpegDataURL(p.href);
      if (!im) continue;
      const sc = Math.max(p.w / im.w, p.h / im.h);
      const dw = im.w * sc;
      const dh = im.h * sc;
      const dx = p.x - (dw - p.w) / 2;
      const dy = h - (p.y + p.h) - (dh - p.h) / 2;
      const decode = im.comps === 1 ? '[0 1]' : im.comps === 4 ? '[0 1 0 1 0 1 0 1]' : '[0 1 0 1 0 1]';
      const cs = im.comps === 1 ? '/DeviceGray' : im.comps === 4 ? '/DeviceCMYK' : '/DeviceRGB';
      s += 'gsave\n';
      if (p.shape === 'circle') {
        s += `${fmt(p.x + p.w / 2)} ${fmt(h - p.y - p.h / 2)} ${fmt(Math.min(p.w, p.h) / 2)} 0 360 arc clip newpath\n`;
      } else {
        s += `${fmt(p.x)} ${fmt(h - (p.y + p.h))} ${fmt(p.w)} ${fmt(p.h)} rectclip\n`;
      }
      s += `${fmt(dx)} ${fmt(dy)} translate ${fmt(dw)} ${fmt(dh)} scale\n`;
      s += `${cs} setcolorspace\n`;
      s += `<< /ImageType 1 /Width ${im.w} /Height ${im.h} /BitsPerComponent 8 /Decode ${decode} ` +
        `/ImageMatrix [${im.w} 0 0 -${im.h} 0 ${im.h}] ` +
        `/DataSource currentfile /ASCIIHexDecode filter /DCTDecode filter >> image\n`;
      let hex = '';
      for (let i = 0; i < im.bytes.length; i++) hex += im.bytes[i].toString(16).padStart(2, '0');
      for (let i = 0; i < hex.length; i += 76) s += hex.slice(i, i + 76) + '\n';
      s += '>\ngrestore\n';
    }
  }

  s += 'showpage\n%%EOF\n';
  return new Blob([s], { type: 'application/postscript' });
}
