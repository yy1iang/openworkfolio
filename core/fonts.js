
// Keep saved IDs stable. The same family names are used in CSS, SVG and Word.
export const DEFAULT_CJK = 'zh-noto-sans';
export const CHINESE_FONT_PRESETS = [
  {id:DEFAULT_CJK, name:'Noto Sans SC', label:'Noto Sans SC (思源黑体)', guide:'font.guideNotoSans'},
  {id:'zh-noto-serif', name:'Noto Serif SC', label:'Noto Serif SC (思源宋体)', guide:'font.guideNotoSerif'},
  {id:'sc', name:'IBM Plex Sans SC', label:'IBM Plex Sans SC (简体)', guide:'font.guidePlexSc'},
  {id:'zh-wenkai', name:'LXGW WenKai', label:'LXGW WenKai (霞鹜文楷)', guide:'font.guideWenKai', emphasis:'Medium'},
  {id:'tc', name:'IBM Plex Sans TC', label:'IBM Plex Sans TC (繁體)', guide:'font.guidePlexTc'},
];
export const chinesePreset = id => CHINESE_FONT_PRESETS.find(p => p.id === id);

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
  return fam === 'cjk' || !!chinesePreset(fam);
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
  const cjk = isCJKFamily(fam);
  const preset = chinesePreset(cjk ? fam : cjkFam) || chinesePreset(DEFAULT_CJK);
  const faces = preset.id === DEFAULT_CJK ? preset.name : preset.name + ', ' + chinesePreset(DEFAULT_CJK).name;
  return cjk ? faces + ', sans-serif' : PRIMARY[fam] + ', ' + faces + ', ' + GENERIC[fam];
}

export function getResolvedEmbedFamily(family) {
  return chinesePreset(family)?.name || null;
}
