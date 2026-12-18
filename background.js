// Demo Training — build and play guided tooltip tours on any website.
// Copyright (C) 2026 Carlos Garcia. Business Source License 1.1: free for
// personal, educational and nonprofit use; see the LICENSE file for the terms.
// SPDX-License-Identifier: BUSL-1.1

// Demo Training — service worker.
// Owns cross-page playback state ({tourId, stepIndex, tabId} in storage.session)
// and routes messages between the side panel and content scripts.

importScripts('shared/url-match.js', 'shared/bridge.js');

const PLAYBACK_KEY = 'playback';

chrome.runtime.onInstalled.addListener(() => {
  chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });
});

// Playback is folder-blind, deliberately. Folders live under a separate
// `folders` storage key and are presentation-only, so the shape of `tours`
// stays an id->tour map and must stay that way: anything else stored under this
// key would surface here as a bogus tour. That isolation is what makes a schema
// migration safe during an extension update, when this worker may still be the
// old script running against a new side panel.
async function getTours() {
  const { tours } = await chrome.storage.local.get('tours');
  return tours || {};
}

async function getPlayback() {
  const data = await chrome.storage.session.get(PLAYBACK_KEY);
  return data[PLAYBACK_KEY] || null;
}

async function setPlayback(playback) {
  if (playback) {
    await chrome.storage.session.set({ [PLAYBACK_KEY]: playback });
  } else {
    await chrome.storage.session.remove(PLAYBACK_KEY);
  }
}

// ---------- Call Helper ----------
// Call Helper is a free companion extension, a live assistant for calls. When
// both are installed it reads a tour as its plan for the call and follows
// along. How the two talk is in shared/bridge.js (the same file in both
// extensions): this side sends a snapshot whenever something changes, answers
// a few questions, and does the actions listed in BRIDGE.actions. Messages
// go straight between the two extensions in this Chrome; nothing leaves the
// browser. Only Call Helper's IDs may ask, since tours hold private notes.

// Checklist ticks for the run in progress: stepId -> [true/false per
// checklist line]. The side panel keeps them here so Call Helper sees them.
const TICKS_KEY = 'checkTicks';
// The tour the side panel is showing, so Call Helper can offer it as the
// plan for the call before Play is pressed. The panel keeps it up to date.
const OPEN_TOUR_KEY = 'openTourId';
// Private mode (steps in the side panel only) keeps its step in the panel,
// not in playback; the panel copies it here: {tourId, stepIndex} or null.
const PRIVATE_STEP_KEY = 'privateStep';

async function bridgeSnapshot() {
  const [tours, playback, ticks, openTourId] = await Promise.all([
    getTours(),
    Promise.all([getPlayback(), chrome.storage.session.get(PRIVATE_STEP_KEY).then((d) => d[PRIVATE_STEP_KEY] || null)])
      .then(([pb, priv]) => pb || priv),
    chrome.storage.session.get(TICKS_KEY).then((d) => d[TICKS_KEY] || {}),
    chrome.storage.session.get(OPEN_TOUR_KEY).then((d) => d[OPEN_TOUR_KEY] || null),
  ]);
  return bridgeState({ version: chrome.runtime.getManifest().version, tours, playback, ticks, openTourId });
}

// Fire and forget: Call Helper may not be installed. Many changes in a row
// (typing in a step) send one snapshot.
let stateTimer = null;
function tellCallHelper() {
  clearTimeout(stateTimer);
  stateTimer = setTimeout(async () => {
    const state = await bridgeSnapshot().catch(() => null);
    if (!state) return;
    BRIDGE.callHelperIds.forEach((id) => {
      chrome.runtime.sendMessage(id, { type: 'STATE', protocol: BRIDGE.protocol, state }).catch(() => {});
    });
  }, 150);
}

chrome.storage.onChanged.addListener((changes, area) => {
  if ((area === 'local' && changes.tours) || (area === 'session' && (changes[PLAYBACK_KEY] || changes[TICKS_KEY] || changes[OPEN_TOUR_KEY] || changes[PRIVATE_STEP_KEY]))) {
    tellCallHelper();
  }
});

// What Call Helper may ask this side to do: the names in BRIDGE.actions.
const BRIDGE_ACTIONS = {
  async tickCheck({ stepId, n, on }) {
    if (typeof stepId !== 'string' || !Number.isInteger(n) || n < 0 || n > 500) return { ok: false, error: 'Bad tick.' };
    const ticks = (await chrome.storage.session.get(TICKS_KEY))[TICKS_KEY] || {};
    const list = Array.isArray(ticks[stepId]) ? ticks[stepId] : [];
    if (list[n] === !!on) return { ok: true };
    list[n] = !!on;
    ticks[stepId] = list;
    await chrome.storage.session.set({ [TICKS_KEY]: ticks });
    return { ok: true };
  },
  // Always a new tab: the person is in a call, and its tab must stay put.
  async playTour({ tourId, stepIndex }) {
    const tour = typeof tourId === 'string' && (await getTours())[tourId];
    if (!tour || !tour.steps.length) return { ok: false, error: 'No tour with that id.' };
    const at = Number.isInteger(stepIndex) ? Math.min(Math.max(0, stepIndex), tour.steps.length - 1) : 0;
    const tab = await chrome.tabs.create({ url: stepStartUrl(tour.steps[at]), active: true });
    // The side panel plays it the way its Play button would (Private mode
    // included) once the page is there; with no panel open, tooltips.
    await tabLoaded(tab.id, 15000);
    const viaPanel = await Promise.race([
      chrome.runtime.sendMessage({ type: 'PANEL_PLAY_TOUR', tourId, stepIndex: at, tabId: tab.id }).catch(() => null),
      new Promise((resolve) => { setTimeout(() => resolve(null), 5000); }),
    ]);
    if (!(viaPanel && viaPanel.ok)) await startTour(tourId, at, tab.id, null);
    return { ok: true, tabId: tab.id };
  },
};

// Resolves once the tab has loaded (or after `ms`, or if it's gone).
function tabLoaded(tabId, ms) {
  return new Promise((resolve) => {
    const done = () => { chrome.tabs.onUpdated.removeListener(on); clearTimeout(timer); resolve(); };
    const on = (id, info) => { if (id === tabId && info.status === 'complete') done(); };
    const timer = setTimeout(done, ms);
    chrome.tabs.onUpdated.addListener(on);
    chrome.tabs.get(tabId).then((t) => { if (t.status === 'complete') done(); }, done);
  });
}

// Where a new tab for a step should open: its page when it's an address,
// else a blank tab to browse from.
function stepStartUrl(step) {
  const url = step && step.url ? step.url.replace(/\*+$/, '') : '';
  return /^https?:\/\/[^*]+$/.test(url) ? url : 'about:blank';
}

// The tab Call Helper is listening to (or set to), if it's installed.
async function callHelperCallTab() {
  for (const id of BRIDGE.callHelperIds) {
    try {
      const res = await Promise.race([
        chrome.runtime.sendMessage(id, { type: 'PING', protocol: BRIDGE.protocol }),
        new Promise((resolve) => { setTimeout(() => resolve(null), 800); }),
      ]);
      if (res && res.ok && Number.isInteger(res.callTabId)) return res.callTabId;
    } catch (e) { /* not installed */ }
  }
  return null;
}

// Play pressed while the active tab is a call (a web call app, or the tab
// Call Helper listens to): open the tour in a new tab instead, so the
// presenter doesn't navigate themselves out of the call.
async function demoTabFor(tabId, tour, stepIndex) {
  let tab = null;
  try { tab = await chrome.tabs.get(tabId); } catch (e) { return { tabId, opened: false }; }
  const isCall = bridgeIsCallUrl(tab.url || '') || (await callHelperCallTab()) === tabId;
  if (!isCall) return { tabId, opened: false };
  const created = await chrome.tabs.create({ url: stepStartUrl(tour && tour.steps[stepIndex]), active: true, index: tab.index + 1 });
  return { tabId: created.id, opened: true };
}

// Is Call Helper installed, and which of its pages may the side panel show
// in its bottom strip? {id, url} or null. The page is Call Helper's own side
// panel, run by Call Helper: nothing of it is rebuilt here, and it only
// opens up to the IDs it lists, so the strip can't show anything else.
async function findCallHelper() {
  for (const id of BRIDGE.callHelperIds) {
    try {
      const res = await Promise.race([
        chrome.runtime.sendMessage(id, { type: 'PING', protocol: BRIDGE.protocol }),
        new Promise((resolve) => { setTimeout(() => resolve(null), 1500); }),
      ]);
      if (res && res.ok && res.app === 'call-helper' && typeof res.embed === 'string' && /^[\w/.-]+\.html(\?[\w=&-]*)?$/.test(res.embed)) {
        return { id, url: `chrome-extension://${id}/${res.embed}` };
      }
    } catch (e) { /* not installed, or switched off */ }
  }
  return null;
}

chrome.runtime.onMessageExternal.addListener((msg, sender, sendResponse) => {
  if (!BRIDGE.callHelperIds.includes(sender.id) || !msg) return undefined;
  (async () => {
    switch (msg.type) {
      case 'PING':
        return { ok: true, app: 'demo-training', version: chrome.runtime.getManifest().version, protocol: BRIDGE.protocol, actions: Object.keys(BRIDGE_ACTIONS) };
      case 'GET_STATE':
        return { ok: true, state: await bridgeSnapshot() };
      case 'GET_TOUR': {
        const tour = (await getTours())[msg.tourId];
        return tour ? { ok: true, tour: bridgeTour(tour) } : { ok: false, error: 'No tour with that id.' };
      }
      case 'ACTION': {
        const act = Object.prototype.hasOwnProperty.call(BRIDGE_ACTIONS, msg.name) && BRIDGE_ACTIONS[msg.name];
        return act ? act(msg.args || {}) : { ok: false, error: `Demo Training can't ${msg.name} (version ${chrome.runtime.getManifest().version}).` };
      }
      default:
        return { ok: false, error: `Unknown request ${msg.type}` };
    }
  })().then(sendResponse, (e) => sendResponse({ ok: false, error: e.message }));
  return true;
});

// Content script may not exist on the tab (chrome:// pages, mid-navigation).
async function sendToTab(tabId, message) {
  try {
    return await chrome.tabs.sendMessage(tabId, message);
  } catch (e) {
    return null;
  }
}

// Deliver RENDER_STEP even when the content script isn't there yet — either
// the page is still loading (message beats document_idle) or it was opened
// before the extension loaded. Inject programmatically and retry.
async function renderStepInTab(tabId, payload) {
  if (await sendToTab(tabId, payload)) return;
  try {
    await chrome.scripting.insertCSS({ target: { tabId }, files: ['content/content.css'] });
    await chrome.scripting.executeScript({
      target: { tabId },
      files: ['shared/url-match.js', 'content/selector.js', 'content/picker.js', 'content/player.js'],
    });
    await sendToTab(tabId, payload);
  } catch (e) {
    // chrome:// page or tab gone — nothing to render into.
  }
}

// A practice run ({from, to} 0-based, plus which round of the loop) tells the
// page to show the notes too and to loop instead of finishing.
function stepPayload(tour, stepIndex, pb) {
  const practice = pb && practiceRange(pb.practice, tour);
  return {
    type: 'RENDER_STEP',
    tourName: tour.name,
    stepIndex,
    totalSteps: tour.steps.length,
    step: tour.steps[stepIndex],
    practice: practice ? { ...practice, round: pb.round || 1 } : null,
  };
}

// The loop's bounds, kept inside the tour even if steps were deleted since.
function practiceRange(practice, tour) {
  if (!practice || !tour.steps.length) return null;
  const last = tour.steps.length - 1;
  const from = Math.min(Math.max(0, practice.from | 0), last);
  const to = Math.min(Math.max(from, practice.to | 0), last);
  return { from, to };
}

// Opt-out, not opt-in: absent means on, so a fresh install navigates.
async function autoNavigateEnabled() {
  const { autoNavigate } = await chrome.storage.local.get('autoNavigate');
  return autoNavigate !== false;
}

// Render the current step if the tab is already on the right URL.
// `navigate` = true (Play/Next/Back) allows redirecting the tab; page-load
// events call this with false so a user browsing away isn't yanked back.
async function showCurrentStep(navigate = false) {
  const pb = await getPlayback();
  if (!pb) return;
  const tours = await getTours();
  const tour = tours[pb.tourId];
  const step = tour && tour.steps[pb.stepIndex];
  if (!step) {
    await endTour();
    return;
  }
  let tab;
  try {
    tab = await chrome.tabs.get(pb.tabId);
  } catch (e) {
    await setPlayback(null);
    return;
  }
  if (urlMatches(step.url, tab.url)) {
    await renderStepInTab(pb.tabId, stepPayload(tour, pb.stepIndex, pb));
  } else if (navigate && (await autoNavigateEnabled())) {
    await sendToTab(pb.tabId, { type: 'CLEAR_TOOLTIP' });
    // Wildcard patterns aren't navigable URLs; strip the trailing *.
    chrome.tabs.update(pb.tabId, { url: step.url.replace(/\*+$/, '') });
    // Rendering resumes via tabs.onUpdated / GET_ACTIVE_STEP once the page loads.
  } else if (navigate) {
    // Auto-navigation off: show the step where the user already is instead of
    // moving their tab. The player flags the missing target itself, so the
    // notes stay readable. Without this branch, Next would do nothing at all.
    await renderStepInTab(pb.tabId, stepPayload(tour, pb.stepIndex, pb));
  }
}

async function startTour(tourId, stepIndex, tabId, practice) {
  const pb = { tourId, stepIndex, tabId };
  if (practice) {
    pb.practice = { from: practice.from, to: practice.to };
    pb.round = practice.round || 1;
  }
  await setPlayback(pb);
  await showCurrentStep(true);
}

async function advance(delta) {
  const pb = await getPlayback();
  if (!pb) return;
  const tours = await getTours();
  const tour = tours[pb.tourId];
  if (!tour) {
    await endTour();
    return;
  }
  let next = pb.stepIndex + delta;
  // Practice loops: past the end of the range goes back to its start (the
  // next round), and Back from its start goes to its end. It never finishes;
  // End tour does that.
  const loop = practiceRange(pb.practice, tour);
  if (loop) {
    if (next > loop.to || next < loop.from && delta > 0) {
      next = loop.from;
      pb.round = (pb.round || 1) + 1;
    } else if (next < loop.from) {
      if (loop.from === loop.to) return;
      next = loop.to;
    }
  }
  if (next < 0) return;
  if (next >= tour.steps.length) {
    await endTour();
    return;
  }
  pb.stepIndex = next;
  await setPlayback(pb);
  await showCurrentStep(true);
}

async function endTour() {
  const pb = await getPlayback();
  await setPlayback(null);
  if (pb) await sendToTab(pb.tabId, { type: 'CLEAR_TOOLTIP' });
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  (async () => {
    switch (msg.type) {
      // Private mode starts in the side panel: same rule as PLAY_TOUR, a
      // call's tab is never used; the new tab is loaded before it answers.
      case 'DEMO_TAB_FOR': {
        const tour = (await getTours())[msg.tourId];
        const target = await demoTabFor(msg.tabId, tour, msg.stepIndex || 0);
        if (target.opened) await tabLoaded(target.tabId, 15000);
        sendResponse(target);
        break;
      }
      case 'CALL_HELPER_FIND':
        sendResponse(await findCallHelper());
        break;
      case 'PLAY_TOUR': {
        const tour = (await getTours())[msg.tourId];
        const target = await demoTabFor(msg.tabId, tour, msg.stepIndex || 0);
        await startTour(msg.tourId, msg.stepIndex || 0, target.tabId, msg.practice || null);
        sendResponse({ ok: true, newTab: target.opened });
        break;
      }
      case 'NEXT_STEP':
        await advance(1);
        sendResponse({ ok: true });
        break;
      case 'PREV_STEP':
        await advance(-1);
        sendResponse({ ok: true });
        break;
      case 'PRACTICE_RESTART': {
        // Back to the top of the practice loop, round 1: the notes whole again.
        const pb = await getPlayback();
        const tours = await getTours();
        const loop = pb && tours[pb.tourId] && practiceRange(pb.practice, tours[pb.tourId]);
        if (loop) {
          pb.stepIndex = loop.from;
          pb.round = 1;
          await setPlayback(pb);
          await showCurrentStep(true);
        }
        sendResponse({ ok: true });
        break;
      }
      case 'END_TOUR':
        await endTour();
        sendResponse({ ok: true });
        break;
      case 'REFRESH_STEP':
        // Repaint the current step (e.g. after a mid-run edit) without navigating.
        await showCurrentStep(false);
        sendResponse({ ok: true });
        break;
      case 'GET_ACTIVE_STEP': {
        // Newly loaded content script asks whether it should be showing a step.
        const pb = await getPlayback();
        if (!pb || !sender.tab || sender.tab.id !== pb.tabId) {
          sendResponse(null);
          break;
        }
        const tours = await getTours();
        const tour = tours[pb.tourId];
        const step = tour && tour.steps[pb.stepIndex];
        if (step && urlMatches(step.url, sender.tab.url)) {
          sendResponse(stepPayload(tour, pb.stepIndex, pb));
        } else {
          sendResponse(null);
        }
        break;
      }
      default:
        sendResponse(undefined);
    }
  })();
  return true;
});

chrome.tabs.onUpdated.addListener(async (tabId, changeInfo) => {
  if (changeInfo.status !== 'complete') return;
  const pb = await getPlayback();
  if (pb && pb.tabId === tabId) showCurrentStep(false);
});

// SPA route changes (React/Vue routers) never fire a full page load.
chrome.webNavigation.onHistoryStateUpdated.addListener(async (details) => {
  if (details.frameId !== 0) return;
  const pb = await getPlayback();
  if (pb && pb.tabId === details.tabId) showCurrentStep(false);
});

// Hash routers (#/route) fire neither a page load nor a history-state event.
chrome.webNavigation.onReferenceFragmentUpdated.addListener(async (details) => {
  if (details.frameId !== 0) return;
  const pb = await getPlayback();
  if (pb && pb.tabId === details.tabId) showCurrentStep(false);
});

// Render as soon as the DOM is ready — tabs.onUpdated 'complete' waits for
// every asset and can lag by seconds on heavy pages (or never fire).
chrome.webNavigation.onDOMContentLoaded.addListener(async (details) => {
  if (details.frameId !== 0) return;
  const pb = await getPlayback();
  if (pb && pb.tabId === details.tabId) showCurrentStep(false);
});

chrome.tabs.onRemoved.addListener(async (tabId) => {
  const pb = await getPlayback();
  if (pb && pb.tabId === tabId) await setPlayback(null);
});
