
// Primary web faces for the three logical families.
const PRIMARY = {
  sans: 'Helvetica, Arial',
  serif: '"Times New Roman", Times',
  mono: '"Courier New", Courier',
};
const GENERIC = { sans: 'sans-serif', serif: 'serif', mono: 'monospace' };
// Base-14 PostScript font names (work in every PDF/PostScript viewer, no embedding).
const BASE14 = {
  sans: { r: 'Helvetica', b: 'Helvetica-Bold', i: 'Helvetica-Oblique', bi: 'Helvetica-BoldOblique' },
  serif: { r: 'Times-Roman', b: 'Times-Bold', i: 'Times-Italic', bi: 'Times-BoldItalic' },
  mono: { r: 'Courier', b: 'Courier-Bold', i: 'Courier-Oblique', bi: 'Courier-BoldOblique' },
};

function variantKey(spec) {
  if (spec.bold && spec.italic) return 'bi';
  if (spec.bold) return 'b';
  if (spec.italic) return 'i';
  return 'r';
}

export function font(fam, opts = {}) {
  return { fam, cjkFam: opts.cjkFam || null, bold: !!opts.bold, italic: !!opts.italic };
}

// CSS font shorthand for canvas measureText and SVG. The bare CJK fallback spec
// is always upright regular (it stands in for the embedded fallback font).
export function cssFont(spec, size) {
  const style = spec.italic ? 'italic ' : '';
  const weight = spec.bold ? '700 ' : '400 ';
  return `${style}${weight}${size}px ${familyStack(spec.fam, spec.cjkFam)}`;
}

export function svgFontAttrs(spec) {
  return {
    family: familyStack(spec.fam, spec.cjkFam),
    weight: spec.bold ? 700 : 400,
    style: spec.italic ? 'italic' : 'normal',
  };
}

export function isCJKFamily(fam) {
  return fam === 'cjk' || fam === 'sc' || fam === 'tc';
}

export function cjkFontSpec(spec) {
  const fam = spec.cjkFam || (isCJKFamily(spec.fam) ? spec.fam : 'cjk');
  return {
    fam,
    cjkFam: fam,
    bold: !!spec.bold,
    italic: !!spec.italic,
  };
}

// PostScript / PDF base font name for this spec.
export function psName(spec) {
  return BASE14[spec.fam][variantKey(spec)];
}

// Stable list of every base-14 font we might emit, used to build PDF font resources.
export function allPsNames() {
  const out = [];
  for (const fam of Object.keys(BASE14)) {
    for (const v of Object.keys(BASE14[fam])) out.push(BASE14[fam][v]);
  }
  return out;
}

export function presetGeneric(fam) {
  return Object.hasOwn(PRIMARY, fam) ? fam : 'sans';
}

function familyStack(fam, cjkFam) {
  const face = (isCJKFamily(fam) ? fam : cjkFam) === 'tc' ? 'PlexTC' : 'PlexSC';
  if (isCJKFamily(fam)) return face + ', sans-serif';
  return PRIMARY[fam] + ', ' + face + ', ' + GENERIC[fam];
}

export function getResolvedEmbedFamily(family) {
  return family === 'tc' ? 'IBM Plex Sans TC' : family === 'sc' ? 'IBM Plex Sans SC' : null;
}
