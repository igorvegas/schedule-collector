export const SCHEMA_VERSION = '1.0.0';

export const KNOWN_STATES = new Set([
  'yes', 'no', 'maybe', 'first', 'second', 'mfirst', 'msecond',
]);

export function extractAssigned(html, name) {
  const re = new RegExp(`DisconSchedule\\.${name}\\s*=\\s*`);
  const m = re.exec(html);
  if (!m) return null;
  const start = html.indexOf('{', m.index + m[0].length - 1);
  if (start < 0 || start > m.index + m[0].length + 2) return null;
  let depth = 0;
  let inStr = false;
  let esc = false;
  for (let i = start; i < html.length; i++) {
    const c = html[i];
    if (inStr) {
      if (esc) esc = false;
      else if (c === '\\') esc = true;
      else if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') inStr = true;
    else if (c === '{') depth++;
    else if (c === '}' && --depth === 0) {
      try {
        return JSON.parse(html.slice(start, i + 1));
      } catch {
        return null;
      }
    }
  }
  return null;
}

export function validateFact(fact) {
  if (!fact || typeof fact !== 'object') return { ok: false, reason: 'fact отсутствует' };
  if (typeof fact.update !== 'string' || !fact.update.trim()) {
    return { ok: false, reason: 'нет fact.update' };
  }
  const data = fact.data;
  if (!data || typeof data !== 'object') return { ok: false, reason: 'нет fact.data' };
  let goodGroups = 0;
  for (const [ts, groups] of Object.entries(data)) {
    if (!/^\d+$/.test(ts) || !groups || typeof groups !== 'object') continue;
    for (const [g, hours] of Object.entries(groups)) {
      if (!/^\d+(\.\d+)*$/.test(g.replace('GPV', '').trim())) continue;
      const arr = Array.isArray(hours)
        ? hours.map(String)
        : Array.from({ length: 24 }, (_, i) => String(hours?.[String(i + 1)] ?? ''));
      if (arr.length === 24 && arr.every((s) => KNOWN_STATES.has(s))) goodGroups++;
    }
  }
  if (!goodGroups) return { ok: false, reason: 'нет ни одной очереди с 24 известными статусами' };
  return { ok: true, goodGroups };
}

export function parseUpdate(s) {
  const m = /^(\d{1,2})\.(\d{1,2})\.(\d{4})\s+(\d{1,2}):(\d{2})/.exec(String(s ?? '').trim());
  if (!m) return null;
  const [, d, mo, y, h, mi] = m.map(Number);
  return Date.UTC(y, mo - 1, d, h, mi) / 60000;
}

export function okStatus(at = new Date().toISOString()) {
  return { status: 'parsed', ok: true, code: 200, message: null, at };
}

export function failureStatus(message, at = new Date().toISOString()) {
  const text = String(message ?? 'нет данных').split('\n')[0].trim().slice(0, 200) || 'нет данных';
  return { status: 'failed', ok: false, code: null, message: text, at };
}

export function sameFailure(existing, next) {
  return Boolean(existing) && existing.ok === false && existing.message === next.message;
}

const ENTITIES = { '&nbsp;': ' ', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&amp;': '&' };

export function attentionFromHtml(html) {
  if (typeof html !== 'string') return null;
  const text = html
    .replace(/<br\s*\/?>|<\/(p|div|li)>/gi, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&(nbsp|lt|gt|quot|#39|amp);/g, (m) => ENTITIES[m])
    .replace(/\u00a0/g, ' ')
    .split('\n')
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .join('\n');
  return text || null;
}

export function attentionText(attention) {
  return typeof attention?.text === 'string' ? attention.text : null;
}

export function buildAttention(text, previous, at = new Date().toISOString()) {
  if (!text) return null;
  if (attentionText(previous) === text && previous.since) return previous;
  return { text, since: at };
}
