// Layout engine. Templates use a Doc to place content; the Doc accumulates an
// abstract list of vector primitives per page. Renderers (SVG/PDF/EPS/PNG) then
// turn those primitives into concrete output, so every format stays in sync.
//
// Coordinate system: origin top-left, y grows downward, units are points (pt).
// Text primitives store the baseline y. Renderers that need bottom-left origin
// (PDF/EPS) flip y themselves.
import { wrapText, textWidth, breakClusters } from './measure.js?v=2.2.10';

export const PAGE_SIZES = {
  A4: { w: 595.28, h: 841.89 },
  Letter: { w: 612, h: 792 },
};

export class Doc {
  constructor({ pageW, pageH, onNewPage } = {}) {
    this.pageW = pageW;
    this.pageH = pageH;
    this.pages = [[]]; // array of primitive arrays
    this.cur = 0; // current page index
    this.onNewPage = onNewPage || null; // (doc, pageIndex) => void, for backgrounds
    // current text column
    this.colX = 0;
    this.colW = pageW;
    this.bottom = pageH;
    this.y = 0;
    if (this.onNewPage) this.onNewPage(this, 0);
  }

  get prims() {
    return this.pages[this.cur];
  }

  // Provenance: while a source tag is set, every primitive pushed carries it
  // (`src`), so the preview can map what you hover back to the form field
  // that produced it. Renderers other than the interactive preview ignore it.
  source(tag) {
    this._src = tag || null;
    return this;
  }

  push(p) {
    if (this._src) p.src = this._src;
    this.prims.push(p);
  }

  // Define the active text column (left edge, width) and reset the cursor to topY.
  startColumn(x, width, topY, bottomY) {
    this.colX = x;
    this.colW = width;
    this.y = topY;
    this.bottom = bottomY != null ? bottomY : this.pageH;
    return this;
  }

  gotoPage(i) {
    this.cur = i;
    return this;
  }

  // Ensure there is room for `height` more units; otherwise advance to / create
  // the next page and redraw its background. Keeps the current column settings.
  ensure(height) {
    if (this.y + height <= this.bottom) return;
    if (this.cur >= this.pages.length - 1) {
      this.pages.push([]);
      this.cur = this.pages.length - 1;
      if (this.onNewPage) this.onNewPage(this, this.cur);
    } else {
      this.cur += 1;
    }
    this.y = this._topMargin != null ? this._topMargin : this.colTop || 0;
  }

  setFlowTop(topY) {
    this._topMargin = topY;
  }

  gap(h) {
    this.y += h;
    return this;
  }

  rect(x, y, w, h, color) {
    this.push({ type: 'rect', x, y, w, h, color });
    return this;
  }

  // Background rect spanning a full page (used by onNewPage hooks).
  pageRect(x, y, w, h, color) {
    this.prims.unshift({ type: 'rect', x, y, w, h, color });
    return this;
  }

  line(x1, y1, x2, y2, color, width = 1) {
    this.push({ type: 'line', x1, y1, x2, y2, color, width });
    return this;
  }

  // Place an image (data URL) at an explicit position; no cursor move. The
  // image cover-fills the slot; shape 'circle' crops to the inscribed circle.
  imageAt(x, y, w, h, href, shape = 'rect') {
    this.push({ type: 'image', x, y, w, h, href, shape });
    return this;
  }

  // Filled vector path for decorative shapes (curved header bands, …).
  // segs: [['M',x,y], ['L',x,y], ['C',x1,y1,x2,y2,x,y], ['Z']] in page coords.
  path(segs, color) {
    this.push({ type: 'path', segs, color });
    return this;
  }

  // Draw a single text run at an explicit position (no wrapping, no cursor move).
  textAt(text, x, baseline, spec, size, color, align = 'left', href = '') {
    let tx = x;
    if (align !== 'left') {
      const w = textWidth(text, spec, size);
      if (align === 'right') tx = x - w;
      else if (align === 'center') tx = x - w / 2;
    }
    this.push({ type: 'text', x: tx, y: baseline, text, spec, size, color, ...(href ? { href } : {}) });
    return this;
  }

  // Wrap `text` within the current column and advance the cursor. Paginates per
  // line. align: 'left' | 'center' | 'right' (within the column).
  text(text, spec, size, color, opts = {}) {
    const lineHeight = opts.lineHeight != null ? opts.lineHeight : size * 1.32;
    const align = opts.align || 'left';
    const maxW = opts.width != null ? opts.width : this.colW;
    const x0 = opts.x != null ? opts.x : this.colX;
    const lines = wrapText(text, spec, size, maxW);
    for (const ln of lines) {
      this.ensure(lineHeight);
      const baseline = this.y + size; // approximate ascent placement
      let tx = x0;
      if (align === 'right') tx = x0 + maxW - textWidth(ln, spec, size);
      else if (align === 'center') tx = x0 + (maxW - textWidth(ln, spec, size)) / 2;
      if (ln) this.push({ type: 'text', x: tx, y: baseline, text: ln, spec, size, color, ...(opts.href ? { href: opts.href } : {}) });
      this.y += lineHeight;
    }
    return this;
  }

  // Wrap styled segments (markdown.js parseInline) within the current column
  // and advance the cursor. Same greedy wrap as text(), but each run carries
  // its own bold/italic flags, emitted as separate text prims — so every
  // renderer gets real styled fonts without knowing about markdown.
  richText(segments, baseSpec, size, color, opts = {}) {
    const lineHeight = opts.lineHeight != null ? opts.lineHeight : size * 1.32;
    const maxW = opts.width != null ? opts.width : this.colW;
    const x0 = opts.x != null ? opts.x : this.colX;
    const specOf = (tok) => (tok.bold || tok.italic)
      ? { ...baseSpec, bold: baseSpec.bold || !!tok.bold, italic: baseSpec.italic || !!tok.italic }
      : baseSpec;

    const linkColor = opts.linkColor || color;

    // Tokenize into words and single spaces, each keeping its segment's style.
    const tokens = [];
    for (const seg of segments) {
      for (const part of String(seg.text ?? '').split(/(\s+)/)) {
        if (!part) continue;
        const space = /^\s+$/.test(part);
        tokens.push({ text: space ? ' ' : part, space, bold: seg.bold, italic: seg.italic, link: seg.href || '' });
      }
    }

    const lines = [];
    let line = [];
    let width = 0;
    const flush = () => {
      while (line.length && line[line.length - 1].space) line.pop();
      if (line.length) lines.push(line);
      line = [];
      width = 0;
    };
    for (const tok of tokens) {
      if (tok.space) {
        if (!line.length) continue; // no leading spaces after a wrap
        line.push(tok);
        width += textWidth(' ', specOf(tok), size);
        continue;
      }
      const w = textWidth(tok.text, specOf(tok), size);
      const hasCJK = /[\u2e80-\u9fff\uf900-\ufaff\uff00-\uffef\u3040-\u30ff\uac00-\ud7af]/u.test(tok.text);
      if (w > maxW || (hasCJK && line.length && width + w > maxW)) {
        // A no-space token (common in CJK) is wider than the column. Fill the
        // remainder of the current line before wrapping at cluster boundaries
        // (CJK chars break; an embedded Latin word stays whole). Do this for
        // CJK even when the token fits a fresh line; otherwise it behaves
        // like one giant word and creates a false break after a bold label.
        for (const cluster of breakClusters(tok.text)) {
          const units = textWidth(cluster, specOf(tok), size) > maxW ? [...cluster] : [cluster];
          for (const u of units) {
            const cw = textWidth(u, specOf(tok), size);
            if (line.length && width + cw > maxW) flush();
            line.push({ ...tok, text: u });
            width += cw;
          }
        }
        continue;
      }
      if (width + w > maxW) flush();
      line.push(tok);
      width += w;
    }
    flush();

    const align = opts.align || 'left';
    for (const ln of lines) {
      this.ensure(lineHeight);
      const baseline = this.y + size;
      // Merge adjacent tokens that share a style into one run per prim.
      const runs = [];
      for (const tok of ln) {
        const prev = runs[runs.length - 1];
        if (prev && !!prev.bold === !!tok.bold && !!prev.italic === !!tok.italic && prev.link === tok.link) prev.text += tok.text;
        else runs.push({ text: tok.text, bold: tok.bold, italic: tok.italic, link: tok.link });
      }
      let x = x0;
      if (align !== 'left') {
        const lineW = runs.reduce((w, run) => w + textWidth(run.text, specOf(run), size), 0);
        if (align === 'right') x = x0 + maxW - lineW;
        else if (align === 'center') x = x0 + (maxW - lineW) / 2;
      }
      for (const run of runs) {
        const spec = specOf(run);
        const runColor = run.link ? linkColor : color;
        // SVG collapses leading/trailing spaces in <text>, so emit trimmed runs
        // and fold the space widths into the x position instead.
        const lead = /^\s*/.exec(run.text)[0];
        const trimmed = run.text.trim();
        if (trimmed) {
          this.push({
            type: 'text',
            x: x + textWidth(lead, spec, size),
            y: baseline,
            text: trimmed,
            spec,
            size,
            color: runColor,
            ...(run.link ? { href: run.link } : {}),
          });
        }
        x += textWidth(run.text, spec, size);
      }
      this.y += lineHeight;
    }
    return this;
  }
}

// Flatten a multi-page doc into a single tall page (used by SVG/EPS/PNG which are
// single-page formats). Returns primitives with y offset applied per page.
export function flatten(doc) {
  const out = [];
  const breaks = [];
  doc.pages.forEach((prims, i) => {
    const dy = i * doc.pageH;
    if (i > 0) breaks.push(dy);
    for (const p of prims) {
      if (p.type === 'text') out.push({ ...p, y: p.y + dy });
      else if (p.type === 'line') out.push({ ...p, y1: p.y1 + dy, y2: p.y2 + dy });
      else out.push({ ...p, y: p.y + dy });
    }
  });
  return { prims: out, w: doc.pageW, h: doc.pageH * doc.pages.length, pageBreaks: breaks };
}
