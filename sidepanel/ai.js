// Demo Training — build and play guided tooltip tours on any website.
// Copyright (C) 2026 Carlos Garcia. Business Source License 1.1: free for
// personal, educational and nonprofit use; see the LICENSE file for the terms.
// SPDX-License-Identifier: BUSL-1.1

// Demo Training — writing step copy with the user's own AI.
//
// Nothing here runs until the user connects a provider in AI settings and
// presses ✨. Requests go from this browser straight to the provider the user
// chose, with the user's own key — there is no Demo Training server in
// between, and nothing is sent at any other time. The key is kept in
// chrome.storage.local (this browser only: never synced, never exported).
//
// Or no provider at all ("chat"): ✨ builds the same request as something to
// copy — text plus the step images, the way a Google Doc copies — for the
// user to paste into whatever chat AI they use, and reads the answer they
// paste back. Nothing leaves the browser except by their own paste.
//
// Plain fetch, no SDK: the extension is deliberately build-free, so the
// official SDKs (npm packages) can't be loaded. Each provider is called with
// its own native API rather than one shared shim.

const AI_PROVIDERS = {
  chat: { label: 'Any chat AI — copy & paste, no key', keyHint: '', keyUrl: '' },
  anthropic: { label: 'Anthropic (Claude)', keyHint: 'sk-ant-…', keyUrl: 'https://platform.claude.com/settings/keys' },
  openai: { label: 'OpenAI', keyHint: 'sk-…', keyUrl: 'https://platform.openai.com/api-keys' },
  gemini: { label: 'Google Gemini', keyHint: 'AIza…', keyUrl: 'https://aistudio.google.com/apikey' },
  local: { label: 'Local / custom URL', keyHint: 'optional', keyUrl: '' },
};

const AI_DEFAULT_MODEL = { anthropic: 'claude-opus-5-5' };
const AI_TIMEOUT_MS = 120000;

function aiBlankSettings() {
  return {
    provider: '',
    chat: {},
    anthropic: { key: '', model: AI_DEFAULT_MODEL.anthropic, workspaceId: '' },
    openai: { key: '', model: '' },
    gemini: { key: '', model: '' },
    local: { url: 'http://localhost:11434/v1', key: '', model: '' },
  };
}

async function aiLoadSettings() {
  const { ai } = await chrome.storage.local.get('ai');
  const blank = aiBlankSettings();
  if (!ai || typeof ai !== 'object') return blank;
  // Merge per provider so a field added later is never undefined.
  const out = { provider: ai.provider || '' };
  for (const p of Object.keys(AI_PROVIDERS)) out[p] = Object.assign({}, blank[p], ai[p] || {});
  return out;
}

async function aiSaveSettings(settings) {
  await chrome.storage.local.set({ ai: settings });
}

// Connected enough to press ✨: a provider, its credential, and a model.
function aiIsReady(s) {
  if (!s || !s.provider || !AI_PROVIDERS[s.provider]) return false;
  if (s.provider === 'chat') return true;
  const c = s[s.provider];
  if (s.provider === 'local') return !!(c.url && c.model);
  return !!(c.key && c.model);
}

function aiProviderLabel(s) {
  return (s && AI_PROVIDERS[s.provider] && AI_PROVIDERS[s.provider].label) || 'your AI';
}

// ---------- transport ----------

class AiError extends Error {}

// fetch with a timeout and one place that turns provider failures into a
// sentence a person can act on.
async function aiFetch(provider, url, init) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), AI_TIMEOUT_MS);
  let resp;
  try {
    resp = await fetch(url, Object.assign({}, init, { signal: ctrl.signal }));
  } catch (e) {
    if (e.name === 'AbortError') throw new AiError('The AI took too long to answer. Try again, or try fewer steps.');
    if (provider === 'local') {
      throw new AiError(`Couldn't reach ${new URL(url).origin}. Is your local AI running?`);
    }
    throw new AiError('Couldn\'t reach the AI provider. Check your connection.');
  } finally {
    clearTimeout(timer);
  }
  const text = await resp.text();
  let data = null;
  try { data = JSON.parse(text); } catch (e) { /* not JSON — handled below */ }
  if (!resp.ok) throw new AiError(aiErrorMessage(provider, resp.status, data, text));
  if (data === null) throw new AiError('The AI answered with something that isn\'t JSON.');
  return data;
}

function aiErrorMessage(provider, status, data, raw) {
  const detail = (data && (data.error?.message || data.message || data.error)) || '';
  const msg = typeof detail === 'string' ? detail : JSON.stringify(detail);
  if (provider === 'anthropic' && /workspace/i.test(msg)) {
    return `Anthropic needs a workspace for this key: add its Workspace ID in AI settings. (${msg})`;
  }
  if (status === 401 || status === 403) {
    if (provider === 'local') {
      return 'Your local AI refused the request. If it\'s Ollama, allow the extension: set OLLAMA_ORIGINS=chrome-extension://* and restart it. For LM Studio, turn on CORS in its server settings.';
    }
    return `The API key was rejected${msg ? `: ${msg}` : '.'}`;
  }
  if (status === 404) return `Model or endpoint not found${msg ? `: ${msg}` : '.'} Pick a model again in AI settings.`;
  if (status === 429) return `Rate limited or out of credit${msg ? `: ${msg}` : '.'}`;
  if (status >= 500) return `The AI provider had a problem (${status}). Try again in a moment.`;
  return msg || `The AI request failed (${status}). ${String(raw || '').slice(0, 200)}`;
}

// A base URL like "http://localhost:11434" means the OpenAI-compatible API
// under /v1, which is where Ollama, LM Studio and most gateways put it.
function aiLocalBase(url) {
  let u;
  try { u = new URL(url.trim()); } catch (e) { throw new AiError('That local URL isn\'t valid.'); }
  let path = u.pathname.replace(/\/+$/, '');
  if (!path) path = '/v1';
  return u.origin + path;
}

// ---------- Anthropic ----------

const AI_ANTHROPIC_VERSION = '2026-10-21';

function aiAnthropicHeaders(c) {
  const h = {
    'content-type': 'application/json',
    'x-api-key': c.key,
    'anthropic-version': AI_ANTHROPIC_VERSION,
    // The header Anthropic's own SDK sends when it runs in a browser. An
    // extension's requests carry a chrome-extension:// Origin, and without
    // this the API may refuse them as browser (CORS) requests.
    'anthropic-dangerous-direct-browser-access': 'true',
  };
  // Keys not scoped to a single workspace must name one.
  if (c.workspaceId) h['anthropic-workspace-id'] = c.workspaceId.trim();
  return h;
}

// Guaranteed-valid JSON (structured outputs), adjustable effort, and the
// server-side refusal fallback are only on current models; older ones get the
// plain request and a JSON instruction in the prompt.
const aiAnthropicCurrent = (m) => /^claude-(opus|sonnet|haiku|fable|mythos)-5/.test(m);
const aiAnthropicStructured = (m) => aiAnthropicCurrent(m) || /^claude-(opus-4-8|haiku-4-5)/.test(m);
const aiAnthropicEffort = (m) => aiAnthropicCurrent(m) || /^claude-(opus-4-[6-8]|sonnet-4-6)/.test(m);
const aiAnthropicFallback = (m) => /^claude-(fable-5-[12]|opus-5-5|opus-5$|sonnet-5-5)/.test(m);

async function aiAnthropic(c, req) {
  const headers = aiAnthropicHeaders(c);
  const content = [];
  content.push({ type: 'text', text: req.user });
  (req.images || []).forEach((img) => content.push(
    { type: 'text', text: img.label },
    { type: 'image', source: { type: 'base64', media_type: img.mime, data: img.data } },
  ));
  const body = {
    model: c.model,
    max_tokens: 16000,
    system: req.system,
    messages: [{ role: 'user', content }],
  };
  const outputConfig = {};
  if (aiAnthropicStructured(c.model)) outputConfig.format = { type: 'json_schema', schema: req.schema };
  // Writing short copy is not a hard reasoning task; medium keeps it quick.
  if (aiAnthropicEffort(c.model)) outputConfig.effort = 'medium';
  if (Object.keys(outputConfig).length) body.output_config = outputConfig;
  // If a safety classifier declines, retry on the model Anthropic recommends
  // for that category instead of failing outright.
  if (aiAnthropicFallback(c.model)) {
    headers['anthropic-beta'] = 'server-side-fallback-2026-07-01';
    body.fallbacks = 'default';
  }
  const data = await aiFetch('anthropic', 'https://api.anthropic.com/v1/messages', {
    method: 'POST', headers, body: JSON.stringify(body),
  });
  if (data.stop_reason === 'refusal') throw new AiError('The AI declined to write this. Try rewording the demo context or hints.');
  if (data.stop_reason === 'max_tokens') throw new AiError('The AI ran out of room. Try fewer steps at once.');
  return (data.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('');
}

async function aiAnthropicModels(c) {
  const data = await aiFetch('anthropic', 'https://api.anthropic.com/v1/models?limit=100', {
    headers: aiAnthropicHeaders(c),
  });
  return (data.data || []).map((m) => ({ id: m.id, label: m.display_name || m.id }));
}

// ---------- OpenAI and OpenAI-compatible (local) ----------

async function aiOpenAiChat(provider, base, key, model, req) {
  const content = [{ type: 'text', text: req.user }];
  (req.images || []).forEach((img) => content.push(
    { type: 'text', text: img.label },
    { type: 'image_url', image_url: { url: `data:${img.mime};base64,${img.data}` } },
  ));
  const body = {
    model,
    messages: [{ role: 'system', content: req.system }, { role: 'user', content }],
  };
  // OpenAI's JSON mode. Local servers vary in what they accept, so they get
  // the instruction in the prompt only and a lenient parse.
  if (provider === 'openai') body.response_format = { type: 'json_object' };
  const headers = { 'content-type': 'application/json' };
  if (key) headers.authorization = `Bearer ${key}`;
  const data = await aiFetch(provider, `${base}/chat/completions`, {
    method: 'POST', headers, body: JSON.stringify(body),
  });
  const msg = data.choices && data.choices[0] && data.choices[0].message;
  if (msg && msg.refusal) throw new AiError(`The AI declined: ${msg.refusal}`);
  return (msg && msg.content) || '';
}

// The model list mixes in embeddings, speech, images and the rest; only chat
// models can write copy.
const AI_NOT_CHAT = /embed|tts|whisper|dall-e|davinci|babbage|moderation|image|audio|realtime|transcribe|search|computer-use/i;

async function aiOpenAiModels(provider, base, key) {
  const headers = {};
  if (key) headers.authorization = `Bearer ${key}`;
  const data = await aiFetch(provider, `${base}/models`, { headers });
  return (data.data || [])
    .filter((m) => provider !== 'openai' || !AI_NOT_CHAT.test(m.id))
    .map((m) => ({ id: m.id, label: m.id }))
    .sort((a, b) => a.id.localeCompare(b.id));
}

// ---------- Google Gemini ----------

async function aiGemini(c, req) {
  const parts = [{ text: req.user }];
  (req.images || []).forEach((img) => parts.push({ text: img.label }, { inlineData: { mimeType: img.mime, data: img.data } }));
  const body = {
    systemInstruction: { parts: [{ text: req.system }] },
    contents: [{ role: 'user', parts }],
    generationConfig: { responseMimeType: 'application/json' },
  };
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(c.model)}:generateContent`;
  const data = await aiFetch('gemini', url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-goog-api-key': c.key },
    body: JSON.stringify(body),
  });
  if (data.promptFeedback && data.promptFeedback.blockReason) {
    throw new AiError(`Gemini declined: ${data.promptFeedback.blockReason}`);
  }
  const cand = data.candidates && data.candidates[0];
  if (cand && cand.finishReason === 'SAFETY') throw new AiError('Gemini declined to write this.');
  return ((cand && cand.content && cand.content.parts) || []).map((p) => p.text || '').join('');
}

async function aiGeminiModels(c) {
  const data = await aiFetch('gemini', 'https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000', {
    headers: { 'x-goog-api-key': c.key },
  });
  return (data.models || [])
    .filter((m) => (m.supportedGenerationMethods || []).includes('generateContent'))
    .map((m) => ({ id: String(m.name || '').replace(/^models\//, ''), label: m.displayName || m.name }));
}

// ---------- one entry point per job ----------

async function aiListModels(s, provider) {
  const c = s[provider];
  if (provider === 'anthropic') return aiAnthropicModels(c);
  if (provider === 'openai') return aiOpenAiModels('openai', 'https://api.openai.com/v1', c.key);
  if (provider === 'gemini') return aiGeminiModels(c);
  return aiOpenAiModels('local', aiLocalBase(c.url), c.key);
}

async function aiComplete(s, req) {
  const c = s[s.provider];
  if (s.provider === 'anthropic') return aiAnthropic(c, req);
  if (s.provider === 'openai') return aiOpenAiChat('openai', 'https://api.openai.com/v1', c.key, c.model, req);
  if (s.provider === 'gemini') return aiGemini(c, req);
  return aiOpenAiChat('local', aiLocalBase(c.url), c.key, c.model, req);
}

// ---------- the copy-writing request ----------

// The instructions are in two parts. AI_INSTRUCTIONS is the writing
// guidance, which people can replace with their own in Settings (stored as
// `aiPrompt`; empty means this default). AI_REPLY_FORMAT is never editable:
// aiReadAnswer() depends on it, so an edited prompt can't break the reply.
const AI_INSTRUCTIONS = `You write the copy for a guided product demo built with Demo Training, a browser extension. Each step highlights one element or area of a web page. During the demo the audience sees the step's title and description in a small card beside it; only the presenter sees the private notes.

Write for the audience and the goal in the demo context.
- Title: 2 to 5 words.
- Description: 1 to 3 short sentences addressed to the audience, about why this part matters to them, not a tour of the interface.
- Private notes: brief, practical cues for the presenter, such as what to say, what to ask, what to connect to the background, what to watch out for. Put each question to ask or point not to miss on its own line starting with "[ ] "; the presenter ticks these off while talking. Keep any "[ ]" lines the presenter already wrote, as checklist lines.

The presenter may already have written some text for a step. Treat it as their intent: keep its meaning, tighten it, and aim it at the audience. A hint is an instruction from the presenter for that step; follow it. Do not invent product facts, numbers or claims that are not in the context, the step details or the images.

Write in the language the presenter uses in the demo context and their existing text. If it is unclear, use English.`;

const AI_REPLY_FORMAT = 'Reply with JSON only, in this shape: {"steps":[{"id":"...","title":"...","description":"...","notes":"..."}]}, with one entry for each step marked WRITE, using the same ids.';

// The full system prompt: the person's own instructions (or the default),
// then the reply format, always.
function aiSystemPrompt(custom) {
  const own = typeof custom === 'string' && custom.trim() ? custom.trim() : AI_INSTRUCTIONS;
  return `${own}\n\n${AI_REPLY_FORMAT}`;
}

const AI_SCHEMA = {
  type: 'object',
  properties: {
    steps: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          title: { type: 'string' },
          description: { type: 'string' },
          notes: { type: 'string' },
        },
        required: ['id', 'title', 'description', 'notes'],
        additionalProperties: false,
      },
    },
  },
  required: ['steps'],
  additionalProperties: false,
};

function aiPath(url) {
  try {
    const u = new URL(String(url).replace(/\*+$/, ''));
    return u.host + u.pathname + u.hash;
  } catch (e) {
    return url || '';
  }
}

// The request as the model reads it: the demo context, then every step in
// play order — all of them, so the copy reads as one story — with the ones to
// write marked. `live` holds what the page itself says about each step that is
// on the open page (its text, label, nearby heading).
function aiBuildUser(tour, live, writeIds, images = []) {
  const imaged = new Set(images.map((img) => img.id));
  const ctx = tour.aiContext || {};
  const lines = [];
  const field = (label, value) => { if (value && String(value).trim()) lines.push(`${label}: ${String(value).trim()}`); };
  lines.push('DEMO CONTEXT');
  field('Who it\'s for', ctx.audience);
  field('Goal', ctx.goal);
  field('About them', ctx.about);
  field('Tone', ctx.tone);
  if (ctx.background && ctx.background.trim()) {
    lines.push('Background (what led to this demo):');
    lines.push('"""');
    lines.push(ctx.background.trim());
    lines.push('"""');
  }
  if (lines.length === 1) lines.push('(none given — write for a general business audience)');
  lines.push('');
  lines.push(`TOUR: ${tour.name}`);
  if (live && live.page && live.page.title) lines.push(`Open page title: ${live.page.title}`);
  if (live && live.page && live.page.description) lines.push(`Open page description: ${live.page.description}`);
  lines.push('');
  lines.push('STEPS, in the order they play');
  const liveById = new Map(((live && live.steps) || []).map((s) => [s.id, s]));
  tour.steps.forEach((s, i) => {
    const write = writeIds.includes(s.id);
    lines.push(`Step ${i + 1}  id=${s.id}${write ? '  WRITE' : ''}`);
    lines.push(`  Page: ${aiPath(s.url)}`);
    const l = liveById.get(s.id);
    if (s.region) {
      lines.push(`  Highlights: an area of ${s.region.w}×${s.region.h} px${l && l.text ? ` containing: "${l.text}"` : ''}`);
    } else if (l && l.found) {
      const bits = [`<${l.tag}>`];
      if (l.text) bits.push(`"${l.text}"`);
      if (l.label) bits.push(`(label: ${l.label})`);
      if (l.heading) bits.push(`(in section: ${l.heading})`);
      lines.push(`  Highlights: ${bits.join(' ')}`);
    } else if (s.matchText) {
      lines.push(`  Highlights: an element reading "${s.matchText}"`);
    }
    lines.push(`  Current title: ${s.title || '(blank)'}`);
    lines.push(`  Current description: ${s.body ? s.body : '(blank)'}`);
    lines.push(`  Current private notes: ${s.notes ? s.notes : '(blank)'}`);
    if (s.aiHint && s.aiHint.trim()) lines.push(`  Hint from the presenter: ${s.aiHint.trim()}`);
    if (imaged.has(s.id)) lines.push(`  Image: attached, labelled "${aiImageLabel(i + 1)}"`);
  });
  lines.push('');
  lines.push(writeIds.length === 1
    ? 'Write the title, description and private notes for the one step marked WRITE.'
    : `Write the title, description and private notes for the ${writeIds.length} steps marked WRITE.`);
  return lines.join('\n');
}

// Models sometimes wrap JSON in a code fence or a sentence; take the outermost
// object rather than failing on the wrapping.
function aiParseJson(text) {
  const t = String(text || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
  try { return JSON.parse(t); } catch (e) { /* fall through */ }
  const a = t.indexOf('{');
  const b = t.lastIndexOf('}');
  if (a !== -1 && b > a) {
    try { return JSON.parse(t.slice(a, b + 1)); } catch (e) { /* fall through */ }
  }
  throw new AiError('The AI\'s answer couldn\'t be read. Try again.');
}

// The answer as {stepId: {title, body, notes}} for the steps the model
// answered — only ids that were asked for, only strings.
function aiReadAnswer(text, writeIds) {
  const data = aiParseJson(text);
  const want = new Set(writeIds);
  const out = {};
  ((data && data.steps) || []).forEach((r) => {
    if (!r || !want.has(r.id)) return;
    const str = (v) => (typeof v === 'string' ? v.trim() : '');
    out[r.id] = { title: str(r.title), body: str(r.description), notes: str(r.notes) };
  });
  if (!Object.keys(out).length) throw new AiError('The AI didn\'t return any steps. Try again.');
  return out;
}

// Ask for copy for `writeIds`, with the step images (aiLoadStepImages).
async function aiWriteSteps(settings, tour, live, writeIds, images = [], instructions = '') {
  const text = await aiComplete(settings, {
    system: aiSystemPrompt(instructions),
    user: aiBuildUser(tour, live, writeIds, images),
    schema: AI_SCHEMA,
    images,
  });
  return aiReadAnswer(text, writeIds);
}

// ---------- copy & paste into any chat AI ----------

// The same request, as one message to paste: plain text for apps that only
// take text, and HTML with the images inline for apps that take a rich paste
// (as copying from a Google Doc does).
function aiChatPayload(tour, live, writeIds, images, instructions = '') {
  const text = [
    aiSystemPrompt(instructions),
    '',
    'Reply with only the JSON, in one code block, so it can be copied in one go.',
    '',
    aiBuildUser(tour, live, writeIds, images),
  ].join('\n');
  const escHtml = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const html = `<div>${escHtml(text).split('\n').join('<br>')}</div>${images.map((img) =>
    `<p><b>${escHtml(img.label)}</b></p><p><img src="${img.dataUrl}" alt="${escHtml(img.label)}"></p>`).join('')}`;
  return { text, html };
}

// ---------- step images ----------

const AI_IMAGE_MAX = 1024; // longest side; plenty to read a chart, small to send
const AI_IMAGE_LIMIT = 10;

function aiImageLabel(n) {
  return `Step ${n} image`;
}

function aiBlobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}

async function aiDrawImage(blob, type) {
  const bmp = await createImageBitmap(blob);
  const scale = Math.min(1, AI_IMAGE_MAX / Math.max(bmp.width, bmp.height));
  const w = Math.max(1, Math.round(bmp.width * scale));
  const h = Math.max(1, Math.round(bmp.height * scale));
  const canvas = new OffscreenCanvas(w, h);
  const g = canvas.getContext('2d');
  g.fillStyle = '#fff'; // transparent PNGs would turn black as JPEG
  g.fillRect(0, 0, w, h);
  g.drawImage(bmp, 0, 0, w, h);
  bmp.close();
  return canvas.convertToBlob(type === 'image/png' ? { type } : { type: 'image/jpeg', quality: 0.85 });
}

// Found on the page (content/player.js STEP_IMAGES) → fetched by the
// extension, which may read any site's images, and shrunk. An image that
// won't load or decode (some SVGs, expired links) is skipped, not an error.
async function aiLoadStepImages(found, tour) {
  const out = [];
  let skipped = 0;
  for (const f of found.slice(0, AI_IMAGE_LIMIT)) {
    const n = tour.steps.findIndex((s) => s.id === f.id) + 1;
    if (!n) continue;
    try {
      const resp = await fetch(f.dataUrl || f.src, { credentials: 'include' });
      if (!resp.ok) throw new Error(resp.status);
      const blob = await aiDrawImage(await resp.blob());
      const dataUrl = await aiBlobToDataUrl(blob);
      out.push({ id: f.id, label: aiImageLabel(n), mime: 'image/jpeg', data: dataUrl.split(',')[1], dataUrl });
    } catch (e) {
      skipped++;
    }
  }
  return { images: out, skipped: skipped + Math.max(0, found.length - AI_IMAGE_LIMIT) };
}

// Clipboard images must be PNG.
async function aiImagePng(dataUrl) {
  return aiDrawImage(await (await fetch(dataUrl)).blob(), 'image/png');
}
