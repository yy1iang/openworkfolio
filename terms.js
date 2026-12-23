import {getLocale, setLocale} from './i18n.js?v=2.2.8';
import {$, el, icon, t} from './ui.js?v=2.2.8';
import {aiPrivacy} from './ai.js?v=2.2.8';

// Acceptance belongs to this visit only. No saved flag or remote consent log.
export function setupTerms(enter) {
  const terms = $('terms');
  const pending = () => document.body.classList.contains('terms-pending');
  const brand = $('terms-brand');
  brand.append(document.querySelector('#files .wordmark').cloneNode(true),
    document.querySelector('#files .edition').cloneNode(true));

  function section(symbol, title, text) {
    const line = el('section', 'terms-section');
    const copy = el('div');
    copy.append(el('h2', '', title), el('p', '', text));
    line.append(icon(symbol), copy);
    return line;
  }

  function show() {
    const first = pending();
    const zh = getLocale() === 'zh';
    document.documentElement.lang = zh ? 'zh-CN' : 'en';
    const title = t('Terms & Conditions', '使用条款');
    $('terms-title').textContent = title;
    if (first) document.title = title + ' · OpenWorkfolio Lite';
    $('terms-language').hidden = !first;
    $('terms-language').textContent = zh ? 'English' : '中文';
    $('terms-language').lang = zh ? 'en' : 'zh-CN';
    $('terms-content').replaceChildren(
      section('profile', t('Your content', '你的内容'),
        t('Only use information you have permission to include. You’re responsible for the accuracy of your résumé.',
          '请仅使用你有权使用的信息，并对简历内容的准确性负责。')),
      section('lock', t('Private by default', '默认开启私密会话'),
        t('Unsaved edits disappear when you reload or leave. You can save to a file or opt into browser storage. Browser copies are unencrypted, so avoid shared devices.',
          '刷新或离开页面后，未保存的修改将丢失。你可以保存到文件，或选择存入浏览器。浏览器中的副本未经加密，请避免在共用设备上保存。')),
      section('ai', t('Optional AI tools', '可选的 AI 功能'), aiPrivacy() + t(
        ' Remove sensitive details before sending. Check suggestions for errors before using them.',
        '发送前请删除敏感信息，使用前请核实 AI 建议。'))
    );
    $('terms-decline').hidden = !first;
    $('terms-accept').textContent = first ? t('Agree and continue', '同意并继续') : t('Close', '关闭');
    $('terms-decline').textContent = t('Decline', '不同意');
    $('terms-content').scrollTop = 0;
    if (!terms.open) terms.showModal();
  }

  function dismiss() {
    terms.close();
    if (pending()) {
      $('terms-exit-title').textContent = t('The editor is closed', '编辑器未开启');
      $('terms-exit-copy').textContent = t('You can close this tab or review the terms again.', '你可以关闭此标签页，或重新查看使用条款。');
      $('terms-return').textContent = t('Review terms', '重新查看条款');
      $('terms-exit').hidden = false;
      $('terms-return').focus();
    } else {
      $('btn-account-menu').focus();
    }
  }

  $('terms-language').onclick = () => {
    setLocale(getLocale() === 'zh' ? 'en' : 'zh');
    show();
  };
  $('terms-decline').onclick = dismiss;
  terms.oncancel = event => {
    event.preventDefault();
    if (!terms.inert) dismiss();
  };
  $('terms-return').onclick = () => {
    $('terms-exit').hidden = true;
    show();
  };
  $('terms-accept').onclick = async () => {
    if (terms.inert) return;
    if (!pending()) return dismiss();

    // Render behind the modal so its backdrop can fade straight into the editor.
    terms.inert = true;
    terms.classList.add('entering');
    document.body.classList.remove('terms-pending');
    enter();
    const animations = terms.getAnimations?.() ?? [];
    if (animations.length) await Promise.allSettled(animations.map(a => a.finished));
    terms.close();
    terms.classList.remove('entering');
    terms.inert = false;
    $('files').focus({preventScroll:true});
  };
  $('open-terms').onclick = show;
  // A restored page has already cleared its CV on pagehide. Start a new visit.
  window.addEventListener('pagehide', () => document.body.classList.add('terms-pending'));
  window.addEventListener('pageshow', event => {
    if (event.persisted) location.reload();
  });
  show();
}
