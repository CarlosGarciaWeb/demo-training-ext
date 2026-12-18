// Demo Training — build and play guided tooltip tours on any website.
// Copyright (C) 2026 Carlos Garcia. Business Source License 1.1: free for
// personal, educational and nonprofit use; see the LICENSE file for the terms.
// SPDX-License-Identifier: BUSL-1.1

// Demo Training — tooltip player (playback mode).
// Renders the current step's tooltip in a shadow DOM (isolated from page CSS),
// positions it against whatever the step targets — a resolved element, or the
// stored rectangle of an area marked by dragging a box — and repositions on
// scroll/resize.
(() => {
  const NS = (window.__demoBuilder = window.__demoBuilder || {});
  if (NS.playerLoaded) return; // guard against double injection
  NS.playerLoaded = true;

  const HOST_ID = '__db-player-host';
  const ELEMENT_TIMEOUT_MS = 10000;
  const NOT_FOUND_MSG = 'Target element not found on this page — showing the step anyway.';
  const DRIFT_MSG =
    'This page is a different size than when this area was marked — the highlight may be off.';

  // Safe wrapper: after an extension reload this copy of the script is
  // orphaned and chrome.runtime calls throw "Extension context invalidated".
  // Tear everything down instead of spamming errors.
  function safeSend(msg, callback) {
    try {
      chrome.runtime.sendMessage(msg, callback);
    } catch (e) {
      stopPrivateWatch();
      clear();
    }
  }

  // A page updated mid-session can still hold selector.js from the previous
  // version: its double-injection guard makes the new copy skip, so the newest
  // helpers may be missing from NS. Degrade to "no areas here" instead of
  // throwing — same reason matchByText guards NS.elementText below.
  function isRegionStep(step) {
    return NS.isRegion ? NS.isRegion(step) : false;
  }

  // A step's colour (step.color) tints its ring, the tooltip's top edge and
  // Next button, and its overview box. The audience sees it — it's a cue for
  // the presenter ("slow down here"). Anything but a #rrggbb falls back to blue.
  const DEFAULT_ACCENT = '#4f8ef7';
  function accentOf(step) {
    const c = step && step.color;
    return typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c) ? c : DEFAULT_ACCENT;
  }

  let host = null;
  let shadow = null;
  let anchorEl = null;
  let payload = null;
  let renderToken = 0; // invalidates in-flight waitForElement when a new step arrives
  let rafPending = false;
  let dragOffset = null; // {x, y} when user has manually positioned the tooltip
  // 'play' while a tour runs, 'edit' while a step is open in the side panel's
  // editor. Same box, same card position — editing shows the card where the
  // audience will see it, with the text as fields instead of prose.
  let mode = null;
  const MISSING_EDIT_MSG =
    "Can't find this element on the page right now — you can still edit the text.";

  const STYLE = `
    :host { all: initial; }
    * { box-sizing: border-box; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; }
    .db-ring {
      position: fixed; pointer-events: none; display: none;
      border: 2px solid var(--acc, #4f8ef7); border-radius: 6px;
      box-shadow: 0 0 0 4px color-mix(in srgb, var(--acc, #4f8ef7) 25%, transparent);
    }
    .db-tooltip {
      position: fixed; width: 320px; max-width: calc(100vw - 16px);
      border-top: 3px solid var(--acc, #4f8ef7);
      background: #fff; color: #1f2937; border-radius: 10px;
      box-shadow: 0 8px 30px rgba(0, 0, 0, 0.25);
      pointer-events: auto;
    }
    .db-header {
      display: flex; align-items: center; justify-content: space-between;
      padding: 12px 14px 0; cursor: grab; user-select: none;
    }
    .db-header:active { cursor: grabbing; }
    .db-title { font-size: 15px; font-weight: 600; margin-right: 8px; }
    .db-close, .db-hide {
      border: none; background: none; cursor: pointer; color: #9ca3af;
      font-size: 16px; line-height: 1; padding: 2px 4px; flex-shrink: 0;
    }
    .db-close:hover, .db-hide:hover { color: #1f2937; }
    .db-header-buttons { display: flex; align-items: center; gap: 2px; }
    .db-tooltip.collapsed .db-warning,
    .db-tooltip.collapsed .db-body,
    .db-tooltip.collapsed .db-footer { display: none; }
    .db-tooltip.collapsed { border-radius: 10px; }
    .db-warning {
      margin: 8px 14px 0; padding: 6px 8px; border-radius: 6px;
      background: #fef3c7; color: #92400e; font-size: 12px;
    }
    .db-body { padding: 6px 14px 10px; font-size: 13px; line-height: 1.5; white-space: pre-wrap; }
    .db-footer {
      display: flex; align-items: center; justify-content: space-between;
      padding: 8px 14px 12px; border-top: 1px solid #f3f4f6;
    }
    .db-progress { font-size: 12px; color: #6b7280; }
    .db-nav button {
      font-size: 13px; padding: 5px 12px; border-radius: 6px; cursor: pointer;
      border: 1px solid #d1d5db; background: #fff; color: #374151; margin-left: 6px;
    }
    .db-nav button.db-next { background: var(--acc, #4f8ef7); border-color: var(--acc, #4f8ef7); color: #fff; }
    .db-nav button:disabled { opacity: 0.4; cursor: default; }
    /* Practice run: wider, and the notes read like a teleprompter. */
    .db-tooltip.db-practice { width: 400px; }
    .db-practice-pill {
      display: inline-block; margin-right: 6px; padding: 1px 7px; border-radius: 4px;
      background: #ede9fe; color: #6d28d9; font-size: 11px; font-weight: 700;
      vertical-align: 2px; letter-spacing: 0.02em;
    }
    .db-notes {
      margin: 0 14px 10px; padding: 8px 10px; border-radius: 8px;
      background: #fffbeb; border: 1px solid #fde68a; color: #422006;
      font-size: 14px; line-height: 1.55; max-height: 45vh; overflow-y: auto;
    }
    .db-notes-empty { color: #92400e; font-size: 12px; font-style: italic; }
    .db-notes-text { white-space: pre-wrap; }
    .db-notes-text:empty { display: none; }
    .db-check { display: flex; align-items: flex-start; gap: 7px; margin: 3px 0; cursor: pointer; }
    .db-check input { margin-top: 4px; accent-color: #b45309; }
    .db-check input:checked + span { text-decoration: line-through; opacity: 0.55; }
    .db-cloze {
      color: transparent; background: #fde68a; border-radius: 3px; cursor: pointer;
      box-shadow: inset 0 -2px 0 #d97706; user-select: none;
    }
    .db-cloze.peek { color: inherit; background: #fef9c3; box-shadow: none; }
    .db-cloze-bar {
      display: flex; align-items: center; gap: 6px; flex-wrap: wrap;
      margin-top: 8px; padding-top: 6px; border-top: 1px dashed #fcd34d;
      font-size: 11px; color: #92400e;
    }
    .db-cloze-bar span { flex: 1; min-width: 120px; }
    .db-cloze-bar button {
      font-size: 11px; padding: 2px 8px; border-radius: 5px; cursor: pointer;
      border: 1px solid #fcd34d; background: #fff; color: #92400e;
    }
    .db-cloze-bar button:hover { background: #fef3c7; }
    .db-nav { flex: none; white-space: nowrap; }
    .db-loop { display: block; margin-top: 1px; color: #7c3aed; font-size: 11px; }
    .db-editing {
      display: inline-block; margin-right: 6px; padding: 1px 6px; border-radius: 4px;
      background: #eef4fe; color: #2f6ad9; font-size: 11px; font-weight: 600;
      vertical-align: 1px;
    }
    .db-fields {
      white-space: normal; display: flex; flex-direction: column; gap: 8px; padding-top: 10px;
      /* With AI suggestions open the card can outgrow the window; the fields
         scroll inside it so the header (drag, close) and Done stay on screen. */
      max-height: calc(100vh - 150px); overflow-y: auto;
    }
    .db-fields label {
      display: flex; flex-direction: column; gap: 3px;
      font-size: 11px; font-weight: 600; color: #6b7280;
    }
    .db-fields input, .db-fields textarea {
      width: 100%; padding: 6px 8px; border: 1px solid #d1d5db; border-radius: 6px;
      background: #fff; color: #1f2937; font-size: 13px; font-weight: 400;
      line-height: 1.4; outline: none; resize: vertical;
    }
    .db-fields input:focus, .db-fields textarea:focus {
      border-color: #4f8ef7; box-shadow: 0 0 0 2px rgba(79, 142, 247, 0.2);
    }
    .db-fields .db-private { color: #92400e; }
    .db-acts { display: flex; gap: 4px; }
    .db-act {
      font-size: 12px; padding: 4px 8px; border-radius: 6px; cursor: pointer;
      border: 1px solid transparent; background: transparent; color: #4b5563;
    }
    .db-act:hover { background: #f3f4f6; border-color: #e5e7eb; color: #111827; }
    .db-act-del:hover { background: #fef2f2; border-color: #fecaca; color: #b91c1c; }
    .db-ask { flex: 1; font-size: 12.5px; color: #374151; margin-right: 8px; }
    .db-edit-foot .db-nav { display: flex; flex-shrink: 0; white-space: nowrap; }
    .db-nav button.db-danger { background: #dc2626; border-color: #dc2626; }
    .db-fields .db-private textarea { background: #fffbeb; border-color: #fcd34d; }
    .db-hint { font-size: 11px; color: #9ca3af; }
    .db-ai {
      margin-right: 4px; padding: 2px 8px; border: 1px solid #c7d2fe; border-radius: 6px;
      background: #f5f7ff; color: #4f46e5; font-size: 11.5px; font-weight: 600; cursor: pointer;
    }
    .db-ai:disabled { opacity: 0.6; cursor: default; }
    .db-fields .db-aihint { color: #4f46e5; }
    .db-draft:empty { display: none; }
    .db-sugg {
      margin-top: -2px; padding: 6px 8px; border: 1px solid #c7d2fe; border-radius: 6px; background: #f5f7ff;
    }
    .db-sugg-label { font-size: 10.5px; font-weight: 600; color: #4f46e5; }
    .db-sugg-text { margin: 2px 0 5px; font-size: 12.5px; line-height: 1.4; color: #1f2937; white-space: pre-wrap; }
    .db-sugg-btns { display: flex; gap: 6px; }
    .db-sugg-btns button {
      padding: 3px 10px; border: 1px solid #d1d5db; border-radius: 5px; background: #fff;
      color: #374151; font-size: 11.5px; cursor: pointer;
    }
    .db-sugg-btns .db-sugg-use { background: #4f46e5; border-color: #4f46e5; color: #fff; }
  `;

  // Resolve a step to its element. A selector that was unique at pick time
  // can match several elements later (lists, re-renders); disambiguate with
  // the picked element's text, then fall back to the positional path.
  // Pick the element whose own text identifies it, when the selector alone
  // can't. Exact wins outright: matchText "Revenue" would otherwise startsWith-
  // match a sibling reading "Revenue grew 22%", and whichever sat first in the
  // DOM would win — not necessarily the one that was picked.
  function matchByText(els, matchText) {
    const want = (matchText || '').trim();
    if (!want) return null;
    const texts = els.map((e) => (NS.elementText ? NS.elementText(e) : ''));

    let i = texts.indexOf(want);
    if (i !== -1) return els[i];

    i = texts.findIndex((t) => t && t.startsWith(want));
    if (i !== -1) return els[i];

    i = texts.findIndex((t) => t && t.includes(want));
    return i === -1 ? null : els[i];
  }

  function resolveElement(step) {
    const qsa = (sel) => {
      try {
        return sel ? document.querySelectorAll(sel) : [];
      } catch (e) {
        return [];
      }
    };
    let els = qsa(step.selector);
    if (els.length === 1) return els[0];
    if (els.length > 1) {
      const hit = matchByText(Array.from(els), step.matchText);
      if (hit) return hit;
      const fb = qsa(step.fallbackSelector);
      if (fb.length === 1) return fb[0];
      return els[0];
    }
    const fb = qsa(step.fallbackSelector);
    return fb.length ? fb[0] : null;
  }

  function waitForElement(step, timeout) {
    return new Promise((resolve) => {
      const query = () => resolveElement(step);
      const first = query();
      if (first) return resolve(first);

      let done = false;
      const finish = (el) => {
        if (done) return;
        done = true;
        observer.disconnect();
        clearInterval(poll);
        clearTimeout(timer);
        resolve(el);
      };
      const observer = new MutationObserver(() => {
        const el = query();
        if (el) finish(el);
      });
      observer.observe(document.documentElement, { childList: true, subtree: true });
      const poll = setInterval(() => {
        const el = query();
        if (el) finish(el);
      }, 500);
      const timer = setTimeout(() => finish(null), timeout);
    });
  }

  // The single source of the thing being highlighted, in viewport
  // coordinates: either the resolved element's box or an area step's stored
  // rectangle. Everything downstream — ring, tooltip placement, the fit tests
  // — reads this and doesn't care which kind of step it came from.
  function anchorRect() {
    if (!payload) return null;
    if (isRegionStep(payload.step)) return NS.regionViewportRect(payload.step.region);
    // Private mode follows the live page: a single-page app can swap the
    // element out from under the ring, so look it up again rather than
    // leave the highlight on nothing.
    if (mode === 'private' && (!anchorEl || !document.contains(anchorEl))) {
      anchorEl = resolveElement(payload.step);
    }
    if (!anchorEl || !document.contains(anchorEl)) return null;
    return anchorEl.getBoundingClientRect();
  }

  function drawRing(ring, r) {
    if (!ring) return;
    if (!r) {
      ring.style.display = 'none';
      return;
    }
    const pad = 4;
    ring.style.display = 'block';
    ring.style.left = `${r.left - pad}px`;
    ring.style.top = `${r.top - pad}px`;
    ring.style.width = `${r.width + pad * 2}px`;
    ring.style.height = `${r.height + pad * 2}px`;
  }

  function position() {
    if (!shadow || !payload) return;
    const tip = shadow.querySelector('.db-tooltip');
    const ring = shadow.querySelector('.db-ring');
    const r = anchorRect();
    drawRing(ring, r);
    // Editing with the card switched off draws the box alone.
    if (!tip) return;

    // User dragged — honour their position, just keep it on-screen.
    if (dragOffset) {
      const tw = tip.offsetWidth, th = tip.offsetHeight;
      tip.style.left = `${Math.min(Math.max(8, dragOffset.x), innerWidth - tw - 8)}px`;
      tip.style.top  = `${Math.min(Math.max(8, dragOffset.y), innerHeight - th - 8)}px`;
      return;
    }

    if (!r) {
      tip.style.left = `${Math.max(8, (innerWidth - tip.offsetWidth) / 2)}px`;
      tip.style.top = `${Math.max(8, (innerHeight - tip.offsetHeight) / 2)}px`;
      return;
    }

    const at = placeBeside(r, tip.offsetWidth, tip.offsetHeight, payload.step.placement);
    tip.style.left = `${at.left}px`;
    tip.style.top = `${at.top}px`;
    if (ov) scheduleOverview(); // arrows attached to the editing card follow it
  }

  // Where a card of this size goes beside a target rect. The tooltip, the
  // editing card and the overview cards all use this, so a step's card is in
  // the same place whether you're building, overviewing or presenting.
  function placeBeside(r, tw, th, wanted) {
    const gap = 12;
    const fits = {
      bottom: r.bottom + gap + th <= innerHeight,
      top: r.top - gap - th >= 0,
      right: r.right + gap + tw <= innerWidth,
      left: r.left - gap - tw >= 0,
    };
    let placement = wanted || 'auto';
    if (placement === 'auto' || !fits[placement]) {
      placement = ['bottom', 'top', 'right', 'left'].find((p) => fits[p]) || 'bottom';
    }
    let left, top;
    if (placement === 'bottom' || placement === 'top') {
      left = r.left + r.width / 2 - tw / 2;
      top = placement === 'bottom' ? r.bottom + gap : r.top - gap - th;
    } else {
      top = r.top + r.height / 2 - th / 2;
      left = placement === 'right' ? r.right + gap : r.left - gap - tw;
    }
    return {
      left: Math.min(Math.max(8, left), innerWidth - tw - 8),
      top: Math.min(Math.max(8, top), innerHeight - th - 8),
    };
  }

  function scheduleReposition() {
    if (rafPending) return;
    rafPending = true;
    requestAnimationFrame(() => {
      rafPending = false;
      position();
    });
  }

  function onKeyDown(e) {
    if (e.key === 'Escape') {
      safeSend({ type: 'END_TOUR' });
    }
  }

  // Tears down DOM and listeners only; payload/anchorEl survive so build()
  // can re-render the same step.
  function destroy() {
    host?.remove();
    host = shadow = null;
    window.removeEventListener('scroll', scheduleReposition, true);
    window.removeEventListener('resize', scheduleReposition);
    document.removeEventListener('keydown', onKeyDown, true);
    KEY_EVENTS.forEach((t) => window.removeEventListener(t, containKeys, true));
  }

  function clear() {
    renderToken++;
    destroy();
    payload = anchorEl = null;
    mode = null;
  }

  // Typing in the editing card must not reach the page: plenty of sites bind
  // single keys (search on "/", next on "j"). Window capture is the earliest
  // point an extension can intercept, and stopImmediatePropagation there
  // keeps the page's own listeners from ever seeing the key. It does not
  // prevent the default, so typing in our fields still works.
  const KEY_EVENTS = ['keydown', 'keyup', 'keypress'];
  function containKeys(e) {
    if (host && e.composedPath().includes(host)) e.stopImmediatePropagation();
  }

  function escapeHtml(s) {
    const div = document.createElement('div');
    div.textContent = s || '';
    return div.innerHTML;
  }

  const EYE_OPEN = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>`;
  const EYE_CLOSED = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94"/><path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19"/><line x1="1" y1="1" x2="23" y2="23"/></svg>`;

  // A fresh shadow host holding the box and, if given, the card markup.
  function mount(cardHtml) {
    destroy();
    host = document.createElement('div');
    host.id = HOST_ID;
    host.style.cssText =
      'position: fixed; left: 0; top: 0; width: 0; height: 0; z-index: 2147483647;';
    host.style.setProperty('--acc', accentOf(payload && payload.step));
    shadow = host.attachShadow({ mode: 'open' });
    shadow.innerHTML = `<style>${STYLE}</style><div class="db-ring"></div>${cardHtml}`;
  }

  // Into the page, tracking scroll and resize. Esc ends a running tour;
  // while editing it does nothing, and keys are kept away from the page.
  function attach() {
    document.documentElement.appendChild(host);
    window.addEventListener('scroll', scheduleReposition, true);
    window.addEventListener('resize', scheduleReposition);
    if (mode === 'edit') KEY_EVENTS.forEach((t) => window.addEventListener(t, containKeys, true));
    // Private mode has no tour running on the page, so Esc has nothing to end.
    else if (mode !== 'private') document.addEventListener('keydown', onKeyDown, true);
    position();
  }

  function wireCollapse() {
    const btn = shadow.querySelector('.db-hide');
    if (!btn) return;
    btn.addEventListener('click', () => {
      const tip = shadow.querySelector('.db-tooltip');
      const collapsed = tip.classList.toggle('collapsed');
      btn.title = collapsed ? 'Expand' : 'Collapse';
      btn.innerHTML = collapsed ? EYE_CLOSED : EYE_OPEN;
      scheduleReposition();
    });
  }

  // Drag by the header; buttons inside it stay clickable. `onDrop` runs only
  // if the card actually moved, so a click on the header isn't a drop.
  function wireDrag(onDrop) {
    const header = shadow.querySelector('.db-header');
    header.addEventListener('pointerdown', (e) => {
      if (e.target.closest('button')) return;
      e.preventDefault();
      const tip = shadow.querySelector('.db-tooltip');
      const startX = e.clientX - tip.offsetLeft;
      const startY = e.clientY - tip.offsetTop;
      let moved = false;
      const onMove = (e) => {
        moved = true;
        dragOffset = { x: e.clientX - startX, y: e.clientY - startY };
        scheduleReposition();
      };
      const onUp = () => {
        shadow.removeEventListener('pointermove', onMove);
        shadow.removeEventListener('pointerup', onUp);
        if (moved && onDrop) onDrop();
      };
      shadow.addEventListener('pointermove', onMove);
      shadow.addEventListener('pointerup', onUp);
    });
  }

  // A practice run's notes, with checklist lines ("[ ] ask about budget")
  // as boxes to tick. Ticks live only on this card: they reset when the
  // step comes round again, which is the point of another round.
  const CHECK_LINE = /^\s*(?:[-*]\s*)?\[([ xX]?)\]\s+(.*)$/;

  // Memorising: round 1 shows the notes whole; every round after blanks out
  // more of the words, and different ones each time (picked by a hash of the
  // step, line, word and round, so a repaint doesn't reshuffle them). Short
  // words stay, so the sentence keeps its shape. Click a blank to peek.
  // Same rule as notesHtml() in the side panel; keep the two in step.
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
    if (!share) return escapeHtml(text);
    return text.split(/(\s+)/).map((tok, i) => {
      const m = tok.match(/^([^\p{L}\p{N}]*)([\p{L}\p{N}'\u2019-]{3,})([^\p{L}\p{N}]*)$/u);
      if (!m || hash32(`${seed}|${round}|${i}`) / 4294967296 >= share) return escapeHtml(tok);
      return `${escapeHtml(m[1])}<span class="db-cloze" title="Click to peek">${escapeHtml(m[2])}</span>${escapeHtml(m[3])}`;
    }).join('');
  }

  function practiceNotesHtml(notes, stepId, round) {
    if (!notes || !notes.trim()) {
      return '<div class="db-notes db-notes-empty">No notes for this step.</div>';
    }
    const out = [];
    let text = [];
    const flush = () => {
      if (text.length) out.push(`<div class="db-notes-text">${text.join('\n')}</div>`);
      text = [];
    };
    notes.split('\n').forEach((line, n) => {
      const seed = `${stepId}|${n}`;
      const m = line.match(CHECK_LINE);
      if (!m) { text.push(clozeHtml(line, seed, round)); return; }
      flush();
      out.push(`<label class="db-check"><input type="checkbox" ${m[1].trim() ? 'checked' : ''} /><span>${clozeHtml(m[2], seed, round)}</span></label>`);
    });
    flush();
    const share = hideShare(round);
    const bar = `<div class="db-cloze-bar">
      <span>${share ? `Round ${round}: about ${Math.round(share * 100)}% hidden` : `Round ${round}: everything shown`}</span>
      ${share ? '<button class="db-cloze-hint" title="Show one more hidden word">Hint</button><button class="db-cloze-all">Show all</button>' : ''}
      <button class="db-restart" title="Back to the first step of the loop, round 1">Restart loop</button>
    </div>`;
    return `<div class="db-notes">${out.join('')}${bar}</div>`;
  }

  // `warning` is the amber band's text, or '' for no band.
  function build(warning) {
    const practice = payload.practice;
    const isFirst = practice ? practice.from === practice.to : payload.stepIndex === 0;
    const isLast = payload.stepIndex === payload.totalSteps - 1;
    const loopsHere = practice && payload.stepIndex >= practice.to;
    const nextLabel = practice ? (loopsHere ? 'Again \u21BA' : 'Next') : isLast ? 'Finish' : 'Next';
    const progress = `Step ${payload.stepIndex + 1} of ${payload.totalSteps}`
      + (practice ? `<span class="db-loop">Loop ${practice.from + 1}\u2013${practice.to + 1}, round ${practice.round}</span>` : '');
    mount(`
      <div class="db-tooltip${practice ? ' db-practice' : ''}" role="dialog" aria-label="${escapeHtml(payload.tourName)}">
        <div class="db-header">
          <div class="db-title">${practice ? '<span class="db-practice-pill">Practice</span>' : ''}${escapeHtml(payload.step.title)}</div>
          <div class="db-header-buttons">
            <button class="db-hide" title="Collapse tooltip">${EYE_OPEN}</button>
            <button class="db-close" title="End tour (Esc)">&times;</button>
          </div>
        </div>
        ${warning ? `<div class="db-warning">${escapeHtml(warning)}</div>` : ''}
        <div class="db-body">${escapeHtml(payload.step.body)}</div>
        ${practice ? practiceNotesHtml(payload.step.notes, payload.step.id, practice.round) : ''}
        <div class="db-footer">
          <span class="db-progress">${progress}</span>
          <span class="db-nav">
            <button class="db-back" ${isFirst ? 'disabled' : ''}>Back</button>
            <button class="db-next">${nextLabel}</button>
          </span>
        </div>
      </div>
    `);

    shadow.querySelector('.db-close').addEventListener('click', () => {
      safeSend({ type: 'END_TOUR' });
    });
    shadow.querySelector('.db-back').addEventListener('click', () => {
      safeSend({ type: 'PREV_STEP' });
    });
    shadow.querySelector('.db-next').addEventListener('click', () => {
      safeSend({ type: 'NEXT_STEP' });
    });
    // Peeking at a blank must not also tick the checklist box it sits in.
    const notesBox = shadow.querySelector('.db-notes');
    if (notesBox) notesBox.addEventListener('click', (e) => {
      const gaps = [...notesBox.querySelectorAll('.db-cloze')];
      const allBtn = notesBox.querySelector('.db-cloze-all');
      const syncAll = () => {
        if (allBtn) allBtn.textContent = gaps.every((g) => g.classList.contains('peek')) ? 'Hide again' : 'Show all';
      };
      if (e.target.closest('.db-restart')) {
        safeSend({ type: 'PRACTICE_RESTART' });
      } else if (e.target.closest('.db-cloze-hint')) {
        const next = gaps.find((g) => !g.classList.contains('peek'));
        if (next) next.classList.add('peek');
        syncAll();
      } else if (e.target.closest('.db-cloze-all')) {
        const show = !gaps.every((g) => g.classList.contains('peek'));
        gaps.forEach((g) => g.classList.toggle('peek', show));
        syncAll();
      } else {
        const gap = e.target.closest('.db-cloze');
        if (!gap) return;
        e.preventDefault();
        gap.classList.toggle('peek');
        syncAll();
      }
    });
    wireCollapse();
    wireDrag(null);
    attach();
  }

  // ---- Editing a step on the page ----
  // The side panel's step editor drives this. Every keystroke here goes to
  // the panel, which saves it; every keystroke there comes back through
  // EDITOR_UPDATE. Private notes are shown — this only ever runs while you
  // are building, never while a tour is playing.

  function buildEditor(warning) {
    const step = payload.step;
    const ai = payload.ai || {};
    if (payload.showCard === false) {
      mount('');
      attach();
      return;
    }
    mount(`
      <div class="db-tooltip db-editor" role="dialog" aria-label="Edit step">
        <div class="db-header" title="Drag to move — the card snaps to that side">
          <div class="db-title"><span class="db-editing">Editing</span>Step ${payload.stepIndex + 1} of ${payload.totalSteps}</div>
          <div class="db-header-buttons">
            ${ai.ready ? '<button class="db-ai" title="Write this step with AI">✨ Write</button>' : ''}
            <button class="db-hide" title="Collapse">${EYE_OPEN}</button>
            <button class="db-close" title="Done editing">&times;</button>
          </div>
        </div>
        ${warning ? `<div class="db-warning">${escapeHtml(warning)}</div>` : ''}
        <div class="db-body db-fields">
          <label>Title<input class="db-f" data-field="title" /></label>
          <div class="db-draft" data-for="title"></div>
          <label>Description<textarea class="db-f" data-field="body" rows="3"></textarea></label>
          <div class="db-draft" data-for="body"></div>
          <label class="db-private">🔒 Private notes — only you see these
            <textarea class="db-f" data-field="notes" rows="2"></textarea></label>
          <div class="db-draft" data-for="notes"></div>
          ${ai.ready ? `<label class="db-aihint">✨ Hint for AI
            <input class="db-f" data-field="aiHint" placeholder="optional — e.g. mention it replaces slide decks" /></label>` : ''}
        </div>
        <div class="db-footer db-edit-foot">
          <span class="db-acts">
            <button class="db-act" data-act="repick">${isRegionStep(step) ? 'Re-mark area' : 'Re-pick'}</button>
            <button class="db-act db-act-del" data-act="delete">Delete</button>
          </span>
          <span class="db-nav"><button class="db-next db-done">Done</button></span>
        </div>
      </div>
    `);

    shadow.querySelectorAll('.db-f').forEach((input) => {
      const field = input.dataset.field;
      input.value = step[field] || '';
      input.addEventListener('input', () => {
        step[field] = input.value;
        safeSend({ type: 'EDITOR_INPUT', stepId: step.id, field, value: input.value });
        scheduleReposition(); // a growing textarea changes the card's height
      });
    });
    // Done and × do the same thing: close the editor here and in the panel.
    // Everything typed is already saved; the panel just finishes up.
    const done = () => {
      safeSend({ type: 'EDITOR_CLOSE', stepId: step.id });
      clear();
    };
    // Re-pick and Delete both ask first, right in the footer: one is hard to
    // see happen (the target silently changes), the other removes the step.
    // The panel does the work once confirmed.
    const foot = shadow.querySelector('.db-edit-foot');
    const footHtml = foot.innerHTML;
    const wireFoot = () => {
      foot.querySelectorAll('.db-act').forEach((b) => b.addEventListener('click', () => askAct(b.dataset.act)));
      foot.querySelector('.db-done').addEventListener('click', done);
    };
    const askAct = (act) => {
      const n = payload.stepIndex + 1;
      const q = act === 'delete'
        ? `Delete step ${n}? You can undo it from the side panel.`
        : isRegionStep(step) ? `Mark a new area for step ${n}?` : `Pick a new element for step ${n}?`;
      foot.innerHTML = `<span class="db-ask">${escapeHtml(q)}</span>
        <span class="db-nav"><button class="db-ask-no">Cancel</button><button class="db-next db-ask-yes ${act === 'delete' ? 'db-danger' : ''}">${act === 'delete' ? 'Delete' : 'Re-pick'}</button></span>`;
      foot.querySelector('.db-ask-no').addEventListener('click', () => { foot.innerHTML = footHtml; wireFoot(); scheduleReposition(); });
      foot.querySelector('.db-ask-yes').addEventListener('click', () => {
        safeSend({ type: 'EDITOR_ACTION', stepId: step.id, action: act });
        clear();
      });
      scheduleReposition();
    };
    shadow.querySelector('.db-close').addEventListener('click', done);
    wireFoot();
    const aiBtn = shadow.querySelector('.db-ai');
    if (aiBtn) aiBtn.addEventListener('click', () => safeSend({ type: 'AI_WRITE_STEP', stepId: step.id }));
    renderCardAi();
    wireCollapse();
    // Where you drop the card becomes the step's placement: the nearest side
    // of the box. Snapping, not a free position, so the audience sees it in
    // the same place on any screen size.
    wireDrag(() => {
      const r = anchorRect();
      const tip = shadow.querySelector('.db-tooltip');
      if (!r || !tip) return; // nothing to sit beside — leave it where dropped
      const dx = tip.offsetLeft + tip.offsetWidth / 2 - (r.left + r.width / 2);
      const dy = tip.offsetTop + tip.offsetHeight / 2 - (r.top + r.height / 2);
      const side = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : (dy > 0 ? 'bottom' : 'top');
      dragOffset = null;
      step.placement = side;
      safeSend({ type: 'EDITOR_INPUT', stepId: step.id, field: 'placement', value: side });
      position();
    });
    attach();
  }

  // The AI's suggestions for this step, under each field, with Use and
  // Dismiss. The panel owns them; this only shows them and reports the choice.
  function renderCardAi() {
    if (!shadow || mode !== 'edit' || !payload) return;
    const ai = payload.ai || {};
    const btn = shadow.querySelector('.db-ai');
    if (btn) {
      btn.disabled = !!ai.busy;
      btn.textContent = ai.busy ? '✨ Writing…' : '✨ Write';
    }
    shadow.querySelectorAll('.db-draft').forEach((box) => {
      const field = box.dataset.for;
      const text = ai.drafts && ai.drafts[field];
      if (!text) {
        box.innerHTML = '';
        return;
      }
      box.innerHTML = `<div class="db-sugg"><div class="db-sugg-label">✨ Suggested</div>
        <div class="db-sugg-text">${escapeHtml(text)}</div>
        <div class="db-sugg-btns"><button class="db-sugg-use">Use</button><button class="db-sugg-drop">Dismiss</button></div></div>`;
      const decide = (keep) => safeSend({ type: 'AI_DRAFT', stepId: payload.step.id, field, keep });
      box.querySelector('.db-sugg-use').addEventListener('click', () => decide(true));
      box.querySelector('.db-sugg-drop').addEventListener('click', () => decide(false));
    });
    scheduleReposition();
  }

  async function renderEditor(msg) {
    const token = ++renderToken;
    mode = 'edit';
    payload = msg;
    anchorEl = null;
    dragOffset = null;

    if (isRegionStep(msg.step)) {
      buildEditor(regionWarning(msg.step.region));
      revealRegion(msg.step.region);
      return;
    }
    // Show the card straight away. Just-picked elements resolve instantly;
    // waiting up to ten seconds with nothing on screen, as playback can
    // afford to, would look like nothing happened.
    anchorEl = resolveElement(msg.step);
    buildEditor(anchorEl ? '' : MISSING_EDIT_MSG);
    if (!anchorEl) {
      const el = await waitForElement(msg.step, 5000);
      if (token !== renderToken || !el) return;
      anchorEl = el;
      const band = shadow && shadow.querySelector('.db-warning');
      if (band) band.remove();
    }
    // Only scroll when the element is off screen: right after picking it,
    // jumping the page to centre it would lose your place.
    anchorEl.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
    setTimeout(position, 350);
  }

  function updateEditor(fields) {
    if (!payload || !shadow) return;
    Object.keys(fields).forEach((field) => {
      payload.step[field] = fields[field];
      const input = shadow.querySelector(`.db-f[data-field="${field}"]`);
      // Never overwrite the field the cursor is in.
      if (input && shadow.activeElement !== input) input.value = fields[field] || '';
    });
    position();
  }

  function revealRegion(r) {
    const v = NS.regionViewportRect(r);
    if (v && v.top >= 0 && v.left >= 0 && v.bottom <= innerHeight && v.right <= innerWidth) return;
    scrollRegionIntoView(r);
    setTimeout(position, 350);
  }

  // ---- What the page says about a step, for the AI ----
  // The AI writes better copy when it knows what a step points at: the
  // element's own text, its label, the section it sits in — or, for an area,
  // the text inside it. Read on request only, and only for this page's steps.

  function clip(text, n) {
    const t = String(text || '').replace(/\s+/g, ' ').trim();
    return t.length > n ? `${t.slice(0, n - 1)}…` : t;
  }

  function nearestHeading(el) {
    const scope = el.closest('section, article, aside, nav, header, main, form, [role="region"], [role="dialog"]');
    const h = scope && scope.querySelector('h1, h2, h3, h4, [role="heading"]');
    return h && h !== el && !el.contains(h) ? clip(h.innerText || h.textContent, 80) : '';
  }

  // Leaf text of elements that sit wholly inside the area, deduplicated.
  function textInRegion(r) {
    const out = [];
    let len = 0;
    const els = document.body.querySelectorAll('h1, h2, h3, h4, h5, p, li, a, button, label, td, th, figcaption, span, strong, img[alt]');
    for (const el of els) {
      if (len > 400) break;
      const b = el.getBoundingClientRect();
      if (!b.width || !b.height) continue;
      const x = b.left + scrollX;
      const y = b.top + scrollY;
      if (x < r.x || y < r.y || x + b.width > r.x + r.w || y + b.height > r.y + r.h) continue;
      const t = clip(el.tagName === 'IMG' ? el.alt : (el.children.length ? '' : el.textContent), 120);
      if (t && !out.includes(t)) {
        out.push(t);
        len += t.length;
      }
    }
    return clip(out.join(' · '), 400);
  }

  function stepContext(step) {
    if (isRegionStep(step)) return { id: step.id, kind: 'area', text: textInRegion(step.region) };
    const el = resolveElement(step);
    if (!el) return { id: step.id, found: false };
    return {
      id: step.id,
      found: true,
      tag: el.tagName.toLowerCase(),
      text: clip(el.innerText || el.value || el.textContent, 300),
      label: clip(el.getAttribute('aria-label') || el.getAttribute('alt') || el.getAttribute('title') || '', 120),
      heading: nearestHeading(el),
    };
  }

  // ---- The image a step already points at ----
  // For the AI: when a step highlights a picture, chart or canvas, its text
  // says almost nothing, so hand over the image that's already on the page —
  // no screenshot. An <img> goes back as its URL (the side panel fetches it);
  // a canvas as its pixels, when the page allows reading them.

  const IMG_MIN = 64; // smaller than this is an icon, not something to describe

  function usableImg(img) {
    return img && img.complete && img.naturalWidth >= IMG_MIN && img.naturalHeight >= IMG_MIN
      && (img.currentSrc || img.src);
  }

  function visibleArea(el) {
    const b = el.getBoundingClientRect();
    return b.width * b.height;
  }

  function imageFrom(el) {
    if (el.tagName === 'IMG') return usableImg(el) ? { src: el.currentSrc || el.src } : null;
    if (el.tagName === 'CANVAS') {
      if (el.width < IMG_MIN || el.height < IMG_MIN) return null;
      try { return { dataUrl: el.toDataURL('image/png') }; } catch (e) { return null; } // cross-origin pixels
    }
    if (el.tagName === 'VIDEO') return el.poster ? { src: el.poster } : null;
    return null;
  }

  // An element step: the element itself, or the one picture that fills most
  // of it (a card, a link or a <figure> wrapped around an image).
  function imageForElement(el) {
    const own = imageFrom(el);
    if (own) return own;
    const area = visibleArea(el);
    if (!area) return null;
    const inner = Array.from(el.querySelectorAll('img, canvas, video'))
      .filter((x) => visibleArea(x) >= area * 0.5)
      .sort((a, b) => visibleArea(b) - visibleArea(a));
    return inner.length ? imageFrom(inner[0]) : null;
  }

  // An area step: the biggest picture that covers a good part of the area.
  function imageForRegion(r) {
    let best = null;
    let bestOverlap = 0;
    document.body.querySelectorAll('img, canvas, video').forEach((el) => {
      const b = el.getBoundingClientRect();
      if (!b.width || !b.height) return;
      const x = b.left + scrollX;
      const y = b.top + scrollY;
      const w = Math.min(x + b.width, r.x + r.w) - Math.max(x, r.x);
      const h = Math.min(y + b.height, r.y + r.h) - Math.max(y, r.y);
      const overlap = w > 0 && h > 0 ? w * h : 0;
      if (overlap > bestOverlap) { best = el; bestOverlap = overlap; }
    });
    if (!best || bestOverlap < r.w * r.h * 0.3) return null;
    return imageFrom(best);
  }

  function stepImage(step) {
    let found = null;
    if (isRegionStep(step)) found = imageForRegion(step.region);
    else {
      const el = resolveElement(step);
      if (el) found = imageForElement(el);
    }
    return found ? Object.assign({ id: step.id }, found) : null;
  }

  // ---- Overview: every step on this page at once ----
  // A planning view while building: each step's box with its number, a small
  // card with its title and description, and an arrow to the next step. Its
  // own shadow host, one layer under the player's, so the editing card always
  // sits on top. Never shown during playback.

  const OV_ID = '__db-overview-host';
  let ov = null; // {host, shadow, msg, nodes: Map<stepId, node>, arrows: []}
  let ovRaf = false;
  let ovTimer = null;

  const OV_STYLE = `
    :host { all: initial; }
    * { box-sizing: border-box; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; }
    .ov-arrows {
      position: fixed; left: 0; top: 0; width: 100vw; height: 100vh;
      overflow: visible; pointer-events: none;
    }
    /* A white halo under each arrow so it reads on any page — dark headers,
       photos, gradients. */
    .ov-halo { fill: none; stroke: #fff; stroke-width: 6; stroke-linecap: round; opacity: 0.9; }
    .ov-line { fill: none; stroke: #4f8ef7; stroke-width: 2.5; stroke-linecap: round; }
    .ov-head { fill: #4f8ef7; stroke: #fff; stroke-width: 1.5; stroke-linejoin: round; }
    /* Each box, badge and card takes its step's colour through --acc. */
    .ov-ring {
      position: fixed; display: none; pointer-events: none;
      border: 2px dashed color-mix(in srgb, var(--acc, #4f8ef7) 85%, transparent); border-radius: 6px;
    }
    .ov-ring.active { border-style: solid; border-color: var(--acc, #4f8ef7); }
    .ov-badge {
      position: absolute; left: -12px; top: -12px; min-width: 22px; height: 22px;
      padding: 0 6px; border-radius: 11px; background: var(--acc, #4f8ef7); color: #fff;
      font-size: 12px; font-weight: 700; line-height: 22px; text-align: center;
      box-shadow: 0 1px 4px rgba(0, 0, 0, 0.3);
      pointer-events: auto; cursor: pointer; white-space: nowrap;
    }
    /* A card with no free space is folded away; its badge says so and opens
       it on hover. */
    .ov-badge.folded { outline: 2px solid #fff; outline-offset: -1px; }
    .ov-badge.folded::after { content: ' ⋯'; font-weight: 700; }
    .ov-card {
      position: fixed; display: none; width: 210px; padding: 8px 10px;
      background: #fff; color: #1f2937; border-radius: 8px; cursor: pointer;
      box-shadow: 0 4px 16px rgba(0, 0, 0, 0.22); pointer-events: auto;
    }
    .ov-card { border-left: 3px solid var(--acc, #4f8ef7); }
    .ov-card:hover { box-shadow: 0 0 0 2px var(--acc, #4f8ef7), 0 4px 16px rgba(0, 0, 0, 0.22); }

    .ov-card .t {
      display: flex; align-items: center; gap: 6px;
      font-size: 12.5px; font-weight: 600; white-space: nowrap; overflow: hidden;
    }
    .ov-card .t span:last-child { overflow: hidden; text-overflow: ellipsis; }
    .ov-card .n {
      flex-shrink: 0; min-width: 18px; height: 18px; padding: 0 5px; border-radius: 9px;
      background: var(--acc, #4f8ef7); color: #fff; font-size: 11px; line-height: 18px; text-align: center;
    }
    .ov-card .b {
      margin-top: 3px; font-size: 11.5px; line-height: 1.35; color: #4b5563;
      display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden;
    }
    .ov-card .b:empty { display: none; }
    .ov-pill {
      position: fixed; display: none; padding: 2px 8px; border-radius: 10px;
      background: #1f2937; color: #fff; font-size: 11px; white-space: nowrap; pointer-events: none;
    }
  `;

  function ovEl(cls, html) {
    const el = document.createElement('div');
    el.className = cls;
    if (html) el.innerHTML = html;
    return el;
  }

  function showOverview(msg) {
    hideOverview();
    const host = document.createElement('div');
    host.id = OV_ID;
    host.style.cssText =
      'position: fixed; left: 0; top: 0; width: 0; height: 0; z-index: 2147483646; pointer-events: none;';
    const shadow = host.attachShadow({ mode: 'open' });
    // Arrows at the bottom, then cards, then boxes with their number badges
    // on top, so a badge is never hidden under a neighbour's card.
    shadow.innerHTML = `<style>${OV_STYLE}</style>
      <svg class="ov-arrows" xmlns="http://www.w3.org/2000/svg"></svg>
      <div class="ov-cards"></div><div class="ov-top"></div>`;
    const cardLayer = shadow.querySelector('.ov-cards');
    const topLayer = shadow.querySelector('.ov-top');
    ov = { host, shadow, msg, nodes: new Map(), arrows: [] };

    const byIndex = new Map(msg.steps.map((s) => [s.index, s]));
    msg.steps.forEach((step) => {
      const active = step.id === msg.editingStepId;
      const ring = ovEl(`ov-ring${active ? ' active' : ''}`, `<span class="ov-badge">${step.index + 1}</span>`);
      ring.style.setProperty('--acc', accentOf(step));
      topLayer.appendChild(ring);
      // The step you're editing already has its full card; a second, small
      // one on top of it would just be noise.
      let card = null;
      if (!active) {
        card = ovEl('ov-card', `
          <div class="t"><span class="n">${step.index + 1}</span><span>${escapeHtml(step.title)}</span></div>
          <div class="b">${escapeHtml(step.body || '')}</div>`);
        card.style.setProperty('--acc', accentOf(step));
        card.title = 'Edit this step';
        card.addEventListener('click', () => safeSend({ type: 'OVERVIEW_PICK', stepId: step.id }));
        cardLayer.appendChild(card);
      }
      // The next step lives on another page: say so on this one, since the
      // arrow has nowhere to go.
      let pill = null;
      if (step.index + 1 < msg.total && !byIndex.has(step.index + 1)) {
        pill = ovEl('ov-pill');
        pill.textContent = `→ step ${step.index + 2} on another page`;
        topLayer.appendChild(pill);
      }
      const node = { step, ring, card, pill, el: null, peek: false };
      const badge = ring.firstElementChild;
      badge.title = step.title;
      badge.addEventListener('mouseenter', () => ovPeek(node, true));
      badge.addEventListener('mouseleave', () => ovPeek(node, false));
      badge.addEventListener('click', () => safeSend({ type: 'OVERVIEW_PICK', stepId: step.id }));
      if (card) {
        card.addEventListener('mouseenter', () => ovPeek(node, true));
        card.addEventListener('mouseleave', () => ovPeek(node, false));
      }
      ov.nodes.set(step.id, node);
    });

    const svg = shadow.querySelector('.ov-arrows');
    msg.steps.forEach((step) => {
      const next = byIndex.get(step.index + 1);
      if (!next) return;
      const mk = (cls) => {
        const el = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        el.setAttribute('class', cls);
        return el;
      };
      const halo = mk('ov-halo');
      const line = mk('ov-line');
      const head = mk('ov-head');
      // An arrow leaves in its step's colour.
      line.style.stroke = accentOf(step);
      head.style.fill = accentOf(step);
      svg.append(halo, line, head);
      ov.arrows.push({ from: step.id, to: next.id, halo, line, head });
    });

    document.documentElement.appendChild(host);
    window.addEventListener('scroll', scheduleOverview, true);
    window.addEventListener('resize', scheduleOverview);
    // Live pages (scores, ads, feeds) move things without scrolling, so the
    // layout is refreshed on a slow tick too.
    ovTimer = setInterval(scheduleOverview, 500);
    layoutOverview();
  }

  // Hovering a badge (or the card it opened) shows folded cards: every step
  // sharing that box. Leaving starts a short grace period so the pointer can
  // travel from badge to card without it vanishing.
  function ovPeek(node, on) {
    const lead = node.lead || node;
    clearTimeout(lead.peekTimer);
    const apply = (v) => {
      (lead.members || [lead]).forEach((m) => { m.peek = v; });
      scheduleOverview();
    };
    if (on) apply(true);
    else lead.peekTimer = setTimeout(() => apply(false), 300);
  }

  function hideOverview() {
    if (!ov) return;
    ov.host.remove();
    ov = null;
    clearInterval(ovTimer);
    ovTimer = null;
    window.removeEventListener('scroll', scheduleOverview, true);
    window.removeEventListener('resize', scheduleOverview);
  }

  function scheduleOverview() {
    if (ovRaf || !ov) return;
    ovRaf = true;
    requestAnimationFrame(() => {
      ovRaf = false;
      layoutOverview();
    });
  }

  function overviewRect(node) {
    if (isRegionStep(node.step)) return NS.regionViewportRect(node.step.region);
    if (!node.el || !document.contains(node.el)) node.el = resolveElement(node.step);
    return node.el ? node.el.getBoundingClientRect() : null;
  }

  // The point where the line from a rect's centre towards (tx, ty) leaves the
  // rect (plus the ring's padding), so arrows touch boxes instead of
  // disappearing into their middles.
  function edgePoint(r, tx, ty, pad) {
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    const dx = tx - cx;
    const dy = ty - cy;
    if (!dx && !dy) return { x: cx, y: cy };
    const hw = r.width / 2 + pad;
    const hh = r.height / 2 + pad;
    const t = Math.min(dx ? hw / Math.abs(dx) : Infinity, dy ? hh / Math.abs(dy) : Infinity);
    return { x: cx + dx * t, y: cy + dy * t };
  }

  // Where a small card goes on one given side of its box, and whether it
  // fits on screen there without clamping.
  // `shift` slides the card along that side, as a fraction of its own size;
  // `gap` is how far it stands off the box.
  function sideAt(r, tw, th, side, shift = 0, gap = 10) {
    let left, top;
    if (side === 'bottom' || side === 'top') {
      left = r.left + r.width / 2 - tw / 2 + shift * tw;
      top = side === 'bottom' ? r.bottom + gap : r.top - gap - th;
    } else {
      top = r.top + r.height / 2 - th / 2 + shift * th;
      left = side === 'right' ? r.right + gap : r.left - gap - tw;
    }
    const fits = top >= 4 && left >= 4 && top + th <= innerHeight - 4 && left + tw <= innerWidth - 4;
    return {
      left: Math.min(Math.max(8, left), innerWidth - tw - 8),
      top: Math.min(Math.max(8, top), innerHeight - th - 8),
      fits,
    };
  }

  const overlaps = (a, b) =>
    a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;

  // A step's own side first, then the others: the first spot that is on
  // screen and covers no other step's box or card wins. On a dense page some
  // overlap is unavoidable; then the step's own side is used as is.
  // Tries every side, then the same sides slid along and stood further off,
  // nearest first. `free` says whether the spot covers nothing else; when no
  // spot is free the card is folded behind its badge instead of piling on.
  function placeOverviewCard(r, tw, th, wanted, taken) {
    const order = ['bottom', 'right', 'top', 'left'];
    const sides = wanted && wanted !== 'auto' ? [wanted, ...order.filter((x) => x !== wanted)] : order;
    const tries = [[0, 10], [0.6, 10], [-0.6, 10], [0, 34], [0.6, 34], [-0.6, 34]];
    let firstFit = null;
    for (const [shift, gap] of tries) {
      for (const side of sides) {
        const at = sideAt(r, tw, th, side, shift, gap);
        if (!at.fits) continue;
        const box = { left: at.left, top: at.top, right: at.left + tw, bottom: at.top + th };
        if (!taken.some((t) => overlaps(box, t))) return { ...at, free: true };
        if (!firstFit) firstFit = at;
      }
    }
    return { ...(firstFit || placeBeside(r, tw, th, wanted)), free: false };
  }

  // Two steps on the same element (or very nearly) share one box.
  function sameBox(a, b) {
    return Math.abs(a.left - b.left) <= 8 && Math.abs(a.top - b.top) <= 8
      && Math.abs(a.right - b.right) <= 8 && Math.abs(a.bottom - b.bottom) <= 8;
  }

  function layoutOverview() {
    if (!ov) return;
    const rects = new Map();
    // Read every rect first, then write: interleaving would force a layout
    // per step.
    ov.nodes.forEach((node, id) => rects.set(id, overviewRect(node)));
    // Group steps sharing a box: the first draws it, numbered "3 · 6".
    const leads = [];
    ov.nodes.forEach((node, id) => {
      const r = rects.get(id);
      node.lead = null;
      node.members = null;
      if (!r) return;
      const lead = leads.find((l) => sameBox(rects.get(l.step.id), r));
      if (lead) { node.lead = lead; lead.members.push(node); } else { node.members = [node]; leads.push(node); }
    });
    // Every visible box is somewhere a card must not go; each placed card
    // joins the list, so later cards avoid earlier ones too.
    const taken = [];
    rects.forEach((r) => {
      if (r) taken.push({ left: r.left - 6, top: r.top - 6, right: r.right + 6, bottom: r.bottom + 6 });
    });
    // The step being edited has the big card; the small ones keep clear of it.
    const editing = mode === 'edit' && shadow ? shadow.querySelector('.db-tooltip') : null;
    if (editing) {
      const e = editing.getBoundingClientRect();
      taken.push({ left: e.left - 6, top: e.top - 6, right: e.right + 6, bottom: e.bottom + 6 });
    }
    ov.nodes.forEach((node, id) => {
      const r = rects.get(id);
      const visible = r && r.width >= 0 && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth;
      const pad = 4;
      const shared = !!node.lead; // drawn by the step that leads its box
      node.ring.style.display = r && !shared ? 'block' : 'none';
      if (r && !shared) {
        node.ring.firstElementChild.textContent = (node.members || [node]).map((m) => m.step.index + 1).join(' · ');
        node.ring.style.left = `${r.left - pad}px`;
        node.ring.style.top = `${r.top - pad}px`;
        node.ring.style.width = `${r.width + pad * 2}px`;
        node.ring.style.height = `${r.height + pad * 2}px`;
        // A full-width bar would put its number off the edge of the screen;
        // tuck the badge inside the box instead.
        const badge = node.ring.firstElementChild;
        badge.style.left = r.left - pad < 14 ? '4px' : '-12px';
        badge.style.top = r.top - pad < 14 ? '4px' : '-12px';
      }
      // A card is clamped onto the screen, so one for an off-screen step
      // would sit on the edge pointing at nothing. Hide it until you scroll.
      if (node.card) {
        node.card.style.display = visible ? 'block' : 'none';
        if (visible) {
          const tw = node.card.offsetWidth;
          const th = node.card.offsetHeight;
          // Its own box is not in the way of its own card.
          const own = { left: r.left - 6, top: r.top - 6, right: r.right + 6, bottom: r.bottom + 6 };
          const others = taken.filter((t) => !(t.left === own.left && t.top === own.top
            && t.right === own.right && t.bottom === own.bottom));
          const at = placeOverviewCard(r, tw, th, node.step.placement, others);
          node.folded = !at.free;
          node.card.style.left = `${at.left}px`;
          node.card.style.top = `${at.top}px`;
          if (at.free) {
            node.cardRect = { left: at.left, top: at.top, right: at.left + tw, bottom: at.top + th, width: tw, height: th };
            taken.push(node.cardRect);
          } else {
            // No room: fold it behind its badge, unless it's being peeked at.
            node.cardRect = null;
            node.card.style.display = node.peek ? 'block' : 'none';
            node.card.style.zIndex = node.peek ? '1' : '';
          }
        }
        if (!visible) { node.cardRect = null; node.folded = false; }
      }
      if (node.pill) {
        node.pill.style.display = visible ? 'block' : 'none';
        if (visible) {
          node.pill.style.left = `${Math.min(r.right - 4, innerWidth - node.pill.offsetWidth - 4)}px`;
          node.pill.style.top = `${Math.max(4, r.top - 24)}px`;
        }
      }
    });
    leads.forEach((lead) => {
      lead.ring.firstElementChild.classList.toggle('folded', lead.members.some((m) => m.folded));
    });
    // Arrows run card to card: the cards are the nodes, each tied to its
    // element by the shared number. Joining the boxes instead gives arrows a
    // few pixels long whenever two steps' elements sit next to each other —
    // a score bar above a headline — which is most of a real page. With no
    // card on screen the arrow uses the box, and the step being edited joins
    // through its editing card.
    const editorTip = mode === 'edit' && shadow ? shadow.querySelector('.db-tooltip') : null;
    const anchor = (id) => {
      const node = ov.nodes.get(id);
      if (node.cardRect) return node.cardRect;
      if (editorTip && payload && payload.step.id === id) return editorTip.getBoundingClientRect();
      return rects.get(id);
    };
    ov.arrows.forEach((a) => {
      const ra = anchor(a.from);
      const rb = anchor(a.to);
      if (!ra || !rb) {
        a.halo.setAttribute('d', '');
        a.line.setAttribute('d', '');
        a.head.setAttribute('d', '');
        return;
      }
      const bc = { x: rb.left + rb.width / 2, y: rb.top + rb.height / 2 };
      const ac = { x: ra.left + ra.width / 2, y: ra.top + ra.height / 2 };
      const p1 = edgePoint(ra, bc.x, bc.y, 6);
      const p2 = edgePoint(rb, ac.x, ac.y, 10);
      // A gentle bend so arrows between boxes on one line don't run along
      // the boxes' own borders, and crossing arrows can be told apart.
      const mx = (p1.x + p2.x) / 2;
      const my = (p1.y + p2.y) / 2;
      const len = Math.hypot(p2.x - p1.x, p2.y - p1.y) || 1;
      const bend = Math.min(40, len * 0.15);
      const qx = mx - ((p2.y - p1.y) / len) * bend;
      const qy = my + ((p2.x - p1.x) / len) * bend;
      const curve = `M ${p1.x} ${p1.y} Q ${qx} ${qy} ${p2.x} ${p2.y}`;
      a.halo.setAttribute('d', curve);
      a.line.setAttribute('d', curve);
      // Arrowhead drawn by hand along the curve's end tangent; an SVG marker
      // referenced by id is unreliable inside a shadow root.
      const ang = Math.atan2(p2.y - qy, p2.x - qx);
      const L = 10;
      const W = 5;
      const bx = p2.x - Math.cos(ang) * L;
      const by = p2.y - Math.sin(ang) * L;
      a.head.setAttribute('d', `M ${p2.x} ${p2.y} L ${bx - Math.sin(ang) * W} ${by + Math.cos(ang) * W} L ${bx + Math.sin(ang) * W} ${by - Math.cos(ang) * W} Z`);
    });
  }

  // An area is stored in document pixels, so it only stays put while the page
  // lays out the same way. Page width is the cheap proxy for that: compare it
  // with the width at marking time and say so when they differ, rather than
  // letting a drifted ring point confidently at the wrong thing.
  //
  // It errs towards warning. Browser zoom changes clientWidth even on a
  // fixed-width page where the area is still perfectly placed, hence the loose
  // threshold and the hedged wording. Evaluated once per render, never in
  // position(): a band that appeared and vanished during a resize would reflow
  // the tooltip under the user's cursor.
  function regionWarning(r) {
    if (!r) return '';
    if (r.y > document.documentElement.scrollHeight) return DRIFT_MSG;
    if (!r.pageWidth) return ''; // no reference width (hand-edited) — never nag
    return Math.abs(NS.pageWidth() - r.pageWidth) > Math.max(48, r.pageWidth * 0.05)
      ? DRIFT_MSG
      : '';
  }

  // scrollIntoView needs an element, so areas scroll by hand. Both axes: a
  // wide page can put an area off to the right, which scrollIntoView would
  // have handled for free.
  function scrollRegionIntoView(r) {
    window.scrollTo({
      left: Math.max(0, r.x + r.w / 2 - innerWidth / 2),
      top: Math.max(0, r.y + r.h / 2 - innerHeight / 2),
      behavior: 'smooth',
    });
  }


  // ---- Step-to-step arrows (public playback) ----
  // Moving to another step on the same page draws an arrow from the step you
  // were on to the new one, so the audience's eye travels with it. The newest
  // arrow is solid, the one before fades back, anything older disappears.
  // Its own shadow host, under the tooltip's, and it outlives the tooltip's
  // rebuilds; it goes when the tour ends, leaves the page, or another mode
  // (editing, overview, private) takes over. Switch: `stepArrows` in storage,
  // absent = on.
  const TRAIL_ID = '__db-trail-host';
  const TRAIL_KEEP = 2;    // arrows on screen at once
  const TRAIL_DRAW_MS = 650;
  let trail = null;        // {host, svg, arrows: [{from, to, g, halo, line, head}]}
  let trailRaf = false;

  const TRAIL_STYLE = `
    :host { all: initial; }
    svg { position: fixed; left: 0; top: 0; width: 100vw; height: 100vh; overflow: visible; pointer-events: none; }
    g { transition: opacity 400ms ease; }
    .halo { fill: none; stroke: #fff; stroke-width: 7; stroke-linecap: round; opacity: 0.9; }
    .line { fill: none; stroke-width: 3; stroke-linecap: round; }
    .head { stroke: #fff; stroke-width: 1.5; stroke-linejoin: round; transition: opacity 200ms ease; }
  `;

  // Something an arrow can start or end on: an element, or an area's step.
  function trailRect(src) {
    if (src.region) return NS.regionViewportRect(src.region);
    if (!src.el || !document.contains(src.el)) return null;
    return src.el.getBoundingClientRect();
  }

  function ensureTrail() {
    if (trail && document.contains(trail.host)) return trail;
    const host = document.createElement('div');
    host.id = TRAIL_ID;
    host.style.cssText = 'position: fixed; left: 0; top: 0; width: 0; height: 0; z-index: 2147483646;';
    const root = host.attachShadow({ mode: 'open' });
    root.innerHTML = `<style>${TRAIL_STYLE}</style><svg xmlns="http://www.w3.org/2000/svg"></svg>`;
    document.documentElement.appendChild(host);
    trail = { host, svg: root.querySelector('svg'), arrows: [] };
    window.addEventListener('scroll', scheduleTrail, true);
    window.addEventListener('resize', scheduleTrail);
    return trail;
  }

  function clearTrail() {
    if (!trail) return;
    trail.host.remove();
    window.removeEventListener('scroll', scheduleTrail, true);
    window.removeEventListener('resize', scheduleTrail);
    trail = null;
  }

  function scheduleTrail() {
    if (trailRaf) return;
    trailRaf = true;
    requestAnimationFrame(() => {
      trailRaf = false;
      drawTrail();
    });
  }

  // Same gentle curve and hand-drawn head as the overview's arrows.
  function trailCurve(ra, rb) {
    const bc = { x: rb.left + rb.width / 2, y: rb.top + rb.height / 2 };
    const ac = { x: ra.left + ra.width / 2, y: ra.top + ra.height / 2 };
    const p1 = edgePoint(ra, bc.x, bc.y, 6);
    const p2 = edgePoint(rb, ac.x, ac.y, 10);
    const len = Math.hypot(p2.x - p1.x, p2.y - p1.y) || 1;
    const bend = Math.min(60, len * 0.2);
    const qx = (p1.x + p2.x) / 2 - ((p2.y - p1.y) / len) * bend;
    const qy = (p1.y + p2.y) / 2 + ((p2.x - p1.x) / len) * bend;
    const ang = Math.atan2(p2.y - qy, p2.x - qx);
    const L = 12, W = 6;
    const bx = p2.x - Math.cos(ang) * L;
    const by = p2.y - Math.sin(ang) * L;
    return {
      d: `M ${p1.x} ${p1.y} Q ${qx} ${qy} ${p2.x} ${p2.y}`,
      head: `M ${p2.x} ${p2.y} L ${bx - Math.sin(ang) * W} ${by + Math.cos(ang) * W} L ${bx + Math.sin(ang) * W} ${by - Math.cos(ang) * W} Z`,
      len,
    };
  }

  function drawTrail() {
    if (!trail) return;
    trail.arrows.forEach((a) => {
      const ra = trailRect(a.from);
      const rb = trailRect(a.to);
      if (!ra || !rb) {
        a.g.style.display = 'none';
        return;
      }
      a.g.style.display = '';
      const c = trailCurve(ra, rb);
      a.halo.setAttribute('d', c.d);
      a.line.setAttribute('d', c.d);
      a.head.setAttribute('d', c.head);
    });
  }

  // Draw a new arrow from `from` to `to` in `color`, fading the older ones.
  function addTrailArrow(from, to, color) {
    const ra = trailRect(from), rb = trailRect(to);
    if (!ra || !rb) return;
    // Same spot (a step and its neighbour on one element): nothing to point at.
    if (Math.abs(ra.left - rb.left) < 2 && Math.abs(ra.top - rb.top) < 2) return;
    const t = ensureTrail();
    const NSVG = 'http://www.w3.org/2000/svg';
    const g = document.createElementNS(NSVG, 'g');
    const halo = document.createElementNS(NSVG, 'path');
    const line = document.createElementNS(NSVG, 'path');
    const head = document.createElementNS(NSVG, 'path');
    halo.setAttribute('class', 'halo');
    line.setAttribute('class', 'line');
    head.setAttribute('class', 'head');
    line.style.stroke = color;
    head.style.fill = color;
    g.append(halo, line, head);
    t.svg.appendChild(g);
    const arrow = { from, to, g, halo, line, head };
    t.arrows.push(arrow);
    drawTrail();

    // Older arrows step back; beyond TRAIL_KEEP they fade out and go.
    const n = t.arrows.length;
    t.arrows.forEach((a, i) => {
      const age = n - 1 - i;
      a.g.style.opacity = age === 0 ? '1' : age < TRAIL_KEEP ? '0.3' : '0';
    });
    const gone = t.arrows.slice(0, Math.max(0, n - TRAIL_KEEP));
    t.arrows = t.arrows.slice(-TRAIL_KEEP);
    setTimeout(() => gone.forEach((a) => a.g.remove()), 450);

    // Draw the line on like a pen stroke, then the head. pathLength="1"
    // makes the dash maths independent of the curve's real length.
    head.style.opacity = '0';
    [halo, line].forEach((p) => {
      p.setAttribute('pathLength', '1');
      p.style.strokeDasharray = '1';
      p.style.strokeDashoffset = '1';
      p.getBoundingClientRect(); // commit the start before animating
      p.style.transition = `stroke-dashoffset ${TRAIL_DRAW_MS}ms cubic-bezier(0.4, 0, 0.2, 1)`;
      p.style.strokeDashoffset = '0';
    });
    setTimeout(() => { head.style.opacity = '1'; }, TRAIL_DRAW_MS - 120);
    // Follow the new step's smooth scroll while it settles.
    const until = performance.now() + 900;
    const follow = () => {
      drawTrail();
      if (performance.now() < until && trail) requestAnimationFrame(follow);
    };
    requestAnimationFrame(follow);
  }

  async function stepArrowsOn() {
    try {
      const { stepArrows } = await chrome.storage.local.get('stepArrows');
      return stepArrows !== false;
    } catch (e) {
      return false; // orphaned copy after an extension reload
    }
  }

  async function renderStep(newPayload) {
    const token = ++renderToken;
    // Where the arrow starts: the step on screen until now, if it was a
    // different step of a running tour. A repaint of the same step (an edit,
    // a page event) draws nothing.
    const prev = mode === 'play' && payload && payload.step
      && payload.stepIndex !== newPayload.stepIndex
      ? (isRegionStep(payload.step) ? { region: payload.step.region } : anchorEl ? { el: anchorEl } : null)
      : null;
    if (mode !== 'play') clearTrail();
    mode = 'play';
    hideOverview();
    payload = newPayload;
    anchorEl = null;
    dragOffset = null; // reset any manual position from previous step
    const arrowTo = async (to) => {
      if (prev && to && (await stepArrowsOn()) && token === renderToken) {
        addTrailArrow(prev, to, accentOf(newPayload.step));
      }
    };

    // Areas resolve to coordinates, not elements. Returning here is
    // correctness, not a shortcut: with an empty selector, waitForElement
    // would observe the whole document and poll for the full timeout before
    // the step ever appeared.
    if (isRegionStep(newPayload.step)) {
      const region = newPayload.step.region;
      build(regionWarning(region));
      scrollRegionIntoView(region);
      setTimeout(position, 350);
      arrowTo({ region });
      return;
    }

    const el = await waitForElement(newPayload.step, ELEMENT_TIMEOUT_MS);
    if (token !== renderToken) return; // superseded by a newer step or CLEAR
    payload = newPayload;
    anchorEl = el;
    build(el ? '' : NOT_FOUND_MSG);
    if (el) {
      el.scrollIntoView({ block: 'center', behavior: 'smooth' });
      // track the smooth scroll, then settle
      setTimeout(position, 350);
      arrowTo({ el });
    }
  }

  // ---- Private watch mode ----
  // No tooltip on the page; mouse proximity triggers side-panel updates.
  // With highlighting on (the default), the current step gets the same ring
  // playback draws — and nothing else, so the audience sees a pointer, not
  // the step's text.
  let privateSteps = null;      // array of {selector, resolved element}
  let privateRaf = false;
  let lastPrivateIndex = -1;
  let privateHighlight = false;
  // Locked: the mouse no longer changes the step. A click on the page locks
  // whatever step is current; clicking that step's own element again unlocks.
  // The side panel holds the truth and can flip it too (its lock button).
  let privateLocked = false;

  // A step only anchors on pages its URL covers — otherwise identical
  // selectors on sibling pages (e.g. Google Slides text boxes, where the
  // slide id lives in the hash) all resolve to the same element.
  function stepOnThisPage(step) {
    if (!step.url) return true;
    try {
      return typeof urlMatches !== 'function' || urlMatches(step.url, location.href);
    } catch (e) {
      return true;
    }
  }

  function resolvePrivateSteps(steps) {
    privateSteps = steps.map((s) => ({
      step: s,
      el: !isRegionStep(s) && stepOnThisPage(s) ? resolveElement(s) : null,
    }));
  }

  // Viewport rect for one watched step, or null when it can't anchor here.
  // The URL gate comes first and matters more for areas than for elements: an
  // area carries no DOM evidence at all, so without it one marked on page A
  // would be a live candidate at the same coordinates on every other page.
  // An area also has no element, so it must never reach document.contains() —
  // that was culling every area step permanently, silently.
  function stepRect(entry) {
    const s = entry.step;
    if (!stepOnThisPage(s)) {
      entry.el = null;
      return null;
    }
    if (isRegionStep(s)) return NS.regionViewportRect(s.region);
    if (!entry.el || !document.contains(entry.el)) entry.el = resolveElement(s);
    if (!entry.el || !document.contains(entry.el)) return null;
    return entry.el.getBoundingClientRect();
  }

  function distToRect(mx, my, r) {
    const dx = Math.max(r.left - mx, 0, mx - r.right);
    const dy = Math.max(r.top  - my, 0, my - r.bottom);
    return Math.sqrt(dx * dx + dy * dy);
  }

  function onPrivateMouseMove(e) {
    if (privateRaf || privateLocked) return;
    privateRaf = true;
    requestAnimationFrame(() => {
      privateRaf = false;
      if (!privateSteps || privateLocked) return;
      let best = -1, bestDist = Infinity;
      privateSteps.forEach((entry, i) => {
        // Re-derived every pass: hash/SPA navigation swaps the "page" without
        // reloading this script, and elements get replaced under us.
        const r = stepRect(entry);
        if (!r) return;
        // Only consider targets at least partially in the viewport.
        if (r.bottom < 0 || r.top > innerHeight) return;
        const d = distToRect(e.clientX, e.clientY, r);
        if (d < bestDist) { bestDist = d; best = i; }
      });
      if (best !== -1 && best !== lastPrivateIndex) {
        lastPrivateIndex = best;
        showPrivateRing(best, false);
        safeSend({ type: 'PRIVATE_STEP_ACTIVE', stepIndex: best });
      }
    });
  }

  // Ring only, around step `index` — or nothing, when highlighting is off or
  // the step isn't on this page. `scroll` is for a step chosen from the side
  // panel, which may be off-screen; one chosen by the mouse is already in view.
  function showPrivateRing(index, scroll) {
    const entry = privateSteps && privateSteps[index];
    if (mode === 'private') clear();
    if (!privateHighlight || !entry || !stepRect(entry)) return;
    mode = 'private';
    payload = { step: entry.step, stepIndex: index };
    anchorEl = entry.el;
    mount('');
    attach();
    if (!scroll) return;
    const r = anchorRect();
    if (r && (r.bottom < 0 || r.top > innerHeight)) {
      if (anchorEl) anchorEl.scrollIntoView({ block: 'center', behavior: 'smooth' });
      else scrollBy({ top: r.top - innerHeight / 2 + r.height / 2, behavior: 'smooth' });
    }
  }

  // Never blocks the click: the presenter is usually clicking the very thing
  // they're demoing. It only decides whether that click also (un)locks.
  function onPrivateClick(e) {
    if (!privateSteps || lastPrivateIndex < 0) return;
    if (!privateLocked) {
      privateLocked = true;
      safeSend({ type: 'PRIVATE_LOCK', locked: true, stepIndex: lastPrivateIndex });
      return;
    }
    const entry = privateSteps[lastPrivateIndex];
    const r = entry && stepRect(entry);
    const pad = 4; // the ring's own padding counts as part of the step
    if (r && e.clientX >= r.left - pad && e.clientX <= r.right + pad
          && e.clientY >= r.top - pad && e.clientY <= r.bottom + pad) {
      privateLocked = false;
      safeSend({ type: 'PRIVATE_LOCK', locked: false, stepIndex: lastPrivateIndex });
    }
  }

  function startPrivateWatch(steps, highlight, stepIndex, locked) {
    stopPrivateWatch();
    resolvePrivateSteps(steps);
    privateHighlight = !!highlight;
    privateLocked = !!locked;
    lastPrivateIndex = stepIndex >= 0 ? stepIndex : -1;
    if (lastPrivateIndex >= 0) showPrivateRing(lastPrivateIndex, true);
    document.addEventListener('mousemove', onPrivateMouseMove, true);
    document.addEventListener('click', onPrivateClick, true);
  }

  function stopPrivateWatch() {
    privateSteps = null;
    lastPrivateIndex = -1;
    privateLocked = false;
    document.removeEventListener('mousemove', onPrivateMouseMove, true);
    document.removeEventListener('click', onPrivateClick, true);
    if (mode === 'private') clear();
  }

  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (msg.type === 'RENDER_STEP') {
      renderStep(msg);
      sendResponse({ ok: true });
    } else if (msg.type === 'CLEAR_TOOLTIP') {
      clear();
      clearTrail();
      sendResponse({ ok: true });
    } else if (msg.type === 'START_PRIVATE_WATCH') {
      clear(); // ensure no tooltip is showing
      clearTrail();
      hideOverview();
      startPrivateWatch(msg.steps, msg.highlight, msg.stepIndex, msg.locked);
      // `ring: true` tells the panel this copy can draw the highlight. A page
      // still running a copy from before the extension was reloaded answers
      // without it, and the panel says so instead of failing silently.
      sendResponse({ ok: true, ring: true });
    } else if (msg.type === 'PRIVATE_SHOW_STEP') {
      // The presenter picked a step in the side panel, or flipped the
      // highlight switch mid-run.
      if (privateSteps) {
        privateHighlight = !!msg.highlight;
        if (typeof msg.locked === 'boolean') privateLocked = msg.locked;
        lastPrivateIndex = msg.stepIndex;
        showPrivateRing(msg.stepIndex, !!msg.scroll);
      }
      sendResponse({ ok: true });
    } else if (msg.type === 'STOP_PRIVATE_WATCH') {
      stopPrivateWatch();
      sendResponse({ ok: true });
    } else if (msg.type === 'EDIT_STEP') {
      stopPrivateWatch();
      clearTrail();
      renderEditor(msg);
      // `editor: true` is how the panel tells this copy apart from one loaded
      // before the extension was updated, which wouldn't know this message.
      sendResponse({ ok: true, editor: true });
    } else if (msg.type === 'EDITOR_UPDATE') {
      if (mode === 'edit' && payload && payload.step.id === msg.stepId) updateEditor(msg.fields);
      sendResponse({ ok: true });
    } else if (msg.type === 'EDITOR_AI') {
      if (mode === 'edit' && payload && payload.step.id === msg.stepId) {
        payload.ai = msg.ai;
        renderCardAi();
      }
      sendResponse({ ok: true });
    } else if (msg.type === 'STEP_CONTEXT') {
      const meta = document.querySelector('meta[name="description"]');
      sendResponse({
        ok: true,
        page: { title: document.title, description: meta ? clip(meta.content, 200) : '' },
        steps: (msg.steps || []).map(stepContext),
      });
    } else if (msg.type === 'STEP_IMAGES') {
      sendResponse({ ok: true, images: (msg.steps || []).map(stepImage).filter(Boolean) });
    } else if (msg.type === 'SHOW_OVERVIEW') {
      clearTrail();
      showOverview(msg);
      sendResponse({ ok: true, overview: true });
    } else if (msg.type === 'HIDE_OVERVIEW') {
      hideOverview();
      sendResponse({ ok: true });
    } else if (msg.type === 'END_EDIT') {
      if (mode === 'edit') clear(); // never tear down a tour that took over
      sendResponse({ ok: true });
    }
  });

  // On load, ask background whether this page should be showing a step —
  // covers races where the page finished loading before background's
  // tabs.onUpdated handler fired.
  safeSend({ type: 'GET_ACTIVE_STEP' }, (resp) => {
    if (chrome.runtime.lastError) return;
    if (resp && resp.step) renderStep(resp);
  });

  NS.renderStep = renderStep;
  NS.clearTooltip = clear;
})();
