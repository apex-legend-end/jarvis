// The brain: talks to the Claude API straight from this phone using your own key.
import { settings, activeModel, getMemory, parsePeople } from './storage.js';

const API = 'https://api.anthropic.com/v1/messages';

export class ApiError extends Error {
  constructor(message, { status = 0, kind = 'api' } = {}) {
    super(message);
    this.status = status;
    this.kind = kind;
  }
}

async function post(body, signal) {
  let res;
  try {
    res = await fetch(API, {
      method: 'POST',
      signal,
      headers: {
        'content-type': 'application/json',
        'x-api-key': String(settings.apiKey || '').trim(),
        'anthropic-version': '2023-06-01',
        // Needed so Claude accepts calls made straight from a web page.
        'anthropic-dangerous-direct-browser-access': 'true'
      },
      body: JSON.stringify(body)
    });
  } catch (e) {
    if (e && e.name === 'AbortError') throw e;
    throw new ApiError('I could not reach Claude. Please check the internet connection.', { kind: 'network' });
  }
  let data = null;
  try {
    data = await res.json();
  } catch {
    /* not JSON */
  }
  if (!res.ok) {
    const msg = (data && data.error && data.error.message) || `Claude returned an error (${res.status}).`;
    if (res.status === 401) throw new ApiError('Claude rejected the API key. Please check it in Settings.', { status: 401, kind: 'auth' });
    if (res.status === 403) throw new ApiError('This API key is not allowed to do that. ' + msg, { status: 403, kind: 'auth' });
    if (res.status === 404) throw new ApiError('Claude could not find that model. Pick another one in Settings. ' + msg, { status: 404, kind: 'model' });
    if (res.status === 429) throw new ApiError('Claude says we are going too fast, or the account is out of credit. Try again in a moment.', { status: 429, kind: 'rate' });
    if (res.status >= 500) throw new ApiError('Claude is busy at the moment. Please try again shortly.', { status: res.status, kind: 'busy' });
    if (/web.?search/i.test(msg)) throw new ApiError(msg, { status: res.status, kind: 'websearch' });
    if (/credit balance/i.test(msg)) throw new ApiError('The Claude account is out of credit. Add some in the Anthropic Console.', { status: res.status, kind: 'credit' });
    throw new ApiError(msg, { status: res.status, kind: 'api' });
  }
  return data;
}

// Quick check that the key and model work.
export async function testConnection(signal) {
  const data = await post(
    { model: activeModel(), max_tokens: 12, messages: [{ role: 'user', content: 'Reply with the single word: ready' }] },
    signal
  );
  return (data.content || []).filter((b) => b.type === 'text').map((b) => b.text).join(' ').trim();
}

function localStamp() {
  const now = new Date();
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
  const pretty = now.toLocaleString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  const pad = (n) => String(n).padStart(2, '0');
  const iso = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}T${pad(now.getHours())}:${pad(now.getMinutes())}`;
  return { pretty, iso, tz };
}

export function buildSystemPrompt() {
  const name = (settings.assistantName || 'Jarvis').trim();
  const user = (settings.userName || '').trim();
  const { pretty, iso, tz } = localStamp();
  const parts = [];
  parts.push(`You are ${name}, a personal voice assistant living on ${user ? user + "'s" : "the user's"} Android phone.`);
  parts.push(`PERSONALITY:\n${(settings.personality || '').trim()}`);
  parts.push(
    'VOICE RULES:\n' +
      'Everything you write is read aloud by a text-to-speech voice. Keep replies short, usually one to three sentences, unless the user asks for more. ' +
      'Never use markdown, bullet points, headings, emojis or raw web addresses. Say numbers, dates, times and units the way a person would speak them. ' +
      'If you have several items, put them in one natural sentence.'
  );
  if (user) parts.push(`THE USER: ${user}.`);
  parts.push(`RIGHT NOW: ${pretty} (local time ${iso}, time zone ${tz}).`);
  parts.push(
    'ACTIONS:\n' +
      'Use your tools whenever they help, and never claim an action happened unless the tool result says so. ' +
      'Some tools open another app. The phone only allows that after a tap, so a result may say it is waiting for the user to tap a button on screen; in that case tell them briefly to tap the button. ' +
      'For calendar events give start and end as local time in the form YYYY-MM-DDTHH:MM.'
  );
  if (settings.abilities.memory) {
    const mem = getMemory();
    parts.push(
      'MEMORY:\nYou can remember things between conversations with the remember tool, and forget with the forget tool. ' +
        'Save a fact when the user asks you to, or shares a lasting personal detail they would clearly want kept. Do not save trivia.' +
        (mem.length ? '\nThings you currently remember:\n' + mem.map((m) => `- ${m.text}`).join('\n') : '\nYou do not remember anything yet.')
    );
  }
  const people = parsePeople();
  if (people.length) {
    parts.push(
      'SAVED PEOPLE (name, phone, Instagram):\n' +
        people.map((p) => `- ${p.name}${p.phone ? ', ' + p.phone : ''}${p.instagram ? ', @' + p.instagram : ''}`).join('\n')
    );
  }
  return parts.join('\n\n');
}

// Runs one question through Claude, carrying out any tool requests along the way.
export async function ask({ history, userText, tools, serverTools, runTool, signal, onStep, maxLoops = 7 }) {
  const messages = [...history, { role: 'user', content: userText }];
  const toolDefs = [...tools, ...serverTools];
  const sources = [];
  const used = [];
  const system = buildSystemPrompt();

  for (let i = 0; i < maxLoops; i++) {
    const body = { model: activeModel(), max_tokens: 1024, system, messages };
    if (toolDefs.length) body.tools = toolDefs;
    const data = await post(body, signal);
    const content = Array.isArray(data.content) ? data.content : [];

    for (const block of content) {
      if (block.type === 'server_tool_use' && !used.includes(block.name)) {
        used.push(block.name);
        if (onStep) onStep(block.name);
      }
      if (block.type === 'web_search_tool_result' && Array.isArray(block.content)) {
        for (const r of block.content) {
          if (r.type === 'web_search_result' && r.url && !sources.some((s) => s.url === r.url)) {
            sources.push({ title: r.title || r.url, url: r.url });
          }
        }
      }
    }

    if (data.stop_reason === 'tool_use') {
      messages.push({ role: 'assistant', content });
      const results = [];
      for (const block of content) {
        if (block.type !== 'tool_use') continue;
        if (!used.includes(block.name)) used.push(block.name);
        if (onStep) onStep(block.name);
        try {
          const out = await runTool(block.name, block.input || {});
          results.push({ type: 'tool_result', tool_use_id: block.id, content: out });
        } catch (e) {
          if (e && e.name === 'AbortError') throw e;
          results.push({ type: 'tool_result', tool_use_id: block.id, is_error: true, content: String((e && e.message) || e) });
        }
      }
      messages.push({ role: 'user', content: results });
      continue;
    }

    if (data.stop_reason === 'pause_turn') {
      messages.push({ role: 'assistant', content });
      continue;
    }

    const text = content
      .filter((b) => b.type === 'text')
      .map((b) => b.text)
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim();
    return { text: text || 'Done.', sources: sources.slice(0, 4), used };
  }
  throw new ApiError('That needed too many steps, so I stopped.', { kind: 'loop' });
}

export function webSearchTool() {
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const tool = { type: 'web_search_20250305', name: 'web_search', max_uses: 3 };
  if (tz) tool.user_location = { type: 'approximate', timezone: tz };
  return tool;
}
