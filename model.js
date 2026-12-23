import {CHINESE_FONT_PRESETS, DEFAULT_CJK} from './core/fonts.js?v=2.2.10';

let uidCounter = 0;
export function uid() {
  uidCounter += 1;
  return 'id' + Date.now().toString(36) + (uidCounter).toString(36);
}

// Field schemas drive both the form UI and the templates. Each section type
// declares the fields of one item. `kind` controls the input widget.
export const SECTION_SCHEMAS = {
  experience: {
    label: 'Experience',
    itemLabel: 'Position',
    fields: [
      { key: 'position', label: 'Title / Role', kind: 'text' },
      { key: 'company', label: 'Company', kind: 'text' },
      { key: 'department', label: 'Department', kind: 'text' },
      { key: 'location', label: 'Location', kind: 'text' },
      { key: 'start', label: 'Start', kind: 'text', half: true },
      { key: 'end', label: 'End', kind: 'text', half: true },
      { key: 'highlights', label: 'Highlights', kind: 'rich' },
    ],
    blank: () => ({ position: '', company: '', department: '', location: '', start: '', end: '', highlights: '' }),
  },
  education: {
    label: 'Education',
    itemLabel: 'Qualification',
    fields: [
      { key: 'major', label: 'Major', kind: 'text' },
      { key: 'degree', label: 'Degree', kind: 'text' },
      { key: 'institution', label: 'Institution', kind: 'text' },
      { key: 'location', label: 'Location', kind: 'text' },
      { key: 'start', label: 'Start', kind: 'text', half: true },
      { key: 'end', label: 'End', kind: 'text', half: true },
      { key: 'details', label: 'Details', kind: 'rich' },
    ],
    blank: () => ({ major: '', degree: '', institution: '', location: '', start: '', end: '', details: '' }),
  },
  skills: {
    label: 'Skills',
    itemLabel: 'Skill group',
    fields: [
      { key: 'name', label: 'Category', kind: 'text' },
      { key: 'keywords', label: 'Skills (comma separated)', kind: 'csv' },
    ],
    blank: () => ({ name: '', keywords: [] }),
  },
  projects: {
    label: 'Projects',
    itemLabel: 'Project',
    fields: [
      { key: 'name', label: 'Name', kind: 'text' },
      { key: 'role', label: 'Role', kind: 'text' },
      { key: 'start', label: 'Start', kind: 'text', half: true },
      { key: 'end', label: 'End', kind: 'text', half: true },
      { key: 'url', label: 'Link', kind: 'text' },
      { key: 'description', label: 'Description', kind: 'rich' },
    ],
    blank: () => ({ name: '', role: '', start: '', end: '', url: '', description: '' }),
  },
  publication: {
    label: 'Publication',
    itemLabel: 'Publication',
    fields: [
      { key: 'title', label: 'Title', kind: 'text' },
      { key: 'authors', label: 'Authors', kind: 'text' },
      { key: 'venue', label: 'Journal / Conference', kind: 'text' },
      { key: 'date', label: 'Publication date', kind: 'text' },
      { key: 'doiUrl', label: 'DOI URL', kind: 'doi' },
    ],
    blank: () => ({ title: '', authors: '', venue: '', date: '', doiEnabled: false, doiUrl: '' }),
  },
  custom: {
    label: 'Custom section',
    itemLabel: 'Entry',
    fields: [
      { key: 'heading', label: 'Heading', kind: 'text' },
      { key: 'subheading', label: 'Subheading', kind: 'text' },
      { key: 'body', label: 'Content', kind: 'rich' },
    ],
    blank: () => ({ heading: '', subheading: '', body: '' }),
  },
};

export const profile = ['name','title','email','phone','location','website','github','linkedin','scholar','summary'];
export const defaults = {template:'classic', accent:'#0b7164', font:'sans', cjkFont:DEFAULT_CJK, pageSize:'A4'};
export const colors = ['#0b7164','#1b385f','#395dc3','#654798','#a12e45','#a04d1f','#26292f'];

export function empty() {
  return {meta:{...defaults}, basics:Object.fromEntries(profile.map(k => [k,''])), sections:[]};
}

// Only import known fields. Never pass through markup, remote image URLs,
// arbitrary font names, links as attributes or document-specific style overrides.
export function fromJSON(source) {
  const raw = JSON.parse(source);
  if (!raw?.basics || typeof raw.basics !== 'object' || Array.isArray(raw.basics) ||
      !Array.isArray(raw.sections) || raw.sections.length > 35) throw Error('Invalid résumé');
  const cv = empty();
  const meta = raw.meta || {};
  const allowed = {font:['sans','serif','mono'],cjkFont:CHINESE_FONT_PRESETS.map(p=>p.id),pageSize:['A4','Letter'],
    template:['classic','mono','minimal','modern','crimson']};
  for (const [key, list] of Object.entries(allowed)) if (list.includes(meta[key])) cv.meta[key] = meta[key];
  const liteFont = id => id === 'zh-ibm-plex-sc' ? 'sc' : id === 'zh-ibm-plex-tc' ? 'tc' : id;
  if (allowed.cjkFont.includes(liteFont(meta.cjkFont))) cv.meta.cjkFont = liteFont(meta.cjkFont);
  for (const key of ['accent','sidebarBg','crimsonColor']) {
    if (typeof meta[key]==='string' && /^#[0-9a-f]{6}$/i.test(meta[key])) cv.meta[key]=meta[key];
  }
  if (meta.template==='crimson' && !cv.meta.crimsonColor) cv.meta.crimsonColor=cv.meta.accent;
  function copyFont(source, target, key) {
    const face = source.fieldFonts?.[key];
    const en = allowed.font.includes(face?.en) ? face.en : '';
    const zh = allowed.cjkFont.includes(liteFont(face?.zh)) ? liteFont(face.zh) : '';
    if (en || zh) (target.fieldFonts ??= {})[key] = {en,zh};
  }
  copyFont(raw.basics, cv.basics, 'summary');
  if (raw.basics.summaryEnabled === false) cv.basics.summaryEnabled = false;
  let total = 0;
  function str(v, max = 12000) {
    if (v == null) return '';
    if (typeof v !== 'string' || v.length > max || (total += v.length) > 100000) throw Error('Invalid field');
    return v;
  }
  if (raw.basics.contactTitle != null) cv.basics.contactTitle = str(raw.basics.contactTitle,80);
  if (meta.label) cv.meta.label = str(meta.label,80);
  for (const k of profile) cv.basics[k] = str(raw.basics[k],k === 'summary' ? 12000 : 240);
  const photo = raw.basics.photo;
  if (typeof photo === 'string' && photo.length < 1500000 && /^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]+=*$/.test(photo)) cv.basics.photo = photo;
  cv.sections = raw.sections.map(s => {
    if (typeof s.type !== 'string' || !Object.hasOwn(SECTION_SCHEMAS,s.type) ||
        !Array.isArray(s.items) || s.items.length > 60) throw Error('Invalid section');
    const schema = SECTION_SCHEMAS[s.type];
    const items = s.items.map(row => {
      const item = schema.blank();
      for (const {key,kind} of schema.fields) {
        if (kind === 'rich') copyFont(row,item,key);
        const value = row[key];
        item[key] = kind === 'csv' ? keywords(str(Array.isArray(value) ? value.join(', ') : value))
          : str(value, kind === 'rich' ? 12000 : 240);
      }
      if (s.type==='publication') item.doiEnabled = row.doiEnabled === true || (row.doiEnabled == null && !!item.doiUrl);
      return item;
    });
    return {id:uid(),type:s.type,title:str(s.title,80),items};
  });
  return cv;
}
export const keywords = v => v.split(/[,，]/).map(s=>s.trim()).filter(Boolean);

// Remove common contact details before the user reviews the exact outbound text.
export function redact(value, basics) {
  let text = value;
  for (const key of ['email','phone','website','linkedin','github','scholar','name','location']) {
    const v = basics[key]?.trim();
    if (v && v.length >= 2) text = text.replaceAll(v, '[…]');
  }
  return text.replace(/https?:\/\/\S+|www\.\S+|[\w.+-]+@[\w.-]+\.[a-z]+|\+?\d[\d ().-]{6,}\d/gi, '[…]');
}
