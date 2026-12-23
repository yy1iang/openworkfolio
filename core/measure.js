// Text measurement + word wrapping, using a canvas 2D context so that measured
// widths match what the browser paints in the SVG preview.
import { cssFont } from './fonts.js?v=2.2.10';

let ctx = null;
function context() {
  if (!ctx) {
    const canvas =
      typeof OffscreenCanvas !== 'undefined'
        ? new OffscreenCanvas(8, 8)
        : document.createElement('canvas');
    ctx = canvas.getContext('2d');
  }
  return ctx;
}

// Text width in layout pt. The canvas applies the same per-glyph font fallback
// the browser paints, so mixed Latin/CJK is measured correctly with one call.
export function textWidth(text, spec, size) {
  const c = context();
  c.font = cssFont(spec, size);
  return c.measureText(text).width;
}

// Alias kept for renderers that advance per run.
export const runWidth = textWidth;

// Where a spaceless run may break: after any CJK character, but never inside
// an embedded Latin/digit chunk ("中文English中文" breaks around "English",
// not through it), never before a closing punctuation mark and never after an
// opening bracket (kinsoku shori).
const CJK_CHAR = /[\u2e80-\u9fff\uf900-\ufaff\uff00-\uffef\u3040-\u30ff\uac00-\ud7af]/u;
const NO_LINE_START = /[、。，．！？；：）］」』】〉》〕〗’”…‥·～ー々ゝゞヽヾ]/u;
const NO_LINE_END = /[（［「『【〈《〔〖‘“]/u;
export function breakClusters(word) {
  const raw = [];
  let latin = '';
  for (const ch of word) {
    if (CJK_CHAR.test(ch)) {
      if (latin) { raw.push(latin); latin = ''; }
      raw.push(ch);
    } else {
      latin += ch;
    }
  }
  if (latin) raw.push(latin);
  const out = [];
  for (const c of raw) {
    const prev = out[out.length - 1];
    if (prev && (NO_LINE_START.test(c[0]) || NO_LINE_END.test(prev[prev.length - 1]))) {
      out[out.length - 1] += c;
    } else {
      out.push(c);
    }
  }
  return out;
}

// Break one long word that does not fit on its own line, at cluster
// boundaries; a lone over-wide cluster (e.g. a bare URL) breaks by character.
function breakLongWord(word, spec, size, maxWidth) {
  const parts = [];
  let cur = '';
  for (const cluster of breakClusters(word)) {
    if (cur && textWidth(cur + cluster, spec, size) > maxWidth) {
      parts.push(cur);
      cur = '';
    }
    if (!cur && textWidth(cluster, spec, size) > maxWidth) {
      for (const ch of cluster) {
        if (cur && textWidth(cur + ch, spec, size) > maxWidth) {
          parts.push(cur);
          cur = ch;
        } else {
          cur += ch;
        }
      }
      continue;
    }
    cur += cluster;
  }
  if (cur) parts.push(cur);
  return parts;
}

// Greedy word-wrap. Honours explicit "\n" as hard breaks. Returns an array of
// line strings that each fit within maxWidth.
export function wrapText(text, spec, size, maxWidth) {
  const lines = [];
  const paragraphs = String(text ?? '').split('\n');
  for (const para of paragraphs) {
    const words = para.split(/\s+/).filter((w) => w.length);
    if (!words.length) {
      lines.push('');
      continue;
    }
    let line = '';
    for (let word of words) {
      if (textWidth(word, spec, size) > maxWidth) {
        // Word alone is too wide: flush current line, then hard-break the word.
        if (line) {
          lines.push(line);
          line = '';
        }
        const pieces = breakLongWord(word, spec, size, maxWidth);
        for (let i = 0; i < pieces.length - 1; i++) lines.push(pieces[i]);
        line = pieces[pieces.length - 1];
        continue;
      }
      const candidate = line ? line + ' ' + word : word;
      if (textWidth(candidate, spec, size) > maxWidth) {
        lines.push(line);
        line = word;
      } else {
        line = candidate;
      }
    }
    if (line) lines.push(line);
  }
  return lines;
}
