// Demo Training ⇄ Call Helper bridge.
// Copyright (C) 2026 Carlos Garcia.
// SPDX-License-Identifier: MIT
//
// THIS FILE IS IDENTICAL IN BOTH EXTENSIONS: demo_builder/shared/bridge.js and
// callHelperExt/shared/bridge.js. Change one, copy it to the other, and run
//   node ../callHelperExt/tools/check-bridge.mjs
// It's MIT so it can live in both: Demo Training is under the Business Source
// License, Call Helper is open source.
//
// How the two talk. Messages go straight between the extensions inside
// Chrome (chrome.runtime.sendMessage with the other's ID); nothing leaves the
// browser, and each side only listens to the IDs below.
//
//   Demo Training tells Call Helper  STATE {state}: the whole picture, sent
//                                    whenever tours, the open tour, the
//                                    playing step or the checklist ticks
//                                    change (see bridgeState)
//   Call Helper asks Demo Training   PING → {ok, app, version, protocol, actions}
//                                    GET_STATE → {ok, state}
//                                    GET_TOUR {tourId} → {ok, tour}
//                                    ACTION {name, args} → {ok} or {ok, error}
//   Demo Training asks Call Helper   PING → {ok, app, version, protocol, embed,
//                                    callTabId}: callTabId is the tab Call
//                                    Helper listens to (or is set to), so
//                                    Demo Training never plays a tour in it
//
// Rules that keep either side from breaking the other:
// - Read what you understand, ignore what you don't. New fields go in the
//   snapshot freely; nobody may rely on a field being absent.
// - Actions are only used if the other side lists them in its PING answer.
// - `protocol` changes only when an old reader would misread the new shape.

const BRIDGE = {
  protocol: 2,
  // First entry: the unpacked copy in ~/Documents/ChromeExtensions (Chrome
  // derives that ID from the folder path, so moving a folder changes it).
  // Second entry: the Chrome Web Store copy. Demo Training's IDs are also in
  // Call Helper's manifest (web_accessible_resources).
  demoTrainingIds: ['koimfmlnmhheamncgfhdhibmdkpfhdop', 'bidenbkeilipcokjflacfmemjldbeaap'],
  callHelperIds: ['ammnboikfoknfdknobailnddnddfdkbp', 'fkjpjlbfilhpegabncnoimpogodcafie'],
  // Call Helper's page that Demo Training shows in its side panel strip.
  embedPath: 'sidepanel/panel.html?embed=dt',
  messages: {
    toDemoTraining: ['PING', 'GET_STATE', 'GET_TOUR', 'ACTION'],
    toCallHelper: ['PING', 'STATE'],
  },
  // What Call Helper may ask Demo Training to do (ACTION {name, args}).
  //   tickCheck {stepId, n, on}: tick or untick checklist line n (counted
  //   among the step's checklist lines, from 0) for the run in progress.
  //   playTour {tourId, stepIndex}: play a tour from that step (default 0)
  //   in a new tab, leaving the call's tab alone. Call Helper asks only
  //   after the person said yes to starting the demo too.
  actions: ['tickCheck', 'playTour'],
  // Web call apps. A tab on one of these is a call: a tour never plays in it,
  // since navigating would drop the person out of the call.
  callHosts: ['meet.google.com', 'zoom.us', 'zoom.com', 'teams.microsoft.com', 'teams.live.com', 'teams.cloud.microsoft',
    'webex.com', 'whereby.com', 'riverside.fm', 'riverside.com', 'streamyard.com', 'discord.com', 'gather.town', 'around.co'],
};

// Is this address a web call (BRIDGE.callHosts, or a subdomain of one)?
function bridgeIsCallUrl(url) {
  let host = '';
  try { host = new URL(url).hostname; } catch (e) { return false; }
  return BRIDGE.callHosts.some((h) => host === h || host.endsWith(`.${h}`));
}

// A notes line starting with "[ ]" (or "- [ ]", or "[x]" for ticked) is a
// checklist line. Same rule as Demo Training's CHECK_LINE.
const BRIDGE_CHECK_LINE = /^\s*(?:[-*]\s*)?\[([ xX]?)\]\s+(.*)$/;

// A step's checklist lines: [{n, text, ticked}], ticked as written ("[x]").
function bridgeChecklist(notes) {
  const out = [];
  String(notes || '').split('\n').forEach((line) => {
    const m = line.match(BRIDGE_CHECK_LINE);
    if (m) out.push({ n: out.length, text: m[2].trim(), ticked: !!m[1].trim() });
  });
  return out;
}

// What Call Helper gets of a tour: the words, never the page-matching details
// (selectors, element positions).
function bridgeTour(tour) {
  return {
    id: tour.id,
    name: tour.name || '',
    aiContext: tour.aiContext || null,
    groups: (tour.groups || []).map((g) => ({ id: g.id, name: g.name })),
    steps: (tour.steps || []).map((st) => ({
      id: st.id,
      groupId: st.groupId || null,
      title: st.title || '',
      body: st.body || '',
      notes: st.notes || '',
      url: st.url || '',
    })),
  };
}

// The snapshot Demo Training sends. `ticks`: stepId -> [true/false per
// checklist line] for this run, as Demo Training's panel keeps them; a line
// nobody has ticked yet counts as written. `openTourId`: the tour its side
// panel is showing (being prepared or about to be played), if any; it
// becomes `open: {tourId, tourName}`.
function bridgeState({ version, tours, playback, ticks, openTourId }) {
  const list = Object.values(tours || {})
    .map((t) => ({ id: t.id, name: t.name || '', steps: (t.steps || []).length, createdAt: t.createdAt || 0 }))
    .sort((a, b) => b.createdAt - a.createdAt);
  let playing = null;
  const tour = playback && tours && tours[playback.tourId];
  const step = tour && tour.steps[playback.stepIndex];
  if (step) {
    const checks = {};
    tour.steps.forEach((st) => {
      const lines = bridgeChecklist(st.notes);
      if (!lines.length) return;
      const own = (ticks && ticks[st.id]) || [];
      checks[st.id] = lines.map((l) => (typeof own[l.n] === 'boolean' ? own[l.n] : l.ticked));
    });
    playing = {
      tour: bridgeTour(tour),
      tourId: tour.id,
      tourName: tour.name || '',
      stepIndex: playback.stepIndex,
      stepId: step.id,
      totalSteps: tour.steps.length,
      round: playback.round || 0,
      checks,
    };
  }
  const shown = openTourId && tours && tours[openTourId];
  const open = shown ? { tourId: shown.id, tourName: shown.name || '' } : null;
  return { protocol: BRIDGE.protocol, app: 'demo-training', version: version || '', tours: list, open, playing };
}

// Call Helper's must-cover item ids for checklist lines: "dtk:<stepId>:<n>".
const bridgeCheckId = (stepId, n) => `dtk:${stepId}:${n}`;
function bridgeParseCheckId(id) {
  const m = /^dtk:(.+):(\d+)$/.exec(String(id || ''));
  return m ? { stepId: m[1], n: Number(m[2]) } : null;
}
