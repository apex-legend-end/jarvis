// Builds the web links that open other apps on an Android phone, plus calendar event files.
// These are plain functions with no side effects, which keeps them easy to test.

export const PKG = {
  instagram: 'com.instagram.android',
  claude: 'com.anthropic.claude',
  whatsapp: 'com.whatsapp',
  tiktok: 'com.zhiliaoapp.musically',
  helper: 'app.jarvis.igcontrol'
};

const enc = encodeURIComponent;

// An Android "intent:" link opens one specific app. If it isn't installed, Chrome opens `fallback` instead.
export function intentLink({ scheme, rest, pkg, fallback }) {
  let s = `intent://${rest}#Intent;scheme=${scheme};package=${pkg};`;
  if (fallback) s += `S.browser_fallback_url=${enc(fallback)};`;
  return s + 'end';
}

export function cleanHandle(input) {
  let u = String(input || '').trim();
  u = u.replace(/^https?:\/\/(www\.)?(instagram\.com|tiktok\.com)\//i, '');
  u = u.replace(/^@/, '').replace(/[/?#].*$/, '').replace(/\s+/g, '');
  if (!/^[A-Za-z0-9._]{1,30}$/.test(u)) return '';
  return u;
}

export function cleanNumber(input) {
  const raw = String(input || '').trim();
  const digits = raw.replace(/[^\d]/g, '');
  if (digits.length < 3) return '';
  return (raw.startsWith('+') ? '+' : '') + digits;
}

// ---- Simple links ----------------------------------------------------------------------------
export const phoneLink = (number) => `tel:${cleanNumber(number)}`;
export const smsLink = (number, body) => `sms:${cleanNumber(number)}${body ? `?body=${enc(body)}` : ''}`;

export function mapsLink(query, mode = 'search') {
  if (mode === 'directions' || mode === 'navigate') {
    return `https://www.google.com/maps/dir/?api=1&destination=${enc(query)}&travelmode=driving${mode === 'navigate' ? '&dir_action=navigate' : ''}`;
  }
  return `https://www.google.com/maps/search/?api=1&query=${enc(query)}`;
}

export const youtubeLink = (query) => `https://www.youtube.com/results?search_query=${enc(query)}`;
export const spotifyLink = (query) => `https://open.spotify.com/search/${enc(query)}`;

export function whatsappLink(number, text) {
  const digits = cleanNumber(number).replace('+', '');
  const web = `https://wa.me/${digits}${text ? `?text=${enc(text)}` : ''}`;
  return intentLink({
    scheme: 'whatsapp',
    rest: `send?phone=${digits}${text ? `&text=${enc(text)}` : ''}`,
    pkg: PKG.whatsapp,
    fallback: web
  });
}

export function tiktokLink(handleOrSearch, isSearch = false) {
  const web = isSearch
    ? `https://www.tiktok.com/search?q=${enc(handleOrSearch)}`
    : `https://www.tiktok.com/@${enc(handleOrSearch)}`;
  return intentLink({ scheme: 'https', rest: web.replace(/^https:\/\//, ''), pkg: PKG.tiktok, fallback: web });
}

// ---- Instagram ---------------------------------------------------------------------------------
export function igProfileLink(user) {
  const u = cleanHandle(user);
  return intentLink({
    scheme: 'https',
    rest: `www.instagram.com/_u/${u}/`,
    pkg: PKG.instagram,
    fallback: `https://www.instagram.com/${u}/`
  });
}

export function igDmLink(user) {
  const u = cleanHandle(user);
  return intentLink({
    scheme: 'https',
    rest: `ig.me/m/${u}`,
    pkg: PKG.instagram,
    fallback: `https://ig.me/m/${u}`
  });
}

export const igStoryCameraLink = () =>
  `intent://story-camera#Intent;scheme=instagram;package=${PKG.instagram};S.browser_fallback_url=${enc('https://www.instagram.com/')};end`;

export const igExploreLink = () =>
  `intent://explore#Intent;scheme=instagram;package=${PKG.instagram};S.browser_fallback_url=${enc('https://www.instagram.com/explore/')};end`;

// Link to the Part 2 helper app (the one with accessibility control).
export function helperLink(action, params = {}) {
  const qs = Object.entries(params)
    .filter(([, v]) => v !== undefined && v !== null && v !== '')
    .map(([k, v]) => `${enc(k)}=${enc(v)}`)
    .join('&');
  return `intent://${action}${qs ? `?${qs}` : ''}#Intent;scheme=jarvisig;package=${PKG.helper};end`;
}

// ---- Claude app -------------------------------------------------------------------------------
export function claudeBuildLink(request) {
  const q = String(request || '').slice(0, 1500);
  const web = `https://claude.ai/new?q=${enc(q)}`;
  return intentLink({ scheme: 'https', rest: `claude.ai/new?q=${enc(q)}`, pkg: PKG.claude, fallback: web });
}

export function claudeOpenLink() {
  return intentLink({ scheme: 'https', rest: 'claude.ai/new', pkg: PKG.claude, fallback: 'https://claude.ai/new' });
}

// ---- Calendar ---------------------------------------------------------------------------------
const pad = (n) => String(n).padStart(2, '0');

function parseLocal(s) {
  const m = String(s || '').match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{1,2}):(\d{2})(?::(\d{2}))?)?/);
  if (!m) return null;
  return new Date(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0));
}

const fmtDateTime = (d) =>
  `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}T${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
const fmtDate = (d) => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`;

function icsEscape(s) {
  return String(s || '')
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r?\n/g, '\\n');
}

function fold(line) {
  const out = [];
  let rest = line;
  while (rest.length > 74) {
    out.push(rest.slice(0, 74));
    rest = ' ' + rest.slice(74);
  }
  out.push(rest);
  return out.join('\r\n');
}

// start/end are local times like "2026-12-08T15:00". Returns links, an .ics file body and a spoken summary.
export function calendarEvent({ title, start, end, durationMinutes, allDay, location, notes, timeZone }) {
  const s = parseLocal(start);
  if (!s) throw new Error('The start time must look like 2026-12-08T15:00.');
  let e = end ? parseLocal(end) : null;
  const isAllDay = !!allDay;
  if (isAllDay) {
    const last = e || s;
    e = new Date(last.getFullYear(), last.getMonth(), last.getDate() + 1);
  } else if (!e || e <= s) {
    e = new Date(s.getTime() + (Number(durationMinutes) > 0 ? Number(durationMinutes) : 60) * 60000);
  }

  const dates = isAllDay ? `${fmtDate(s)}/${fmtDate(e)}` : `${fmtDateTime(s)}/${fmtDateTime(e)}`;
  const gcal =
    'https://calendar.google.com/calendar/render?action=TEMPLATE' +
    `&text=${enc(title || 'Event')}` +
    `&dates=${dates}` +
    (notes ? `&details=${enc(notes)}` : '') +
    (location ? `&location=${enc(location)}` : '') +
    (timeZone && !isAllDay ? `&ctz=${enc(timeZone)}` : '');

  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Jarvis//Assistant//EN',
    'CALSCALE:GREGORIAN',
    'BEGIN:VEVENT',
    `UID:${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}@jarvis.local`,
    `DTSTAMP:${stamp}`,
    isAllDay ? `DTSTART;VALUE=DATE:${fmtDate(s)}` : `DTSTART:${fmtDateTime(s)}`,
    isAllDay ? `DTEND;VALUE=DATE:${fmtDate(e)}` : `DTEND:${fmtDateTime(e)}`,
    `SUMMARY:${icsEscape(title || 'Event')}`
  ];
  if (location) lines.push(`LOCATION:${icsEscape(location)}`);
  if (notes) lines.push(`DESCRIPTION:${icsEscape(notes)}`);
  lines.push('END:VEVENT', 'END:VCALENDAR');
  const ics = lines.map(fold).join('\r\n') + '\r\n';

  const when = isAllDay
    ? s.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })
    : s.toLocaleString(undefined, { weekday: 'long', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' });

  return { gcal, ics, when, start: s, end: e };
}
