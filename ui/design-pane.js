// Design tab in the left workspace pane: visual template cards, theme/sidebar
// color swatches, English & Chinese typography selectors, and page size toggle.
import { el } from './dom.js';

export const ACCENT_SWATCHES = [
  '#0066cc', '#2563eb', '#5856d6', '#af52de', '#ff2d55', '#ff3b30',
  '#ff9500', '#34c759', '#00897b', '#8e8e93', '#6b7280', '#1d1d1f',
];

export const SIDEBAR_SWATCHES = [
  '#111827', '#0f172a', '#1f2937', '#374151', '#1e3a8a', '#312e81',
  '#3b0764', '#134e4a', '#14532d', '#7f1d1d', '#e5e7eb', '#f8fafc',
];

export const CRIMSON_SWATCHES = [
  '#9b2335', '#7f1d1d', '#b91c1c', '#9d174d', '#831843', '#9a3412',
  '#a16207', '#14532d', '#134e4a', '#1e3a8a', '#581c87', '#1f2937',
];

function swatchSection(label, swatches, value, onPick, t) {
  const custom = el('input', { type: 'color', class: 'swatch-custom-input', value: value || '#2563eb', title: t('accent.custom') });
  const btns = [];

  const syncSelected = (hex) => {
    const low = String(hex || '').toLowerCase();
    for (const b of btns) b.classList.toggle('selected', b.dataset.color.toLowerCase() === low);
    if (/^#[0-9a-f]{6}$/i.test(hex || '')) custom.value = hex;
  };

  for (const hex of swatches) {
    const b = el('button', {
      type: 'button',
      class: 'swatch-dot',
      'data-color': hex,
      title: hex,
      'aria-label': hex,
      onclick: () => {
        syncSelected(hex);
        onPick(hex);
      },
    });
    b.style.background = hex;
    btns.push(b);
  }
  custom.addEventListener('input', () => {
    syncSelected(custom.value);
    onPick(custom.value);
  });
  syncSelected(value);

  return el('div', { class: 'design-subblock' }, [
    el('span', { class: 'field-label' }, label),
    el('div', { class: 'swatch-grid' }, [
      ...btns,
      el('label', { class: 'swatch-custom', title: t('accent.custom') }, [
        custom,
        el('span', {}, '+'),
      ]),
    ]),
  ]);
}

export function renderDesignPane(container, ctx) {
  const {
    state, t, TEMPLATES, CHINESE_FONT_PRESETS,
    renderTemplateThumb, onTemplateChange, onStyleEdit, onFontPick,
  } = ctx;

  container.innerHTML = '';
  const activeTpl = state.meta.template || 'classic';

  // 1. Templates
  const tplGrid = el('div', { class: 'template-grid' }, TEMPLATES.map((tpl) => {
    const active = tpl.id === activeTpl;
    const thumb = el('div', { class: 'template-thumb', html: renderTemplateThumb(tpl.id) });
    return el('button', {
      type: 'button',
      class: 'template-card' + (active ? ' active' : ''),
      'aria-pressed': String(active),
      onclick: () => onTemplateChange(tpl.id),
    }, [
      thumb,
      el('span', { class: 'template-name' }, t(`template.${tpl.id}`)),
    ]);
  }));
  container.appendChild(el('div', { class: 'design-card' }, [
    el('h3', { class: 'design-card-title' }, t('design.templates')),
    tplGrid,
  ]));

  // 2. Colors
  const colorCard = el('div', { class: 'design-card' }, [
    el('h3', { class: 'design-card-title' }, t('design.colors')),
  ]);
  if (activeTpl === 'crimson') {
    colorCard.appendChild(swatchSection(
      t('style.theme'),
      CRIMSON_SWATCHES,
      state.meta.crimsonColor || '#9b2335',
      (c) => { state.meta.crimsonColor = c; onStyleEdit(); },
      t,
    ));
  } else {
    colorCard.appendChild(swatchSection(
      t('style.accent'),
      ACCENT_SWATCHES,
      state.meta.accent || '#2563eb',
      (c) => { state.meta.accent = c; onStyleEdit(); },
      t,
    ));
  }
  if (activeTpl === 'modern') {
    colorCard.appendChild(swatchSection(
      t('style.sidebar'),
      SIDEBAR_SWATCHES,
      state.meta.sidebarBg || '#111827',
      (c) => { state.meta.sidebarBg = c; onStyleEdit(); },
      t,
    ));
  }
  if (activeTpl !== 'mono') container.appendChild(colorCard);

  // 3. Typography
  const enSelect = el('select', { id: 'font-select-en', class: 'design-select' }, [
    el('optgroup', { label: t('font.standard') }, [
      el('option', { value: 'sans' }, 'Helvetica (Sans)'),
      el('option', { value: 'serif' }, 'Times (Serif)'),
      el('option', { value: 'mono' }, 'Courier (Mono)'),
    ]),
  ]);
  enSelect.value = state.meta.font || 'sans';
  enSelect.addEventListener('change', () => {
    state.meta.font = enSelect.value;
    onFontPick();
  });

  const zhSelect = el('select', { id: 'font-select-zh', class: 'design-select' }, [
    el('optgroup', { label: t('font.chineseRecommended') }, CHINESE_FONT_PRESETS.filter((p) => p.recommended).map(
      (p) => el('option', { value: p.id }, p.label),
    )),
  ]);
  zhSelect.value = state.meta.cjkFont || 'sc';
  zhSelect.addEventListener('change', () => {
    state.meta.cjkFont = zhSelect.value;
    onFontPick();
    syncFontGuide();
  });

  const guideEl = el('p', { class: 'design-note font-guide', 'aria-live': 'polite' });
  const syncFontGuide = () => {
    const keys = {
      'sc': 'font.guidePlexSc',
      'tc': 'font.guidePlexTc',
      'zh-noto-sans': 'font.guideNotoSans',
      'zh-yahei': 'font.guideYahei',
    };
    const key = keys[zhSelect.value];
    guideEl.textContent = key ? t(key) : '';
    guideEl.hidden = !key;
  };
  syncFontGuide();

  container.appendChild(el('div', { class: 'design-card' }, [
    el('h3', { class: 'design-card-title' }, t('design.typography')),
    el('div', { class: 'design-fields' }, [
      el('label', { class: 'field' }, [el('span', { class: 'field-label' }, t('style.englishFont')), enSelect]),
      el('label', { class: 'field' }, [el('span', { class: 'field-label' }, t('style.chineseFont')), zhSelect]),
    ]),
    guideEl,
  ]));

  // 4. Page Size
  const pageSize = state.meta.pageSize || 'A4';
  const sizeButtons = ['A4', 'Letter'].map((sz) => el('button', {
    type: 'button',
    class: 'segmented-btn' + (sz === pageSize ? ' active' : ''),
    onclick: () => {
      state.meta.pageSize = sz;
      for (const b of sizeButtons) b.classList.toggle('active', b.dataset.sz === sz);
      onStyleEdit();
    },
    'data-sz': sz,
  }, sz === 'Letter' ? t('style.letter') : 'A4'));

  container.appendChild(el('div', { class: 'design-card' }, [
    el('h3', { class: 'design-card-title' }, t('design.pageSize')),
    el('div', { class: 'segmented' }, sizeButtons),
  ]));
}
