// Listening (speech recognition) and talking (speech synthesis) using the phone's built-in features.

const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
export const canListen = !!SR;
export const canSpeak = 'speechSynthesis' in window;

// ---- Voices ---------------------------------------------------------------------------------
export function loadVoices() {
  return new Promise((resolve) => {
    if (!canSpeak) return resolve([]);
    const have = window.speechSynthesis.getVoices();
    if (have && have.length) return resolve(have);
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      resolve(window.speechSynthesis.getVoices() || []);
    };
    try {
      window.speechSynthesis.addEventListener('voiceschanged', finish, { once: true });
    } catch {
      /* ignore */
    }
    setTimeout(finish, 1500);
  });
}

export function pickVoice(voices, voiceURI) {
  if (!voices || !voices.length) return null;
  if (voiceURI) {
    const exact = voices.find((v) => v.voiceURI === voiceURI);
    if (exact) return exact;
  }
  // Default: a British English voice if the phone has one, otherwise any English voice.
  return (
    voices.find((v) => /^en[-_]GB/i.test(v.lang)) ||
    voices.find((v) => /^en/i.test(v.lang)) ||
    voices[0]
  );
}

// ---- Cleaning text so it sounds natural -----------------------------------------------------
export function forSpeech(text) {
  return String(text || '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/https?:\/\/\S+/g, 'a link')
    .replace(/^[\s>*#-]+/gm, '')
    .replace(/[*_~#]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function splitSentences(text) {
  const raw = text.match(/[^.!?\n]+[.!?]*[\s]*/g) || [text];
  const chunks = [];
  let cur = '';
  for (const piece of raw) {
    if ((cur + piece).length > 180 && cur) {
      chunks.push(cur.trim());
      cur = piece;
    } else {
      cur += piece;
    }
  }
  if (cur.trim()) chunks.push(cur.trim());
  return chunks.filter(Boolean);
}

// ---- Talking --------------------------------------------------------------------------------
let speakToken = 0;

export function stopSpeaking() {
  speakToken++;
  if (canSpeak) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      /* ignore */
    }
  }
}

// Speaks text and resolves when finished (or when interrupted).
export async function speak(text, opts = {}) {
  const clean = forSpeech(text);
  if (!clean || !canSpeak) return;
  const voices = await loadVoices();
  const voice = pickVoice(voices, opts.voiceURI);
  const myToken = ++speakToken;
  try {
    window.speechSynthesis.cancel();
  } catch {
    /* ignore */
  }
  const parts = splitSentences(clean);
  for (const part of parts) {
    if (myToken !== speakToken) return;
    await new Promise((resolve) => {
      const u = new SpeechSynthesisUtterance(part);
      if (voice) {
        u.voice = voice;
        u.lang = voice.lang;
      }
      u.rate = Number(opts.rate) || 1;
      u.pitch = Number(opts.pitch) || 1;
      u.volume = opts.volume == null ? 1 : Math.min(1, Math.max(0, Number(opts.volume)));
      let finished = false;
      const done = () => {
        if (finished) return;
        finished = true;
        clearTimeout(watchdog);
        resolve();
      };
      // Some phones occasionally never report "finished"; this stops us waiting forever.
      const watchdog = setTimeout(done, 4000 + (part.length * 110) / (u.rate || 1));
      u.onend = done;
      u.onerror = done;
      try {
        window.speechSynthesis.speak(u);
      } catch {
        done();
      }
    });
  }
}

// ---- Listening ------------------------------------------------------------------------------
// Returns { promise, stop, abort }. The promise resolves with what was heard ('' if nothing).
export function listen(lang, onInterim) {
  if (!SR) {
    return { promise: Promise.reject(new Error('unsupported')), stop() {}, abort() {} };
  }
  const rec = new SR();
  rec.lang = lang || navigator.language || 'en-US';
  rec.interimResults = true;
  rec.continuous = false;
  rec.maxAlternatives = 1;

  let finalText = '';
  let interimText = '';
  let settled = false;
  let resolveFn;
  let rejectFn;

  const promise = new Promise((resolve, reject) => {
    resolveFn = resolve;
    rejectFn = reject;
  });

  const finish = (value) => {
    if (settled) return;
    settled = true;
    resolveFn(value);
  };
  const fail = (err) => {
    if (settled) return;
    settled = true;
    rejectFn(err);
  };

  rec.onresult = (event) => {
    let f = '';
    let i = '';
    for (let k = 0; k < event.results.length; k++) {
      const r = event.results[k];
      const t = r[0] ? r[0].transcript : '';
      if (r.isFinal) f += t;
      else i += t;
    }
    finalText = f;
    interimText = i;
    if (onInterim) onInterim((f + ' ' + i).trim());
  };
  rec.onerror = (event) => {
    const code = event.error || 'unknown';
    if (code === 'no-speech' || code === 'aborted') finish('');
    else fail(new Error(code));
  };
  rec.onend = () => finish((finalText || interimText).trim());

  try {
    rec.start();
  } catch (e) {
    fail(e);
  }

  return {
    promise,
    stop() {
      try {
        rec.stop();
      } catch {
        /* ignore */
      }
    },
    abort() {
      try {
        rec.abort();
      } catch {
        /* ignore */
      }
      finish('');
    }
  };
}
