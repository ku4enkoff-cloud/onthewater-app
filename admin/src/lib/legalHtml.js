export function escapeHtml(str) {
  if (str == null) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function looksLikeHtml(s) {
  const t = String(s || '').trim();
  return t.startsWith('<') && />/.test(t);
}

export function plainToHtml(text) {
  const raw = String(text || '').trim();
  if (!raw) return '<p></p>';
  return raw
    .split(/\n{2,}/)
    .map((block) => `<p>${escapeHtml(block).replace(/\n/g, '<br>')}</p>`)
    .join('');
}

export function toEditorHtml(body) {
  const raw = String(body || '');
  if (!raw.trim()) return '<p></p>';
  return looksLikeHtml(raw) ? raw : plainToHtml(raw);
}

export function sanitizeLegalHtml(html) {
  return String(html || '')
    .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, '')
    .replace(/\son\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '');
}

export function isEmptyHtml(html) {
  const text = String(html || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .trim();
  return text.length === 0;
}
