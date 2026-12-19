// Link normalization shared by layout renderers. Imported JSON is untrusted,
// so only web/mail URLs become active links; everything else stays plain text.
export function safeLinkUrl(value) {
  const raw = String(value || '').trim();
  if (!raw) return '';
  try {
    const url = new URL(raw);
    return ['http:', 'https:', 'mailto:'].includes(url.protocol) ? url.href : '';
  } catch {
    return '';
  }
}

// Accept a full DOI URL, doi.org/… shorthand, or a bare DOI identifier.
export function normalizeDoiUrl(value) {
  const raw = String(value || '').trim();
  let candidate = raw;
  if (/^doi\.org\//i.test(raw)) candidate = `https://${raw}`;
  else if (/^10\.\d{4,9}\//.test(raw)) candidate = `https://doi.org/${raw}`;
  const url = safeLinkUrl(candidate);
  return /^https?:/i.test(url) ? url : '';
}

// Turn a profile URL or shorthand handle into a safe clickable http(s) URL.
export function normalizeProfileUrl(kind, value) {
  const raw = String(value || '').trim();
  if (!raw) return '';
  if (/^https?:\/\//i.test(raw)) return safeLinkUrl(raw);
  if (kind === 'github') {
    const clean = raw.replace(/^@/, '');
    if (/^(?:www\.)?github\.com\//i.test(clean)) return safeLinkUrl(`https://${clean}`);
    if (/^[a-z0-9](?:[a-z0-9-]{0,38})(?:\/[^\s]*)?$/i.test(clean)) return safeLinkUrl(`https://github.com/${clean}`);
    return '';
  }
  if (kind === 'linkedin') {
    if (/^(?:www\.)?linkedin\.com\//i.test(raw)) return safeLinkUrl(`https://${raw}`);
    if (/^in\/[^\s]+$/i.test(raw)) return safeLinkUrl(`https://linkedin.com/${raw}`);
    if (/^[a-z0-9][a-z0-9._-]{1,100}$/i.test(raw)) return safeLinkUrl(`https://linkedin.com/in/${raw}`);
    return '';
  }
  if (kind === 'scholar') {
    if (/^scholar\.google\.[^\s]+/i.test(raw)) return safeLinkUrl(`https://${raw}`);
    return '';
  }
  if (kind === 'website') {
    if (/^[a-z0-9.-]+\.[a-z]{2,}(?:\/[^\s]*)?$/i.test(raw)) return safeLinkUrl(`https://${raw}`);
    return '';
  }
  return '';
}

// Keep CV header text concise when the user pastes a full profile URL.
export function displayProfileText(kind, value) {
  const raw = String(value || '').trim();
  if (!raw) return '';
  if (kind === 'scholar') {
    if (/^(?:https?:\/\/)?scholar\.google\./i.test(raw)) return 'Google Scholar';
    return raw;
  }
  if (kind === 'github' || kind === 'linkedin') {
    return raw.replace(/^https?:\/\/(?:www\.)?/i, '').replace(/\/+$/, '');
  }
  return raw;
}
