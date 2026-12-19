// Color parsing shared by renderers. Accepts #rgb, #rrggbb, and rgba(...) (the
// latter is flattened over white since PDF/EPS fills here are opaque).
export function toRgb(input) {
  let s = String(input || '#000000').trim();
  const rgba = s.match(/rgba?\(([^)]+)\)/i);
  if (rgba) {
    const parts = rgba[1].split(',').map((p) => parseFloat(p));
    let [r, g, b, a = 1] = parts;
    r = r / 255; g = g / 255; b = b / 255;
    // flatten over white
    r = r * a + (1 - a); g = g * a + (1 - a); b = b * a + (1 - a);
    return { r, g, b };
  }
  if (s[0] === '#') s = s.slice(1);
  if (s.length === 3) s = s.split('').map((c) => c + c).join('');
  const n = parseInt(s, 16);
  if (Number.isNaN(n)) return { r: 0, g: 0, b: 0 };
  return { r: ((n >> 16) & 255) / 255, g: ((n >> 8) & 255) / 255, b: (n & 255) / 255 };
}

// Normalize to a #rrggbb string for SVG output (keeps rgba()/named as-is).
export function toCss(input) {
  return String(input || '#000000');
}
