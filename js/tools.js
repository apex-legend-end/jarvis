// Abilities Jarvis can use. Each one can be switched on or off in Settings.
import {
  settings,
  useFahrenheit,
  findPerson,
  addMemory,
  removeMemory,
  loadTimers,
  saveTimers
} from './storage.js';
import { webSearchTool } from './claude.js';
import {
  cleanHandle,
  cleanNumber,
  phoneLink,
  smsLink,
  mapsLink,
  youtubeLink,
  spotifyLink,
  whatsappLink,
  tiktokLink,
  igProfileLink,
  igDmLink,
  igStoryCameraLink,
  igExploreLink,
  helperLink,
  claudeBuildLink,
  claudeOpenLink,
  calendarEvent
} from './links.js';

const enc = encodeURIComponent;

export function openUrl(url) {
  if (/^https?:/i.test(url)) window.open(url, '_blank', 'noopener');
  else window.location.href = url;
}

export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      return ok;
    } catch {
      return false;
    }
  }
}

async function fetchJson(url, ms = 12000) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), ms);
  try {
    const res = await fetch(url, { signal: ctl.signal });
    if (!res.ok) throw new Error(`Service returned ${res.status}.`);
    return await res.json();
  } catch (e) {
    if (e.name === 'AbortError') throw new Error('The service took too long to answer.');
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

// ---- Time helpers -----------------------------------------------------------------------------
export function fmtDuration(totalSeconds) {
  let s = Math.max(0, Math.round(totalSeconds));
  const h = Math.floor(s / 3600);
  s -= h * 3600;
  const m = Math.floor(s / 60);
  s -= m * 60;
  const bits = [];
  if (h) bits.push(`${h} hour${h === 1 ? '' : 's'}`);
  if (m) bits.push(`${m} minute${m === 1 ? '' : 's'}`);
  if (s && !h) bits.push(`${s} second${s === 1 ? '' : 's'}`);
  return bits.join(' ') || '0 seconds';
}

// ---- Timers -----------------------------------------------------------------------------------
const handles = new Map();
let timerHooks = { onFire() {}, onChange() {} };

function arm(t) {
  clearTimeout(handles.get(t.id));
  const ms = Math.max(0, t.endsAt - Date.now());
  handles.set(t.id, setTimeout(() => fire(t.id), Math.min(ms, 2147000000)));
}

function fire(id) {
  handles.delete(id);
  const list = loadTimers();
  const t = list.find((x) => x.id === id);
  if (!t) return;
  if (t.endsAt - Date.now() > 1500) {
    arm(t);
    return;
  }
  saveTimers(list.filter((x) => x.id !== id));
  timerHooks.onChange();
  timerHooks.onFire(t);
}

export function initTimers(hooks) {
  timerHooks = hooks;
  for (const t of loadTimers()) arm(t);
  timerHooks.onChange();
}

export function activeTimers() {
  return loadTimers().sort((a, b) => a.endsAt - b.endsAt);
}

export function cancelTimerById(id) {
  clearTimeout(handles.get(id));
  handles.delete(id);
  saveTimers(loadTimers().filter((t) => t.id !== id));
  timerHooks.onChange();
}

// ---- Location ---------------------------------------------------------------------------------
function getPosition() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error('This browser has no location support.'));
    navigator.geolocation.getCurrentPosition(
      (p) => resolve(p),
      (e) =>
        reject(new Error(e && e.code === 1 ? 'Location permission was denied on the phone.' : 'Could not get a location fix.')),
      { enableHighAccuracy: false, timeout: 12000, maximumAge: 300000 }
    );
  });
}

async function placeName(lat, lon) {
  try {
    const r = await fetchJson(
      `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${lat}&longitude=${lon}&localityLanguage=en`,
      6000
    );
    return [r.city || r.locality, r.principalSubdivision, r.countryName].filter(Boolean).join(', ');
  } catch {
    return '';
  }
}

// ---- Weather ----------------------------------------------------------------------------------
const WMO = {
  0: 'clear sky', 1: 'mainly clear', 2: 'partly cloudy', 3: 'overcast', 45: 'fog', 48: 'freezing fog',
  51: 'light drizzle', 53: 'drizzle', 55: 'heavy drizzle', 56: 'freezing drizzle', 57: 'heavy freezing drizzle',
  61: 'light rain', 63: 'rain', 65: 'heavy rain', 66: 'freezing rain', 67: 'heavy freezing rain',
  71: 'light snow', 73: 'snow', 75: 'heavy snow', 77: 'snow grains',
  80: 'light showers', 81: 'showers', 82: 'violent showers', 85: 'snow showers', 86: 'heavy snow showers',
  95: 'thunderstorm', 96: 'thunderstorm with hail', 99: 'severe thunderstorm with hail'
};
const wmo = (c) => WMO[c] || 'unknown conditions';

async function geocode(place) {
  const q = String(place).trim();
  const look = async (name) =>
    (await fetchJson(`https://geocoding-api.open-meteo.com/v1/search?name=${enc(name)}&count=8&language=en&format=json`)).results || [];
  let results = await look(q);
  if (!results.length && q.includes(',')) {
    const [first, ...rest] = q.split(',').map((s) => s.trim());
    const hint = rest.join(' ').toLowerCase();
    results = await look(first);
    const better = results.find((r) => `${r.admin1 || ''} ${r.country || ''} ${r.country_code || ''}`.toLowerCase().includes(hint));
    if (better) results = [better];
  }
  const g = results[0];
  if (!g) throw new Error(`I could not find a place called "${q}".`);
  return { lat: g.latitude, lon: g.longitude, name: [g.name, g.admin1, g.country].filter(Boolean).join(', ') };
}

async function weather({ place, days = 3 }) {
  let lat;
  let lon;
  let name;
  if (place) {
    ({ lat, lon, name } = await geocode(place));
  } else {
    if (!settings.abilities.location) {
      throw new Error('No place was given and location is switched off. Ask the user which place they mean.');
    }
    const p = await getPosition();
    lat = p.coords.latitude;
    lon = p.coords.longitude;
    name = (await placeName(lat, lon)) || 'the phone location';
  }
  const f = useFahrenheit();
  const n = Math.min(7, Math.max(1, parseInt(days, 10) || 3));
  const url =
    'https://api.open-meteo.com/v1/forecast' +
    `?latitude=${lat}&longitude=${lon}` +
    '&current=temperature_2m,apparent_temperature,relative_humidity_2m,precipitation,weather_code,wind_speed_10m' +
    '&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,sunrise,sunset' +
    `&forecast_days=${n}&timezone=auto` +
    `&temperature_unit=${f ? 'fahrenheit' : 'celsius'}&wind_speed_unit=${f ? 'mph' : 'kmh'}`;
  const w = await fetchJson(url);
  const unitT = f ? 'degrees Fahrenheit' : 'degrees Celsius';
  const unitW = f ? 'miles per hour' : 'kilometres per hour';
  const c = w.current || {};
  const d = w.daily || {};
  const forecast = (d.time || []).map((date, i) => ({
    date,
    conditions: wmo(d.weather_code[i]),
    high: Math.round(d.temperature_2m_max[i]),
    low: Math.round(d.temperature_2m_min[i]),
    chance_of_precipitation_percent: d.precipitation_probability_max ? d.precipitation_probability_max[i] : null
  }));
  return {
    place: name,
    units: { temperature: unitT, wind: unitW },
    now: {
      conditions: wmo(c.weather_code),
      temperature: Math.round(c.temperature_2m),
      feels_like: Math.round(c.apparent_temperature),
      humidity_percent: c.relative_humidity_2m,
      wind: Math.round(c.wind_speed_10m),
      precipitation_now: c.precipitation
    },
    forecast
  };
}

// ---- Camera -----------------------------------------------------------------------------------
async function takePhoto(which) {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw new Error('This browser cannot use the camera.');
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: which === 'front' ? 'user' : 'environment' }, width: { ideal: 1280 }, height: { ideal: 960 } },
      audio: false
    });
  } catch (e) {
    throw new Error(e && e.name === 'NotAllowedError' ? 'Camera permission was denied on the phone.' : 'The camera could not be opened.');
  }
  try {
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.srcObject = stream;
    await video.play();
    await new Promise((r) => setTimeout(r, 700)); // let exposure settle
    const w = video.videoWidth || 1024;
    const h = video.videoHeight || 768;
    const scale = Math.min(1, 1024 / Math.max(w, h));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(w * scale);
    canvas.height = Math.round(h * scale);
    canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.82);
  } finally {
    stream.getTracks().forEach((t) => t.stop());
  }
}

// ---- Phone status -----------------------------------------------------------------------------
async function phoneStatus() {
  const info = {
    local_time: new Date().toString(),
    time_zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    online: navigator.onLine,
    language: navigator.language
  };
  try {
    if (navigator.getBattery) {
      const b = await navigator.getBattery();
      info.battery = { percent: Math.round(b.level * 100), charging: b.charging };
    }
  } catch {
    /* not available */
  }
  const c = navigator.connection;
  if (c) info.connection = { type: c.type, speed_class: c.effectiveType, downlink_mbps: c.downlink, data_saver: c.saveData };
  info.screen = {
    width: window.screen.width,
    height: window.screen.height,
    orientation: window.screen.orientation ? window.screen.orientation.type : undefined
  };
  if (navigator.deviceMemory) info.approx_memory_gb = navigator.deviceMemory;
  if (navigator.hardwareConcurrency) info.cpu_cores = navigator.hardwareConcurrency;
  info.note = 'Not available to a web app: wifi name, signal strength, storage space, other apps.';
  return info;
}

// ---- Contact helpers --------------------------------------------------------------------------
function numberFor(target) {
  const t = String(target || '').trim();
  if (!t) throw new Error('I need a phone number or a saved person.');
  if (!/[a-z]/i.test(t)) {
    const n = cleanNumber(t);
    if (n) return n;
  }
  const p = findPerson(t);
  if (p && p.phone) return p.phone;
  throw new Error(`I have no phone number saved for "${t}". Ask the user for the number, or suggest adding them under Saved people in Settings.`);
}

function handleFor(target) {
  const t = String(target || '').trim();
  if (!t) return '';
  const p = findPerson(t);
  if (p && p.instagram) return cleanHandle(p.instagram);
  return cleanHandle(t);
}

function launched(status, what) {
  return status === 'opened'
    ? `Opened: ${what}.`
    : `Waiting for a tap: a button is on screen that will open ${what}. The phone only allows this after a tap, so tell the user to tap the button.`;
}

// ---- Open apps --------------------------------------------------------------------------------
async function openApp({ app, action, target, text }, ui) {
  const a = String(app || '').toLowerCase();
  const act = String(action || '').toLowerCase().replace(/[\s-]/g, '_');

  switch (a) {
    case 'phone':
    case 'call': {
      const n = numberFor(target);
      return launched(ui.launch(phoneLink(n), `Open dialer for ${target}`), `The dialer with ${target}'s number ready (they still press call)`);
    }
    case 'sms':
    case 'text':
    case 'messages': {
      const n = numberFor(target);
      return launched(ui.launch(smsLink(n, text), `Text ${target}`), `A text message to ${target}${text ? ' with the message filled in' : ''} (they still press send)`);
    }
    case 'maps': {
      if (!target) throw new Error('What place should I look up?');
      const mode = act === 'directions' || act === 'navigate' ? act : 'search';
      return launched(ui.launch(mapsLink(target, mode), `Open Maps: ${target}`), `Google Maps for ${target}`);
    }
    case 'youtube':
      if (!target) throw new Error('What should I search YouTube for?');
      return launched(ui.launch(youtubeLink(target), `Open YouTube: ${target}`), `YouTube results for ${target}`);
    case 'spotify':
      if (!target) throw new Error('What should I search Spotify for?');
      return launched(ui.launch(spotifyLink(target), `Open Spotify: ${target}`), `Spotify search for ${target}`);
    case 'whatsapp': {
      const n = numberFor(target);
      return launched(ui.launch(whatsappLink(n, text), `WhatsApp ${target}`), `WhatsApp chat with ${target}${text ? ' with the message filled in' : ''} (they still press send)`);
    }
    case 'tiktok': {
      if (!target) throw new Error('Which TikTok account or search?');
      const search = act === 'search' || /\s/.test(target.trim());
      const h = search ? target.trim() : cleanHandle(target) || target.trim();
      return launched(ui.launch(tiktokLink(h, search), `Open TikTok: ${h}`), `TikTok ${search ? 'search for ' : '@'}${h}`);
    }
    case 'instagram':
      return instagram({ act, target, text }, ui);
    default:
      throw new Error(`I do not know how to open "${app}".`);
  }
}

async function instagram({ act, target, text }, ui) {
  const handle = handleFor(target);
  const helper = settings.helperApp;

  if (act === 'story_camera' || act === 'camera') {
    return launched(ui.launch(igStoryCameraLink(), 'Open Instagram story camera'), 'The Instagram story camera');
  }
  if (act === 'post_story' || act === 'story' || act === 'post') {
    if (helper) {
      return launched(ui.launch(helperLink('story'), 'Post latest photo to story'), 'The Instagram helper, which will ask before posting your latest photo to your story');
    }
    return launched(
      ui.launch(igStoryCameraLink(), 'Open Instagram story camera'),
      'The Instagram story camera (posting the latest photo automatically needs the helper app, which is switched off)'
    );
  }
  if (act === 'search' || act === 'find') {
    if (helper) {
      return launched(ui.launch(helperLink('search', { q: target }), `Find ${target} on Instagram`), `The Instagram helper, searching for ${target}`);
    }
    if (handle) return launched(ui.launch(igProfileLink(handle), `Open @${handle}`), `@${handle} on Instagram`);
    return launched(ui.launch(igExploreLink(), 'Open Instagram search'), "Instagram's search page (the user types the name)");
  }
  if (act === 'dm' || act === 'message' || act === 'send') {
    if (!text) throw new Error('What message should I put in the direct message?');
    if (helper) {
      return launched(
        ui.launch(helperLink('dm', { user: handle, q: handle ? '' : target, text }), `Message ${target} on Instagram`),
        `The Instagram helper, which will type the message to ${target} and ask before sending`
      );
    }
    if (!handle) throw new Error(`I need the Instagram username for "${target || 'that person'}". Ask the user, or suggest saving it under Saved people in Settings.`);
    const copied = await copyText(text);
    const status = ui.launch(igDmLink(handle), `Open chat with @${handle}`);
    const base = launched(status, `The Instagram chat with @${handle}`);
    return base + (copied ? ' The message has been copied; the user pastes it in and presses send, because Instagram does not allow a link to fill in the message.' : ' Instagram cannot be given the message by link, so the user types it.');
  }
  // profile (default)
  if (!handle) throw new Error(`I need the Instagram username for "${target || 'that person'}".`);
  return launched(ui.launch(igProfileLink(handle), `Open @${handle}`), `@${handle} on Instagram`);
}

// ---- Tool list --------------------------------------------------------------------------------
const TOOLS = [
  {
    ability: 'weather',
    def: {
      name: 'get_weather',
      description: 'Get the current weather and a short forecast for a place. If no place is given, the phone location is used (only when the Location ability is on).',
      input_schema: {
        type: 'object',
        properties: {
          place: { type: 'string', description: 'City or place, for example "Leeds" or "Portland, Oregon". Optional.' },
          days: { type: 'integer', minimum: 1, maximum: 7, description: 'Days of forecast, default 3.' }
        }
      }
    },
    run: (input) => weather(input)
  },
  {
    ability: 'timers',
    def: {
      name: 'set_timer',
      description: 'Start a countdown timer. It rings (and Jarvis speaks) when done, as long as Jarvis is open.',
      input_schema: {
        type: 'object',
        properties: {
          seconds: { type: 'integer', minimum: 1, maximum: 86400, description: 'Length in seconds.' },
          label: { type: 'string', description: 'What it is for, e.g. "tea".' }
        },
        required: ['seconds']
      }
    },
    run: ({ seconds, label }, ui) => {
      const s = Math.round(Number(seconds));
      if (!(s >= 1 && s <= 86400)) throw new Error('A timer must be between 1 second and 24 hours.');
      const t = {
        id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
        label: String(label || '').slice(0, 40),
        seconds: s,
        endsAt: Date.now() + s * 1000
      };
      saveTimers([...loadTimers(), t]);
      arm(t);
      timerHooks.onChange();
      ui.timerStarted(t);
      return `Timer set for ${fmtDuration(s)}${t.label ? ` (${t.label})` : ''}. It only rings while Jarvis stays open.`;
    }
  },
  {
    ability: 'timers',
    def: { name: 'list_timers', description: 'List running timers and time left.', input_schema: { type: 'object', properties: {} } },
    run: () => {
      const list = activeTimers();
      if (!list.length) return 'No timers are running.';
      return list.map((t) => `${t.label || 'Timer'}: ${fmtDuration((t.endsAt - Date.now()) / 1000)} left`).join('; ');
    }
  },
  {
    ability: 'timers',
    def: {
      name: 'cancel_timer',
      description: 'Cancel a timer by its label, or all timers.',
      input_schema: {
        type: 'object',
        properties: {
          label: { type: 'string', description: 'Label of the timer to cancel. Leave empty if there is only one.' },
          all: { type: 'boolean', description: 'Cancel every timer.' }
        }
      }
    },
    run: ({ label, all }) => {
      const list = activeTimers();
      if (!list.length) return 'There are no timers to cancel.';
      let targets = list;
      if (!all) {
        const q = String(label || '').toLowerCase();
        targets = q ? list.filter((t) => t.label.toLowerCase().includes(q)) : list.length === 1 ? list : [];
        if (!targets.length) return 'I could not tell which timer is meant. Running: ' + list.map((t) => t.label || 'unnamed').join(', ');
      }
      targets.forEach((t) => cancelTimerById(t.id));
      return `Cancelled ${targets.length} timer${targets.length === 1 ? '' : 's'}.`;
    }
  },
  {
    ability: 'location',
    def: { name: 'get_location', description: "Find the phone's approximate current location.", input_schema: { type: 'object', properties: {} } },
    run: async () => {
      const p = await getPosition();
      const { latitude, longitude, accuracy } = p.coords;
      return { latitude: +latitude.toFixed(4), longitude: +longitude.toFixed(4), accuracy_metres: Math.round(accuracy), place: await placeName(latitude, longitude) };
    }
  },
  {
    ability: 'memory',
    def: {
      name: 'remember',
      description: 'Save a short fact about the user so it is remembered in future conversations.',
      input_schema: { type: 'object', properties: { fact: { type: 'string', description: 'One short sentence.' } }, required: ['fact'] }
    },
    run: ({ fact }, ui) => {
      const item = addMemory(fact);
      if (!item) throw new Error('There was nothing to remember.');
      ui.memoryChanged();
      return `Remembered: ${item.text}`;
    }
  },
  {
    ability: 'memory',
    def: {
      name: 'forget',
      description: 'Delete remembered facts that match the given words.',
      input_schema: { type: 'object', properties: { fact: { type: 'string', description: 'Words from the fact to forget.' } }, required: ['fact'] }
    },
    run: ({ fact }, ui) => {
      const n = removeMemory(fact);
      ui.memoryChanged();
      return n ? `Forgot ${n} item${n === 1 ? '' : 's'}.` : 'Nothing matching that was remembered.';
    }
  },
  {
    ability: 'camera',
    def: {
      name: 'look_through_camera',
      description: 'Take a photo with the phone camera and look at it. Use when the user asks what something is, to read text, or to describe their surroundings.',
      input_schema: {
        type: 'object',
        properties: {
          camera: { type: 'string', enum: ['back', 'front'], description: 'Which camera. Default back.' },
          question: { type: 'string', description: 'What the user wants to know about the picture.' }
        }
      }
    },
    run: async ({ camera, question }, ui) => {
      const which = camera === 'front' ? 'front' : 'back';
      const dataUrl = await takePhoto(which);
      ui.card({ title: 'Camera', image: dataUrl });
      return [
        { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: dataUrl.split(',')[1] } },
        { type: 'text', text: `Photo from the ${which} camera.${question ? ' The user wants to know: ' + question : ''}` }
      ];
    }
  },
  {
    ability: 'phone_status',
    def: { name: 'get_phone_status', description: 'Battery level, charging, connection type, time and screen info for this phone.', input_schema: { type: 'object', properties: {} } },
    run: () => phoneStatus()
  },
  {
    ability: 'copy_share',
    def: {
      name: 'copy_to_clipboard',
      description: 'Copy text to the phone clipboard.',
      input_schema: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] }
    },
    run: async ({ text }) => ((await copyText(String(text))) ? 'Copied to the clipboard.' : 'The phone refused to copy. The user can copy it from the screen.')
  },
  {
    ability: 'copy_share',
    def: {
      name: 'share',
      description: 'Open the phone share sheet with some text (and optionally a link) so the user can send it to any app.',
      input_schema: {
        type: 'object',
        properties: { text: { type: 'string' }, title: { type: 'string' }, url: { type: 'string' } },
        required: ['text']
      }
    },
    run: ({ text, title, url }, ui) => {
      if (!navigator.share) throw new Error('This browser has no share sheet.');
      const data = { text: String(text), title: title ? String(title) : undefined, url: /^https?:\/\//.test(url || '') ? url : undefined };
      const status = ui.gated('Share', () => navigator.share(data).catch(() => {}));
      return status === 'opened' ? 'The share sheet is open.' : 'A "Share" button is on screen; the user must tap it to open the share sheet.';
    }
  },
  {
    ability: 'open_apps',
    def: {
      name: 'open_app',
      description:
        'Open another app on the phone. app = phone (opens the dialer with the number ready), sms (text with the body ready), maps (target = place; action = search, directions or navigate), ' +
        'youtube (target = search words), spotify (target = search words), whatsapp (target = number or saved person; text = message), tiktok (target = username, or search words), ' +
        'instagram (action = profile, dm, search, story_camera or post_story; target = username, saved person or a name to search; text = the message for dm). ' +
        'The user still presses call or send themselves.',
      input_schema: {
        type: 'object',
        properties: {
          app: { type: 'string', enum: ['phone', 'sms', 'maps', 'youtube', 'spotify', 'whatsapp', 'tiktok', 'instagram'] },
          action: { type: 'string' },
          target: { type: 'string', description: 'Number, name, username, place or search words.' },
          text: { type: 'string', description: 'Message text, when relevant.' }
        },
        required: ['app']
      }
    },
    run: (input, ui) => openApp(input, ui)
  },
  {
    ability: 'calendar',
    def: {
      name: 'create_calendar_event',
      description: 'Prepare a calendar event. A card appears with buttons for the user to save it to their calendar.',
      input_schema: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          start: { type: 'string', description: 'Local start time, YYYY-MM-DDTHH:MM (or YYYY-MM-DD for all-day).' },
          end: { type: 'string', description: 'Local end time in the same format. Optional.' },
          duration_minutes: { type: 'integer', description: 'Used when no end is given. Default 60.' },
          all_day: { type: 'boolean' },
          location: { type: 'string' },
          notes: { type: 'string' }
        },
        required: ['title', 'start']
      }
    },
    run: (input, ui) => {
      const ev = calendarEvent({
        title: input.title,
        start: input.start,
        end: input.end,
        durationMinutes: input.duration_minutes,
        allDay: input.all_day,
        location: input.location,
        notes: input.notes,
        timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone
      });
      ui.calendarCard(input.title, ev);
      return `A calendar card for "${input.title}" on ${ev.when} is on screen. The user taps a button on it to save the event.`;
    }
  },
  {
    ability: 'talk_to_claude',
    def: {
      name: 'claude_app',
      description:
        'Hand off to the Claude app. mode "build": open the Claude app with the request already typed in (use for "have Claude build me...", writing, research or other big jobs). ' +
        'mode "voice": just open the Claude app so the user can talk to it (for "call Claude").',
      input_schema: {
        type: 'object',
        properties: {
          mode: { type: 'string', enum: ['build', 'voice'] },
          request: { type: 'string', description: 'For build: the full request, written clearly as the user would type it.' }
        },
        required: ['mode']
      }
    },
    run: async ({ mode, request }, ui) => {
      if (mode === 'voice') {
        const st = ui.launch(claudeOpenLink(), 'Open the Claude app');
        return launched(st, 'The Claude app') + ' A web link cannot start voice mode by itself, so the user taps the voice button inside Claude.';
      }
      if (!request) throw new Error('What should Claude be asked to do?');
      const copied = await copyText(String(request));
      const st = ui.launch(claudeBuildLink(request), 'Open Claude with your request');
      return launched(st, 'The Claude app with the request filled in') + (copied ? ' The request is also on the clipboard in case it does not appear.' : '');
    }
  }
];

export function createToolkit(ui) {
  const on = (t) => !!settings.abilities[t.ability];
  return {
    tools: () => TOOLS.filter(on).map((t) => t.def),
    serverTools: () => (settings.abilities.web_search ? [webSearchTool()] : []),
    async run(name, input) {
      const t = TOOLS.find((x) => x.def.name === name);
      if (!t || !on(t)) throw new Error('That ability is switched off.');
      const out = await t.run(input || {}, ui);
      return typeof out === 'string' || Array.isArray(out) ? out : JSON.stringify(out);
    }
  };
}
