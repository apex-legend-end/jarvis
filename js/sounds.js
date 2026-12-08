// Chimes made with the Web Audio API, so there are no sound files to download.
import { settings } from './storage.js';

let ctx = null;

function audio() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
  }
  if (ctx.state === 'suspended') ctx.resume().catch(() => {});
  return ctx;
}

// Note format: [frequencyHz, startSeconds, durationSeconds, optionalGlideToHz]
const STYLES = {
  classic: {
    label: 'Classic',
    wave: 'sine', gain: 0.5, attack: 0.012, release: 0.18,
    ev: {
      on: [[523.25, 0, 0.14], [659.25, 0.12, 0.14], [783.99, 0.24, 0.3]],
      off: [[783.99, 0, 0.12], [659.25, 0.11, 0.12], [523.25, 0.22, 0.3]],
      listen: [[880, 0, 0.1], [1318.5, 0.09, 0.16]],
      heard: [[1318.5, 0, 0.08], [880, 0.08, 0.14]],
      think: [[660, 0, 0.08]],
      error: [[246.9, 0, 0.18], [185, 0.17, 0.32]],
      done: [[784, 0, 0.1], [1046.5, 0.1, 0.22]],
      alarm: [[880, 0, 0.15], [880, 0.25, 0.15], [880, 0.5, 0.15], [1174.7, 0.75, 0.3]]
    }
  },
  scifi: {
    label: 'Sci-fi',
    wave: 'triangle', gain: 0.45, attack: 0.01, release: 0.12,
    ev: {
      on: [[220, 0, 0.45, 880], [440, 0.18, 0.45, 1760]],
      off: [[1320, 0, 0.45, 220]],
      listen: [[600, 0, 0.12, 1300]],
      heard: [[1300, 0, 0.12, 600]],
      think: [[900, 0, 0.06, 1100]],
      error: [[320, 0, 0.35, 90]],
      done: [[500, 0, 0.1, 900], [900, 0.1, 0.16, 1600]],
      alarm: [[1400, 0, 0.12, 700], [1400, 0.22, 0.12, 700], [1400, 0.44, 0.12, 700], [1900, 0.7, 0.25, 900]]
    }
  },
  retro: {
    label: 'Retro 8-bit',
    wave: 'square', gain: 0.18, attack: 0.004, release: 0.05,
    ev: {
      on: [[523.25, 0, 0.07], [659.25, 0.07, 0.07], [783.99, 0.14, 0.07], [1046.5, 0.21, 0.16]],
      off: [[1046.5, 0, 0.07], [783.99, 0.07, 0.07], [659.25, 0.14, 0.07], [523.25, 0.21, 0.16]],
      listen: [[988, 0, 0.06], [1319, 0.06, 0.09]],
      heard: [[1319, 0, 0.06], [988, 0.06, 0.09]],
      think: [[440, 0, 0.05]],
      error: [[150, 0, 0.2], [110, 0.2, 0.25]],
      done: [[880, 0, 0.06], [1175, 0.06, 0.06], [1568, 0.12, 0.14]],
      alarm: [[1568, 0, 0.1], [1568, 0.2, 0.1], [1568, 0.4, 0.1], [2093, 0.6, 0.2]]
    }
  },
  minimal: {
    label: 'Minimal',
    wave: 'sine', gain: 0.4, attack: 0.008, release: 0.06,
    ev: {
      on: [[740, 0, 0.12]],
      off: [[494, 0, 0.14]],
      listen: [[1000, 0, 0.05]],
      heard: [[800, 0, 0.05]],
      think: [[600, 0, 0.04]],
      error: [[300, 0, 0.2]],
      done: [[900, 0, 0.08]],
      alarm: [[1000, 0, 0.12], [1000, 0.3, 0.12], [1000, 0.6, 0.12]]
    }
  },
  bell: {
    label: 'Bell',
    wave: 'sine', gain: 0.4, attack: 0.004, release: 0.8,
    partials: [[1, 1], [2.76, 0.45], [5.4, 0.2], [8.93, 0.08]],
    ev: {
      on: [[784, 0, 0.1], [1174.7, 0.2, 0.1]],
      off: [[1174.7, 0, 0.1], [784, 0.2, 0.1]],
      listen: [[1318.5, 0, 0.05]],
      heard: [[987.8, 0, 0.05]],
      think: [[880, 0, 0.03]],
      error: [[261.6, 0, 0.1], [196, 0.25, 0.1]],
      done: [[1046.5, 0, 0.05], [1568, 0.15, 0.05]],
      alarm: [[1046.5, 0, 0.1], [1046.5, 0.5, 0.1], [1046.5, 1.0, 0.1]]
    }
  }
};

export const STYLE_OPTIONS = Object.entries(STYLES).map(([id, s]) => [id, s.label]);

function playNotes(style, notes, volume) {
  const c = audio();
  if (!c || volume <= 0.001) return 0;
  const parts = style.partials || [[1, 1]];
  let end = 0;
  for (const [freq, offset, dur, glideTo] of notes) {
    const t0 = c.currentTime + offset + 0.02;
    for (const [mult, amp] of parts) {
      const osc = c.createOscillator();
      const gain = c.createGain();
      osc.type = style.wave;
      osc.frequency.setValueAtTime(freq * mult, t0);
      if (glideTo) osc.frequency.exponentialRampToValueAtTime(glideTo * mult, t0 + dur);
      const peak = Math.max(0.0002, volume * amp * style.gain);
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.exponentialRampToValueAtTime(peak, t0 + style.attack);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur + style.release);
      osc.connect(gain);
      gain.connect(c.destination);
      osc.start(t0);
      osc.stop(t0 + dur + style.release + 0.05);
    }
    end = Math.max(end, offset + dur + style.release);
  }
  return end;
}

// Plays one of: on, off, listen, heard, think, error, done, alarm.
// Chimes obey the "Chimes" switch; the timer alarm always sounds.
export function chime(name, { force = false, style } = {}) {
  if (!force && name !== 'alarm' && !settings.chimes) return 0;
  const st = STYLES[style || settings.chimeStyle] || STYLES.classic;
  const notes = st.ev[name];
  if (!notes) return 0;
  const vol = Math.min(1, Math.max(0, Number(settings.volume)));
  return playNotes(st, notes, vol * 0.6);
}

// Repeats the alarm until stop() is called (or 45 seconds pass).
export function startAlarm() {
  let stopped = false;
  const tick = () => {
    if (stopped) return;
    chime('alarm');
    timer = setTimeout(tick, 1700);
  };
  let timer = setTimeout(tick, 0);
  const hardStop = setTimeout(() => stop(), 45000);
  function stop() {
    stopped = true;
    clearTimeout(timer);
    clearTimeout(hardStop);
  }
  return stop;
}

// Call once from a tap so the phone allows sound later.
export function unlockAudio() {
  audio();
}
