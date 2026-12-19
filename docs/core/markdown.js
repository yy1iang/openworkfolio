// Minimal markdown for CV text. Inline: **bold**, *italic*, ***bold italic***,
// and [text](url) links. Block: "- "/"* " bullet lists, "1. " numbered lists
// (indent with two spaces per nesting level) and plain paragraphs. Asterisk
// emphasis only — underscores stay literal so snake_case never turns italic.
//
// Parsing yields flat, style-tagged data; layout.js richText() turns inline
// segments into positioned runs and templates.js richBody() lays out blocks, so
// every renderer gets real formatting without knowing about markdown.

// Content of an emphasis span must not touch whitespace, so stray asterisks in
// prose ("4 * 5") stay literal. Links are matched first.
const INLINE_RE =
  /\[([^\]]+)\]\(([^)\s]+)\)|\*\*\*(\S(?:.*?\S)?)\*\*\*|\*\*(\S(?:.*?\S)?)\*\*|\*([^*\s](?:[^*]*[^*\s])?)\*/;

// One line of inline text → [{ text, bold?, italic?, href? }]. Unmatched
// markers stay literal.
export function parseInline(text) {
  const segs = [];
  let rest = String(text ?? '');
  while (rest) {
    const m = INLINE_RE.exec(rest);
    if (!m) {
      segs.push({ text: rest });
      break;
    }
    if (m.index > 0) segs.push({ text: rest.slice(0, m.index) });
    if (m[1] != null) segs.push({ text: m[1], href: m[2] });
    else if (m[3] != null) segs.push({ text: m[3], bold: true, italic: true });
    else if (m[4] != null) segs.push({ text: m[4], bold: true });
    else segs.push({ text: m[5], italic: true });
    rest = rest.slice(m.index + m[0].length);
  }
  return segs.length ? segs : [{ text: '' }];
}

const LIST_RE = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/;

// Whole text → block list. Each block is one of:
//   { type: 'ul'|'ol', level, text, ordinal }  a list item (ordinal for 'ol')
//   { type: 'p', text }                         a paragraph line
//   { type: 'space' }                           a blank separating line
// Nesting level = leading indent / 2 spaces (a tab counts as two spaces).
export function parseBlocks(text) {
  const src = String(text ?? '').replace(/\r\n?/g, '\n');
  const blocks = [];
  let counters = []; // per-level running number for ordered lists
  for (const raw of src.split('\n')) {
    const line = raw.replace(/\s+$/, '');
    if (!line.trim()) {
      blocks.push({ type: 'space' });
      counters = [];
      continue;
    }
    const m = LIST_RE.exec(line);
    if (m) {
      const level = Math.floor(m[1].replace(/\t/g, '  ').length / 2);
      const ordered = /\d/.test(m[2]);
      counters.length = level + 1; // drop deeper counters
      counters[level] = ordered ? (counters[level] || 0) + 1 : 0;
      blocks.push({ type: ordered ? 'ol' : 'ul', level, text: m[3].trim(), ordinal: counters[level] });
    } else {
      counters = [];
      blocks.push({ type: 'p', text: line.trim() });
    }
  }
  return blocks;
}
