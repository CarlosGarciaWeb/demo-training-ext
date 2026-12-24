// Demo Training — build and play guided tooltip tours on any website.
// Copyright (C) 2026 Carlos Garcia. Business Source License 1.1: free for
// personal, educational and nonprofit use; see the LICENSE file for the terms.
// SPDX-License-Identifier: BUSL-1.1

// Demo Training — side panel builder UI.
// Tour/step CRUD backed by chrome.storage.local, element-picker integration,
// drag-and-drop reordering, playback control, JSON export/import.

const app = document.getElementById('app');
const modal = document.getElementById('modal');

const state = {
  tours: {},
  view: { name: 'list' }, // {name:'list'} | {name:'tour', tourId}
  editingStepId: null,
  // null when idle, 'new' while picking for a new step, or a stepId for re-pick
  pickTarget: null,
  showAll: true, // defaults on at install; a deliberate deselect is remembered
  tagFilter: [], // tag names; a tour must carry all of them to show
  activeUrl: '',
  notice: '',
  noticeAction: null, // {label, onClick} rendered as a button inside the notice
  showHelp: false,
  showSettings: false, // the Settings card is open
  // Practice run: rehearse with the notes in view, looping steps from..to
  // (1-based, as typed; to=null means the last step). Not persisted: it's
  // chosen per sitting, like Private mode.
  practice: { on: false, from: 1, to: null },
  practiceRun: null, // private mode's running loop: {from, to, round}, 0-based
  checks: {}, // stepId -> [true/false per checklist line], for this run only
  checksRound: 0, // the practice round those ticks belong to
  // Settings (all persisted in chrome.storage.local; see renderSettings):
  colorLabels: {}, // hex -> {name, tag}: what the presenter calls each step colour
  playMode: 'public', // what Play starts: 'public' tooltips or 'private' mode
  onOpen: 'none', // opening a tour also: 'none' | 'overview' | 'private' (starts it)
  stepArrows: true, // public playback draws an arrow from step to step
  practiceDefault: false, // tours open with Practice run already ticked
  aiPrompt: '', // the person's own AI instructions; '' = the default (AI_INSTRUCTIONS)
  aiPromptRestoreAsk: false, // Settings is asking whether to restore the default
  callHelper: null, // {id, url} when the Call Helper extension answers; see syncCallHelper
  chSlot: true, // show Call Helper in a strip at the bottom of this panel; persisted
  chOpen: false, // that strip opened up to half the panel; persisted
  privateMode: false,
  autoNavigate: true, // open each step's page during playback; persisted
  privateStepIndex: -1, // which step the mouse is nearest to
  privateHighlight: true, // ring the current step on the page in private mode; persisted
  privateStale: false, // the page's script predates the ring — the extension needs a reload
  privateLocked: false, // private mode: the mouse no longer changes the step (a page click or the lock button)
  presenterEditing: null, // step id being edited from the presenter view
  presenterJumpOpen: false, // "Jump to step" list expanded in the presenter view
  editOnPage: true, // show the editing card on the page, not just the box; persisted
  pageEditor: null, // {tabId, stepId, card} — what the page is showing for the open step
  overview: false, // every step on this page boxed, numbered and linked by arrows
  ai: null, // AI settings (sidepanel/ai.js); loaded at init
  showAi: false, // AI settings view open
  aiWork: null, // working copy of AI settings while that view is open
  aiModels: {}, // provider -> [{id, label}] once loaded from the provider
  aiStatus: '', // last result of "Load models" in AI settings
  aiBusy: null, // 'tour' or a stepId while the AI is writing
  aiDrafts: {}, // stepId -> {title?, body?, notes?}: suggestions waiting for a decision
  aiReview: false, // the whole-tour suggestions list is open
  aiContextOpen: false, // the Demo context section is expanded
  // No-key mode: the request waiting to be copied into a chat AI, and the
  // answer pasted back. {tourId, ids, scope, text, html, images, skipped,
  // copied, answer, error} or null.
  aiChat: null,
  overviewTab: null, // tab id the overview was last sent to
  overviewSent: '', // exactly what was sent, so unchanged renders don't redraw the page
  newStepGroupId: null, // group a freshly-picked step should join (from "+ Add step" inside a group)
  license: null, // {key, name, valid} once verified locally, null when unlicensed
  firstUsedAt: 0, // epoch ms of the first panel open; the support note waits SUPPORT.showAfterDays from here
  supportDismissed: false, // "Not now" on the support note — this panel session only, never persisted
  folders: [], // ordered [{id, name, collapsed}] for the tours list; mirrors tour.groups
  search: '', // live tour-list query. NOT persisted — it's a gesture, not a setting
  schemaAhead: false, // store was written by a newer SCHEMA_VERSION than we know
  lastDeleted: null, // {tourId, step, index} — the one step "Undo" can bring back
  // Quick jumps while presenting. jumpStack: where each jump came from, so
  // "Back to step N" returns there ({tourId, index}). jumpAsk: the confirm
  // being shown ({tourId, from, to, label}); peek=true once "Show notes" is hit.
  jumpStack: [],
  jumpAsk: null,
};

// Line icons for the panel's chrome. Inline so the panel loads nothing
// remote, and stroked with currentColor so they take each button's colour.
const ICON = {
  play: '<svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7 4.5v15a1 1 0 0 0 1.5.86l12.5-7.5a1 1 0 0 0 0-1.72L8.5 3.64A1 1 0 0 0 7 4.5z"/></svg>',
  copy: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1"/></svg>',
  trash: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/></svg>',
  folderPlus: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M12 10v6M9 13h6"/></svg>',
  search: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>',
  plus: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
};

// Step colours. The audience sees them (ring, tooltip edge, Next button), so
// they're a cue as much as a label: people decide what each one means. Blue is
// the default and is stored as no colour at all.
const STEP_COLORS = [
  { name: 'Blue', hex: '#4f8ef7' },
  { name: 'Green', hex: '#16a34a' },
  { name: 'Amber', hex: '#f59e0b' },
  { name: 'Red', hex: '#ef4444' },
  { name: 'Purple', hex: '#8b5cf6' },
  { name: 'Pink', hex: '#ec4899' },
  { name: 'Teal', hex: '#14b8a6' },
  { name: 'Slate', hex: '#64748b' },
];
function stepColor(step) {
  const c = step && step.color;
  return typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c) ? c : STEP_COLORS[0].hex;
}

// What the presenter calls a colour (Settings → Step colours): a name of
// their own, or the palette's, plus an optional tag ("wow moment").
function colorInfo(hex) {
  const base = STEP_COLORS.find((c) => c.hex === hex);
  const own = state.colorLabels[hex] || {};
  const name = (own.name || '').trim();
  const tag = (own.tag || '').trim();
  return { name: name || (base ? base.name : hex), tag, custom: !!(name || tag) };
}
function colorTitle(hex) {
  const c = colorInfo(hex);
  return c.tag ? `${c.name} — ${c.tag}` : c.name;
}
// A reminder of what this step's colour means, for the presenter only. Only
// for colours someone has named or tagged: the plain palette says nothing.
// The loop a practice run covers, 0-based and inside the tour, or null when
// practice is off.
function practiceSpan(tour) {
  if (!state.practice.on || !tour || !tour.steps.length) return null;
  const last = tour.steps.length - 1;
  const from = Math.min(Math.max(0, (parseInt(state.practice.from, 10) || 1) - 1), last);
  const toRaw = state.practice.to == null ? last : (parseInt(state.practice.to, 10) || 1) - 1;
  const to = Math.min(Math.max(from, toRaw), last);
  return { from, to };
}

// Notes as the presenter reads them: plain lines as written, and lines
// starting with "[ ]" (or "- [ ]") as a checklist to tick while talking, so
// nothing you meant to say or ask gets missed. Ticks last for this run.
const CHECK_LINE = /^\s*(?:[-*]\s*)?\[([ xX]?)\]\s+(.*)$/;

// Practice for memorising: round 1 shows the notes whole; each round after
// blanks out more words, different ones every round (a hash of step, line,
// word and round picks them, so a redraw doesn't reshuffle). Short words
// stay so the sentence keeps its shape. Click a blank to peek. Same rule as
// clozeHtml() in content/player.js; keep the two in step.
const HIDE_SHARE = [0, 0, 0.3, 0.5, 0.7, 0.85];
function hideShare(round) {
  return HIDE_SHARE[Math.min(Math.max(round | 0, 0), HIDE_SHARE.length - 1)];
}
function hash32(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  // Final mix: FNV alone barely moves the top bits for inputs that differ
  // only at the end, and those are the bits the hide/show test reads.
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}
function clozeHtml(text, seed, round) {
  const share = hideShare(round);
  if (!share) return esc(text);
  return text.split(/(\s+)/).map((tok, i) => {
    const m = tok.match(/^([^\p{L}\p{N}]*)([\p{L}\p{N}'\u2019-]{3,})([^\p{L}\p{N}]*)$/u);
    if (!m || hash32(`${seed}|${round}|${i}`) / 4294967296 >= share) return esc(tok);
    return `${esc(m[1])}<span class="cloze" title="Click to peek">${esc(m[2])}</span>${esc(m[3])}`;
  }).join('');
}

// `round`: the practice round, or 0 when not practising (nothing hidden).
function notesHtml(step, round = 0) {
  if (!step.notes || !step.notes.trim()) {
    return '<div class="presenter-notes-empty">No private notes for this step.</div>';
  }
  const ticks = state.checks[step.id] || [];
  const out = [];
  let text = [];
  let n = 0, done = 0;
  const flush = () => {
    if (text.length) out.push(`<div class="notes-text">${text.join('\n')}</div>`);
    text = [];
  };
  step.notes.split('\n').forEach((line, li) => {
    const seed = `${step.id}|${li}`;
    const m = line.match(CHECK_LINE);
    if (!m) { text.push(clozeHtml(line, seed, round)); return; }
    flush();
    const on = typeof ticks[n] === 'boolean' ? ticks[n] : !!m[1].trim();
    if (on) done++;
    out.push(`<label class="check-item"><input type="checkbox" data-step="${esc(step.id)}" data-i="${n}" ${on ? 'checked' : ''} /><span>${clozeHtml(m[2], seed, round)}</span></label>`);
    n++;
  });
  flush();
  const tally = n ? `<div class="check-tally" data-step="${esc(step.id)}">${done} of ${n} done</div>` : '';
  const share = hideShare(round);
  const memo = share
    ? `<div class="cloze-bar"><span>Round ${round}: about ${Math.round(share * 100)}% hidden. Click a blank to peek.</span>`
      + '<button type="button" class="cloze-hint" title="Show one more hidden word">Hint</button>'
      + '<button type="button" class="cloze-all">Show all</button></div>'
    : '';
  return `<div class="presenter-notes">${out.join('')}${tally}${memo}</div>`;
}

// The ticks also live in session storage (background.js, TICKS_KEY) so
// Call Helper sees them, and can tick a line when it hears it said.
function saveChecks() {
  chrome.storage.session.set({ checkTicks: state.checks });
}
function setChecks(ticks) {
  state.checks = ticks;
  saveChecks();
}

// A tick from elsewhere (Call Helper): set the boxes and tallies in place.
function applyChecks(ticks) {
  state.checks = ticks && typeof ticks === 'object' ? ticks : {};
  document.querySelectorAll('.check-item input[data-step]').forEach((box) => {
    const v = (state.checks[box.dataset.step] || [])[Number(box.dataset.i)];
    if (typeof v === 'boolean') box.checked = v;
  });
  document.querySelectorAll('.check-tally[data-step]').forEach((tally) => {
    const all = document.querySelectorAll(`.check-item input[data-step="${CSS.escape(tally.dataset.step)}"]`);
    tally.textContent = `${[...all].filter((b) => b.checked).length} of ${all.length} done`;
  });
}

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'session' || !changes.checkTicks) return;
  const next = changes.checkTicks.newValue || {};
  if (JSON.stringify(next) !== JSON.stringify(state.checks)) applyChecks(next);
});

// Ticking updates the tally in place: a redraw would jump the panel.
function wireChecks(root) {
  // Peeking at a blank must not also tick the checklist box it sits in.
  // Hint uncovers the next blank in reading order; Show all flips them all.
  root.addEventListener('click', (e) => {
    const box = e.target.closest('.presenter-notes');
    if (!box) return;
    const gaps = [...box.querySelectorAll('.cloze')];
    const allBtn = box.querySelector('.cloze-all');
    const syncAll = () => {
      if (allBtn) allBtn.textContent = gaps.every((g) => g.classList.contains('peek')) ? 'Hide again' : 'Show all';
    };
    if (e.target.closest('.cloze-hint')) {
      const next = gaps.find((g) => !g.classList.contains('peek'));
      if (next) next.classList.add('peek');
    } else if (e.target.closest('.cloze-all')) {
      const show = !gaps.every((g) => g.classList.contains('peek'));
      gaps.forEach((g) => g.classList.toggle('peek', show));
    } else {
      const gap = e.target.closest('.cloze');
      if (!gap) return;
      e.preventDefault();
      gap.classList.toggle('peek');
    }
    syncAll();
  });
  root.querySelectorAll('.check-item input').forEach((box) => {
    box.addEventListener('change', () => {
      const id = box.dataset.step;
      const list = state.checks[id] || (state.checks[id] = []);
      list[Number(box.dataset.i)] = box.checked;
      saveChecks();
      const all = root.querySelectorAll(`.check-item input[data-step="${CSS.escape(id)}"]`);
      const tally = root.querySelector(`.check-tally[data-step="${CSS.escape(id)}"]`);
      if (tally) tally.textContent = `${[...all].filter((b) => b.checked).length} of ${all.length} done`;
    });
  });
}

// Practice: back to the first step of the loop at round 1, notes whole.
function restartLoopButton(onClick) {
  const btn = document.createElement('button');
  btn.className = 'restart-loop';
  btn.textContent = '\u21BA Restart loop';
  btn.title = 'Back to the first step of the loop, round 1, with the notes shown whole';
  btn.addEventListener('click', onClick);
  return btn;
}

function colorChipHtml(step) {
  const hex = stepColor(step);
  if (!colorInfo(hex).custom) return '';
  return `<div class="presenter-color" style="--acc:${hex}"><span class="dot"></span>${esc(colorTitle(hex))}</div>`;
}

const uid = () =>
  crypto.randomUUID ? crypto.randomUUID() : `id-${Date.now()}-${Math.random().toString(36).slice(2)}`;

// v1 = implicit (no version key): pre-folders. groups/tags/matchText all arrived
//      silently and are absorbed by the tolerant accessors, not by version.
// v2 = folders: top-level `folders` array + tour.folderId + tour.order.
const SCHEMA_VERSION = 2;

function esc(s) {
  const div = document.createElement('div');
  div.textContent = s ?? '';
  return div.innerHTML;
}

function setNotice(text, action = null) {
  state.notice = text;
  state.noticeAction = action;
}

function shortPath(url) {
  try {
    const u = new URL(url);
    return u.pathname + u.hash;
  } catch (e) {
    return url;
  }
}

async function loadStore() {
  const { tours, folders, schemaVersion } =
    await chrome.storage.local.get(['tours', 'folders', 'schemaVersion']);
  state.tours = tours || {};
  state.folders = Array.isArray(folders) ? folders : [];
  const from = schemaVersion || 1;
  if (from < SCHEMA_VERSION) await migrateStore(from);
  // Data from a newer build: load it anyway. Refusing would cost the user
  // access to their own tours, and unknown fields are inert here.
  else if (from > SCHEMA_VERSION) state.schemaAhead = true;
}

// Idempotent ladder. Each rung must be safe to re-run and safe to interrupt.
// Rule for future rungs: if one ever has to rewrite `tours`, write `tours` and
// the bumped version in a SINGLE set() so a crash can't leave the shape and the
// version disagreeing.
async function migrateStore(from) {
  try {
    if (from < 2) {
      // Nothing to move. Absent tour.folderId already means unfiled, absent
      // `folders` means none, and absent tour.order falls back to -createdAt.
      // We're only claiming the version stamp so later migrations don't have to
      // sniff shapes the way groups/tags/matchText force us to today.
      if (!Array.isArray(state.folders)) state.folders = [];
    }
    await chrome.storage.local.set({
      schemaVersion: SCHEMA_VERSION,
      folders: state.folders,
    });
  } catch (e) {
    // Degrade to "no folders" rather than a blank panel.
    state.folders = [];
    setNotice('Could not finish upgrading your saved data — folders may not work until you reload.');
  }
}

// A rejected write is silent otherwise: most callers don't await these, so the
// user sees a save that never happened.
async function saveTours() {
  try {
    rememberOwnWrite(state.tours);
    await chrome.storage.local.set({ tours: state.tours });
  } catch (e) {
    setNotice('Could not save — browser storage may be full.');
    render();
  }
}

async function saveFolders() {
  try {
    await chrome.storage.local.set({ folders: state.folders });
  } catch (e) {
    setNotice('Could not save folders — browser storage may be full.');
    render();
  }
}

// One set() for actions touching both, so it's a single operation that fires a
// single onChanged rather than two renders. Folders are written in the same
// call as tours, so a tour can never point at a folder that wasn't persisted.
async function saveStore() {
  try {
    await chrome.storage.local.set({ tours: state.tours, folders: state.folders });
  } catch (e) {
    setNotice('Could not save — browser storage may be full.');
    render();
  }
}

// ---------- editing on the page ----------
// While a step is open in the editor, the page shows its box and an editing
// card. Both sides save as you type, so every keystroke writes storage, and
// every write comes back through storage.onChanged — which normally re-renders
// the whole panel and would yank the cursor out of the field you're typing in.
// So the panel remembers what it just wrote and ignores its own echo.
// Compared with keys in sorted order: chrome.storage hands objects back with
// their keys sorted, so a tour built here as {id, name, createdAt, …} comes
// back as {createdAt, …, id, name} and a plain JSON.stringify would never
// recognise it as the same save.
function canonicalJson(value) {
  return JSON.stringify(value, (key, v) => (v && typeof v === 'object' && !Array.isArray(v)
    ? Object.keys(v).sort().reduce((o, k) => { o[k] = v[k]; return o; }, {})
    : v));
}
const ownTourWrites = [];
function rememberOwnWrite(tours) {
  ownTourWrites.push(canonicalJson(tours));
  if (ownTourWrites.length > 10) ownTourWrites.shift();
}
function isOwnWrite(tours) {
  const i = ownTourWrites.indexOf(canonicalJson(tours));
  if (i === -1) return false;
  ownTourWrites.splice(0, i + 1);
  return true;
}

let saveTimer = null;
function scheduleSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    saveTimer = null;
    saveTours();
  }, 300);
}
async function flushSave() {
  if (!saveTimer) return;
  clearTimeout(saveTimer);
  saveTimer = null;
  await saveTours();
}

function findStep(stepId) {
  return currentTour()?.steps.find((s) => s.id === stepId) || null;
}

function pushToPage(stepId, fields) {
  const pe = state.pageEditor;
  if (!pe || pe.stepId !== stepId) return;
  chrome.tabs.sendMessage(pe.tabId, { type: 'EDITOR_UPDATE', stepId, fields }).catch(() => {});
}

function setPageHint(html) {
  const el = document.getElementById('page-hint');
  if (el) el.innerHTML = html;
}

// Make the page match the editor: the open step's box and card when its page
// is the one in front of you, nothing otherwise. Runs after every render, so
// it compares with what it last sent and only messages the tab on a change.
// Calls are chained so two renders in a row can't race each other.
let syncChain = Promise.resolve();
function syncPageEditor(opts) {
  syncChain = syncChain.then(() => doSyncPageEditor(opts || {})).catch(() => {});
  return syncChain;
}
async function doSyncPageEditor({ force = false }) {
  const tour = currentTour();
  const step = state.view.name === 'tour' && !state.pickTarget && state.editingStepId
    ? findStep(state.editingStepId) : null;
  const tab = step ? await getActiveTab() : null;
  const here = !!(step && isWebPage(tab) && urlMatches(step.url, tab.url));
  const want = here ? { tabId: tab.id, stepId: step.id, card: state.editOnPage } : null;
  const have = state.pageEditor;
  if (!force && JSON.stringify(want) === JSON.stringify(have)) return;

  if (have && (!want || have.tabId !== want.tabId)) {
    try { await chrome.tabs.sendMessage(have.tabId, { type: 'END_EDIT' }); } catch (e) { /* tab gone */ }
  }
  state.pageEditor = want;
  if (!want) return;
  try {
    const resp = await sendToTabWithInjection(want.tabId, {
      type: 'EDIT_STEP',
      step,
      stepIndex: tour.steps.indexOf(step),
      totalSteps: tour.steps.length,
      tourName: tour.name,
      showCard: want.card,
      ai: pageAiState(step.id),
    });
    // A copy of the page script from before an extension update answers
    // without `editor`, and can't draw the card.
    if (!resp || !resp.editor) throw new Error('stale page script');
    setPageHint('');
  } catch (e) {
    state.pageEditor = null;
    setPageHint("Couldn't show this step on the page — reload the page and it will appear.");
  }
}

// The overview: every step of this tour whose page is the one in front of
// you, sent as one batch. The page draws boxes, cards and arrows from it.
// Hidden while picking (its cards would be pickable) and never sent during a
// tour — playTour clears it first.
function syncOverview(opts) {
  syncChain = syncChain.then(() => doSyncOverview(opts || {})).catch(() => {});
  return syncChain;
}
async function doSyncOverview({ force = false }) {
  const tour = currentTour();
  const on = state.overview && state.view.name === 'tour' && tour && !state.pickTarget;
  const tab = on ? await getActiveTab() : null;
  let want = null;
  if (on && isWebPage(tab)) {
    const steps = tour.steps
      .map((s, index) => ({ s, index }))
      .filter(({ s }) => urlMatches(s.url, tab.url))
      // What the page needs to find and label each step — not the private
      // notes, which the small cards don't show.
      .map(({ s, index }) => ({
        id: s.id, index, title: s.title, body: s.body, placement: s.placement, url: s.url,
        selector: s.selector, fallbackSelector: s.fallbackSelector, matchText: s.matchText,
        region: s.region, color: s.color,
      }));
    want = {
      tabId: tab.id,
      msg: { type: 'SHOW_OVERVIEW', steps, total: tour.steps.length, editingStepId: state.editingStepId },
    };
  }
  const key = want ? JSON.stringify(want) : '';
  if (!force && key === state.overviewSent) return;
  const prev = state.overviewTab;
  if (prev != null && (!want || prev !== want.tabId)) {
    try { await chrome.tabs.sendMessage(prev, { type: 'HIDE_OVERVIEW' }); } catch (e) { /* tab gone */ }
  }
  state.overviewSent = key;
  state.overviewTab = want ? want.tabId : null;
  if (!want) return;
  try {
    const resp = await sendToTabWithInjection(want.tabId, want.msg);
    if (!resp || !resp.overview) throw new Error('stale page script');
  } catch (e) {
    state.overviewSent = '';
    state.overviewTab = null;
  }
}

// Leaving the editor, by any route: keep what was typed, then clear the page.
async function finishEditing() {
  const step = findStep(state.editingStepId);
  if (step && !String(step.title || '').trim()) step.title = 'Untitled step';
  state.editingStepId = null;
  clearTimeout(saveTimer);
  saveTimer = null;
  await saveTours();
  render();
}

// Keystrokes from the editing card on the page.
function onEditorInput(msg) {
  if (state.editingStepId !== msg.stepId) return;
  const step = findStep(msg.stepId);
  const ids = {
    title: 'edit-title', body: 'edit-body', notes: 'edit-notes', placement: 'edit-placement', aiHint: 'edit-ai-hint',
  };
  if (!step || !ids[msg.field]) return;
  step[msg.field] = String(msg.value ?? '');
  const input = document.getElementById(ids[msg.field]);
  if (input && document.activeElement !== input) input.value = step[msg.field];
  scheduleSave();
}

// ---------- writing with AI ----------
// The user's own AI writes step copy when asked (providers: sidepanel/ai.js).
// What it writes never lands by itself: it waits as a draft — under each field
// in the step editor and on the page card, and in a review list for the whole
// tour — until the user keeps or drops it.

function aiReady() {
  return aiIsReady(state.ai);
}

const DRAFT_FIELDS = ['title', 'body', 'notes'];
const DRAFT_LABEL = { title: 'Title', body: 'Description', notes: 'Private notes' };

// What the page itself says about the steps on the open tab — their text,
// labels, nearby headings — so the AI knows what each step points at. Steps
// on other pages go with what was stored when they were picked.
async function collectLiveContext(tour) {
  const tab = await getActiveTab();
  if (!isWebPage(tab)) return null;
  const steps = tour.steps
    .filter((s) => urlMatches(s.url, tab.url))
    .map((s) => ({
      id: s.id, url: s.url, selector: s.selector, fallbackSelector: s.fallbackSelector,
      matchText: s.matchText, region: s.region,
    }));
  const fallback = { page: { title: tab.title || '' }, steps: [] };
  if (!steps.length) return fallback;
  try {
    const resp = await sendToTabWithInjection(tab.id, { type: 'STEP_CONTEXT', steps });
    if (resp && resp.ok) return resp;
  } catch (e) { /* page unreachable: write from the stored data */ }
  return fallback;
}

// The pictures, charts and canvases the steps on the open tab already point
// at, ready to send (sidepanel/ai.js). Steps on other pages go without.
async function collectStepImages(tour) {
  const none = { images: [], skipped: 0 };
  const tab = await getActiveTab();
  if (!isWebPage(tab)) return none;
  const steps = tour.steps
    .filter((s) => urlMatches(s.url, tab.url))
    .map((s) => ({
      id: s.id, url: s.url, selector: s.selector, fallbackSelector: s.fallbackSelector,
      matchText: s.matchText, region: s.region,
    }));
  if (!steps.length) return none;
  try {
    const resp = await sendToTabWithInjection(tab.id, { type: 'STEP_IMAGES', steps });
    if (resp && resp.ok && resp.images.length) return await aiLoadStepImages(resp.images, tour);
  } catch (e) { /* page unreachable: write from text alone */ }
  return none;
}

// Turn an answer into drafts. Returns false when there was nothing to change.
function applyAiResult(result, scope) {
  let any = false;
  Object.keys(result).forEach((id) => {
    const step = findStep(id);
    if (!step) return;
    const draft = {};
    DRAFT_FIELDS.forEach((f) => {
      const v = result[id][f];
      // Only what would change; an identical suggestion is noise.
      if (v && v !== String(step[f] || '').trim()) draft[f] = v;
    });
    if (Object.keys(draft).length) {
      state.aiDrafts[id] = Object.assign(state.aiDrafts[id] || {}, draft);
      any = true;
    }
  });
  if (scope === 'tour' && any) state.aiReview = true;
  if (!any) setNotice('The AI had nothing to change.');
  return any;
}

// `scope` is 'tour' for Write all, or the stepId for one step.
async function runAiWrite(tour, ids, scope) {
  if (!aiReady() || state.aiBusy || !tour || !ids.length) return;
  await flushSave();
  state.aiBusy = scope;
  setNotice('');
  render();
  pushAiToPage();
  try {
    const live = await collectLiveContext(tour);
    const { images, skipped } = await collectStepImages(tour);
    if (state.ai.provider === 'chat') {
      const { text, html } = aiChatPayload(tour, live, ids, images, state.aiPrompt);
      state.aiChat = { tourId: tour.id, ids, scope, text, html, images, skipped, copied: false, answer: '', error: '' };
      return;
    }
    applyAiResult(await aiWriteSteps(state.ai, tour, live, ids, images, state.aiPrompt), scope);
  } catch (e) {
    setNotice(e instanceof AiError ? e.message : `The AI request failed: ${e.message}`);
  } finally {
    state.aiBusy = null;
    render();
    pushAiToPage();
  }
}

function dropDraft(stepId, field) {
  const d = state.aiDrafts[stepId];
  if (!d) return;
  delete d[field];
  if (!Object.keys(d).length) delete state.aiDrafts[stepId];
  if (!Object.keys(state.aiDrafts).length) state.aiReview = false;
}

function keepDraft(stepId, field) {
  const d = state.aiDrafts[stepId];
  const step = findStep(stepId);
  if (!d || !step || !(field in d)) return false;
  step[field] = d[field];
  dropDraft(stepId, field);
  pushToPage(stepId, { [field]: step[field] });
  return true;
}

async function decideDraft(stepId, field, keep) {
  if (keep) {
    if (keepDraft(stepId, field)) await saveTours();
  } else {
    dropDraft(stepId, field);
  }
  render();
  pushAiToPage();
}

async function applyAllDrafts() {
  let changed = false;
  Object.keys(state.aiDrafts).forEach((id) => {
    Object.keys(state.aiDrafts[id] || {}).forEach((f) => { changed = keepDraft(id, f) || changed; });
  });
  state.aiDrafts = {};
  state.aiReview = false;
  if (changed) await saveTours();
  render();
  pushAiToPage();
}

function discardAllDrafts() {
  state.aiDrafts = {};
  state.aiReview = false;
  render();
  pushAiToPage();
}

// What the page card needs for the step it's showing.
function pageAiState(stepId) {
  return {
    ready: aiReady(),
    busy: state.aiBusy === stepId || state.aiBusy === 'tour',
    drafts: state.aiDrafts[stepId] || {},
  };
}

function pushAiToPage() {
  const pe = state.pageEditor;
  if (!pe) return;
  chrome.tabs.sendMessage(pe.tabId, { type: 'EDITOR_AI', stepId: pe.stepId, ai: pageAiState(pe.stepId) })
    .catch(() => {});
}

function draftHtml(stepId, field) {
  const d = state.aiDrafts[stepId];
  if (!d || !(field in d)) return '';
  return `
    <div class="ai-draft">
      <div class="ai-draft-label">✨ Suggested</div>
      <div class="ai-draft-text">${esc(d[field])}</div>
      <div class="ai-draft-actions">
        <button class="ai-keep" data-step="${esc(stepId)}" data-field="${field}">Use</button>
        <button class="ai-drop" data-step="${esc(stepId)}" data-field="${field}">Dismiss</button>
      </div>
    </div>`;
}

function wireDraftButtons(root) {
  root.querySelectorAll('.ai-keep, .ai-drop').forEach((b) => {
    b.addEventListener('click', () => decideDraft(b.dataset.step, b.dataset.field, b.classList.contains('ai-keep')));
  });
}

// Above the steps: the demo context the AI writes for, or an invitation to
// connect one.
function renderAiContext(tour) {
  const wrap = document.createElement('div');
  wrap.className = 'ai-context';
  if (!aiReady()) {
    wrap.innerHTML = `<div class="ai-callout">✨ Let AI write the descriptions and notes for this demo.
      <a id="ai-setup">Connect an AI</a>, or <a id="ai-chat-mode">use any chat AI without a key</a></div>`;
    wrap.querySelector('#ai-setup').addEventListener('click', openAiSettings);
    wrap.querySelector('#ai-chat-mode').addEventListener('click', async () => {
      state.ai = Object.assign(state.ai || aiBlankSettings(), { provider: 'chat' });
      await aiSaveSettings(state.ai);
      setNotice('✨ No key needed: press ✨ Write, copy, and paste into your chat AI.');
      render();
    });
    return wrap;
  }
  const ctx = tour.aiContext || {};
  const keys = ['audience', 'goal', 'about', 'background', 'tone'];
  const filled = keys.filter((k) => String(ctx[k] || '').trim()).length;
  const toggle = document.createElement('button');
  toggle.className = 'ai-context-toggle';
  toggle.textContent = `${state.aiContextOpen ? '▾' : '▸'} Demo context for the AI${
    filled ? ` · ${filled} of 5 filled` : ' · tell it who this is for'}`;
  toggle.addEventListener('click', () => {
    state.aiContextOpen = !state.aiContextOpen;
    render();
  });
  wrap.appendChild(toggle);
  if (!state.aiContextOpen) return wrap;
  const body = document.createElement('div');
  body.className = 'ai-context-body';
  body.innerHTML = `
    <label for="ctx-audience">Who it's for</label>
    <input id="ctx-audience" type="text" placeholder="e.g. Ana Ruiz, Sales Lead at Deloitte" />
    <label for="ctx-goal">Goal</label>
    <input id="ctx-goal" type="text" placeholder="e.g. Show how fast her team can build client demos" />
    <label for="ctx-about">About them</label>
    <textarea id="ctx-about" rows="2" placeholder="e.g. Ex-consultant, cares about client polish, short on time"></textarea>
    <label for="ctx-background">Background</label>
    <textarea id="ctx-background" rows="4" placeholder="Paste the email or chat that led to this demo…"></textarea>
    <label for="ctx-tone">Tone</label>
    <input id="ctx-tone" type="text" list="ctx-tones" placeholder="e.g. Concise and consultative" />
    <datalist id="ctx-tones">
      <option value="Concise and professional"></option>
      <option value="Consultative"></option>
      <option value="Friendly and conversational"></option>
      <option value="Executive summary"></option>
      <option value="Technical"></option>
    </datalist>
  `;
  keys.forEach((k) => {
    const input = body.querySelector(`#ctx-${k}`);
    input.value = ctx[k] || '';
    input.addEventListener('input', () => {
      tour.aiContext = Object.assign({}, tour.aiContext, { [k]: input.value });
      scheduleSave();
    });
  });
  wrap.appendChild(body);
  return wrap;
}

// No-key mode: copy the request, paste it into any chat AI, paste the answer
// back. The copy carries the step images the way a Google Doc does; if the
// chat app drops them, each image can be copied on its own.
async function copyAiChat() {
  const c = state.aiChat;
  if (!c) return;
  try {
    await navigator.clipboard.write([new ClipboardItem({
      'text/plain': new Blob([c.text], { type: 'text/plain' }),
      'text/html': new Blob([c.html], { type: 'text/html' }),
    })]);
    c.copied = true;
    c.error = '';
  } catch (e) {
    c.error = `Couldn't copy: ${e.message}`;
  }
  render();
}

async function copyAiChatImage(i) {
  const c = state.aiChat;
  const img = c && c.images[i];
  if (!img) return;
  try {
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': aiImagePng(img.dataUrl) })]);
    c.error = '';
    setNotice(`${img.label} copied. Paste it into the chat.`);
  } catch (e) {
    c.error = `Couldn't copy the image: ${e.message}`;
  }
  render();
}

function readAiChatAnswer() {
  const c = state.aiChat;
  if (!c) return;
  try {
    const result = aiReadAnswer(c.answer, c.ids);
    state.aiChat = null;
    applyAiResult(result, c.scope);
  } catch (e) {
    c.error = e instanceof AiError
      ? 'That doesn\'t look like the AI\'s answer. Paste its whole reply (the part in { }).'
      : e.message;
  }
  render();
  pushAiToPage();
}

function renderAiChat(tour) {
  const c = state.aiChat;
  if (!c || c.tourId !== tour.id) return null;
  const box = document.createElement('div');
  box.className = 'ai-chat';
  const what = c.ids.length === 1
    ? `step ${tour.steps.findIndex((s) => s.id === c.ids[0]) + 1}` : `${c.ids.length} steps`;
  const imgNote = c.images.length
    ? `with ${c.images.length} image${c.images.length === 1 ? '' : 's'} from the page`
    : 'text only (no step images on the open page)';
  box.innerHTML = `
    <div class="air-top"><span>✨ Write ${esc(what)} with any chat AI</span>
      <button id="aic-close" title="Close">✕</button></div>
    <div class="aic-step"><b>1.</b> <button class="primary" id="aic-copy">${c.copied ? '✓ Copied' : 'Copy for AI'}</button>
      <span class="aic-note">${esc(imgNote)}${c.skipped ? ` · ${c.skipped} couldn't be read` : ''}</span></div>
    <div class="aic-hint">Paste into ChatGPT, Claude, Gemini or any chat AI, and send.</div>
    ${c.images.length ? `
    <div class="aic-hint">Images didn't come through? Click one to copy it, then paste it in too.</div>
    <div class="aic-thumbs">${c.images.map((img, i) => `
      <button class="aic-thumb" data-i="${i}" title="Copy ${esc(img.label)}">
        <img src="${img.dataUrl}" alt=""><span>${esc(img.label.replace(/ image$/, ''))}</span></button>`).join('')}</div>` : ''}
    <div class="aic-step"><b>2.</b> Paste the AI's answer here:</div>
    <textarea id="aic-answer" rows="4" placeholder='{"steps":[…]}'></textarea>
    ${c.error ? `<div class="aic-error">${esc(c.error)}</div>` : ''}
    <div class="ai-actions"><button class="primary" id="aic-read" ${c.answer.trim() ? '' : 'disabled'}>Read answer</button></div>`;
  const answer = box.querySelector('#aic-answer');
  answer.value = c.answer;
  const read = box.querySelector('#aic-read');
  answer.addEventListener('input', () => {
    c.answer = answer.value;
    read.disabled = !c.answer.trim();
  });
  read.addEventListener('click', readAiChatAnswer);
  box.querySelector('#aic-copy').addEventListener('click', copyAiChat);
  box.querySelector('#aic-close').addEventListener('click', () => { state.aiChat = null; render(); });
  box.querySelectorAll('.aic-thumb').forEach((b) => b.addEventListener('click', () => copyAiChatImage(Number(b.dataset.i))));
  return box;
}

// The whole-tour suggestions, step by step: what's there now and what the AI
// suggests, kept or dropped one field at a time or all at once.
function renderAiReview(tour) {
  const steps = tour.steps.filter((s) => state.aiDrafts[s.id]);
  if (!state.aiReview || !steps.length) return null;
  const box = document.createElement('div');
  box.className = 'ai-review';
  const rows = steps.map((s) => {
    const d = state.aiDrafts[s.id];
    const fields = DRAFT_FIELDS.filter((f) => f in d).map((f) => `
      <div class="air-row">
        <div class="air-field">${DRAFT_LABEL[f]}</div>
        <div class="air-now">${String(s[f] || '').trim() ? esc(s[f]) : '<i>empty</i>'}</div>
        <div class="air-new">${esc(d[f])}</div>
        <div class="air-btns">
          <button class="ai-keep" data-step="${esc(s.id)}" data-field="${f}">Use</button>
          <button class="ai-drop" data-step="${esc(s.id)}" data-field="${f}" title="Dismiss">✕</button>
        </div>
      </div>`).join('');
    return `<div class="air-step"><div class="air-head">${tour.steps.indexOf(s) + 1}. ${esc(s.title)}</div>${fields}</div>`;
  }).join('');
  box.innerHTML = `
    <div class="air-top">
      <span>✨ Suggestions for ${steps.length} step${steps.length === 1 ? '' : 's'}</span>
      <span class="air-top-btns"><button class="primary" id="air-all">Use all</button><button id="air-none">Discard all</button></span>
    </div>
    ${rows}`;
  box.querySelector('#air-all').addEventListener('click', applyAllDrafts);
  box.querySelector('#air-none').addEventListener('click', discardAllDrafts);
  wireDraftButtons(box);
  return box;
}


// ----- Settings -----

// Opening a tour from the list, plus whatever Settings says should come with
// it: the overview switched on, or private mode started straight away.
function openTourView(tourId) {
  state.view = { name: 'tour', tourId };
  setNotice('');
  const tour = state.tours[tourId];
  if (state.onOpen === 'overview') state.overview = true;
  render();
  if (state.onOpen === 'private' && tour && tour.steps.length) {
    state.privateMode = true;
    playTour(tourId);
  }
}

function openSettings() {
  state.showSettings = true;
  state.showHelp = false;
  state.showAi = false;
  state.aiWork = null;
  render();
}

function closeSettings() {
  state.showSettings = false;
  state.aiPromptRestoreAsk = false;
  render();
}

function renderSettings() {
  const div = document.createElement('div');
  div.className = 'help-panel settings-panel';
  const ai = state.ai;
  const aiLine = aiIsReady(ai) ? `Connected: ${esc(aiProviderLabel(ai))}` : 'Not connected';
  const check = (id, on, label) => `
    <div class="filter-row"><input type="checkbox" id="${id}" ${on ? 'checked' : ''} /><label for="${id}">${label}</label></div>`;
  div.innerHTML = `
    <div class="help-title">Settings</div>

    <div class="settings-h">Starting a demo</div>
    <label class="settings-field">When you open a tour
      <select id="set-on-open">
        <option value="none">Just open it</option>
        <option value="overview">Also show the overview on the page</option>
        <option value="private">Start it in private mode right away</option>
      </select>
    </label>
    <label class="settings-field">Play starts in
      <select id="set-play-mode">
        <option value="public">Public: tooltips on the page</option>
        <option value="private">Private: notes in this panel only</option>
      </select>
    </label>
    ${check('set-practice', state.practiceDefault, 'Start with Practice run ticked <span class="label-note">notes with every step, Next loops</span>')}

    <div class="settings-h">During a demo</div>
    ${check('set-auto-nav', state.autoNavigate, "Auto-navigate: open each step's page")}
    ${check('set-arrows', state.stepArrows, 'Animated arrow from step to step <span class="label-note">the audience sees it</span>')}
    ${check('set-highlight', state.privateHighlight, 'Private mode: ring around the current step <span class="label-note">the audience sees it</span>')}
    ${check('set-edit-on-page', state.editOnPage, 'Edit steps in a card on the page')}

    <div class="settings-h">Call Helper</div>
    ${check('set-ch-slot', state.chSlot, 'Show Call Helper at the bottom of this panel <span class="label-note">only you see it</span>')}
    <div class="ai-hint">${state.callHelper
      ? 'Call Helper is installed. It runs on its own: its sessions, settings and AI are its own, and it follows your tour step by step.'
      : "Call Helper isn't installed in this Chrome. It's a free companion that listens to the call, finds answers in your notes and keeps track of what you still mean to cover."}</div>

    <div class="settings-h">Step colours</div>
    <div class="ai-hint">Name each colour and tag it with what it means to you. You'll see the name and tag in the colour picker and, while presenting, in this panel. The audience only sees the colour.</div>
    <div class="color-rows">
      ${STEP_COLORS.map((c) => {
        const own = state.colorLabels[c.hex] || {};
        return `<div class="color-row">
          <span class="swatch" style="--sw:${c.hex}" aria-hidden="true"></span>
          <input type="text" data-hex="${c.hex}" data-field="name" placeholder="${c.name}" value="${esc(own.name || '')}" aria-label="Name for ${c.name}" />
          <input type="text" data-hex="${c.hex}" data-field="tag" placeholder="Tag, e.g. wow moment" value="${esc(own.tag || '')}" aria-label="Tag for ${c.name}" />
        </div>`;
      }).join('')}
    </div>

    <div class="settings-h">AI writing and API keys</div>
    <div class="settings-ai"><span>${aiLine}</span><button id="set-ai">AI settings…</button></div>
    <label class="settings-field" for="set-prompt">Instructions for the AI
      <span class="label-note">${state.aiPrompt.trim() ? 'your own version' : 'the default'}</span>
    </label>
    <textarea id="set-prompt" class="prompt-editor" rows="12" spellcheck="false"></textarea>
    <div class="ai-hint">Change how the AI writes titles, descriptions and notes. The reply format is added for you,
      so the AI's answers can always be read, whatever you write here.</div>
    <div class="prompt-actions">${state.aiPromptRestoreAsk
      ? '<span>Replace your instructions with the default?</span><button id="set-prompt-no">Cancel</button><button class="danger" id="set-prompt-yes">Restore default</button>'
      : `<button id="set-prompt-restore" ${state.aiPrompt.trim() ? '' : 'disabled'}>Restore default</button>`}</div>

    <div class="ai-actions"><button class="primary" id="set-done">Done</button></div>
  `;

  const onOpen = div.querySelector('#set-on-open');
  onOpen.value = state.onOpen;
  onOpen.addEventListener('change', () => {
    state.onOpen = onOpen.value;
    chrome.storage.local.set({ onOpen: state.onOpen });
  });
  const playMode = div.querySelector('#set-play-mode');
  playMode.value = state.playMode;
  playMode.addEventListener('change', () => {
    state.playMode = playMode.value;
    state.privateMode = state.playMode === 'private';
    chrome.storage.local.set({ playMode: state.playMode });
  });

  const toggle = (id, key) => {
    div.querySelector(id).addEventListener('change', (e) => {
      state[key] = e.target.checked;
      chrome.storage.local.set({ [key]: state[key] });
    });
  };
  toggle('#set-auto-nav', 'autoNavigate');
  toggle('#set-arrows', 'stepArrows');
  toggle('#set-highlight', 'privateHighlight');
  toggle('#set-edit-on-page', 'editOnPage');
  div.querySelector('#set-ch-slot').addEventListener('change', (e) => {
    state.chSlot = e.target.checked;
    chrome.storage.local.set({ callHelperSlot: state.chSlot });
    syncCallHelper();
  });
  div.querySelector('#set-practice').addEventListener('change', (e) => {
    state.practiceDefault = e.target.checked;
    state.practice.on = e.target.checked;
    chrome.storage.local.set({ practiceDefault: state.practiceDefault });
  });

  // Saved as you type, without redrawing (that would steal the cursor).
  div.querySelectorAll('.color-row input').forEach((input) => {
    input.addEventListener('input', () => {
      const hex = input.dataset.hex;
      const own = Object.assign({}, state.colorLabels[hex]);
      own[input.dataset.field] = input.value;
      if (!own.name?.trim() && !own.tag?.trim()) delete state.colorLabels[hex];
      else state.colorLabels[hex] = own;
      chrome.storage.local.set({ colorLabels: state.colorLabels });
    });
  });

  // Your own instructions, saved as you type. Text identical to the default
  // is stored as no custom prompt at all, so a later improved default reaches
  // everyone who never really changed it.
  const prompt = div.querySelector('#set-prompt');
  prompt.value = state.aiPrompt.trim() ? state.aiPrompt : AI_INSTRUCTIONS;
  prompt.addEventListener('input', () => {
    const v = prompt.value;
    state.aiPrompt = v.trim() === AI_INSTRUCTIONS.trim() || !v.trim() ? '' : v;
    if (state.aiPrompt) chrome.storage.local.set({ aiPrompt: state.aiPrompt });
    else chrome.storage.local.remove('aiPrompt');
    const note = div.querySelector('label[for="set-prompt"] .label-note');
    if (note) note.textContent = state.aiPrompt ? 'your own version' : 'the default';
    const restore = div.querySelector('#set-prompt-restore');
    if (restore) restore.disabled = !state.aiPrompt;
  });
  const ask = (on) => { state.aiPromptRestoreAsk = on; render(); };
  div.querySelector('#set-prompt-restore')?.addEventListener('click', () => ask(true));
  div.querySelector('#set-prompt-no')?.addEventListener('click', () => ask(false));
  div.querySelector('#set-prompt-yes')?.addEventListener('click', () => {
    state.aiPrompt = '';
    chrome.storage.local.remove('aiPrompt');
    ask(false);
  });

  div.querySelector('#set-ai').addEventListener('click', openAiSettings);
  div.querySelector('#set-done').addEventListener('click', closeSettings);
  return div;
}

// ----- AI settings -----

function openAiSettings() {
  state.showAi = true;
  state.showHelp = false;
  state.showSettings = false;
  state.aiWork = JSON.parse(JSON.stringify(state.ai || aiBlankSettings()));
  state.aiStatus = '';
  render();
}

function closeAiSettings() {
  state.showAi = false;
  state.aiWork = null;
  render();
}

function renderAiSettings() {
  const w = state.aiWork;
  const p = w.provider;
  const c = p ? w[p] : null;
  const div = document.createElement('div');
  div.className = 'help-panel ai-settings';
  const models = (p && state.aiModels[p]) || [];
  const providerOptions = ['<option value="">Choose a provider…</option>']
    .concat(Object.keys(AI_PROVIDERS).map((k) =>
      `<option value="${k}" ${k === p ? 'selected' : ''}>${esc(AI_PROVIDERS[k].label)}</option>`))
    .join('');
  let fields = '';
  if (p === 'chat') {
    fields = `
      <div class="ai-hint">No key, no account to connect. When you press ✨ Write, you get one Copy button:
        it copies the request, with the images of the steps on the open page, to paste into ChatGPT,
        Claude, Gemini or any chat AI. Then paste its answer back.</div>`;
  } else if (p === 'local') {
    fields = `
      <label for="ai-url">Server URL</label>
      <input id="ai-url" type="text" placeholder="http://localhost:11434/v1" />
      <div class="ai-hint">Any OpenAI-compatible server: Ollama, LM Studio, OpenRouter, a company gateway.</div>
      <label for="ai-key">API key <span class="ai-opt">(optional)</span></label>
      <input id="ai-key" type="password" autocomplete="off" />`;
  } else if (p) {
    const keyUrl = AI_PROVIDERS[p].keyUrl;
    fields = `
      <label for="ai-key">API key ${keyUrl ? `<a href="${keyUrl}" target="_blank" rel="noopener">Get a key ↗</a>` : ''}</label>
      <input id="ai-key" type="password" autocomplete="off" placeholder="${esc(AI_PROVIDERS[p].keyHint)}" />
      ${p === 'anthropic' ? `
      <label for="ai-ws">Workspace ID <span class="ai-opt">(only if your key needs one)</span></label>
      <input id="ai-ws" type="text" placeholder="wrkspc_…" />` : ''}`;
  }
  if (p && p !== 'chat') {
    fields += `
      <label for="ai-model">Model</label>
      <div class="ai-model-row">
        <input id="ai-model" type="text" list="ai-models"
          placeholder="${p === 'anthropic' ? AI_DEFAULT_MODEL.anthropic : 'Load the list, or type a model id'}" />
        <button id="ai-load">Load models</button>
      </div>
      <datalist id="ai-models">${models.map((m) => `<option value="${esc(m.id)}">${esc(m.label)}</option>`).join('')}</datalist>
      <div class="ai-status">${esc(state.aiStatus)}</div>`;
  }
  div.innerHTML = `
    <div class="help-title">✨ AI writing</div>
    <div class="ai-hint">Connect your own AI and it can write each step's description and private notes for the demo you describe.</div>
    <label for="ai-provider">Provider</label>
    <select id="ai-provider">${providerOptions}</select>
    ${fields}
    <div class="ai-privacy">${p === 'chat'
      ? 'Nothing is sent anywhere by Demo Training. What you copy goes only where you paste it.'
      : `Your key stays in this browser: it's never synced and never exported.
      Nothing is sent anywhere until you press ✨. Then this tour's steps, images of the steps on the open
      page, your demo context and hints go straight from this browser to ${p === 'local' ? 'your server at that URL'
        : esc(p ? AI_PROVIDERS[p].label : 'the provider you choose')}, and nowhere else.`}</div>
    <div class="ai-actions"><button id="ai-cancel">Cancel</button><button class="primary" id="ai-save">Save</button></div>
  `;
  // Keep the working copy in step with what's typed, so a re-render (after
  // loading models) doesn't throw it away.
  const bind = (id, key) => {
    const el = div.querySelector(id);
    if (!el || !c) return;
    el.value = c[key] || '';
    el.addEventListener('input', () => { c[key] = el.value.trim(); });
  };
  bind('#ai-url', 'url');
  bind('#ai-key', 'key');
  bind('#ai-ws', 'workspaceId');
  bind('#ai-model', 'model');
  div.querySelector('#ai-provider').addEventListener('change', (e) => {
    w.provider = e.target.value;
    state.aiStatus = '';
    render();
  });
  const load = div.querySelector('#ai-load');
  if (load) load.addEventListener('click', async () => {
    state.aiStatus = 'Connecting…';
    render();
    try {
      const list = await aiListModels(w, p);
      state.aiModels[p] = list;
      state.aiStatus = list.length ? `Connected — ${list.length} models available.` : 'Connected, but no models were listed.';
      if (!w[p].model && list.length) w[p].model = (list.find((m) => m.id === AI_DEFAULT_MODEL[p]) || list[0]).id;
    } catch (e) {
      state.aiStatus = e.message;
    }
    render();
  });
  div.querySelector('#ai-cancel').addEventListener('click', closeAiSettings);
  div.querySelector('#ai-save').addEventListener('click', async () => {
    state.ai = w;
    await aiSaveSettings(w);
    setNotice(!aiReady() ? '' : w.provider === 'chat'
      ? '✨ No key needed: press ✨ Write, copy, and paste into your chat AI.'
      : `✨ ${aiProviderLabel(w)} connected.`);
    closeAiSettings();
  });
  return div;
}

async function getActiveTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab || null;
}

// Internal pages — chrome://, brave://, the Web Store — refuse content scripts.
function isWebPage(tab) {
  return Boolean(tab && /^https?:/.test(tab.url || ''));
}

// Where a step would send the tab, or null if there's nowhere to go.
// Wildcard patterns aren't navigable URLs, so strip the trailing * (same rule
// as showCurrentStep() in background.js).
function navigableUrl(step) {
  const url = step && step.url;
  if (!url || !/^https?:/.test(url)) return null;
  return url.replace(/\*+$/, '');
}

// Only reachable from an internal page with nowhere to navigate to — so the
// advice depends on whether auto-navigate is the thing standing in the way.
function noticeNoWebPage() {
  setNotice(
    state.autoNavigate
      ? 'Playback only works on regular web pages — switch to the tab you want to demo on.'
      : "Playback only works on regular web pages — switch to the tab you want to demo on, or turn on auto-navigate to open the step's page here."
  );
  render();
}

// Send to the tab's content script; if it isn't there yet (page was open
// before the extension loaded, or just navigated), inject and retry.
// Throws if the page is unreachable (chrome://, Web Store, closed tab).
async function sendToTabWithInjection(tabId, msg) {
  try {
    return await chrome.tabs.sendMessage(tabId, msg);
  } catch (e) {
    await chrome.scripting.insertCSS({ target: { tabId }, files: ['content/content.css'] });
    await chrome.scripting.executeScript({
      target: { tabId },
      files: ['shared/url-match.js', 'content/selector.js', 'content/picker.js', 'content/player.js'],
    });
    return await chrome.tabs.sendMessage(tabId, msg);
  }
}

function currentTour() {
  return state.view.name === 'tour' ? state.tours[state.view.tourId] : null;
}

// ---------- step kind ----------

// A step targets either an element (selector + matchText) or an area marked by
// dragging a box (a rectangle in document pixels). The two are mutually
// exclusive, and this is the only test for which one you have. Like groups and
// matchText before it, `region` arrived without a schema bump — see the
// version ladder above — so every reader must tolerate its absence.
function isRegion(step) {
  const r = step && step.region;
  return !!r && [r.x, r.y, r.w, r.h].every((n) => typeof n === 'number' && Number.isFinite(n)) &&
    r.w > 0 && r.h > 0;
}

// ---------- groups ----------

// Tolerate tours saved before groups existed (no `groups` field).
function tourGroups(tour) {
  return tour.groups || [];
}

// Tours created before tagging, and any imported from a file without it, have
// no tags key — read through this rather than touching tour.tags directly.
function tourTags(tour) {
  return Array.isArray(tour?.tags) ? tour.tags : [];
}

// Tags are compared case-insensitively but stored as typed, so "Sales" and
// "sales" can't both exist on one tour and the filter matches either.
function normalizeTag(raw) {
  return (raw || '').trim().replace(/\s+/g, ' ').slice(0, 30);
}

function addTag(tour, raw) {
  const tag = normalizeTag(raw);
  if (!tag) return false;
  const existing = tourTags(tour);
  if (existing.some((t) => t.toLowerCase() === tag.toLowerCase())) return false;
  tour.tags = existing.concat(tag);
  return true;
}

function removeTag(tour, tag) {
  tour.tags = tourTags(tour).filter((t) => t !== tag);
}

// Every distinct tag across all tours, for the list filter.
function allTags() {
  const seen = new Map(); // lowercase -> as-typed, first spelling wins
  for (const tour of Object.values(state.tours)) {
    for (const t of tourTags(tour)) {
      const k = t.toLowerCase();
      if (!seen.has(k)) seen.set(k, t);
    }
  }
  return Array.from(seen.values()).sort((a, b) => a.localeCompare(b));
}

function tourHasTag(tour, tag) {
  const want = tag.toLowerCase();
  return tourTags(tour).some((t) => t.toLowerCase() === want);
}

// ---------- folders ----------

// Folders organise tours in the list; groups organise steps inside one tour.
// Same shape, one level up. Playback never reads any of this.

function allFolders() {
  return Array.isArray(state.folders) ? state.folders : [];
}

function folderById(id) {
  return allFolders().find((f) => f.id === id) || null;
}

// Resolves a dangling folderId to "unfiled" on READ rather than rewriting the
// tour. That's what makes importing a tour whose folder isn't here yet free:
// it shows as unfiled, and if the file containing that folder is imported
// later, the tour re-files itself.
function tourFolderId(tour) {
  const id = tour?.folderId ?? null;
  return id && folderById(id) ? id : null;
}

// Headers are wider than tag chips, so a slightly longer cap than normalizeTag.
function normalizeFolderName(raw) {
  return (raw || '').trim().replace(/\s+/g, ' ').slice(0, 40);
}

// A search hit must never stay hidden inside a collapsed folder. This reads the
// override without writing it, so clearing the search restores whatever the
// user had collapsed.
function folderIsOpen(folder) {
  if (state.search) return true;
  return !folder.collapsed;
}

// ---------- tour ordering ----------

// Tours had no explicit order before folders, so absent `order` falls back to
// newest-first — existing installs keep exactly the order they had until the
// user drags something. Every sort of the tour list goes through sortedTours so
// there's one place to change this.
function tourOrder(tour) {
  return Number.isFinite(tour?.order) ? tour.order : -(tour?.createdAt || 0);
}

function sortedTours(list) {
  return list.slice().sort((a, b) => tourOrder(a) - tourOrder(b));
}

// Renumber 0..n within each folder bucket after a move, so `order` stays dense
// and comparable. Mirrors normalizeStepOrder, minus the playback constraint —
// tours are a keyed map rendered in sorted order, not an index-addressed array.
function normalizeTourOrder() {
  const buckets = new Map(); // folderId (or null) -> tours
  for (const tour of sortedTours(Object.values(state.tours))) {
    const key = tourFolderId(tour);
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push(tour);
  }
  for (const list of buckets.values()) {
    list.forEach((tour, i) => { tour.order = i; });
  }
}

// ---------- search ----------

function normalizeSearch(raw) {
  return (raw || '').toLowerCase().trim().replace(/\s+/g, ' ');
}

// The ONE place the searchable text for a tour is assembled. Keep it that way.
//
// step.notes is PRIVATE PRESENTER TEXT and must never enter this string — the
// search box gets used with an audience watching the screen. If a caller ever
// inlines its own "name + step text" instead of calling this, the next person
// to touch it adds notes to the wrong copy and private notes start showing up
// in a live filter. Build from the explicit field list below; never iterate the
// step object.
//
// url/selector/matchText/region are left out for a different reason: they're
// targeting mechanics rather than authored prose, and they produce garbage
// hits — nobody searches their tours for a pixel coordinate.
function tourSearchText(tour) {
  const parts = [tour.name || ''];
  for (const tag of tourTags(tour)) parts.push(tag);
  for (const step of tour.steps || []) {
    if (step.title) parts.push(step.title);
    if (step.body) parts.push(step.body);
  }
  return parts.join('\n').toLowerCase();
}

// Every term must match somewhere. AND-over-terms deliberately mirrors the tag
// filter's "must carry every selected tag" so the two controls behave alike.
// Substring only — never build a RegExp out of user input.
function tourMatchesSearch(tour, q) {
  if (!q) return true;
  const hay = tourSearchText(tour);
  return q.split(' ').every((term) => hay.includes(term));
}

// Why did this tour match? Only interesting when the hit came from step text —
// if the name or a tag matched, the row already shows that. Returns
// {index, title} for the first step containing any term, else null.
function firstSearchHit(tour, q) {
  if (!q) return null;
  const terms = q.split(' ');
  const visible = [tour.name || '', ...tourTags(tour)].join('\n').toLowerCase();
  if (terms.every((t) => visible.includes(t))) return null; // the name explains it
  const steps = tour.steps || [];
  for (let i = 0; i < steps.length; i++) {
    const text = `${steps[i].title || ''}\n${steps[i].body || ''}`.toLowerCase();
    if (terms.some((t) => text.includes(t))) {
      return { index: i, title: steps[i].title || 'Untitled step' };
    }
  }
  return null;
}

// Keep tour.steps physically ordered to match the grouped display: steps in
// group order (per tour.groups), ungrouped last, preserving relative order
// within each bucket. This makes array order == on-screen order, so
// background.js playback (raw index into tour.steps) needs no changes.
function normalizeStepOrder(tour) {
  const groups = tourGroups(tour);
  const rank = new Map(groups.map((g, i) => [g.id, i]));
  const bucket = (s) => (s.groupId != null && rank.has(s.groupId) ? rank.get(s.groupId) : groups.length);
  // Drop dangling groupIds (group was deleted out from under the step).
  tour.steps.forEach((s) => {
    if (s.groupId != null && !rank.has(s.groupId)) s.groupId = null;
  });
  // Decorate-sort-undecorate for a stable sort across engines.
  tour.steps = tour.steps
    .map((s, i) => ({ s, i, b: bucket(s) }))
    .sort((a, b) => a.b - b.b || a.i - b.i)
    .map((x) => x.s);
}

// Deep clone for "Duplicate tour": fresh ids for tour, groups, and steps,
// with each step's groupId remapped to the new group ids.
function deepCopyTour(tour) {
  const groupIdMap = new Map();
  const groups = tourGroups(tour).map((g) => {
    const id = uid();
    groupIdMap.set(g.id, id);
    return { ...g, id };
  });
  const stepIdMap = new Map(tour.steps.map((s) => [s.id, uid()]));
  const steps = tour.steps.map((s) => ({
    ...s,
    id: stepIdMap.get(s.id),
    groupId: s.groupId != null ? groupIdMap.get(s.groupId) ?? null : null,
    // Quick jumps point at steps by id; point the copy's at the copy's steps.
    ...(Array.isArray(s.jumps) ? { jumps: s.jumps.map((j) => ({ ...j, to: stepIdMap.get(j.to) ?? j.to })) } : {}),
  }));
  return {
    id: uid(),
    name: `${tour.name} (copy)`,
    createdAt: Date.now(),
    tags: tourTags(tour).slice(),
    // This is a hand-written literal, not a spread, so every new tour field has
    // to be added here too or a duplicate silently loses it. A copy belongs
    // beside its original, in the same folder.
    folderId: tourFolderId(tour),
    order: tourOrder(tour),
    aiContext: Object.assign({}, tour.aiContext || {}),
    groups,
    steps,
  };
}

function tourMatchesUrl(tour, url) {
  return tour.steps.some((s) => urlMatches(s.url, url));
}

// ---------- actions ----------

// folderId defaults to null — unfiled is the normal state for a new tour, and
// the "+ Add tour to this folder" row passes one in to file it immediately.
async function newTour(folderId = null) {
  const id = uid();
  state.tours[id] = {
    id,
    name: 'New tour',
    createdAt: Date.now(),
    tags: [],
    steps: [],
    folderId: folderId && folderById(folderId) ? folderId : null,
  };
  await saveTours();
  state.view = { name: 'tour', tourId: id };
  render();
}

async function duplicateTour(tourId) {
  const tour = state.tours[tourId];
  if (!tour) return;
  const copy = deepCopyTour(tour);
  state.tours[copy.id] = copy;
  await saveTours();
  render();
}

async function deleteTour(tourId) {
  const tour = state.tours[tourId];
  if (!confirm(`Delete tour "${tour.name}" and its ${tour.steps.length} step(s)?`)) return;
  delete state.tours[tourId];
  await saveTours();
  if (state.view.name === 'tour' && state.view.tourId === tourId) {
    state.view = { name: 'list' };
  }
  render();
}

// `onTab`: play in this tab instead of the active one (Call Helper's "Start
// both" opens one for it).
async function playTour(tourId, stepIndex = 0, onTab = null) {
  const tour = state.tours[tourId];
  if (!tour || !tour.steps.length) return;
  state.jumpStack = [];
  state.jumpAsk = null;
  setChecks({});
  state.checksRound = 0;
  // The editing card shows private notes, so it is gone before anything plays.
  if (state.editingStepId) {
    await flushSave();
    state.editingStepId = null;
    await syncPageEditor();
  }
  // So is the overview: the audience sees one step at a time. It comes back
  // when the tour ends and the panel renders again.
  if (state.overviewTab != null) {
    const tab = state.overviewTab;
    state.overviewTab = null;
    state.overviewSent = '';
    try { await chrome.tabs.sendMessage(tab, { type: 'HIDE_OVERVIEW' }); } catch (e) { /* tab gone */ }
  }
  const tab = onTab || await getActiveTab();
  if (!tab) {
    noticeNoWebPage();
    return;
  }
  setNotice('');
  if (state.privateMode) {
    // Never in a call's tab: with auto-navigate on, Next would take the call
    // away. The background opens a new tab for it instead (see PLAY_TOUR).
    const target = await chrome.runtime.sendMessage({ type: 'DEMO_TAB_FOR', tabId: tab.id, tourId, stepIndex: 0 }).catch(() => null);
    if (target && target.opened) {
      const fresh = await chrome.tabs.get(target.tabId).catch(() => null);
      // The presenter view replaces this panel, so no notice: the new tab
      // opening in front is the sign.
      if (fresh) {
        await startPrivateMode(tourId, fresh);
        return;
      }
    }
    await startPrivateMode(tourId, tab);
  } else {
    // If this tour is already mid-run, resume where it was — don't yank the
    // presenter back to step 1. End the tour first for a fresh start.
    const pb = await getPlayback();
    // A practice run always starts at the top of its loop.
    const practice = practiceSpan(tour);
    const resumeAt = practice ? practice.from : pb && pb.tourId === tourId ? pb.stepIndex : stepIndex;
    // An internal page can't host a tooltip, but it can still be navigated away
    // from — and with auto-navigate on, playback is about to leave it anyway.
    // Refuse only when there'd be nowhere to go; otherwise background.js's
    // showCurrentStep() opens the step's page and renders once it loads.
    if (!isWebPage(tab) && !(state.autoNavigate && navigableUrl(tour.steps[resumeAt]))) {
      noticeNoWebPage();
      return;
    }
    chrome.runtime.sendMessage({ type: 'PLAY_TOUR', tourId, stepIndex: resumeAt, tabId: tab.id, practice }).then((res) => {
      if (!res || !res.newTab) return;
      setNotice('This tab is a call, so the tour opened in a new tab. Your call is still in the old one.');
      render();
    }, () => {});
  }
}

async function startPrivateMode(tourId, tab) {
  const tour = state.tours[tourId];
  if (!tour || !tour.steps.length) return;
  // Keep the current position when re-entering an already-running watch.
  // A fresh one starts ON step 1 — its notes in the panel and its ring on the
  // page — so the presenter never has to remember where to hover first.
  const { privateWatch } = await chrome.storage.session.get('privateWatch');
  if (!(privateWatch && privateWatch.tourId === tourId)) {
    state.privateStepIndex = 0;
    state.privateLocked = false;
  }
  // Practising privately: start at the top of the loop, every time.
  const span = practiceSpan(tour);
  state.practiceRun = span ? { ...span, round: 1 } : null;
  if (span) state.privateStepIndex = span.from;

  // An internal page can't host the watcher, so injecting into it would only
  // produce "could not reach this page". Record the watch first and navigate
  // instead — rearmPrivateWatch() arms the content script once the step's page
  // finishes loading, ringing the current step.
  if (!isWebPage(tab)) {
    const dest = state.autoNavigate
      ? navigableUrl(tour.steps[Math.max(state.privateStepIndex, 0)])
      : null;
    if (!dest) {
      noticeNoWebPage();
      return;
    }
    await chrome.storage.session.set({ privateWatch: { tourId, tabId: tab.id } });
    chrome.tabs.update(tab.id, { url: dest });
    renderPresenterView();
    return;
  }

  // The current step lives on another page: go there, the same way Next does.
  // The watcher arms when it loads. With auto-navigate off the tab stays put
  // and the panel still shows the step's notes.
  const current = tour.steps[state.privateStepIndex];
  const away = state.autoNavigate && current && current.url && !urlMatches(current.url, tab.url)
    ? navigableUrl(current)
    : null;
  if (away) {
    await chrome.storage.session.set({ privateWatch: { tourId, tabId: tab.id } });
    chrome.tabs.update(tab.id, { url: away });
    renderPresenterView();
    return;
  }

  try {
    const resp = await sendToTabWithInjection(tab.id, privateWatchMessage(tour));
    state.privateStale = !(resp && resp.ring);
  } catch (e) {
    setNotice('Could not reach this page — reload the tab and try again.');
    render();
    return;
  }
  // Store which tour we're watching so the presenter view knows what to show.
  await chrome.storage.session.set({ privateWatch: { tourId, tabId: tab.id } });
  renderPresenterView();
}

// Manual step selection while presenting privately. Navigates the tab to the
// step's page when needed; the watcher re-arms once the new page loads.
async function privateGoTo(index) {
  const { privateWatch } = await chrome.storage.session.get('privateWatch');
  if (!privateWatch) return;
  const tour = state.tours[privateWatch.tourId];
  if (!tour || !tour.steps.length) return;
  if (index < 0 || index >= tour.steps.length) return;
  state.privateStepIndex = index;
  const step = tour.steps[index];
  let tab = null;
  try { tab = await chrome.tabs.get(privateWatch.tabId); } catch (e) {}
  if (state.autoNavigate && tab && step.url && !urlMatches(step.url, tab.url)) {
    chrome.tabs.update(tab.id, { url: step.url.replace(/\*+$/, '') });
  } else if (tab) {
    privateShowStep(tab.id, true);
  }
  renderPresenterView();
}

function privateGo(delta) {
  const cur = state.privateStepIndex;
  // Practice loops: past the end goes round again (with fresh ticks), Back
  // from the start goes to the end.
  const run = state.practiceRun;
  if (run && cur >= 0) {
    let next = cur + delta;
    if (next > run.to || (next < run.from && delta > 0)) {
      next = run.from;
      run.round++;
      setChecks({});
    } else if (next < run.from) {
      if (run.from === run.to) return;
      next = run.to;
    }
    return privateGoTo(next);
  }
  return privateGoTo(cur < 0 ? (delta > 0 ? 0 : -1) : cur + delta);
}

// Navigation kills the content script's watcher — re-arm it on page load.
async function rearmPrivateWatch(tabId) {
  const { privateWatch } = await chrome.storage.session.get('privateWatch');
  if (!privateWatch || privateWatch.tabId !== tabId) return;
  const tour = state.tours[privateWatch.tourId];
  if (!tour) return;
  try {
    const resp = await sendToTabWithInjection(tabId, privateWatchMessage(tour));
    state.privateStale = !(resp && resp.ring);
    renderPresenterView();
  } catch (e) { /* page unreachable — presenter can navigate elsewhere */ }
}

// What arms the page: every step (so the mouse can find the nearest), whether
// to ring the current one, and which one that is — so a page that just loaded
// mid-tour rings the step the presenter is already on.
function privateWatchMessage(tour) {
  return {
    type: 'START_PRIVATE_WATCH',
    steps: tour.steps,
    highlight: state.privateHighlight,
    stepIndex: state.privateStepIndex,
    locked: state.privateLocked,
  };
}

// Moves the page's ring to the current step (or takes it away). Picking a step
// that lives on another page navigates instead, and the reload re-arms.
async function privateShowStep(tabId, scroll) {
  try {
    await chrome.tabs.sendMessage(tabId, {
      type: 'PRIVATE_SHOW_STEP',
      stepIndex: state.privateStepIndex,
      highlight: state.privateHighlight,
      locked: state.privateLocked,
      scroll,
    });
  } catch (e) { /* page still loading — the re-arm on load covers it */ }
}

async function stopPrivateMode() {
  const data = await chrome.storage.session.get('privateWatch');
  const pw = data.privateWatch;
  if (pw) {
    try { await chrome.tabs.sendMessage(pw.tabId, { type: 'STOP_PRIVATE_WATCH' }); } catch (e) {}
  }
  await chrome.storage.session.remove('privateWatch');
  state.practiceRun = null;
  state.privateStepIndex = -1;
  state.privateStale = false;
  state.privateLocked = false;
  state.jumpStack = [];
  state.jumpAsk = null;
  state.presenterEditing = null;
  state.presenterJumpOpen = false;
  render();
}

async function startPicker(target) {
  const tab = await getActiveTab();
  if (!tab || !/^https?:/.test(tab.url || '')) {
    setNotice('Element picking only works on regular web pages (not chrome:// or the Web Store).');
    render();
    return;
  }
  try {
    await sendToTabWithInjection(tab.id, { type: 'START_PICKER' });
  } catch (e) {
    setNotice('Could not reach this page — reload the tab and try again.');
    render();
    return;
  }
  setNotice('');
  state.pickTarget = target;
  render();
}

async function cancelPicker() {
  const tab = await getActiveTab();
  if (tab) {
    try {
      await chrome.tabs.sendMessage(tab.id, { type: 'CANCEL_PICKER' });
    } catch (e) { /* tab may be gone */ }
  }
  state.pickTarget = null;
  render();
}

// A picker result carries either a region or a selector, never both. Both
// branches below write the WHOLE targeting set, because re-picking converts a
// step between the two kinds in either direction and a leftover from the old
// kind would quietly win at playback.
function applyTargeting(step, msg) {
  step.url = msg.url;
  if (msg.region) {
    step.region = msg.region;
    step.selector = '';
    step.fallbackSelector = '';
    // Set explicitly, NOT through `msg.matchText || msg.label` — that would
    // stamp the "Area 300×200" title into matchText and leave the step both an
    // area and text-matched.
    step.matchText = '';
    return;
  }
  delete step.region;
  step.selector = msg.selector;
  step.fallbackSelector = msg.fallbackSelector || '';
  step.matchText = msg.matchText || msg.label || '';
}

async function onPickerResult(msg) {
  const tour = currentTour();
  if (!state.pickTarget || !tour) return;
  if (state.pickTarget === 'new') {
    const step = {
      id: uid(),
      title: msg.label || 'New step',
      body: '',
      notes: '',
      placement: 'auto',
      groupId: state.newStepGroupId || null,
    };
    applyTargeting(step, msg);
    tour.steps.push(step);
    normalizeStepOrder(tour);
    state.editingStepId = step.id;
  } else {
    const step = tour.steps.find((s) => s.id === state.pickTarget);
    if (step) {
      applyTargeting(step, msg);
      state.editingStepId = step.id;
    }
  }
  state.pickTarget = null;
  state.newStepGroupId = null;
  await saveTours();
  render();
}

// Where the step points — page URL, selector, match text or the area's
// numbers. These commit when you leave the field rather than per keystroke:
// a half-typed selector would send the box chasing every partial match.
function commitTargeting(step) {
  step.url = document.getElementById('edit-url').value.trim();
  // The editor shows one targeting control or the other, so reading the wrong
  // one throws on a null element.
  if (isRegion(step)) {
    saveRegionEdits(step);
    return;
  }
  const newSelector = document.getElementById('edit-selector').value.trim();
  if (newSelector !== step.selector) {
    // Hand-edited selector: the picked element's positional path no longer
    // describes the same target. Match text is left alone — widening the
    // selector on purpose and naming the target by its text is exactly how
    // you pin down one of several identical elements.
    step.fallbackSelector = '';
  }
  step.selector = newSelector;
  step.matchText = document.getElementById('edit-match-text').value.trim();
}

// Hand-typed coordinates. Anything unparseable keeps the stored value rather
// than poisoning the step with NaN, which would make it un-highlightable and
// un-fixable without re-dragging.
function saveRegionEdits(step) {
  const num = (id, fallback, min) => {
    const raw = parseFloat(document.getElementById(id).value);
    return Math.max(min, Math.round(Number.isFinite(raw) ? raw : fallback));
  };
  const r = step.region;
  step.region = {
    x: num('edit-rx', r.x, 0),
    y: num('edit-ry', r.y, 0),
    w: num('edit-rw', r.w, 1),
    h: num('edit-rh', r.h, 1),
    // pageWidth is dropped for the same reason a hand-edited selector drops
    // its positional fallback: these numbers were just aimed at the page as it
    // is now, so the width recorded at marking time is no longer the reference
    // they belong to — keeping it would make the drift warning fire forever.
  };
}

// Later steps move up a number on their own (numbers are positions). Undo puts
// the step back at its old position, so they move down again.
async function deleteStep(stepId) {
  const tour = currentTour();
  if (!tour) return;
  const index = tour.steps.findIndex((s) => s.id === stepId);
  if (index < 0) return;
  const [step] = tour.steps.splice(index, 1);
  if (state.editingStepId === stepId) state.editingStepId = null;
  state.lastDeleted = { tourId: tour.id, step, index };
  await saveTours();
  setNotice(`Deleted step ${index + 1}, “${step.title}”.`, { label: 'Undo', onClick: undoDeleteStep });
  render();
}

async function undoDeleteStep() {
  const d = state.lastDeleted;
  state.lastDeleted = null;
  const tour = d && state.tours[d.tourId];
  if (!tour) { setNotice(''); render(); return; }
  if (!tour.steps.some((s) => s.id === d.step.id)) {
    tour.steps.splice(Math.min(d.index, tour.steps.length), 0, d.step);
    normalizeStepOrder(tour); // its group may have gone meanwhile
  }
  await saveTours();
  setNotice(`Step ${tour.steps.indexOf(d.step) + 1} is back.`);
  render();
}

async function openStepUrl(step) {
  if (!step.url) return;
  const tab = await getActiveTab();
  if (!tab) return;
  // Wildcard patterns aren't navigable URLs; strip the trailing *.
  const url = step.url.replace(/\*+$/, '');
  try {
    await chrome.tabs.update(tab.id, { url });
  } catch (e) {
    setNotice(`Could not open ${url} — check the step's URL.`);
    render();
  }
}

// Drop a step onto another step: it inherits the target's group and lands at
// the target's position.
async function moveStepOntoStep(fromIndex, targetIndex) {
  const tour = currentTour();
  if (!tour || fromIndex === targetIndex) return;
  const step = tour.steps[fromIndex];
  const target = tour.steps[targetIndex];
  if (!step || !target) return;
  step.groupId = target.groupId ?? null;
  tour.steps.splice(fromIndex, 1);
  const t = tour.steps.indexOf(target);
  tour.steps.splice(fromIndex < targetIndex ? t + 1 : t, 0, step);
  normalizeStepOrder(tour);
  await saveTours();
  render();
}

// Drop a step onto a group header/zone (or the ungrouped area when groupId is
// null): it joins that group at the end of the bucket.
async function moveStepToGroup(fromIndex, groupId) {
  const tour = currentTour();
  if (!tour) return;
  const step = tour.steps[fromIndex];
  if (!step) return;
  step.groupId = groupId || null;
  tour.steps.splice(fromIndex, 1);
  tour.steps.push(step); // highest original index → sorts to end of its bucket
  normalizeStepOrder(tour);
  await saveTours();
  render();
}

// Reorder whole groups; steps follow their group via normalizeStepOrder.
async function moveGroup(draggedId, targetId) {
  const tour = currentTour();
  if (!tour || draggedId === targetId) return;
  const groups = tourGroups(tour);
  const from = groups.findIndex((g) => g.id === draggedId);
  const to = groups.findIndex((g) => g.id === targetId);
  if (from < 0 || to < 0) return;
  const [g] = groups.splice(from, 1);
  groups.splice(to, 0, g);
  tour.groups = groups;
  normalizeStepOrder(tour);
  await saveTours();
  render();
}

async function addGroup() {
  const tour = currentTour();
  if (!tour) return;
  if (!tour.groups) tour.groups = [];
  tour.groups.push({ id: uid(), name: 'New group', collapsed: false });
  await saveTours();
  render();
}

// Deleting a group keeps its steps — they fall back to ungrouped.
async function deleteGroup(groupId) {
  const tour = currentTour();
  if (!tour) return;
  tour.groups = tourGroups(tour).filter((g) => g.id !== groupId);
  tour.steps.forEach((s) => { if (s.groupId === groupId) s.groupId = null; });
  normalizeStepOrder(tour);
  await saveTours();
  render();
}

async function toggleGroupCollapse(groupId) {
  const tour = currentTour();
  const group = tourGroups(tour).find((g) => g.id === groupId);
  if (!group) return;
  group.collapsed = !group.collapsed;
  await saveTours();
  render();
}

// ---------- folder actions ----------
// Each one mirrors its step-group counterpart above.

async function addFolder() {
  if (!Array.isArray(state.folders)) state.folders = [];
  state.folders.push({ id: uid(), name: 'New folder', collapsed: false });
  await saveFolders();
  render();
}

async function renameFolder(folderId, raw) {
  const folder = folderById(folderId);
  if (!folder) return;
  folder.name = normalizeFolderName(raw) || 'Untitled folder';
  await saveFolders();
  render();
}

// Deleting a folder keeps its tours — they fall back to unfiled. Lossless, so
// no confirm() (deleteTour confirms because it isn't).
async function deleteFolder(folderId) {
  state.folders = allFolders().filter((f) => f.id !== folderId);
  // tourFolderId() already resolves dangling ids to unfiled on read, but clear
  // them anyway so an export never carries a folderId pointing at nothing.
  for (const tour of Object.values(state.tours)) {
    if (tour.folderId === folderId) tour.folderId = null;
  }
  normalizeTourOrder();
  await saveStore();
  render();
}

async function toggleFolderCollapse(folderId) {
  const folder = folderById(folderId);
  if (!folder) return;
  folder.collapsed = !folder.collapsed;
  await saveFolders();
  render();
}

async function moveFolder(draggedId, targetId) {
  if (draggedId === targetId) return;
  const folders = allFolders();
  const from = folders.findIndex((f) => f.id === draggedId);
  const to = folders.findIndex((f) => f.id === targetId);
  if (from < 0 || to < 0) return;
  const [f] = folders.splice(from, 1);
  folders.splice(to, 0, f);
  state.folders = folders;
  await saveFolders();
  render();
}

// Drop a tour on a folder header, its drop zone, or the Unfiled divider
// (folderId null): it joins that bucket at the end.
async function moveTourToFolder(tourId, folderId) {
  const tour = state.tours[tourId];
  if (!tour) return;
  const target = folderId && folderById(folderId) ? folderId : null;
  if (tourFolderId(tour) === target) return;
  tour.folderId = target;
  tour.order = Number.MAX_SAFE_INTEGER; // sorts to the end of its new bucket
  normalizeTourOrder();
  await saveStore();
  render();
}

// Drop a tour onto another tour: it inherits that tour's folder and lands at
// its position. Mirrors moveStepOntoStep.
async function moveTourOntoTour(draggedId, targetId) {
  if (draggedId === targetId) return;
  const dragged = state.tours[draggedId];
  const target = state.tours[targetId];
  if (!dragged || !target) return;

  const targetFolder = tourFolderId(target);
  dragged.folderId = targetFolder;

  // Reposition within the target's bucket by rebuilding that bucket's order.
  const bucket = sortedTours(Object.values(state.tours))
    .filter((t) => tourFolderId(t) === targetFolder && t.id !== draggedId);
  const at = bucket.findIndex((t) => t.id === targetId);
  bucket.splice(at < 0 ? bucket.length : at, 0, dragged);
  bucket.forEach((t, i) => { t.order = i; });

  normalizeTourOrder();
  await saveStore();
  render();
}

// ---------- export / import ----------

// Shared modal action: copy the textarea and flash confirmation on the button.
const copyAction = {
  label: 'Copy',
  primary: true,
  onClick: async (ta, btn) => {
    try {
      await navigator.clipboard.writeText(ta.value);
      btn.textContent = '✓ Copied';
    } catch (e) {
      btn.textContent = 'Copy failed';
    }
    btn.disabled = true;
    setTimeout(() => {
      btn.textContent = 'Copy';
      btn.disabled = false;
    }, 1400);
  },
};

function openExport(tourId = null) {
  // Single-tour exports use the same {tours: {...}} envelope, so import
  // handles either kind of file unchanged.
  const tours = tourId ? { [tourId]: state.tours[tourId] } : state.tours;
  const title = tourId ? `Export "${state.tours[tourId].name}"` : 'Export all tours';
  // Whole-store exports carry every folder, including empty ones, so a file
  // round-trips the structure. A single-tour export carries only that tour's
  // folder, and omits the key entirely when the tour is unfiled.
  const folders = tourId
    ? allFolders().filter((f) => f.id === tourFolderId(state.tours[tourId]))
    : allFolders();
  const envelope = { schemaVersion: SCHEMA_VERSION, tours };
  if (folders.length) envelope.folders = folders;
  const json = JSON.stringify(envelope, null, 2);
  showModal(title, json, [
    copyAction,
    { label: 'Close', onClick: closeModal },
  ], true);
}

// Human-readable export for pasting into notes/docs. Raw URLs on their own
// line so notes apps auto-link them.
function tourAsText(tour) {
  const lines = [`${tour.name} — ${tour.steps.length} step${tour.steps.length === 1 ? '' : 's'}`, ''];
  tour.steps.forEach((s, i) => {
    lines.push(`Step ${i + 1} — ${s.title}`);
    if (s.url) lines.push(s.url.replace(/\*+$/, ''));
    if (s.body) lines.push(`Content: ${s.body}`);
    if (s.notes) lines.push(`Private notes: ${s.notes}`);
    lines.push('');
  });
  return lines.join('\n').trim() + '\n';
}

function openTextExport(tourId) {
  const tour = state.tours[tourId];
  if (!tour) return;
  showModal(`"${tour.name}" as text`, tourAsText(tour), [
    copyAction,
    { label: 'Close', onClick: closeModal },
  ], true);
}

function openImport() {
  showModal('Import tours (paste JSON)', '', [
    {
      label: 'Import',
      primary: true,
      onClick: async (ta) => {
        let incoming, data;
        try {
          data = JSON.parse(ta.value);
          incoming = data.tours || data;
        } catch (e) {
          alert(`That isn't valid JSON (${e.message}).\n\nPaste the exact text produced by "Export JSON".`);
          return;
        }
        const valid = Object.entries(incoming || {}).filter(
          ([, t]) => t && typeof t === 'object' && Array.isArray(t.steps)
        );
        if (!valid.length) {
          alert('No tours found in that JSON.\n\nExpected the format produced by "Export JSON" — an object with a "tours" key.');
          return;
        }
        if ((data.schemaVersion || 1) > SCHEMA_VERSION) {
          if (!confirm('This file was made by a newer version of Demo Training. Some details may be ignored.\n\nImport anyway?')) return;
        }
        const newFolders = incomingFolders(data);
        const overwrites = valid.filter(([id]) => state.tours[id]).length;
        let msg = `Import ${valid.length} tour(s)?`;
        if (newFolders.length) msg += `\n\n${newFolders.length} new folder(s) will be added.`;
        if (overwrites) msg += `\n\n${overwrites} of them will replace an existing tour with the same ID.`;
        if (!confirm(msg)) return;
        // Snapshot both keys: an import can now create folders, and undo has to
        // put them back too or it leaves orphans behind.
        await chrome.storage.local.set({
          toursBackup: { tours: state.tours, folders: allFolders(), savedAt: Date.now() },
        });
        // Folders first, so an incoming tour's folderId resolves immediately.
        if (newFolders.length) state.folders = allFolders().concat(newFolders);
        for (const [id, tour] of valid) state.tours[id] = tour;
        normalizeTourOrder();
        await saveStore();
        closeModal();
        const note = newFolders.length
          ? `Imported ${valid.length} tour(s) and ${newFolders.length} folder(s).`
          : `Imported ${valid.length} tour(s).`;
        setNotice(note, { label: 'Undo import', onClick: undoImport });
        render();
      },
    },
    { label: 'Cancel', onClick: closeModal },
  ], false);
}

// Folders arriving in an import file. A folder whose id we already hold is the
// same folder, so the local copy (and the user's own name for it) wins; only
// genuinely new ids are added, appended rather than prepended so an import
// never reshuffles the user's existing folder order.
//
// A tour referencing a folder in neither the file nor the local store keeps its
// folderId untouched: tourFolderId() reads it as unfiled, and if the file that
// does contain that folder is imported later, the tour re-files itself.
function incomingFolders(data) {
  const raw = Array.isArray(data?.folders) ? data.folders : [];
  const out = [];
  for (const f of raw) {
    if (!f || typeof f.id !== 'string' || typeof f.name !== 'string') continue;
    if (folderById(f.id) || out.some((o) => o.id === f.id)) continue;
    out.push({
      id: f.id,
      name: normalizeFolderName(f.name) || 'Untitled folder',
      collapsed: Boolean(f.collapsed),
    });
  }
  return out;
}

async function undoImport() {
  const { toursBackup } = await chrome.storage.local.get('toursBackup');
  if (!toursBackup) return;
  state.tours = toursBackup.tours || {};
  state.folders = Array.isArray(toursBackup.folders) ? toursBackup.folders : [];
  await saveStore();
  await chrome.storage.local.remove('toursBackup');
  setNotice('Import undone — your previous tours are restored.');
  render();
}

function showModal(title, content, actions, readonly) {
  modal.hidden = false;
  modal.innerHTML = `
    <div class="box">
      <h2>${esc(title)}</h2>
      <textarea ${readonly ? 'readonly' : ''} spellcheck="false"></textarea>
      <div class="actions"></div>
    </div>
  `;
  const ta = modal.querySelector('textarea');
  ta.value = content;
  const actionsEl = modal.querySelector('.actions');
  for (const a of actions) {
    const btn = document.createElement('button');
    btn.textContent = a.label;
    if (a.primary) btn.className = 'primary';
    btn.addEventListener('click', () => a.onClick(ta, btn));
    actionsEl.appendChild(btn);
  }
  modal.addEventListener('click', (e) => {
    if (e.target === modal) closeModal();
  });
}

function closeModal() {
  modal.hidden = true;
  modal.innerHTML = '';
}

// ---------- rendering ----------

async function getPlayback() {
  const data = await chrome.storage.session.get('playback');
  return data.playback || null;
}

// Quick edits mid-rehearsal (title/content/notes only — structural changes
// like selector/URL belong in the full step editor).
function renderPresenterEditor(tour) {
  const step = tour.steps.find((s) => s.id === state.presenterEditing);
  if (!step) {
    state.presenterEditing = null;
    renderPresenterView();
    return;
  }
  app.innerHTML = '';
  const card = document.createElement('div');
  card.className = 'presenter-card';
  card.innerHTML = `
    <div class="presenter-progress">Editing step — saves apply immediately</div>
    <label class="pe-label" for="pe-title">Title</label>
    <input type="text" id="pe-title" />
    <label class="pe-label" for="pe-body">Content</label>
    <textarea id="pe-body"></textarea>
    <label class="pe-label" for="pe-notes">Private notes</label>
    <textarea id="pe-notes"></textarea>
    <div class="pe-actions">
      <button id="pe-cancel">Cancel</button>
      <button class="primary" id="pe-save">Save</button>
    </div>
  `;
  card.querySelector('#pe-title').value = step.title;
  card.querySelector('#pe-body').value = step.body || '';
  card.querySelector('#pe-notes').value = step.notes || '';
  app.appendChild(card);

  card.querySelector('#pe-cancel').addEventListener('click', () => {
    state.presenterEditing = null;
    renderPresenterView();
  });
  card.querySelector('#pe-save').addEventListener('click', async () => {
    // Re-find in current state — tours may have been reloaded while editing.
    const target = state.tours[tour.id]?.steps.find((s) => s.id === step.id) || step;
    target.title = card.querySelector('#pe-title').value.trim() || target.title;
    target.body = card.querySelector('#pe-body').value;
    target.notes = card.querySelector('#pe-notes').value;
    state.presenterEditing = null;
    await saveTours();
    // Live playback shows this step on-page — repaint it with the new text.
    chrome.runtime.sendMessage({ type: 'REFRESH_STEP' });
    renderPresenterView();
  });
}

// Collapsible list of all steps for direct jumps — for the "can you go back
// to ___?" moment when the target is several steps and pages away.
function renderJumpList(tour, currentIndex, onJump) {
  const wrap = document.createElement('div');
  const toggle = document.createElement('button');
  toggle.className = 'jump-toggle';
  toggle.textContent = state.presenterJumpOpen ? 'Jump to step ▴' : 'Jump to step ▾';
  toggle.addEventListener('click', () => {
    state.presenterJumpOpen = !state.presenterJumpOpen;
    renderPresenterView();
  });
  wrap.appendChild(toggle);
  if (state.presenterJumpOpen) {
    const list = document.createElement('div');
    list.className = 'jump-steps';
    tour.steps.forEach((s, i) => {
      const row = document.createElement('button');
      row.className = 'jump-step' + (i === currentIndex ? ' current' : '');
      row.innerHTML = `
        <span class="num">${i + 1}</span>
        <span class="t">${esc(s.title)}</span>
        <span class="p">${esc(shortPath(s.url))}</span>
      `;
      row.addEventListener('click', () => {
        state.presenterJumpOpen = false;
        onJump(i);
      });
      list.appendChild(row);
    });
    wrap.appendChild(list);
  }
  return wrap;
}

// ---------- quick jumps (presenter only) ----------
// A step's planned shortcuts ("Robotics → step 5"). Only ever drawn in the
// side panel: the audience sees the tour move, never the menu. Each asks
// first — Cancel, Show notes (peek without moving the page), Navigate fully.

function validJumps(tour, step) {
  return (Array.isArray(step.jumps) ? step.jumps : [])
    .map((j) => ({ ...j, index: tour.steps.findIndex((s) => s.id === j.to) }))
    .filter((j) => j.index >= 0);
}

function renderQuickJumps(tour, step, currentIndex, goTo) {
  const wrap = document.createElement('div');
  wrap.className = 'quick-jumps';
  const jumps = step ? validJumps(tour, step) : [];
  const back = [...state.jumpStack].reverse().find((e) => e.tourId === tour.id);
  if (!jumps.length && !back) return wrap;

  const ask = state.jumpAsk && state.jumpAsk.tourId === tour.id && state.jumpAsk.from === currentIndex
    ? state.jumpAsk : null;
  const go = (to) => {
    state.jumpStack.push({ tourId: tour.id, index: currentIndex });
    state.jumpAsk = null;
    goTo(to);
  };

  if (ask) {
    const target = tour.steps[ask.to];
    const box = document.createElement('div');
    box.className = 'jump-ask';
    box.innerHTML = `
      <div class="jump-ask-q">Jump to <b>${esc(ask.label)}</b> (step ${ask.to + 1})?</div>
      ${ask.peek ? `
        <div class="jump-peek">
          <div class="presenter-title">${esc(target.title)}</div>
          ${target.body ? `<div class="presenter-body">${esc(target.body)}</div>` : ''}
          ${notesHtml(target)}
        </div>` : ''}
      <div class="jump-ask-btns">
        <button id="ja-cancel">Cancel</button>
        ${ask.peek ? '' : '<button id="ja-peek">Show notes</button>'}
        <button class="primary" id="ja-go">Navigate fully</button>
      </div>`;
    box.querySelector('#ja-cancel').addEventListener('click', () => { state.jumpAsk = null; renderPresenterView(); });
    const peek = box.querySelector('#ja-peek');
    if (peek) peek.addEventListener('click', () => { state.jumpAsk = { ...ask, peek: true }; renderPresenterView(); });
    box.querySelector('#ja-go').addEventListener('click', () => go(ask.to));
    wrap.appendChild(box);
    return wrap;
  }

  if (jumps.length) {
    const label = document.createElement('div');
    label.className = 'quick-jumps-label';
    label.textContent = 'Quick jumps';
    wrap.appendChild(label);
    for (const j of jumps) {
      const b = document.createElement('button');
      b.className = 'jump-btn';
      b.innerHTML = `<span>${esc(j.label || tour.steps[j.index].title)}</span><span class="to">step ${j.index + 1} →</span>`;
      b.addEventListener('click', () => {
        state.jumpAsk = { tourId: tour.id, from: currentIndex, to: j.index, label: j.label || tour.steps[j.index].title };
        renderPresenterView();
      });
      wrap.appendChild(b);
    }
  }
  if (back && back.index !== currentIndex && tour.steps[back.index]) {
    const b = document.createElement('button');
    b.className = 'jump-back';
    b.textContent = `↩ Back to step ${back.index + 1}: ${tour.steps[back.index].title}`;
    b.addEventListener('click', () => {
      // Pop this entry and everything jumped to after it.
      const at = state.jumpStack.lastIndexOf(back);
      state.jumpStack = state.jumpStack.slice(0, at);
      state.jumpAsk = null;
      goTo(back.index);
    });
    wrap.appendChild(b);
  }
  return wrap;
}

function renderEditStepLink(step) {
  const link = document.createElement('div');
  link.className = 'io-links';
  link.style.marginTop = '8px';
  link.innerHTML = `<a id="pe-open">✏️ Edit this step</a>`;
  link.querySelector('#pe-open').addEventListener('click', () => {
    state.presenterEditing = step.id;
    renderPresenterView();
  });
  return link;
}

function renderStepCard(tour, step, stepIndex, onEnd, offPage = false) {
  app.innerHTML = '';

  const badge = document.createElement('div');
  badge.className = 'presenter-badge';
  const run = state.practiceRun;
  badge.textContent = run ? '● Practice · private' : '● Private Mode';
  if (run) badge.classList.add('is-practice');
  app.appendChild(badge);

  // Whether the mouse is driving. Locked by a click on the page or here;
  // unlocked here or by clicking the locked step's own element again.
  const lockRow = document.createElement('div');
  lockRow.className = 'lock-row' + (state.privateLocked ? ' is-locked' : '');
  lockRow.innerHTML = state.privateLocked
    ? `<span>🔒 Locked on this step. Next and Back keep it locked.</span><button id="pv-lock">Unlock</button>`
    : `<span>Following your mouse. Click the page to lock.</span><button id="pv-lock">Lock</button>`;
  app.appendChild(lockRow);
  lockRow.querySelector('#pv-lock').addEventListener('click', async () => {
    state.privateLocked = !state.privateLocked;
    const { privateWatch } = await chrome.storage.session.get('privateWatch');
    if (privateWatch) privateShowStep(privateWatch.tabId, false);
    renderPresenterView();
  });

  // Pages keep the script they loaded with; reopening the panel updates only
  // the panel. Say what to do rather than leave the switch silently dead.
  if (state.privateStale && state.privateHighlight) {
    const stale = document.createElement('div');
    stale.className = 'notice';
    stale.textContent = "This page is running an older copy of Demo Training, so it can't show the highlight. "
      + 'Reload the extension in chrome://extensions, then reload this tab.';
    app.appendChild(stale);
  }

  const card = document.createElement('div');
  card.className = 'presenter-card';
  const i = stepIndex >= 0 ? stepIndex : null;
  const placeholder = offPage
    ? '<em style="color:#9ca3af">This page has no steps from this tour.</em>'
    : '<em style="color:#9ca3af">Hover over the page to detect a step…</em>';
  card.innerHTML = `
    <div class="presenter-progress">${i !== null ? `Step ${i + 1} of ${tour.steps.length} — ` : ''}${esc(tour.name)}${run ? ` · loop ${run.from + 1}–${run.to + 1} · round ${run.round}` : ''}</div>
    ${step ? colorChipHtml(step) : ''}
    <div class="presenter-title">${step ? esc(step.title) : placeholder}</div>
    ${step
      ? (step.body ? `<div class="presenter-body">${esc(step.body)}</div>` : '')
        + notesHtml(step, run ? run.round : 0)
      : ''
    }
  `;
  app.appendChild(card);
  wireChecks(card);

  if (offPage) {
    const go = document.createElement('button');
    go.className = 'primary';
    go.style.marginTop = '10px';
    go.style.width = '100%';
    go.textContent = "↗ Go to the first step's page";
    go.addEventListener('click', () => privateGo(1));
    app.appendChild(go);
  }

  if (step) app.appendChild(renderEditStepLink(step));

  const nav = document.createElement('div');
  nav.className = 'presenter-nav';
  const back = document.createElement('button');
  back.textContent = '← Back';
  back.disabled = run ? run.from === run.to : stepIndex <= 0;
  back.addEventListener('click', () => privateGo(-1));
  const next = document.createElement('button');
  next.className = 'primary';
  next.textContent = run && stepIndex >= run.to ? 'Again \u21BA' : 'Next →';
  next.disabled = !run && stepIndex >= tour.steps.length - 1;
  next.addEventListener('click', () => privateGo(1));
  nav.append(back, next);
  app.appendChild(nav);
  if (run) {
    app.appendChild(restartLoopButton(() => {
      run.round = 1;
      setChecks({});
      privateGoTo(run.from);
    }));
  }

  app.appendChild(renderQuickJumps(tour, step, stepIndex, privateGoTo));
  app.appendChild(renderJumpList(tour, stepIndex, privateGoTo));

  // Same switch as on the tour page, reachable mid-demo: a presenter who
  // decides the ring is distracting can drop it without ending the run.
  const hlRow = document.createElement('div');
  hlRow.className = 'filter-row';
  hlRow.style.marginTop = '10px';
  hlRow.innerHTML = `
    <input type="checkbox" id="pv-highlight" ${state.privateHighlight ? 'checked' : ''} />
    <label for="pv-highlight">Highlight the current step on the page</label>
  `;
  app.appendChild(hlRow);
  hlRow.querySelector('#pv-highlight').addEventListener('change', async (e) => {
    state.privateHighlight = e.target.checked;
    await chrome.storage.local.set({ privateHighlight: state.privateHighlight });
    const { privateWatch } = await chrome.storage.session.get('privateWatch');
    if (privateWatch) privateShowStep(privateWatch.tabId, false);
  });

  const end = document.createElement('button');
  end.textContent = 'End private mode';
  end.className = 'danger';
  end.style.marginTop = '10px';
  end.addEventListener('click', onEnd);
  app.appendChild(end);
}

async function renderPresenterView() {
  syncPrivateStep();
  // Private watch mode takes precedence.
  const pwData = await chrome.storage.session.get('privateWatch');
  const pw = pwData.privateWatch;
  if (pw) {
    const tour = state.tours[pw.tourId];
    if (!tour) { render(); return; }
    if (state.presenterEditing) { renderPresenterEditor(tour); return; }
    const step = state.privateStepIndex >= 0 ? tour.steps[state.privateStepIndex] : null;
    // No step detected yet — check whether we're even on a page this tour covers.
    let offPage = false;
    if (!step && tour.steps.length) {
      try {
        const tab = await chrome.tabs.get(pw.tabId);
        offPage = !tour.steps.some((s) => urlMatches(s.url, tab.url));
      } catch (e) {}
    }
    renderStepCard(tour, step, state.privateStepIndex, stopPrivateMode, offPage);
    return;
  }

  // Normal playback.
  const pb = await getPlayback();
  if (!pb) { render(); return; }
  const tour = state.tours[pb.tourId];
  const step = tour?.steps[pb.stepIndex];
  if (!step) { render(); return; }
  if (state.presenterEditing) { renderPresenterEditor(tour); return; }

  // Practice: a new round of the loop starts with nothing ticked.
  const loop = pb.practice || null;
  const round = pb.round || 1;
  if (loop && round !== state.checksRound) {
    setChecks({});
    state.checksRound = round;
  }

  app.innerHTML = '';
  const badge = document.createElement('div');
  badge.className = 'presenter-badge' + (loop ? ' is-practice' : '');
  badge.textContent = loop ? '● Practice' : '● Live';
  app.appendChild(badge);

  const card = document.createElement('div');
  card.className = 'presenter-card';
  card.innerHTML = `
    <div class="presenter-progress">Step ${pb.stepIndex + 1} of ${tour.steps.length} — ${esc(tour.name)}${loop ? ` · loop ${loop.from + 1}–${loop.to + 1} · round ${round}` : ''}</div>
    ${colorChipHtml(step)}
    <div class="presenter-title">${esc(step.title)}</div>
    ${step.body ? `<div class="presenter-body">${esc(step.body)}</div>` : ''}
    ${notesHtml(step, loop ? round : 0)}
  `;
  app.appendChild(card);
  wireChecks(card);
  app.appendChild(renderEditStepLink(step));

  const nav = document.createElement('div');
  nav.className = 'presenter-nav';
  const back = document.createElement('button');
  back.textContent = '← Back';
  back.disabled = loop ? loop.from === loop.to : pb.stepIndex === 0;
  back.addEventListener('click', () => chrome.runtime.sendMessage({ type: 'PREV_STEP' }));
  const next = document.createElement('button');
  next.className = 'primary';
  next.textContent = loop
    ? (pb.stepIndex >= loop.to ? 'Again \u21BA' : 'Next →')
    : pb.stepIndex >= tour.steps.length - 1 ? 'Finish' : 'Next →';
  next.addEventListener('click', () => chrome.runtime.sendMessage({ type: 'NEXT_STEP' }));
  nav.append(back, next);
  app.appendChild(nav);
  if (loop) {
    app.appendChild(restartLoopButton(() => {
      setChecks({});
      chrome.runtime.sendMessage({ type: 'PRACTICE_RESTART' });
    }));
  }

  const liveGoTo = (i) => {
    chrome.runtime.sendMessage({
      type: 'PLAY_TOUR', tourId: pb.tourId, stepIndex: i, tabId: pb.tabId,
      practice: loop ? { ...loop, round } : null, // a jump stays in the practice run
    });
  };
  app.appendChild(renderQuickJumps(tour, step, pb.stepIndex, liveGoTo));
  app.appendChild(renderJumpList(tour, pb.stepIndex, liveGoTo));

  const end = document.createElement('button');
  end.textContent = 'End tour';
  end.className = 'danger';
  end.style.marginTop = '10px';
  end.addEventListener('click', () => chrome.runtime.sendMessage({ type: 'END_TOUR' }));
  app.appendChild(end);
}

// Private mode's step lives in this panel, not in playback; keep a copy where
// the background reads it, so Call Helper follows Private mode too.
let privateStepSent = '';
async function syncPrivateStep() {
  const idx = state.privateStepIndex;
  const { privateWatch } = await chrome.storage.session.get('privateWatch');
  const val = privateWatch && Number.isInteger(idx) && idx >= 0 ? { tourId: privateWatch.tourId, stepIndex: idx } : null;
  const key = JSON.stringify(val);
  if (key === privateStepSent) return;
  privateStepSent = key;
  chrome.storage.session.set({ privateStep: val });
}

// Call Helper's "Start both": play here the way Play would (private or with
// tooltips), in the tab the background opened for it. Only the panel in that
// tab's window answers.
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || msg.type !== 'PANEL_PLAY_TOUR' || sender.id !== chrome.runtime.id) return undefined;
  (async () => {
    const tab = await chrome.tabs.get(msg.tabId);
    const here = await chrome.windows.getCurrent();
    if (tab.windowId !== here.id) return;
    await playTour(msg.tourId, msg.stepIndex || 0, tab);
    sendResponse({ ok: true, private: !!state.privateMode });
  })().catch((e) => sendResponse({ ok: false, error: e.message }));
  return true;
});

// Which tour is open here, for Call Helper (it offers it as the call's plan).
// Closing the panel means no tour is open any more.
window.addEventListener('pagehide', () => { chrome.storage.session.set({ openTourId: null }); });
let openTourSent;
function syncOpenTour() {
  const id = state.view.name === 'tour' ? state.view.tourId : null;
  if (id === openTourSent) return;
  openTourSent = id;
  chrome.storage.session.set({ openTourId: id });
}

function render() {
  if (state.view.name === 'tour' && !currentTour()) state.view = { name: 'list' };
  syncOpenTour();
  syncPrivateStep();
  app.innerHTML = '';
  if (state.notice) {
    const n = document.createElement('div');
    n.className = 'notice';
    n.textContent = state.notice;
    if (state.noticeAction) {
      const btn = document.createElement('button');
      btn.className = 'notice-btn';
      btn.textContent = state.noticeAction.label;
      btn.addEventListener('click', state.noticeAction.onClick);
      n.appendChild(btn);
    }
    app.appendChild(n);
  }
  if (state.showHelp) app.appendChild(renderHelp());
  if (state.showSettings) app.appendChild(renderSettings());
  if (state.showAi && state.aiWork) app.appendChild(renderAiSettings());
  if (state.view.name === 'list' && shouldShowSupport({
    licensed: Boolean(state.license && state.license.valid),
    firstUsedAt: state.firstUsedAt,
    dismissed: state.supportDismissed,
    hasTours: Object.keys(state.tours).length > 0,
  })) app.appendChild(renderSupportBanner());
  if (state.view.name === 'list') renderList();
  else renderDetail();
  syncPageEditor();
  syncOverview();
}

// The licence note lives on the tours list only — never on the detail view and
// never in the presenter view, so it structurally cannot appear mid-demo.
// Nothing here gates a feature: it reminds, and that is all it does. It shows
// to everyone (personal users included), so its wording must stay true for
// someone who owes nothing.
function renderSupportBanner() {
  const div = document.createElement('div');
  div.className = 'support-note';
  div.innerHTML = `
    <div class="support-text">Demo Training is free for personal, school and nonprofit use. Using it at work? After a 30-day evaluation, your company needs a business license.</div>
    <div class="support-actions">
      <button class="primary" id="support-go">Buy a license</button>
      <button id="support-key">I have a key</button>
      <button id="support-later">Not now</button>
    </div>
  `;

  div.querySelector('#support-go').addEventListener('click', () => {
    // No provider chosen yet: say so rather than opening a dead tab.
    if (!SUPPORT.url) {
      div.querySelector('.support-text').textContent =
        "Licenses aren't on sale yet. Keep using it in the meantime, and thank you for asking.";
      div.querySelector('#support-go').disabled = true;
      return;
    }
    chrome.tabs.create({ url: SUPPORT.url });
  });

  div.querySelector('#support-key').addEventListener('click', openLicenseModal);

  div.querySelector('#support-later').addEventListener('click', () => {
    state.supportDismissed = true;
    render();
  });

  return div;
}

function licenseError(reason) {
  if (reason === 'empty') return 'Paste your license key above.';
  if (reason === 'not_configured') return "License keys aren't switched on in this build yet.";
  return "That key doesn't look right — check for a missing or extra character.";
}

function openLicenseModal() {
  showModal('Enter license key', '', [
    {
      label: 'Activate',
      primary: true,
      onClick: async (ta) => {
        const res = await verifyLicenseKey(ta.value);
        const box = modal.querySelector('.box');
        let msg = box.querySelector('.modal-msg');
        if (!msg) {
          msg = document.createElement('div');
          msg.className = 'modal-msg';
          box.insertBefore(msg, box.querySelector('.actions'));
        }
        if (!res.ok) {
          msg.textContent = licenseError(res.reason);
          return;
        }
        await saveLicense(ta.value, res.name);
        state.license = await loadLicense();
        closeModal();
        setNotice(res.name ? `Thank you, ${res.name} — license activated.` : 'Thank you — license activated.');
        render();
      },
    },
    { label: 'Cancel', onClick: closeModal },
  ], false);
}

function renderHelp() {
  const div = document.createElement('div');
  div.className = 'help-panel';
  div.innerHTML = `
    <div class="help-title">Quick start</div>
    <ol>
      <li>Open the page you want to demo in this tab.</li>
      <li>Click <b>+ New tour</b>, then <b>+ Add step</b> and click an element on the page —
        or <b>drag a box</b> to highlight an area instead, for an image or part of a chart.</li>
      <li>Edit the tooltip title and content. Add private notes for yourself if you like.</li>
      <li>Repeat on any page — steps can span pages, and playback navigates automatically.</li>
      <li>Hit <b>▶ Play</b>. Use Next / Back in the tooltip; Esc ends the tour.</li>
    </ol>
    <div class="help-tips">
      Tips: end a step's URL with * to match any page under that path.
      Click ↗ on a step to jump to its page.
      Turn on Private mode to present with notes in the side panel only — the page shows just a ring around the current step, or nothing at all if you switch that off.
      In private mode the step follows your mouse until you click the page, which locks it; Next and Back keep the lock, and clicking the step again or the panel's Unlock button releases it.
    </div>
    <div class="help-legal">
      Demo Training — Copyright © 2026 Carlos Garcia.<br />
      Source-available under the <b>Business Source License 1.1</b>: free for
      personal, educational and nonprofit use, and for a 30-day evaluation at
      work; after that, work use needs a business license. Each version becomes
      GPL-3.0-or-later three years after its release. Provided as is, with no
      warranty. The full license ships in the extension as <code>LICENSE</code>.<br />
      <a id="help-source" href="#">Source code on GitHub</a>
    </div>
    <button id="help-close">Got it</button>
  `;
  // The BSL asks for the licence to be displayed conspicuously, and the
  // copyright and no-warranty terms belong somewhere the user can find — this
  // panel is our about box.
  div.querySelector('#help-source').addEventListener('click', (e) => {
    e.preventDefault();
    chrome.tabs.create({ url: 'https://github.com/CarlosGarciaWeb/demo-training-ext' });
  });
  // Licence status lives in Help rather than the main UI — it's a thing you go
  // looking for once, not something that needs to sit on screen.
  if (supportConfigured()) {
    const row = document.createElement('div');
    row.className = 'help-license';
    if (state.license && state.license.valid) {
      row.innerHTML = state.license.name
        ? `Licensed to ${esc(state.license.name)}. <a id="lic-remove">Remove</a>`
        : `Licensed. <a id="lic-remove">Remove</a>`;
    } else {
      row.innerHTML = `Have a business license? <a id="lic-enter">Enter your license key</a>`;
    }
    div.insertBefore(row, div.querySelector('#help-close'));

    const enter = row.querySelector('#lic-enter');
    if (enter) enter.addEventListener('click', openLicenseModal);
    const remove = row.querySelector('#lic-remove');
    if (remove) remove.addEventListener('click', async () => {
      await clearLicense();
      state.license = null;
      render();
    });
  }

  div.querySelector('#help-close').addEventListener('click', async () => {
    state.showHelp = false;
    await chrome.storage.local.set({ helpSeen: true });
    render();
  });
  return div;
}

// The search input is the ONE control that must not go through render().
// render() clears app.innerHTML, which would destroy this input mid-keystroke
// and lose focus and the caret; restoring selectionStart afterwards is fragile
// (IME composition, autofill). So typing re-renders only the .tour-list
// container and leaves every other row of the UI untouched.
//
// This is the only exception to the file's "change state, call render()" rule.
// Keep it to this one container — if partial rendering spreads, the simplicity
// that makes this file readable goes with it.
function renderSearchRow() {
  const row = document.createElement('div');
  row.className = 'search-row';
  row.innerHTML = `
    <span class="search-icon">${ICON.search}</span>
    <input type="search" id="tour-search" class="search-input" placeholder="Search tours, tags, step text…"
           autocomplete="off" spellcheck="false" value="${esc(state.search)}" />
    <button class="search-clear" id="search-clear" title="Clear search" ${state.search ? '' : 'hidden'}>×</button>
  `;
  const input = row.querySelector('#tour-search');
  const clear = row.querySelector('#search-clear');

  input.addEventListener('input', () => {
    state.search = input.value;
    clear.hidden = !state.search;
    const list = app.querySelector('.tour-list');
    if (list) renderTourList(list);
  });
  clear.addEventListener('click', () => {
    state.search = '';
    render(); // full render is fine here: focus is being given up anyway
  });
  return row;
}

// Extracted from renderList so the search box can re-render just this part.
function renderTourList(container) {
  container.innerHTML = '';

  const q = normalizeSearch(state.search);
  const all = sortedTours(Object.values(state.tours));
  const byUrl = state.showAll || !state.activeUrl
    ? all
    : all.filter((t) => t.steps.length === 0 || tourMatchesUrl(t, state.activeUrl));
  const byTag = state.tagFilter.length
    ? byUrl.filter((t) => state.tagFilter.every((tag) => tourHasTag(t, tag)))
    : byUrl;
  // Search applies last: it's the only non-sticky filter, so it reads as
  // "search within what I'm currently looking at".
  const visible = q ? byTag.filter((t) => tourMatchesSearch(t, q)) : byTag;

  if (!all.length) {
    container.appendChild(renderWelcome());
    return;
  }

  if (!visible.length) {
    // Name the filter that's actually hiding things, or the advice is wrong.
    let msg;
    if (q) msg = `No tours match “${esc(state.search.trim())}”.`;
    else if (state.tagFilter.length) {
      msg = `No tours match ${state.tagFilter.length === 1 ? 'that tag' : 'those tags'}.<br>Clear the tag filter to see the rest.`;
    } else {
      msg = `No tours for this page yet.<br>Switch to “All tours” to see the rest.`;
    }
    container.insertAdjacentHTML('beforeend', `<div class="empty">${msg}</div>`);
  }

  renderFilterHints(container, { all, byUrl, byTag, visible, q });

  const folders = allFolders();
  if (!folders.length) {
    // No folders: a plain list, exactly as before folders existed.
    for (const tour of visible) container.appendChild(renderTourRow(tour));
    return;
  }

  const inFolder = (id) => visible.filter((t) => tourFolderId(t) === id);
  const totalIn = (id) => all.filter((t) => tourFolderId(t) === id).length;
  const filtering = Boolean(q) || state.tagFilter.length || (!state.showAll && state.activeUrl);

  for (const folder of folders) {
    const shown = inFolder(folder.id);
    // While searching, an empty folder is noise rather than a drop target.
    if (q && !shown.length) continue;

    container.appendChild(renderFolderHeader(folder, shown.length, totalIn(folder.id), filtering));
    if (!folderIsOpen(folder)) continue;

    if (shown.length) {
      for (const tour of shown) container.appendChild(renderTourRow(tour, true));
    } else {
      container.appendChild(renderFolderDropZone(folder.id));
    }
    if (!q) {
      const add = document.createElement('div');
      add.className = 'folder-add';
      add.innerHTML = `<button class="link-btn">+ Add tour to this folder</button>`;
      add.querySelector('button').addEventListener('click', () => newTour(folder.id));
      container.appendChild(add);
    }
  }

  // Always render the divider when folders exist, even with nothing unfiled —
  // it's the only drop target for dragging a tour back OUT of a folder. The
  // step list gets this wrong (its divider is conditional on ungrouped.length),
  // which is why a step can't currently be dragged out of its group.
  const unfiled = inFolder(null);
  if (!q || unfiled.length) container.appendChild(renderUnfiledDivider());
  for (const tour of unfiled) container.appendChild(renderTourRow(tour));
}

function renderFolderHeader(folder, shown, total, filtering) {
  const el = document.createElement('div');
  el.className = 'folder-header' + (state.search ? ' forced-open' : '');
  const open = folderIsOpen(folder);
  // Show "3 of 7" while filtering so a folder that looks empty explains itself.
  const count = filtering && shown !== total ? `${shown} of ${total}` : String(total);
  el.innerHTML = `
    <span class="fhandle" title="Drag to reorder folder">⠿</span>
    <span class="chevron" title="${open ? 'Collapse' : 'Expand'}">${open ? '▾' : '▸'}</span>
    <input type="text" class="folder-name" value="${esc(folder.name)}" />
    <span class="folder-count">${count}</span>
    <button class="icon danger folder-del" title="Delete folder (keeps its tours)" aria-label="Delete folder">${ICON.trash}</button>
  `;

  // Only the handle starts a drag, so the rename input stays clickable.
  makeDragHandle(el.querySelector('.fhandle'), el, { kind: 'folder', id: folder.id, folderId: folder.id });

  const chevron = el.querySelector('.chevron');
  if (state.search) {
    chevron.title = 'Expanded while searching';
  }
  // Still writes folder.collapsed while searching, so the choice is remembered
  // for when the search clears.
  chevron.addEventListener('click', () => toggleFolderCollapse(folder.id));

  const nameInput = el.querySelector('.folder-name');
  nameInput.addEventListener('change', () => renameFolder(folder.id, nameInput.value));

  el.querySelector('.folder-del').addEventListener('click', () => deleteFolder(folder.id));

  makeTourDropTarget(el, folder.id, { acceptsFolder: folder.id });
  return el;
}

function renderFolderDropZone(folderId) {
  const el = document.createElement('div');
  el.className = 'folder-dropzone';
  el.textContent = 'Empty — drag a tour here';
  makeTourDropTarget(el, folderId);
  return el;
}

function renderUnfiledDivider() {
  const el = document.createElement('div');
  el.className = 'unfiled-divider';
  el.textContent = 'Unfiled';
  makeTourDropTarget(el, null);
  return el;
}

// A search can look like "no results" while the match sits on another page or
// under an unselected tag. Say so, and offer the one click that reveals it.
function renderFilterHints(container, { all, byUrl, byTag, visible, q }) {
  const hint = (text, label, onClick) => {
    const el = document.createElement('div');
    el.className = 'filter-hint';
    el.textContent = text + ' ';
    const btn = document.createElement('button');
    btn.className = 'link-btn';
    btn.textContent = label;
    btn.addEventListener('click', onClick);
    el.appendChild(btn);
    container.appendChild(el);
  };

  const passes = (t) =>
    (!state.tagFilter.length || state.tagFilter.every((tag) => tourHasTag(t, tag))) &&
    tourMatchesSearch(t, q);

  // Hidden by the page filter but otherwise a match.
  if (!state.showAll && state.activeUrl) {
    const n = all.filter((t) => !byUrl.includes(t) && passes(t)).length;
    if (n) {
      hint(`${n} more ${n === 1 ? 'tour matches' : 'tours match'} on other pages.`, 'Show all tours', () => {
        state.showAll = true;
        chrome.storage.local.set({ showAll: true });
        render();
      });
    }
  }

  // Hidden by the tag chips but otherwise a match.
  if (state.tagFilter.length) {
    const n = byUrl.filter((t) => !byTag.includes(t) && tourMatchesSearch(t, q)).length;
    if (n) {
      hint(`${n} more ${n === 1 ? 'tour matches' : 'tours match'} under other tags.`, 'Clear tags', () => {
        state.tagFilter = [];
        render();
      });
    }
  }
}

// ---------- list drag feedback ----------
//
// dataTransfer can't be READ during dragover (only on drop), so what's being
// dragged is also held here. That's what lets drop targets light up for the
// right kind of drag, and lets a row avoid offering itself as its own target.
let dragging = null; // {kind:'tour'|'folder', id} while a list drag is in flight

// Called from the drag handle. Three jobs beyond setting the payload:
//  - make the drag image the whole row, not the ⠿ glyph the pointer grabbed.
//    Without this the browser ghosts the handle alone, which is why a drag felt
//    like nothing had been picked up.
//  - mark the source element so it visibly lifts out of the list
//  - mark the list so every valid drop target appears at once; the environment
//    changing is the clearest possible "yes, you've got it".
function beginDrag(e, payload, sourceEl) {
  dragging = payload;
  e.dataTransfer.setData('text/plain', JSON.stringify(payload));
  e.dataTransfer.effectAllowed = 'move';

  if (e.dataTransfer.setDragImage) {
    const r = sourceEl.getBoundingClientRect();
    e.dataTransfer.setDragImage(sourceEl, e.clientX - r.left, e.clientY - r.top);
  }
  // Deferred: styling the source now would be captured into the drag image.
  requestAnimationFrame(() => sourceEl.classList.add('dragging'));

  const list = app.querySelector('.tour-list');
  if (list) list.classList.add('is-dragging', `dragging-${payload.kind}`);
}

// Called from drop as well as dragend. A successful drop re-renders the list,
// which detaches the source element — and dragend is not guaranteed to fire on
// a detached node. Without clearing here, `dragging` could stay set and the
// next hover would behave as though a drag were still in flight.
function clearDragState() {
  dragging = null;
}

function endDrag(sourceEl) {
  clearDragState();
  sourceEl.classList.remove('dragging');
  const list = app.querySelector('.tour-list');
  if (list) list.classList.remove('is-dragging', 'dragging-tour', 'dragging-folder');
  for (const el of app.querySelectorAll('.dragover, .drop-above')) {
    el.classList.remove('dragover', 'drop-above');
  }
}

// Wires a handle so only it starts the drag (keeping the row's own click and
// the folder's rename input usable) while the whole element is what moves.
function makeDragHandle(handle, sourceEl, payload) {
  handle.draggable = true;
  handle.addEventListener('dragstart', (e) => beginDrag(e, payload, sourceEl));
  handle.addEventListener('dragend', () => endDrag(sourceEl));
}

// Shared drop behaviour for the folder header, its empty drop zone, and the
// Unfiled divider. `acceptsFolder` is the folder id to reorder against when a
// folder (rather than a tour) is being dragged — headers accept both kinds.
function makeTourDropTarget(el, folderId, { acceptsFolder = null } = {}) {
  const accepts = () =>
    !!dragging && (dragging.kind === 'tour' || (dragging.kind === 'folder' && acceptsFolder && dragging.id !== acceptsFolder));

  el.addEventListener('dragover', (e) => {
    if (!accepts()) return; // no preventDefault: shows "no drop" instead of lying
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    el.classList.add('dragover');
  });
  el.addEventListener('dragleave', () => el.classList.remove('dragover'));
  el.addEventListener('drop', (e) => {
    e.preventDefault();
    el.classList.remove('dragover');
    const d = readDrag(e);
    clearDragState();
    if (!d) return;
    if (d.kind === 'tour') moveTourToFolder(d.tourId, folderId);
    else if (d.kind === 'folder' && acceptsFolder) moveFolder(d.folderId, acceptsFolder);
  });
}

function renderTourRow(tour, filed = false) {
  const row = document.createElement('div');
  row.className = 'tour-row' + (filed ? ' filed' : '');
  const hit = firstSearchHit(tour, normalizeSearch(state.search));
  row.innerHTML = `
    <span class="thandle" title="Drag to move or reorder">⠿</span>
    <div class="info">
      <div class="name">${esc(tour.name)}</div>
      <div class="meta">
        <span>${tour.steps.length} step${tour.steps.length === 1 ? '' : 's'}</span>
        ${tourTags(tour).map((t) => `<span class="tag-chip tag-chip--sm">${esc(t)}</span>`).join('')}
      </div>
      ${hit ? `<div class="hit">matched in step ${hit.index + 1}: ${esc(hit.title)}</div>` : ''}
    </div>
    <div class="row-tools">
      <button class="icon duplicate" title="Duplicate tour" aria-label="Duplicate tour">${ICON.copy}</button>
      <button class="icon danger delete" title="Delete tour" aria-label="Delete tour">${ICON.trash}</button>
    </div>
    <button class="play-btn play" title="Play tour" ${tour.steps.length ? '' : 'disabled'}>${ICON.play}<span>Play</span></button>
  `;

  // Carry the tour id, never a list index: unlike the step list, this list is
  // filtered three ways, so an index here would address the wrong tour.
  makeDragHandle(row.querySelector('.thandle'), row, { kind: 'tour', id: tour.id, tourId: tour.id });

  // Dropping a tour onto a tour repositions it and adopts the target's folder.
  // A row never offers itself as a target, which is why `dragging` is consulted
  // rather than dataTransfer (unreadable during dragover).
  const acceptsDrop = () => !!dragging && dragging.kind === 'tour' && dragging.id !== tour.id;

  row.addEventListener('dragover', (e) => {
    if (!acceptsDrop()) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    // A line at the insertion point reads as "it will land here"; a glow around
    // the whole row reads as "it will go inside this", which isn't what happens.
    row.classList.add('drop-above');
  });
  row.addEventListener('dragleave', () => row.classList.remove('drop-above'));
  row.addEventListener('drop', (e) => {
    e.preventDefault();
    row.classList.remove('drop-above');
    const d = readDrag(e);
    clearDragState();
    if (d && d.kind === 'tour' && d.tourId !== tour.id) moveTourOntoTour(d.tourId, tour.id);
  });

  row.querySelector('.info').addEventListener('click', () => openTourView(tour.id));
  row.querySelector('.play').addEventListener('click', () => playTour(tour.id));
  row.querySelector('.duplicate').addEventListener('click', () => duplicateTour(tour.id));
  row.querySelector('.delete').addEventListener('click', () => deleteTour(tour.id));
  return row;
}

// First run: one friendly screen with one obvious thing to do. The detailed
// quick start and the licence text stay behind the ? button.
function renderWelcome() {
  const el = document.createElement('div');
  el.className = 'welcome';
  el.innerHTML = `
    <img class="welcome-mark" src="../icons/icon128.png" alt="" />
    <h2>Let's build your first demo</h2>
    <p class="welcome-lede">Turn any website into a guided walkthrough you can present with confidence.</p>
    <ol class="welcome-steps">
      <li><span>1</span><div><b>Open the page</b> you want to show, in this tab.</div></li>
      <li><span>2</span><div><b>Click what matters</b> on it. Each click becomes a step with its own tooltip.</div></li>
      <li><span>3</span><div><b>Press Play</b> and present, with your private notes right here.</div></li>
    </ol>
    <button class="primary welcome-cta" id="welcome-new">${ICON.plus}<span>Create your first tour</span></button>
    <div class="welcome-alt">Got a tour file? <button class="link-btn" id="welcome-import">Import it</button></div>
  `;
  el.querySelector('#welcome-new').addEventListener('click', () => newTour());
  el.querySelector('#welcome-import').addEventListener('click', openImport);
  return el;
}

function renderList() {
  const hasTours = Object.keys(state.tours).length > 0;
  if (!hasTours) {
    // Nothing to search, filter or file yet: the welcome is the whole page.
    const list = document.createElement('div');
    list.className = 'tour-list';
    app.appendChild(list);
    renderTourList(list);
    return;
  }

  const toolbar = document.createElement('div');
  toolbar.className = 'list-head';
  toolbar.innerHTML = `
    <h2>Your tours <span class="count">${Object.keys(state.tours).length}</span></h2>
    <div class="btn-group">
      <button class="icon-btn" id="new-folder" title="New folder" aria-label="New folder">${ICON.folderPlus}</button>
      <button class="primary with-icon" id="new-tour">${ICON.plus}<span>New tour</span></button>
    </div>
  `;
  app.appendChild(toolbar);
  toolbar.querySelector('#new-tour').addEventListener('click', () => newTour());
  toolbar.querySelector('#new-folder').addEventListener('click', addFolder);

  app.appendChild(renderSearchRow());

  // Which tours to list: the ones for the page in this tab, or all of them.
  // Same setting the old "Show all tours" checkbox wrote, so it carries over.
  const filter = document.createElement('div');
  filter.className = 'scope-switch';
  filter.setAttribute('role', 'tablist');
  filter.innerHTML = `
    <button role="tab" id="scope-page" aria-selected="${!state.showAll}">This page</button>
    <button role="tab" id="scope-all" aria-selected="${state.showAll}">All tours</button>
  `;
  app.appendChild(filter);
  const setScope = (all) => {
    if (state.showAll === all) return;
    state.showAll = all;
    chrome.storage.local.set({ showAll: state.showAll });
    render();
  };
  filter.querySelector('#scope-page').addEventListener('click', () => setScope(false));
  filter.querySelector('#scope-all').addEventListener('click', () => setScope(true));

  // Tag filter: only worth showing once something is actually tagged.
  const tags = allTags();
  if (tags.length) {
    const tagRow = document.createElement('div');
    tagRow.className = 'tag-filter';
    for (const tag of tags) {
      const on = state.tagFilter.some((t) => t.toLowerCase() === tag.toLowerCase());
      const chip = document.createElement('button');
      chip.className = 'tag-chip tag-chip--filter' + (on ? ' is-on' : '');
      chip.textContent = tag;
      chip.setAttribute('aria-pressed', String(on));
      chip.addEventListener('click', () => {
        state.tagFilter = on
          ? state.tagFilter.filter((t) => t.toLowerCase() !== tag.toLowerCase())
          : state.tagFilter.concat(tag);
        render();
      });
      tagRow.appendChild(chip);
    }
    if (state.tagFilter.length) {
      const clear = document.createElement('button');
      clear.className = 'tag-clear';
      clear.textContent = 'Clear';
      clear.addEventListener('click', () => { state.tagFilter = []; render(); });
      tagRow.appendChild(clear);
    }
    app.appendChild(tagRow);
  }

  const list = document.createElement('div');
  list.className = 'tour-list';
  app.appendChild(list);
  renderTourList(list);

  const io = document.createElement('div');
  io.className = 'io-links list-foot';
  io.innerHTML = `<a id="import">Import tours</a><a id="export">Export all</a>`;
  app.appendChild(io);
  io.querySelector('#export').addEventListener('click', () => openExport());
  io.querySelector('#import').addEventListener('click', openImport);
}

function renderDetail() {
  const tour = currentTour();

  const top = document.createElement('div');
  top.className = 'detail-top';
  top.innerHTML = `
    <button id="back">← All tours</button>
    <button class="primary" id="play" ${tour.steps.length ? '' : 'disabled'}>▶ Play</button>
  `;
  app.appendChild(top);

  // Sits above Private mode: both answer "what happens on screen while I run
  // this", and both are read before pressing Play rather than during.
  const navRow = document.createElement('div');
  navRow.className = 'filter-row';
  navRow.innerHTML = `
    <input type="checkbox" id="auto-nav" ${state.autoNavigate ? 'checked' : ''} />
    <label for="auto-nav">Auto-navigate — open each step's page during playback</label>
  `;
  app.appendChild(navRow);
  navRow.querySelector('#auto-nav').addEventListener('change', async (e) => {
    state.autoNavigate = e.target.checked;
    await chrome.storage.local.set({ autoNavigate: state.autoNavigate });
    setNotice(state.autoNavigate
      ? ''
      : "Auto-navigate off — steps on other pages show their notes without moving the tab.");
    render();
  });

  const privateRow = document.createElement('div');
  privateRow.className = 'filter-row';
  privateRow.innerHTML = `
    <input type="checkbox" id="private-mode" ${state.privateMode ? 'checked' : ''} />
    <label for="private-mode">Private mode — no tooltips on page, side panel only</label>
  `;
  app.appendChild(privateRow);
  privateRow.querySelector('#private-mode').addEventListener('change', (e) => {
    state.privateMode = e.target.checked;
    render(); // shows or hides the highlight option beneath it
  });

  // Only meaningful with Private mode on, so it only appears then — indented
  // under it to read as part of that choice.
  if (state.privateMode) {
    const hlRow = document.createElement('div');
    hlRow.className = 'filter-row sub-option';
    hlRow.innerHTML = `
      <input type="checkbox" id="private-highlight" ${state.privateHighlight ? 'checked' : ''} />
      <label for="private-highlight">Highlight the current step — a ring only, no text. Anyone watching your screen sees it too.</label>
    `;
    app.appendChild(hlRow);
    hlRow.querySelector('#private-highlight').addEventListener('change', async (e) => {
      state.privateHighlight = e.target.checked;
      await chrome.storage.local.set({ privateHighlight: state.privateHighlight });
    });
  }

  const overviewRow = document.createElement('div');
  overviewRow.className = 'filter-row';
  overviewRow.innerHTML = `
    <input type="checkbox" id="overview" ${state.overview ? 'checked' : ''} />
    <label for="overview">Overview — show every step on this page, with arrows</label>
  `;
  app.appendChild(overviewRow);
  overviewRow.querySelector('#overview').addEventListener('change', (e) => {
    state.overview = e.target.checked;
    syncOverview({ force: true });
  });

  // Practice run: works with either mode above. Public shows the notes in
  // each tooltip; private keeps them here as always. Either way Next loops.
  // A rule above it: practice isn't a third way to present, it's its own
  // kind of mode that goes on top of whichever one is chosen above.
  const practiceRule = document.createElement('hr');
  practiceRule.className = 'mode-rule';
  app.appendChild(practiceRule);
  const practiceRow = document.createElement('div');
  practiceRow.className = 'filter-row';
  practiceRow.innerHTML = `
    <input type="checkbox" id="practice" ${state.practice.on ? 'checked' : ''} />
    <label for="practice">Practice run — your notes show with every step, and Next loops instead of finishing</label>
  `;
  app.appendChild(practiceRow);
  practiceRow.querySelector('#practice').addEventListener('change', (e) => {
    state.practice.on = e.target.checked;
    render();
  });
  if (state.practice.on) {
    const n = tour.steps.length;
    const span = practiceSpan(tour) || { from: 0, to: Math.max(0, n - 1) };
    const loopRow = document.createElement('div');
    loopRow.className = 'filter-row sub-option practice-loop';
    loopRow.innerHTML = `
      <span>Loop steps</span>
      <input type="number" id="practice-from" min="1" max="${n}" value="${span.from + 1}" aria-label="First step of the loop" />
      <span>to</span>
      <input type="number" id="practice-to" min="1" max="${n}" value="${span.to + 1}" aria-label="Last step of the loop" />
      <button type="button" id="practice-all">Whole tour</button>
    `;
    app.appendChild(loopRow);
    const hint = document.createElement('div');
    hint.className = 'filter-row sub-option practice-hint';
    hint.textContent = 'Round 1 shows your notes whole. Each round after hides more of the words, different ones every time, '
      + 'so you learn them; click a blank to peek. The same number twice loops one step. '
      + 'In notes, start a line with [ ] for a checklist item.';
    app.appendChild(hint);
    loopRow.querySelector('#practice-from').addEventListener('change', (e) => {
      state.practice.from = e.target.value;
      if (state.practice.to != null && Number(state.practice.to) < Number(e.target.value)) state.practice.to = e.target.value;
      render();
    });
    loopRow.querySelector('#practice-to').addEventListener('change', (e) => {
      state.practice.to = e.target.value;
      render();
    });
    loopRow.querySelector('#practice-all').addEventListener('click', () => {
      state.practice.from = 1;
      state.practice.to = null;
      render();
    });
  }

  app.appendChild(renderTagsEditor(tour));

  top.querySelector('#back').addEventListener('click', () => {
    state.view = { name: 'list' };
    state.editingStepId = null;
    setNotice('');
    render();
  });
  top.querySelector('#play').addEventListener('click', () => playTour(tour.id));

  const nameInput = document.createElement('input');
  nameInput.type = 'text';
  nameInput.className = 'name-input';
  nameInput.value = tour.name;
  nameInput.addEventListener('change', async () => {
    tour.name = nameInput.value.trim() || 'Untitled tour';
    await saveTours();
  });
  app.appendChild(nameInput);

  app.appendChild(renderAiContext(tour));
  const chat = renderAiChat(tour);
  if (chat) app.appendChild(chat);
  const review = renderAiReview(tour);
  if (review) app.appendChild(review);

  renderStepList(tour);

  if (!tour.steps.length && !state.pickTarget) {
    app.insertAdjacentHTML('beforeend',
      `<div class="empty">No steps yet.<br>Go to the page you want to demo, then click "Add step" and pick an element.</div>`);
  }

  if (state.pickTarget) {
    const hint = document.createElement('div');
    hint.className = 'picking-hint';
    hint.innerHTML = `Click an element on the page, or drag a box to mark an area… (Esc to cancel) <button id="cancel-pick" style="margin-left:8px">Cancel</button>`;
    app.appendChild(hint);
    hint.querySelector('#cancel-pick').addEventListener('click', cancelPicker);
  } else {
    const actions = document.createElement('div');
    actions.className = 'detail-actions';
    const add = document.createElement('button');
    add.textContent = '+ Add step';
    add.addEventListener('click', () => { state.newStepGroupId = null; startPicker('new'); });
    const addGroupBtn = document.createElement('button');
    addGroupBtn.textContent = '+ New group';
    addGroupBtn.addEventListener('click', addGroup);
    actions.append(add, addGroupBtn);
    if (aiReady() && tour.steps.length) {
      const writeAll = document.createElement('button');
      writeAll.className = 'ai-write-all';
      writeAll.textContent = state.aiBusy === 'tour' ? '✨ Writing…' : '✨ Write all with AI';
      writeAll.disabled = !!state.aiBusy;
      writeAll.addEventListener('click', () => runAiWrite(tour, tour.steps.map((x) => x.id), 'tour'));
      actions.appendChild(writeAll);
    }
    app.appendChild(actions);
  }

  if (tour.steps.length) {
    const io = document.createElement('div');
    io.className = 'io-links';
    io.innerHTML = `<a id="export-tour">Export this tour</a><a id="export-text">Export as text</a>`;
    app.appendChild(io);
    io.querySelector('#export-tour').addEventListener('click', () => openExport(tour.id));
    io.querySelector('#export-text').addEventListener('click', () => openTextExport(tour.id));
  }
}

// Typed drag payload so drop targets can tell a step drag from a group drag.
function readDrag(e) {
  try {
    return JSON.parse(e.dataTransfer.getData('text/plain'));
  } catch (err) {
    return null;
  }
}

// Group-driven layout: each group's header + its steps, then the ungrouped
// steps. Absolute array index feeds the number badge and drag payload so both
// stay aligned with playback order.
function renderStepList(tour) {
  const list = document.createElement('ol');
  list.className = 'steps';

  const rowFor = (step) => {
    const i = tour.steps.indexOf(step);
    return state.editingStepId === step.id ? renderStepEditor(step) : renderStepRow(step, i);
  };

  for (const group of tourGroups(tour)) {
    const groupSteps = tour.steps.filter((s) => s.groupId === group.id);
    list.appendChild(renderGroupHeader(tour, group, groupSteps.length));
    if (!group.collapsed) {
      if (groupSteps.length) {
        groupSteps.forEach((s) => list.appendChild(rowFor(s)));
      } else {
        list.appendChild(renderGroupDropZone(group.id));
      }
      if (!state.pickTarget) {
        const addRow = document.createElement('li');
        addRow.className = 'group-add';
        addRow.innerHTML = `<button class="link-btn">+ Add step to this group</button>`;
        addRow.querySelector('button').addEventListener('click', () => {
          state.newStepGroupId = group.id;
          startPicker('new');
        });
        list.appendChild(addRow);
      }
    }
  }

  const ungrouped = tour.steps.filter((s) => s.groupId == null);
  if (ungrouped.length) {
    if (tourGroups(tour).length) {
      const divider = document.createElement('li');
      divider.className = 'ungrouped-divider';
      divider.textContent = 'Ungrouped';
      makeStepDropTarget(divider, null);
      list.appendChild(divider);
    }
    ungrouped.forEach((s) => list.appendChild(rowFor(s)));
  }

  app.appendChild(list);
}

// Shared drop behavior for zones that assign a step to a group (or ungroup it
// when groupId is null).
function makeStepDropTarget(el, groupId) {
  el.addEventListener('dragover', (e) => {
    e.preventDefault();
    el.classList.add('dragover');
  });
  el.addEventListener('dragleave', () => el.classList.remove('dragover'));
  el.addEventListener('drop', (e) => {
    e.preventDefault();
    el.classList.remove('dragover');
    const d = readDrag(e);
    if (d && d.kind === 'step') moveStepToGroup(d.index, groupId);
  });
}

function renderGroupDropZone(groupId) {
  const li = document.createElement('li');
  li.className = 'group-dropzone';
  li.textContent = 'Drop steps here';
  makeStepDropTarget(li, groupId);
  return li;
}

function renderGroupHeader(tour, group, count) {
  const li = document.createElement('li');
  li.className = 'group-header';
  li.innerHTML = `
    <span class="ghandle" draggable="true" title="Drag to reorder group">⠿</span>
    <span class="chevron">${group.collapsed ? '▸' : '▾'}</span>
    <input class="group-name" type="text" value="${esc(group.name)}" />
    <span class="group-count">${count}</span>
    <button class="icon danger group-del" title="Delete group (keeps its steps)">🗑</button>
  `;
  li.querySelector('.chevron').addEventListener('click', () => toggleGroupCollapse(group.id));
  const nameInput = li.querySelector('.group-name');
  nameInput.addEventListener('change', async () => {
    group.name = nameInput.value.trim() || 'Untitled group';
    await saveTours();
  });
  li.querySelector('.group-del').addEventListener('click', () => deleteGroup(group.id));

  // Only the handle initiates a group drag, so the rename input stays clickable.
  li.querySelector('.ghandle').addEventListener('dragstart', (e) => {
    e.dataTransfer.setData('text/plain', JSON.stringify({ kind: 'group', groupId: group.id }));
    e.dataTransfer.effectAllowed = 'move';
  });
  li.addEventListener('dragover', (e) => {
    e.preventDefault();
    li.classList.add('dragover');
  });
  li.addEventListener('dragleave', () => li.classList.remove('dragover'));
  li.addEventListener('drop', (e) => {
    e.preventDefault();
    li.classList.remove('dragover');
    const d = readDrag(e);
    if (d && d.kind === 'step') moveStepToGroup(d.index, group.id);
    else if (d && d.kind === 'group') moveGroup(d.groupId, group.id);
  });
  return li;
}

function renderStepRow(step, index) {
  const li = document.createElement('li');
  li.className = 'step' + (step.groupId != null ? ' grouped' : '');
  li.draggable = true;
  li.dataset.index = index;
  li.innerHTML = `
    <span class="handle" title="Drag to reorder">⠿</span>
    <span class="num" style="--acc:${stepColor(step)}">${index + 1}</span>
    <div class="info">
      <div class="title">${esc(step.title)}</div>
      <div class="path" title="${esc(step.url)}">${
        // "Element or area?" is the first question behind every "why is this
        // step highlighting the wrong thing", so don't make them open the
        // editor to find out.
        isRegion(step) ? '<span class="step-kind">area</span>' : ''
      }${esc(shortPath(step.url))}</div>
    </div>
    <button class="icon goto" title="Open this step's page">↗</button>
    <button class="icon edit" title="Edit step">✏️</button>
    <button class="icon danger delete" title="Delete step (you can undo)" aria-label="Delete step">${ICON.trash}</button>
  `;
  li.querySelector('.goto').addEventListener('click', () => openStepUrl(step));
  li.querySelector('.edit').addEventListener('click', () => {
    state.editingStepId = step.id;
    render();
  });
  li.querySelector('.delete').addEventListener('click', () => {
    if (confirm(`Delete step ${index + 1}, “${step.title}”?\n\nYou can undo it right after.`)) deleteStep(step.id);
  });

  li.addEventListener('dragstart', (e) => {
    e.dataTransfer.setData('text/plain', JSON.stringify({ kind: 'step', index }));
    e.dataTransfer.effectAllowed = 'move';
  });
  li.addEventListener('dragover', (e) => {
    e.preventDefault();
    li.classList.add('dragover');
  });
  li.addEventListener('dragleave', () => li.classList.remove('dragover'));
  li.addEventListener('drop', (e) => {
    e.preventDefault();
    li.classList.remove('dragover');
    const d = readDrag(e);
    if (d && d.kind === 'step') moveStepOntoStep(d.index, index);
  });
  return li;
}

function renderTagsEditor(tour) {
  const wrap = document.createElement('div');
  wrap.className = 'tags-editor';

  const chips = document.createElement('div');
  chips.className = 'tag-chips';
  for (const tag of tourTags(tour)) {
    const chip = document.createElement('span');
    chip.className = 'tag-chip';
    chip.innerHTML = `${esc(tag)}<button class="tag-x" title="Remove tag">×</button>`;
    chip.querySelector('.tag-x').addEventListener('click', async () => {
      removeTag(tour, tag);
      // A tag that no longer exists anywhere would otherwise leave the list
      // filtered by something unselectable.
      state.tagFilter = state.tagFilter.filter((t) => allTags().some((a) => a.toLowerCase() === t.toLowerCase()));
      await saveTours();
      render();
    });
    chips.appendChild(chip);
  }
  wrap.appendChild(chips);

  const input = document.createElement('input');
  input.type = 'text';
  input.className = 'tag-input';
  input.placeholder = tourTags(tour).length ? 'Add another tag…' : 'Add a tag…';
  input.setAttribute('aria-label', 'Add a tag');

  const commit = async () => {
    const raw = input.value;
    input.value = '';
    if (!addTag(tour, raw)) return;
    await saveTours();
    render();
  };

  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ',') {
      e.preventDefault();
      commit();
    }
  });
  // Typing a tag and clicking away should keep it, not silently discard it.
  input.addEventListener('blur', () => { if (input.value.trim()) commit(); });

  wrap.appendChild(input);
  return wrap;
}

function renderStepEditor(step) {
  const region = isRegion(step);
  const li = document.createElement('li');
  li.className = 'step-edit';
  const targetingFields = region
    ? `
    <label>Highlighted area (page pixels)</label>
    <div class="region-row">
      <span><label for="edit-rx">X</label><input type="number" id="edit-rx" min="0" step="1" /></span>
      <span><label for="edit-ry">Y</label><input type="number" id="edit-ry" min="0" step="1" /></span>
      <span><label for="edit-rw">W</label><input type="number" id="edit-rw" min="1" step="1" /></span>
      <span><label for="edit-rh">H</label><input type="number" id="edit-rh" min="1" step="1" /></span>
    </div>
    <div class="region-readout" id="region-readout"></div>`
    : `
    <label for="edit-selector">CSS selector</label>
    <input type="text" id="edit-selector" class="selector-input" />
    <label for="edit-match-text">Match by text (used when the selector matches several elements)</label>
    <input type="text" id="edit-match-text" class="selector-input" />`;
  const onThisPage = !state.activeUrl || urlMatches(step.url, state.activeUrl);
  li.innerHTML = `
    <div class="edit-on-page">
      <input type="checkbox" id="edit-on-page" ${state.editOnPage ? 'checked' : ''} />
      <label for="edit-on-page">Show the card on the page</label>
    </div>
    <div class="page-hint" id="page-hint">${onThisPage ? ''
      : 'This step is on another page. <a id="hint-open">Open it</a> to edit it there.'}</div>
    <label for="edit-title">Title</label>
    <input type="text" id="edit-title" />
    ${draftHtml(step.id, 'title')}
    <label for="edit-body">Content</label>
    <textarea id="edit-body"></textarea>
    ${draftHtml(step.id, 'body')}
    <label for="edit-placement">Placement</label>
    <select id="edit-placement">
      <option value="auto">Auto</option>
      <option value="top">Top</option>
      <option value="bottom">Bottom</option>
      <option value="left">Left</option>
      <option value="right">Right</option>
    </select>
    <label>Colour <span class="label-note">the audience sees it too, as a cue for you</span></label>
    <div class="swatches" role="radiogroup" aria-label="Step colour">
      ${STEP_COLORS.map((c) => `<button type="button" class="swatch" role="radio" data-hex="${c.hex}"
        title="${esc(colorTitle(c.hex))}" aria-label="${esc(colorTitle(c.hex))}" aria-checked="${stepColor(step) === c.hex}"
        style="--sw:${c.hex}"></button>`).join('')}
      <span class="swatch-label" id="swatch-label">${esc(colorTitle(stepColor(step)))}</span>
    </div>
    <label for="edit-notes">Private notes (presenter only — never shown to audience) <span class="label-note">start a line with [ ] for a checklist</span></label>
    <textarea id="edit-notes"></textarea>
    ${draftHtml(step.id, 'notes')}
    <label>Quick jumps <span class="label-note">shortcuts to other steps, only in your side panel</span></label>
    <div class="jumps-editor" id="jumps-editor"></div>
    ${aiReady() ? `
    <label for="edit-ai-hint">Hint for AI (optional)</label>
    <input type="text" id="edit-ai-hint" placeholder="e.g. mention it replaces slide decks" />` : ''}
    <label for="edit-url">Page URL (end with * for prefix match)</label>
    <input type="text" id="edit-url" />
    ${targetingFields}
    <div class="actions">
      <span class="autosave-note">Saves as you type</span>
      ${aiReady() ? `<button id="ai-write-step" ${state.aiBusy ? 'disabled' : ''}>${
        state.aiBusy === step.id || state.aiBusy === 'tour' ? '✨ Writing…' : '✨ Write with AI'}</button>` : ''}
      <button id="repick">${region ? 'Re-mark area' : 'Re-pick element'}</button>
      <button class="primary" id="done-edit">Done</button>
    </div>
  `;
  li.querySelector('#edit-title').value = step.title;
  li.querySelector('#edit-body').value = step.body;
  li.querySelector('#edit-notes').value = step.notes || '';
  li.querySelector('#edit-placement').value = step.placement || 'auto';
  li.querySelector('#edit-url').value = step.url;
  if (region) {
    const ids = { 'edit-rx': 'x', 'edit-ry': 'y', 'edit-rw': 'w', 'edit-rh': 'h' };
    const readout = li.querySelector('#region-readout');
    const paint = () => {
      const w = li.querySelector('#edit-rw').value;
      const h = li.querySelector('#edit-rh').value;
      readout.textContent = `${w} × ${h} px`;
    };
    for (const [id, key] of Object.entries(ids)) {
      const input = li.querySelector(`#${id}`);
      input.value = step.region[key];
      input.addEventListener('input', paint);
    }
    paint();
  } else {
    li.querySelector('#edit-selector').value = step.selector;
    li.querySelector('#edit-match-text').value = step.matchText || '';
  }

  // The text fields save as you type and mirror onto the page's card.
  [['edit-title', 'title'], ['edit-body', 'body'], ['edit-notes', 'notes'], ['edit-ai-hint', 'aiHint']].forEach(([id, field]) => {
    const input = li.querySelector(`#${id}`);
    if (!input) return; // the hint only exists once an AI is connected
    if (field === 'aiHint') input.value = step.aiHint || '';
    input.addEventListener('input', () => {
      step[field] = input.value;
      scheduleSave();
      pushToPage(step.id, { [field]: input.value });
    });
  });
  // An empty title is fine mid-edit, not as a result.
  const title = li.querySelector('#edit-title');
  title.addEventListener('blur', () => {
    if (title.value.trim()) return;
    step.title = 'Untitled step';
    title.value = step.title;
    scheduleSave();
    pushToPage(step.id, { title: step.title });
  });
  renderJumpsEditor(li.querySelector('#jumps-editor'), currentTour(), step);
  li.querySelectorAll('.swatch').forEach((sw) => sw.addEventListener('click', () => {
    const hex = sw.dataset.hex;
    if (hex === STEP_COLORS[0].hex) delete step.color; // default = no colour stored
    else step.color = hex;
    li.querySelectorAll('.swatch').forEach((o) => o.setAttribute('aria-checked', String(o === sw)));
    const label = li.querySelector('#swatch-label');
    if (label) label.textContent = colorTitle(hex);
    const num = app.querySelector(`li.step[data-index="${currentTour().steps.indexOf(step)}"] .num`);
    if (num) num.style.setProperty('--acc', stepColor(step));
    scheduleSave();
    syncPageEditor({ force: true }); // the box on the page repaints in the new colour
    syncOverview({ force: true });
  }));
  li.querySelector('#edit-placement').addEventListener('change', (e) => {
    step.placement = e.target.value;
    scheduleSave();
    pushToPage(step.id, { placement: step.placement });
  });
  const targetIds = region
    ? ['edit-url', 'edit-rx', 'edit-ry', 'edit-rw', 'edit-rh']
    : ['edit-url', 'edit-selector', 'edit-match-text'];
  targetIds.forEach((id) => {
    li.querySelector(`#${id}`).addEventListener('change', () => {
      commitTargeting(step);
      scheduleSave();
      syncPageEditor({ force: true }); // the box has to move to the new target
    });
  });

  li.querySelector('#edit-on-page').addEventListener('change', (e) => {
    state.editOnPage = e.target.checked;
    chrome.storage.local.set({ editOnPage: state.editOnPage });
    syncPageEditor({ force: true });
  });
  const open = li.querySelector('#hint-open');
  if (open) open.addEventListener('click', () => openStepUrl(step));

  li.querySelector('#repick').addEventListener('click', async () => {
    const what = region ? 'Mark a new area for this step?' : 'Pick a new element for this step?';
    if (!confirm(`${what}\n\nIts current target is replaced once you pick.`)) return;
    await flushSave();
    startPicker(step.id);
  });
  li.querySelector('#done-edit').addEventListener('click', finishEditing);
  const aiBtn = li.querySelector('#ai-write-step');
  if (aiBtn) aiBtn.addEventListener('click', () => runAiWrite(currentTour(), [step.id], step.id));
  wireDraftButtons(li);
  return li;
}

// Rows of [label][target step][×] plus "+ Add quick jump". Targets are stored
// by step id, so reordering steps never points a jump at the wrong one.
function renderJumpsEditor(box, tour, step) {
  box.innerHTML = '';
  const jumps = Array.isArray(step.jumps) ? step.jumps : [];
  const others = tour.steps.map((s, i) => ({ s, i })).filter(({ s }) => s.id !== step.id);
  jumps.forEach((j, k) => {
    const row = document.createElement('div');
    row.className = 'jump-row';
    row.innerHTML = `
      <input type="text" class="jump-label" placeholder="Label, e.g. Robotics" />
      <select class="jump-to">${others.map(({ s, i }) =>
        `<option value="${esc(s.id)}">${i + 1}. ${esc(s.title)}</option>`).join('')}</select>
      <button class="icon danger jump-del" title="Remove this quick jump" aria-label="Remove quick jump">×</button>`;
    const label = row.querySelector('.jump-label');
    const to = row.querySelector('.jump-to');
    label.value = j.label || '';
    if (others.some(({ s }) => s.id === j.to)) to.value = j.to;
    else { j.to = to.value; scheduleSave(); } // its step was deleted: fall back to the first
    label.addEventListener('input', () => { j.label = label.value; scheduleSave(); });
    to.addEventListener('change', () => { j.to = to.value; scheduleSave(); });
    row.querySelector('.jump-del').addEventListener('click', () => {
      step.jumps = jumps.filter((_, x) => x !== k);
      scheduleSave();
      renderJumpsEditor(box, tour, step);
    });
    box.appendChild(row);
  });
  const add = document.createElement('button');
  add.className = 'link-btn jump-add';
  add.textContent = others.length ? '+ Add quick jump' : 'Add another step first to jump to it';
  add.disabled = !others.length;
  add.addEventListener('click', () => {
    step.jumps = jumps.concat({ id: uid(), label: '', to: others[0].s.id });
    scheduleSave();
    renderJumpsEditor(box, tour, step);
    const inputs = box.querySelectorAll('.jump-label');
    if (inputs.length) inputs[inputs.length - 1].focus();
  });
  box.appendChild(add);
}

// ---------- Call Helper strip ----------
// Call Helper (a free companion extension) listens to the call and suggests
// answers. Chrome shows one side panel at a time, so while presenting you'd
// lose one of the two; instead its own panel page sits in a strip at the
// bottom of this one. It's Call Helper's page, run by Call Helper with its
// own storage and AI: this file only makes room and never sees inside it.
// Not installed or switched off in Settings: no strip, nothing changes.

// `keep`: a missed answer leaves a showing strip alone, so a slow wake-up
// of Call Helper never pulls the strip out from under a running call.
async function findCallHelper(keep = false) {
  const res = await chrome.runtime.sendMessage({ type: 'CALL_HELPER_FIND' }).catch(() => null);
  const found = res && res.id && res.url ? res : null;
  if (!found && keep && state.callHelper) return;
  state.callHelper = found;
  syncCallHelper();
}

function syncCallHelper() {
  const slot = document.getElementById('ch-slot');
  const ch = state.chSlot ? state.callHelper : null;
  let frame = slot.querySelector('iframe');
  if (!ch) {
    if (frame) frame.remove();
    slot.hidden = true;
    document.body.classList.remove('has-ch', 'ch-open');
    return;
  }
  if (!frame || frame.dataset.src !== ch.url) {
    if (frame) frame.remove();
    frame = document.createElement('iframe');
    frame.title = 'Call Helper';
    frame.dataset.src = ch.url;
    frame.src = ch.url;
    // Its on-device speech check needs its own permission, not just the mic.
    frame.allow = 'microphone; on-device-speech-recognition';
    slot.appendChild(frame);
  }
  slot.hidden = false;
  slot.classList.toggle('open', state.chOpen);
  document.body.classList.add('has-ch');
  document.body.classList.toggle('ch-open', state.chOpen);
  const bar = document.getElementById('ch-bar');
  bar.setAttribute('aria-expanded', String(state.chOpen));
  bar.querySelector('.ch-toggle').textContent = state.chOpen ? 'Close ▾' : 'Open ▴';
}

function setCallHelperOpen(open) {
  state.chOpen = open;
  chrome.storage.local.set({ callHelperOpen: open });
  syncCallHelper();
}

document.getElementById('ch-bar').addEventListener('click', () => setCallHelperOpen(!state.chOpen));

// Call Helper asking for room (its Start needs the full view). Only from the
// framed page itself, at the address it was given.
window.addEventListener('message', (e) => {
  const frame = document.querySelector('#ch-slot iframe');
  if (!frame || e.source !== frame.contentWindow || !state.callHelper) return;
  if (e.origin !== `chrome-extension://${state.callHelper.id}`) return;
  if (e.data && e.data.type === 'ch-expand' && !state.chOpen) setCallHelperOpen(true);
});

// Installed, removed or switched off since the panel opened.
window.addEventListener('focus', () => { findCallHelper(true); });

// ---------- wiring ----------

chrome.runtime.onMessage.addListener((msg, sender) => {
  if (msg.type === 'EDITOR_INPUT' || msg.type === 'EDITOR_CLOSE'
      || msg.type === 'AI_WRITE_STEP' || msg.type === 'AI_DRAFT' || msg.type === 'EDITOR_ACTION') {
    // Only the tab we put the card on gets to edit the step.
    const pe = state.pageEditor;
    if (!pe || !sender.tab || sender.tab.id !== pe.tabId) return;
    if (msg.type === 'EDITOR_INPUT') onEditorInput(msg);
    else if (msg.type === 'EDITOR_ACTION') {
      // Already confirmed on the card. The card has closed itself.
      if (msg.stepId !== pe.stepId || !findStep(msg.stepId)) return;
      state.pageEditor = null;
      if (msg.action === 'delete') flushSave().then(() => deleteStep(msg.stepId));
      else if (msg.action === 'repick') flushSave().then(() => startPicker(msg.stepId));
    }
    else if (msg.type === 'AI_WRITE_STEP') {
      if (msg.stepId === pe.stepId) runAiWrite(currentTour(), [msg.stepId], msg.stepId);
    } else if (msg.type === 'AI_DRAFT') {
      if (msg.stepId === pe.stepId && DRAFT_FIELDS.includes(msg.field)) decideDraft(msg.stepId, msg.field, !!msg.keep);
    }
    else if (state.editingStepId === msg.stepId) {
      state.pageEditor = null; // the page already closed its card
      finishEditing();
    }
    return;
  }
  if (msg.type === 'OVERVIEW_PICK') {
    if (!sender.tab || sender.tab.id !== state.overviewTab || state.pickTarget) return;
    if (!findStep(msg.stepId)) return;
    flushSave();
    state.editingStepId = msg.stepId;
    render();
    return;
  }
  if (msg.type === 'PICKER_RESULT') {
    onPickerResult(msg);
  } else if (msg.type === 'PICKER_CANCELLED') {
    state.pickTarget = null;
    render();
  } else if (msg.type === 'PRIVATE_LOCK') {
    state.privateLocked = !!msg.locked;
    state.privateStepIndex = msg.stepIndex;
    if (!state.presenterEditing) renderPresenterView();
  } else if (msg.type === 'PRIVATE_STEP_ACTIVE') {
    if (state.privateLocked) return; // a hover that raced the lock
    state.privateStepIndex = msg.stepIndex;
    // Don't redraw over an open editor because the mouse drifted on the page.
    if (!state.presenterEditing) renderPresenterView();
  }
});

async function refreshActiveUrl() {
  const tab = await getActiveTab();
  const url = tab?.url || '';
  if (url !== state.activeUrl) {
    state.activeUrl = url;
    // The list filters by page, and an open editor says whether its step is
    // on this page — everything else on the detail view doesn't care.
    if (state.view.name !== 'list' && !state.editingStepId) return;
    // A running tour owns the panel — don't paint the list over the
    // presenter view just because navigation changed the URL.
    const pb = await getPlayback();
    const { privateWatch } = await chrome.storage.session.get('privateWatch');
    if (pb || privateWatch) return;
    render();
  }
}

chrome.tabs.onActivated.addListener(() => {
  refreshActiveUrl();
  if (state.editingStepId) syncPageEditor();
  if (state.overview) syncOverview();
});
chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
  if (changeInfo.url || changeInfo.status === 'complete') refreshActiveUrl();
  if (changeInfo.status === 'complete') rearmPrivateWatch(tabId);
  // A reload wipes the card along with the page; put it back once it loads.
  if (changeInfo.status === 'complete' && state.editingStepId
      && (!state.pageEditor || state.pageEditor.tabId === tabId)) {
    syncPageEditor({ force: true });
  }
  if (changeInfo.status === 'complete' && state.overview) syncOverview({ force: true });
  // Single-page sites change the URL without loading a page; the overview
  // has to switch to that page's steps all the same.
  else if (changeInfo.url && state.overview) syncOverview();
});

chrome.storage.onChanged.addListener(async (changes, area) => {
  // saveStore() writes tours and folders in one call, so a single event can
  // carry both. Take the state updates first, then render exactly once —
  // rendering inside each branch would render twice for one logical change.
  if (area === 'local' && (changes.tours || changes.folders)) {
    // Our own save coming back. Re-rendering would pull the cursor out of
    // the field mid-word (save-as-you-type in the step editor and in Demo
    // context), and swapping in the stored copy would leave an open editor
    // writing to objects nobody saves any more. Every save site already shows
    // its change on screen, so nothing is lost by skipping the echo.
    if (changes.tours && !changes.folders && isOwnWrite(changes.tours.newValue)) return;
    if (changes.tours) state.tours = changes.tours.newValue || {};
    if (changes.folders) {
      const next = changes.folders.newValue;
      state.folders = Array.isArray(next) ? next : [];
    }
    if (state.presenterEditing) return; // keep the open editor
    // Stay on the presenter view if a tour is running (e.g. after a mid-run edit).
    const pb = await getPlayback();
    const { privateWatch } = await chrome.storage.session.get('privateWatch');
    if (pb || privateWatch) renderPresenterView();
    else render();
  }
  if (area === 'session' && changes.playback) {
    if (state.presenterEditing) return;
    if (changes.playback.newValue) renderPresenterView();
    else render();
  }
  if (area === 'session' && changes.privateWatch) {
    if (!changes.privateWatch.newValue && !state.presenterEditing) render();
  }
});

document.getElementById('settings-btn').addEventListener('click', () => {
  if (state.showSettings) closeSettings();
  else openSettings();
});

document.getElementById('ai-btn').addEventListener('click', () => {
  if (state.showAi) closeAiSettings();
  else openAiSettings();
});

document.getElementById('help-btn').addEventListener('click', async () => {
  state.showHelp = !state.showHelp;
  if (state.showHelp) state.showSettings = false;
  await chrome.storage.local.set({ helpSeen: true });
  render();
});

(async function init() {
  await loadStore();
  await refreshActiveUrl();
  // First run: open the quick-start help until the user dismisses it once.
  const { firstUsedAt, showAll, autoNavigate, editOnPage, privateHighlight,
    colorLabels, playMode, onOpen, stepArrows, practiceDefault, aiPrompt, callHelperSlot, callHelperOpen } =
    await chrome.storage.local.get(['firstUsedAt', 'showAll', 'autoNavigate', 'editOnPage', 'privateHighlight',
      'colorLabels', 'playMode', 'onOpen', 'stepArrows', 'practiceDefault', 'aiPrompt', 'callHelperSlot', 'callHelperOpen']);
  state.chSlot = callHelperSlot !== false;
  state.chOpen = callHelperOpen === true;
  state.practiceDefault = practiceDefault === true;
  state.practice.on = state.practiceDefault;
  state.aiPrompt = typeof aiPrompt === 'string' ? aiPrompt : '';
  state.colorLabels = colorLabels && typeof colorLabels === 'object' ? colorLabels : {};
  state.playMode = playMode === 'private' ? 'private' : 'public';
  state.privateMode = state.playMode === 'private';
  state.onOpen = ['overview', 'private'].includes(onOpen) ? onOpen : 'none';
  state.stepArrows = stepArrows !== false;
  // Absent means "never touched", which is on for all four — not false.
  state.privateHighlight = privateHighlight !== false;
  state.showAll = showAll !== false;
  state.autoNavigate = autoNavigate !== false;
  state.editOnPage = editOnPage !== false;
  // First run used to open the quick start here; the welcome screen does
  // that job now, so help only opens when asked for.
  state.showHelp = false;
  // Stamped once, on the first open after install (or after the update that
  // introduced it). The old 7-day snooze key is dead weight now.
  state.firstUsedAt = firstUsedAt || Date.now();
  if (!firstUsedAt) await chrome.storage.local.set({ firstUsedAt: state.firstUsedAt });
  chrome.storage.local.remove('supportSnoozedUntil');
  state.license = await loadLicense();
  state.ai = await aiLoadSettings();
  if (state.schemaAhead) {
    setNotice('These tours were saved by a newer version of Demo Training — some things may not appear.');
  }
  const pb = await getPlayback();
  const { privateWatch, checkTicks } = await chrome.storage.session.get(['privateWatch', 'checkTicks']);
  // Reopening the panel mid-run keeps the boxes already ticked.
  if (checkTicks && typeof checkTicks === 'object') state.checks = checkTicks;
  if (pb || privateWatch) renderPresenterView();
  else render();
  findCallHelper();
})();
