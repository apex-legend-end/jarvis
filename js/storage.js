// Everything Jarvis remembers lives in this phone's browser storage (localStorage).
// Your Claude API key is saved here and nowhere else. It is never part of the code.

const SKEY = 'jarvis.settings.v1';
const MKEY = 'jarvis.memory.v1';
const TKEY = 'jarvis.timers.v1';

export const PERSONALITY_DEFAULT =
  'You are a calm, impeccably polite British butler. Understated, dry wit, never flustered. ' +
  'Speak in refined British English. Address the user by name if you know it, otherwise "sir" or "madam" sparingly. ' +
  'Be brief, precise and quietly helpful.';

export const GREETING_DEFAULT = 'Good {time}{, name}. {assistant} at your service.';

export const ABILITIES = [
  ['web_search', 'Web search', 'Look things up online (needs web search enabled in your Claude Console).'],
  ['weather', 'Weather', 'Current weather and forecasts for anywhere.'],
  ['timers', 'Timers', 'Set, list and cancel timers while Jarvis is open.'],
  ['location', 'Location', 'Know roughly where you are (asks the phone for permission).'],
  ['memory', 'Memory', 'Remember things you tell it and forget them on request.'],
  ['camera', 'Camera', 'Look through the camera and describe what it sees.'],
  ['phone_status', 'Phone status', 'Battery, connection, time and screen info.'],
  ['copy_share', 'Copy and share', 'Copy text to the clipboard or open the share sheet.'],
  ['open_apps', 'Open apps', 'Calls, texts, Maps, YouTube, Spotify, Instagram, WhatsApp, TikTok.'],
  ['calendar', 'Calendar events', 'Prepare calendar events for you to save.'],
  ['talk_to_claude', 'Talk to Claude', 'Hand bigger jobs to the Claude app ("have Claude build me...").']
];

export const DEFAULTS = {
  apiKey: '',
  model: 'claude-sonnet-5-5',
  customModel: '',
  assistantName: 'Jarvis',
  userName: '',
  personality: PERSONALITY_DEFAULT,
  voiceURI: '',
  rate: 1,
  pitch: 1,
  volume: 1,
  speechLang: '',
  chimes: true,
  chimeStyle: 'classic',
  greetOn: true,
  greeting: GREETING_DEFAULT,
  units: 'auto',
  people: '',
  helperApp: false,
  abilities: {
    web_search: true,
    weather: true,
    timers: true,
    location: false,
    memory: true,
    camera: false,
    phone_status: true,
    copy_share: true,
    open_apps: true,
    calendar: true,
    talk_to_claude: true
  }
};

function safeParse(text, fallback) {
  try {
    return text ? JSON.parse(text) : fallback;
  } catch {
    return fallback;
  }
}

function read(key) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key, value) {
  try {
    localStorage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

function load() {
  const saved = safeParse(read(SKEY), {});
  const merged = { ...DEFAULTS, ...saved };
  merged.abilities = { ...DEFAULTS.abilities, ...(saved.abilities || {}) };
  return merged;
}

// One shared, live settings object.
export const settings = load();

export function save() {
  return write(SKEY, JSON.stringify(settings));
}

export function resetPersonality() {
  settings.personality = PERSONALITY_DEFAULT;
  settings.greeting = GREETING_DEFAULT;
  save();
}

export function eraseEverything() {
  try {
    localStorage.removeItem(SKEY);
    localStorage.removeItem(MKEY);
    localStorage.removeItem(TKEY);
  } catch {
    /* ignore */
  }
}

export function activeModel() {
  if (settings.model === 'custom') return (settings.customModel || '').trim() || DEFAULTS.model;
  return settings.model;
}

export function useFahrenheit() {
  if (settings.units === 'imperial') return true;
  if (settings.units === 'metric') return false;
  const lang = (navigator.language || 'en-US').toLowerCase();
  return lang === 'en-us' || lang === 'en-lr' || lang === 'en-mm';
}

// ---- Saved people (name | phone | instagram) -------------------------------------------------
export function parsePeople(text = settings.people) {
  const out = [];
  for (const line of String(text || '').split('\n')) {
    const parts = line.split('|').map((s) => s.trim());
    if (!parts[0]) continue;
    out.push({
      name: parts[0],
      phone: (parts[1] || '').replace(/[^\d+]/g, ''),
      instagram: (parts[2] || '').replace(/^@/, '').trim()
    });
  }
  return out;
}

export function findPerson(name) {
  const q = String(name || '').trim().toLowerCase();
  if (!q) return null;
  const people = parsePeople();
  return (
    people.find((p) => p.name.toLowerCase() === q) ||
    people.find((p) => p.name.toLowerCase().includes(q) || q.includes(p.name.toLowerCase())) ||
    null
  );
}

// ---- Memory ---------------------------------------------------------------------------------
export function getMemory() {
  const list = safeParse(read(MKEY), []);
  return Array.isArray(list) ? list : [];
}

function newId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

export function addMemory(text) {
  const clean = String(text || '').trim().slice(0, 300);
  if (!clean) return null;
  const list = getMemory();
  const existing = list.find((m) => m.text.toLowerCase() === clean.toLowerCase());
  if (existing) return existing;
  const item = { id: newId(), text: clean, ts: Date.now() };
  list.push(item);
  while (list.length > 100) list.shift();
  write(MKEY, JSON.stringify(list));
  return item;
}

// Removes by id, or by matching words. Returns how many were removed.
export function removeMemory(query) {
  const q = String(query || '').trim().toLowerCase();
  if (!q) return 0;
  const list = getMemory();
  const keep = list.filter((m) => {
    const t = m.text.toLowerCase();
    return !(m.id === query || t === q || t.includes(q) || (q.length > 8 && q.includes(t)));
  });
  const removed = list.length - keep.length;
  if (removed) write(MKEY, JSON.stringify(keep));
  return removed;
}

export function clearMemory() {
  write(MKEY, '[]');
}

// ---- Timers ---------------------------------------------------------------------------------
export function loadTimers() {
  const list = safeParse(read(TKEY), []);
  return Array.isArray(list) ? list : [];
}

export function saveTimers(list) {
  write(TKEY, JSON.stringify(list));
}
