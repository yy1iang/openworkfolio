import {getLocale, setLocale} from './i18n.js?v=2.2.10';
import {$, el, icon, t} from './ui.js?v=2.2.10';
import {aiPrivacy} from './ai.js?v=2.2.10';
import {workerURL, providerName} from './config.js?v=2.2.10';

// Acceptance and the mode choice both belong to this visit only.
export function setupTerms(enter, openBrowser) {
  const terms = $('terms');
  const content = $('terms-content');
  const pending = () => document.body.classList.contains('terms-pending');
  let choosing = false;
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

  function showTerms() {
    content.replaceChildren(
      section('lock', t('CV storage', '简历存储'),
        t('OpenWorkfolio Lite does not store your CV on cloud servers.',
          'OpenWorkfolio Lite 不会将您的简历保存在云端。')),
      section('ai', workerURL.startsWith('https://') ? t('Cloud AI', '云端 AI') : t('AI features', 'AI 功能'),
        workerURL ? t(`When you use AI features, the content you submit is uploaded to ${providerName} for processing.`,
          `使用 AI 功能时，您提交的内容会上传至 ${providerName} 进行处理。`) : aiPrivacy())
    );
  }

  function choice(mode, symbol, title, description) {
    const button = el('button', 'storage-choice');
    button.type = 'button';
    button.id = 'start-' + mode;
    const copy = el('span');
    copy.append(el('strong', '', title), el('span', '', description));
    button.append(icon(symbol), copy);
    button.onclick = () => start(mode);
    return button;
  }

  function showChoices() {
    const status = el('p', 'choice-status');
    status.setAttribute('role','status');
    content.replaceChildren(
      choice('private', 'lock', t('Private mode', '私密模式'),
        t('Your CV stays in memory only. Refreshing or closing this tab clears it.',
          '简历仅保留在内存中，刷新或关闭当前标签页后即清除。')),
      choice('browser', 'browser', t('Browser cache', '浏览器缓存'),
        t('Your CV is saved only in this browser. Choose this mode again to resume editing.',
          '简历仅保存在此浏览器中。下次选择此模式时，会自动打开最近保存的简历。')),
      status
    );
  }

  function show(pick = false) {
    choosing = pick;
    const first = pending();
    const zh = getLocale() === 'zh';
    document.documentElement.lang = zh ? 'zh-CN' : 'en';
    const title = choosing ? t('Choose a storage mode', '选择简历保存方式') : t('Terms & Conditions', '使用条款');
    $('terms-title').textContent = title;
    if (first) document.title = title + ' · OpenWorkfolio Lite';
    $('terms-language').hidden = !first;
    $('terms-language').textContent = zh ? 'English' : '中文';
    $('terms-language').lang = zh ? 'en' : 'zh-CN';
    content.tabIndex = choosing ? -1 : 0;
    if (choosing) showChoices();
    else showTerms();
    $('terms-decline').hidden = !first;
    $('terms-decline').textContent = choosing ? t('Back to terms', '返回使用条款') : t('Decline', '不同意');
    $('terms-accept').hidden = choosing;
    $('terms-accept').textContent = first ? t('Agree and continue', '同意并继续') : t('Close', '关闭');
    content.scrollTop = 0;
    if (!terms.open) terms.showModal();
    else $('terms-title').focus();
  }

  function dismiss() {
    if (terms.inert) return;
    if (choosing) return show();
    terms.close();
    if (pending()) {
      $('terms-exit-title').textContent = t('The editor is closed', '您尚未同意使用条款');
      $('terms-exit-copy').textContent = t('You can close this tab or review the terms again.', '如需进入编辑器，请先阅读并同意使用条款。您也可以直接关闭此标签页。');
      $('terms-return').textContent = t('Review terms', '重新阅读条款');
      $('terms-exit').hidden = false;
      $('terms-return').focus();
    } else {
      $('btn-account-menu').focus();
    }
  }

  async function start(mode) {
    if (!choosing || terms.inert) return;
    terms.inert = true;
    let session;
    if (mode === 'browser') {
      const status = content.querySelector('.choice-status');
      status.textContent = t('Opening browser storage…', '正在打开浏览器存储…');
      try {
        session = await openBrowser();
      } catch {
        terms.inert = false;
        status.textContent = t('Could not open browser storage. Try again or choose private mode.',
          '无法打开浏览器存储。请重试或选择私密模式。');
        $('start-browser').focus();
        return;
      }
      status.textContent = '';
    }
    // Render behind the modal so its backdrop can fade straight into the editor.
    choosing = false;
    terms.classList.add('entering');
    document.body.classList.remove('terms-pending');
    enter(session);
    const animations = terms.getAnimations?.() ?? [];
    if (animations.length) await Promise.allSettled(animations.map(a => a.finished));
    terms.close();
    terms.classList.remove('entering');
    terms.inert = false;
    $('files').focus({preventScroll:true});
  }

  $('terms-language').onclick = () => {
    setLocale(getLocale() === 'zh' ? 'en' : 'zh');
    show(choosing);
  };
  $('terms-decline').onclick = dismiss;
  terms.oncancel = event => { event.preventDefault(); dismiss(); };
  $('terms-return').onclick = () => {
    $('terms-exit').hidden = true;
    show();
  };
  $('terms-accept').onclick = () => {
    if (terms.inert || choosing) return;
    if (!pending()) return dismiss();
    show(true);
  };
  $('open-terms').onclick = () => show();
  // A restored page has already cleared its CV on pagehide. Start a new visit.
  window.addEventListener('pagehide', () => document.body.classList.add('terms-pending'));
  window.addEventListener('pageshow', event => {
    if (event.persisted) location.reload();
  });
  show();
}
