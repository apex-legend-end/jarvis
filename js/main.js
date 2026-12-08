// Jarvis: screen, buttons and the conversation loop.
import {
  settings,
  save,
  ABILITIES,
  resetPersonality,
  eraseEverything,
  getMemory,
  removeMemory,
  clearMemory
} from './storage.js';
import { chime, startAlarm, unlockAudio, STYLE_OPTIONS } from './sounds.js';
import { canListen, canSpeak, loadVoices, speak, stopSpeaking, listen } from './voice.js';
import { ask, ApiError, testConnection } from './claude.js';
import { createToolkit, initTimers, activeTimers, cancelTimerById, openUrl } from './tools.js';

const $ = (id) => document.getElementById(id);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const state = {
  on: false,
  phase: 'off',
  history: [],
  listener: null,
  ctl: null,
  turn: 0,
  alarmStop: null,
  wake: null,
  installEvt: null
};

// ---------------------------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------------------------
function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

const PHASE_TEXT = {
  off: 'Asleep. Tap the power button.',
  idle: 'At your service. Tap the orb to talk.',
  listening: 'Listening…',
  thinking: 'Thinking…',
  speaking: 'Speaking. Tap the orb to interrupt.'
};

const STEP_TEXT = {
  web_search: 'Searching the web…',
  get_weather: 'Checking the weather…',
  set_timer: 'Setting a timer…',
  list_timers: 'Checking your timers…',
  cancel_timer: 'Cancelling a timer…',
  get_location: 'Finding where you are…',
  remember: 'Remembering that…',
  forget: 'Forgetting that…',
  look_through_camera: 'Looking through the camera…',
  get_phone_status: 'Checking the phone…',
  copy_to_clipboard: 'Copying…',
  share: 'Preparing to share…',
  open_app: 'Getting that app ready…',
  create_calendar_event: 'Preparing the event…',
  claude_app: 'Getting the Claude app ready…'
};

function setPhase(p) {
  state.phase = p;
  document.body.dataset.phase = p;
  $('status').textContent = PHASE_TEXT[p] || '';
  $('powerBtn').setAttribute('aria-pressed', String(state.on));
}

function setStatus(text) {
  $('status').textContent = text;
}

let hintTimer = null;
function setHint(text, ms = 0) {
  $('hint').textContent = text || '';
  clearTimeout(hintTimer);
  if (text && ms) hintTimer = setTimeout(() => ($('hint').textContent = ''), ms);
}

function voiceOpts() {
  return { voiceURI: settings.voiceURI, rate: settings.rate, pitch: settings.pitch, volume: settings.volume };
}

function hostOf(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

function nudgePower() {
  const b = $('powerBtn');
  b.classList.remove('nudge');
  void b.offsetWidth;
  b.classList.add('nudge');
  setHint('Switch me on first with the power button.', 3500);
}

// ---------------------------------------------------------------------------------------------
// Conversation log
// ---------------------------------------------------------------------------------------------
function scrollLog() {
  const log = $('log');
  log.scrollTop = log.scrollHeight;
}

function trimLog() {
  const log = $('log');
  while (log.children.length > 60) log.firstChild.remove();
}

function addMessage(role, text, { sources = [] } = {}) {
  const m = el('div', 'msg ' + role, text);
  const good = sources.filter((s) => /^https?:\/\//i.test(s.url));
  if (good.length) {
    const box = el('div', 'sources');
    for (const s of good) {
      const a = el('a', null, hostOf(s.url));
      a.href = s.url;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.title = s.title;
      box.appendChild(a);
    }
    m.appendChild(box);
  }
  $('log').appendChild(m);
  trimLog();
  scrollLog();
  return m;
}

function addNote(text) {
  $('log').appendChild(el('div', 'note', text));
  trimLog();
  scrollLog();
}

function addCard({ title, body, image, actions = [] }) {
  const c = el('div', 'cardmsg');
  if (image) {
    const img = el('img');
    img.src = image;
    img.alt = title || 'Picture';
    c.appendChild(img);
  }
  if (title) c.appendChild(el('h4', null, title));
  if (body) c.appendChild(el('p', null, body));
  if (actions.length) {
    const row = el('div', 'actions');
    for (const a of actions) {
      const b = el('button', 'btn small', a.label);
      b.type = 'button';
      b.onclick = () => {
        try {
          const r = a.run();
          if (r && r.catch) r.catch(() => {});
        } catch (e) {
          addMessage('error', String((e && e.message) || e));
        }
      };
      row.appendChild(b);
    }
    c.appendChild(row);
  }
  $('log').appendChild(c);
  trimLog();
  scrollLog();
}

// Android only lets a web page open another app right after a tap.
// If the last tap is too old, we show a big button and the user taps it.
function addPending(label, fn, ttl = 120000) {
  const box = $('pending');
  while (box.children.length >= 3) box.firstChild.remove();
  const b = el('button', 'pendingbtn');
  b.type = 'button';
  b.appendChild(el('span', null, label));
  const x = el('span', 'x', '✕');
  b.appendChild(x);
  b.onclick = (ev) => {
    b.remove();
    if (ev.target === x) return;
    try {
      const r = fn();
      if (r && r.catch) r.catch(() => {});
    } catch (e) {
      addMessage('error', String((e && e.message) || e));
    }
  };
  box.appendChild(b);
  setTimeout(() => b.remove(), ttl);
}

function gated(label, fn) {
  const active = !!(navigator.userActivation && navigator.userActivation.isActive);
  if (active) {
    try {
      const r = fn();
      if (r && r.catch) r.catch(() => {});
    } catch {
      /* ignore */
    }
    return 'opened';
  }
  addPending(label, fn);
  return 'waiting';
}

async function saveIcs(ics, title) {
  const base = String(title || 'event').replace(/[^\w -]+/g, '').trim().slice(0, 40).replace(/\s+/g, '-') || 'event';
  const name = base + '.ics';
  const file = new File([ics], name, { type: 'text/calendar' });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: String(title || 'Event') });
      return;
    } catch (e) {
      if (e && e.name === 'AbortError') return;
    }
  }
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 15000);
}

function calendarCard(title, ev) {
  addCard({
    title: '📅 ' + (title || 'Event'),
    body: ev.when,
    actions: [
      { label: 'Add to Google Calendar', run: () => openUrl(ev.gcal) },
      { label: 'Save to phone calendar', run: () => saveIcs(ev.ics, title) }
    ]
  });
}

// ---------------------------------------------------------------------------------------------
// Timers
// ---------------------------------------------------------------------------------------------
function clock(totalSeconds) {
  const s = Math.max(0, Math.ceil(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const p = (n) => String(n).padStart(2, '0');
  return h ? `${h}:${p(m)}:${p(sec)}` : `${m}:${p(sec)}`;
}

let chipKey = '';
const chipClocks = new Map();
function renderTimers() {
  const bar = $('timers');
  const list = activeTimers();
  const key = list.map((t) => t.id).join(',');
  if (key !== chipKey) {
    chipKey = key;
    chipClocks.clear();
    bar.textContent = '';
    for (const t of list) {
      const chip = el('div', 'chip');
      if (t.label) chip.appendChild(document.createTextNode(t.label));
      const b = el('b', null, '');
      chip.appendChild(b);
      const x = el('button', null, '✕');
      x.type = 'button';
      x.setAttribute('aria-label', 'Cancel timer');
      x.onclick = () => cancelTimerById(t.id);
      chip.appendChild(x);
      bar.appendChild(chip);
      chipClocks.set(t.id, b);
    }
  }
  for (const t of list) {
    const b = chipClocks.get(t.id);
    if (b) b.textContent = clock((t.endsAt - Date.now()) / 1000);
  }
}

async function notify(body) {
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  try {
    const reg = await navigator.serviceWorker.ready;
    await reg.showNotification(settings.assistantName || 'Jarvis', {
      body,
      icon: 'icons/icon-192.png',
      tag: 'jarvis-timer',
      renotify: true,
      vibrate: [250, 120, 250]
    });
  } catch {
    /* ignore */
  }
}

function stopAlarm() {
  if (state.alarmStop) {
    state.alarmStop();
    state.alarmStop = null;
  }
}

function onTimerFire(t) {
  const name = t.label ? `${t.label} timer` : 'Your timer';
  addNote(`⏰ ${name} is done`);
  stopAlarm();
  const stop = startAlarm();
  state.alarmStop = stop;
  try {
    if (navigator.vibrate) navigator.vibrate([300, 150, 300, 150, 300]);
  } catch {
    /* ignore */
  }
  addPending(`⏰ ${name} is done. Tap to stop`, () => {
    if (state.alarmStop === stop) stopAlarm();
    else stop();
  }, 60000);
  notify(`${name} is done.`);
  if (state.on && canSpeak) {
    setTimeout(async () => {
      if (state.alarmStop === stop) stopAlarm();
      if (state.phase === 'idle') await speak(`${name} is done.`, voiceOpts());
    }, 3600);
  }
}

// Keep the screen awake while a timer runs, so the alarm is not missed.
async function updateWakeLock() {
  const want = state.on && activeTimers().length > 0 && document.visibilityState === 'visible';
  try {
    if (want && !state.wake && navigator.wakeLock) {
      state.wake = await navigator.wakeLock.request('screen');
      state.wake.addEventListener('release', () => (state.wake = null));
    } else if (!want && state.wake) {
      await state.wake.release();
      state.wake = null;
    }
  } catch {
    /* not supported */
  }
}

// ---------------------------------------------------------------------------------------------
// The conversation
// ---------------------------------------------------------------------------------------------
function greetingText() {
  const h = new Date().getHours();
  const part = h < 5 ? 'evening' : h < 12 ? 'morning' : h < 18 ? 'afternoon' : 'evening';
  const user = (settings.userName || '').trim();
  return String(settings.greeting || '')
    .replace(/\{, name\}/g, user ? ', ' + user : '')
    .replace(/\{name\}/g, user)
    .replace(/\{time\}/g, part)
    .replace(/\{assistant\}/g, settings.assistantName || 'Jarvis')
    .replace(/\s+/g, ' ')
    .trim();
}

function interruptAll() {
  state.turn++;
  stopSpeaking();
  if (state.ctl) state.ctl.abort();
  if (state.listener) state.listener.abort();
  state.ctl = null;
  state.listener = null;
}

const ui = {
  launch: (url, label) => gated(label, () => openUrl(url)),
  gated,
  card: addCard,
  calendarCard,
  memoryChanged: () => renderMemory(),
  timerStarted: () => {
    renderTimers();
    updateWakeLock();
  }
};

async function runAsk(text, toolkit, signal, onStep) {
  const args = () => ({
    history: state.history,
    userText: text,
    tools: toolkit.tools(),
    serverTools: toolkit.serverTools(),
    runTool: (n, i) => toolkit.run(n, i),
    signal,
    onStep
  });
  try {
    return await ask(args());
  } catch (e) {
    if (e instanceof ApiError && e.kind === 'websearch' && settings.abilities.web_search) {
      settings.abilities.web_search = false;
      save();
      renderAbilities();
      addNote('Web search is not switched on for your Claude account, so I turned it off here. Enable it in the Claude Console, then switch it back on in Settings.');
      return await ask(args());
    }
    throw e;
  }
}

const SHORT_ERRORS = {
  network: "I can't reach Claude just now.",
  auth: 'Claude rejected the API key. Please check Settings.',
  rate: 'Claude is rate limited. Try again in a moment.',
  credit: 'The Claude account seems to be out of credit.',
  busy: 'Claude is busy. Try again shortly.',
  model: 'That model is not available. Please pick another in Settings.'
};

async function showFailure(e, turn) {
  const msg = e instanceof ApiError ? e.message : 'Something went wrong. ' + ((e && e.message) || '');
  addMessage('error', msg);
  chime('error');
  setPhase('idle');
  if (e && (e.kind === 'auth' || e.kind === 'model')) openSettings();
  if (state.on && turn === state.turn) {
    setPhase('speaking');
    await speak((e && SHORT_ERRORS[e.kind]) || 'Sorry, something went wrong.', voiceOpts());
    if (turn === state.turn && state.on) setPhase('idle');
  }
}

async function converse(text, turn) {
  addMessage('user', text);
  setPhase('thinking');
  chime('think');
  const ctl = new AbortController();
  state.ctl = ctl;
  const toolkit = createToolkit(ui);
  const onStep = (name) => {
    if (turn === state.turn) setStatus(STEP_TEXT[name] || 'Working on it…');
  };
  let result;
  try {
    result = await runAsk(text, toolkit, ctl.signal, onStep);
  } catch (e) {
    if (turn !== state.turn || (e && e.name === 'AbortError')) return;
    await showFailure(e, turn);
    return;
  }
  if (turn !== state.turn) return;
  state.history.push({ role: 'user', content: text }, { role: 'assistant', content: result.text });
  state.history = state.history.slice(-16);
  addMessage('assistant', result.text, { sources: result.sources });
  setPhase('speaking');
  await speak(result.text, voiceOpts());
  if (turn === state.turn && state.on) setPhase('idle');
}

function micErrorText(code) {
  switch (code) {
    case 'not-allowed':
    case 'service-not-allowed':
      return 'The microphone is blocked. In Chrome, tap the lock icon (or the three dots, then Settings, Site settings) and allow the microphone for this site.';
    case 'audio-capture':
      return 'I could not find a microphone.';
    case 'network':
      return 'Speech recognition needs an internet connection.';
    case 'language-not-supported':
      return 'That language is not supported for listening. Pick another in Settings.';
    case 'unsupported':
      return 'Listening is not available in this browser. Use Chrome on Android, or type below.';
    default:
      return 'Listening failed (' + code + '). Please try again.';
  }
}

async function startListening() {
  if (!canListen) {
    addMessage('error', micErrorText('unsupported'));
    return;
  }
  const turn = ++state.turn;
  setPhase('listening');
  setHint('');
  const dur = chime('listen');
  if (dur) await sleep(Math.min(dur * 1000, 450));
  if (turn !== state.turn) return;
  const l = listen(settings.speechLang || navigator.language, (t) => setHint(t));
  state.listener = l;
  let text = '';
  try {
    text = await l.promise;
  } catch (e) {
    setHint('');
    if (turn !== state.turn) return;
    addMessage('error', micErrorText((e && e.message) || 'unknown'));
    chime('error');
    setPhase('idle');
    return;
  }
  setHint('');
  if (turn !== state.turn) return;
  if (!text) {
    setPhase('idle');
    setHint("I didn't catch that. Tap the orb and try again.", 4000);
    return;
  }
  chime('heard');
  await converse(text, turn);
}

function haveKey() {
  return !!String(settings.apiKey || '').trim();
}

function onMic() {
  unlockAudio();
  if (!state.on) return nudgePower();
  if (!haveKey()) {
    addNote('I need your Claude API key first.');
    return openSettings();
  }
  if (state.phase === 'listening') {
    if (state.listener) state.listener.stop();
    return;
  }
  if (state.phase === 'speaking' || state.phase === 'thinking') interruptAll();
  startListening();
}

async function powerOn() {
  unlockAudio();
  state.on = true;
  const turn = ++state.turn;
  setPhase('idle');
  chime('on');
  setHint(haveKey() ? '' : 'Open Settings (top right) and add your Claude API key.');
  updateWakeLock();
  if (settings.greetOn && canSpeak) {
    await sleep(550);
    if (turn !== state.turn || !state.on) return;
    setPhase('speaking');
    await speak(greetingText(), voiceOpts());
    if (turn === state.turn && state.on) setPhase('idle');
  }
}

function powerOff() {
  state.on = false;
  interruptAll();
  chime('off');
  setPhase('off');
  setHint('');
  updateWakeLock();
}

// ---------------------------------------------------------------------------------------------
// Settings screen
// ---------------------------------------------------------------------------------------------
function onSettingChanged(key) {
  if (key === 'model') $('customModelField').hidden = settings.model !== 'custom';
  if (key === 'assistantName') applyName();
  if (key === 'chimeStyle') chime('on', { force: true });
  if (key === 'volume') {
    clearTimeout(onSettingChanged.t);
    onSettingChanged.t = setTimeout(() => chime('done', { force: true }), 250);
  }
}

function applyName() {
  const n = (settings.assistantName || 'Jarvis').trim() || 'Jarvis';
  $('title').textContent = n;
  document.title = n;
  $('mic').setAttribute('aria-label', 'Talk to ' + n);
}

function bindSettings() {
  document.querySelectorAll('[data-s]').forEach((elm) => {
    const key = elm.dataset.s;
    const isCheck = elm.type === 'checkbox';
    const isRange = elm.type === 'range';
    if (isCheck) elm.checked = !!settings[key];
    else elm.value = settings[key] == null ? '' : settings[key];
    const out = document.querySelector(`output[data-for="${key}"]`);
    const show = () => {
      if (!out) return;
      const v = Number(settings[key]);
      out.textContent = key === 'volume' ? Math.round(v * 100) + '%' : v.toFixed(2) + '×';
    };
    show();
    const handler = () => {
      settings[key] = isCheck ? elm.checked : isRange ? Number(elm.value) : elm.value;
      save();
      show();
      onSettingChanged(key);
    };
    elm.addEventListener('input', handler);
    if (elm.tagName === 'SELECT') elm.addEventListener('change', handler);
  });
  $('customModelField').hidden = settings.model !== 'custom';
}

function renderAbilities() {
  const box = $('abilityList');
  box.textContent = '';
  for (const [id, label, desc] of ABILITIES) {
    const row = el('label', 'switchrow');
    const span = el('span', null, label);
    span.appendChild(el('small', 'muted', desc));
    const cb = el('input');
    cb.type = 'checkbox';
    cb.className = 'switch';
    cb.checked = !!settings.abilities[id];
    cb.addEventListener('change', () => {
      settings.abilities[id] = cb.checked;
      save();
      if (cb.checked) askPermissionFor(id);
    });
    row.append(span, cb);
    box.appendChild(row);
  }
}

// Ask the phone for permission right when you switch an ability on, so it isn't a surprise later.
async function askPermissionFor(id) {
  try {
    if (id === 'location' && navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(() => {}, () => {}, { timeout: 8000 });
    }
    if (id === 'camera' && navigator.mediaDevices) {
      const s = await navigator.mediaDevices.getUserMedia({ video: true });
      s.getTracks().forEach((t) => t.stop());
    }
  } catch {
    /* the person can say no */
  }
}

async function fillVoices() {
  const sel = $('voiceSelect');
  const voices = await loadVoices();
  sel.textContent = '';
  sel.add(new Option('Automatic (British if available)', ''));
  const rank = (v) => (/^en[-_]GB/i.test(v.lang) ? 0 : /^en/i.test(v.lang) ? 1 : 2);
  [...voices]
    .sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name))
    .forEach((v) => sel.add(new Option(`${v.name} (${v.lang})`, v.voiceURI)));
  sel.value = settings.voiceURI;
  if (sel.value !== settings.voiceURI) sel.value = '';
}

function renderMemory() {
  const box = $('memoryList');
  box.textContent = '';
  const list = getMemory();
  if (!list.length) {
    box.appendChild(el('p', 'muted', 'Nothing remembered yet. Try saying "remember that…".'));
    return;
  }
  for (const m of list) {
    const row = el('div', 'memitem');
    row.appendChild(el('span', null, m.text));
    const b = el('button', null, '✕');
    b.type = 'button';
    b.setAttribute('aria-label', 'Forget this');
    b.onclick = () => {
      removeMemory(m.id);
      renderMemory();
    };
    row.appendChild(b);
    box.appendChild(row);
  }
}

function openSettings() {
  fillVoices();
  renderMemory();
  $('settings').hidden = false;
  try {
    history.pushState({ s: 1 }, '');
  } catch {
    /* ignore */
  }
}

function closeSettings() {
  if (history.state && history.state.s) history.back();
  else hideSettings();
}

function hideSettings() {
  $('settings').hidden = true;
  if (state.on && !haveKey()) setHint('Open Settings (top right) and add your Claude API key.');
  else setHint('');
}

function wireSettings() {
  $('settingsBtn').onclick = openSettings;
  $('closeSettings').onclick = closeSettings;
  window.addEventListener('popstate', () => {
    if (!$('settings').hidden) hideSettings();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !$('settings').hidden) closeSettings();
  });

  $('toggleKey').onclick = () => {
    const inp = $('apiKey');
    const show = inp.type === 'password';
    inp.type = show ? 'text' : 'password';
    $('toggleKey').textContent = show ? 'Hide' : 'Show';
  };

  $('testBtn').onclick = async () => {
    const out = $('testResult');
    out.style.color = '';
    if (!haveKey()) {
      out.textContent = 'Paste your key first.';
      return;
    }
    out.textContent = 'Testing…';
    try {
      const r = await testConnection();
      out.textContent = 'It works: ' + (r || 'ok');
      out.style.color = 'var(--ok)';
    } catch (e) {
      out.textContent = (e && e.message) || 'That did not work.';
      out.style.color = 'var(--danger)';
    }
  };

  $('voiceSelect').onchange = () => {
    settings.voiceURI = $('voiceSelect').value;
    save();
    unlockAudio();
    speak('Good evening. This is how I sound.', voiceOpts());
  };
  $('sampleBtn').onclick = () => {
    unlockAudio();
    speak(`Good evening. I am ${settings.assistantName || 'Jarvis'}. This is how I sound.`, voiceOpts());
  };

  $('resetPersonality').onclick = () => {
    resetPersonality();
    document.querySelector('[data-s="personality"]').value = settings.personality;
    document.querySelector('[data-s="greeting"]').value = settings.greeting;
  };

  const sel = $('chimeStyle');
  for (const [id, label] of STYLE_OPTIONS) sel.add(new Option(label, id));
  sel.value = settings.chimeStyle;

  const previews = $('previewSounds');
  for (const [name, label] of [
    ['on', 'Power on'],
    ['off', 'Power off'],
    ['listen', 'Listening'],
    ['heard', 'Heard you'],
    ['think', 'Thinking'],
    ['done', 'Done'],
    ['error', 'Error'],
    ['alarm', 'Timer']
  ]) {
    const b = el('button', 'btn small ghost', label);
    b.type = 'button';
    b.onclick = () => {
      unlockAudio();
      chime(name, { force: true });
    };
    previews.appendChild(b);
  }

  $('clearMemory').onclick = () => {
    clearMemory();
    renderMemory();
  };

  $('notifBtn').onclick = async () => {
    if (!('Notification' in window)) {
      $('notifBtn').textContent = 'Notifications not supported here';
      return;
    }
    const r = await Notification.requestPermission();
    $('notifBtn').textContent = r === 'granted' ? 'Notifications allowed' : 'Notifications blocked';
  };

  let eraseArmed = false;
  $('eraseBtn').onclick = async () => {
    const b = $('eraseBtn');
    if (!eraseArmed) {
      eraseArmed = true;
      b.textContent = 'Tap again to erase everything';
      setTimeout(() => {
        eraseArmed = false;
        b.textContent = 'Erase everything on this phone';
      }, 4000);
      return;
    }
    eraseEverything();
    try {
      const keys = await caches.keys();
      await Promise.all(keys.map((k) => caches.delete(k)));
    } catch {
      /* ignore */
    }
    location.reload();
  };

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    state.installEvt = e;
    $('installCard').hidden = false;
  });
  window.addEventListener('appinstalled', () => {
    state.installEvt = null;
    $('installCard').hidden = true;
  });
  $('installBtn').onclick = async () => {
    if (!state.installEvt) return;
    state.installEvt.prompt();
    try {
      await state.installEvt.userChoice;
    } catch {
      /* ignore */
    }
    state.installEvt = null;
    $('installCard').hidden = true;
  };
}

// ---------------------------------------------------------------------------------------------
// Start up
// ---------------------------------------------------------------------------------------------
function init() {
  bindSettings();
  wireSettings();
  renderAbilities();
  applyName();

  $('powerBtn').onclick = () => (state.on ? powerOff() : powerOn());
  $('mic').onclick = onMic;
  $('typeForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const text = $('typeInput').value.trim();
    if (!text) return;
    unlockAudio();
    if (!state.on) return nudgePower();
    if (!haveKey()) {
      addNote('I need your Claude API key first.');
      return openSettings();
    }
    $('typeInput').value = '';
    interruptAll();
    converse(text, ++state.turn);
  });

  initTimers({
    onFire: onTimerFire,
    onChange: () => {
      renderTimers();
      updateWakeLock();
    }
  });
  setInterval(renderTimers, 1000);
  document.addEventListener('visibilitychange', () => {
    renderTimers();
    updateWakeLock();
  });

  setPhase('off');
  if (!canListen) setHint('Listening needs Chrome on Android. You can still type.');

  if (!haveKey()) {
    addCard({
      title: 'Welcome',
      body: 'Before I can think, I need your Claude API key. Open Settings and paste it in. Then press the power button and tap the glowing orb to talk.',
      actions: [{ label: 'Open Settings', run: openSettings }]
    });
  } else {
    addNote('Press the power button to wake ' + (settings.assistantName || 'Jarvis') + '.');
  }

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
}

init();
