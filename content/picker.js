// Demo Training — build and play guided tooltip tours on any website.
// Copyright (C) 2026 Carlos Garcia. Business Source License 1.1: free for
// personal, educational and nonprofit use; see the LICENSE file for the terms.
// SPDX-License-Identifier: BUSL-1.1

// Demo Training — element picker (builder mode).
// Two gestures, one picker. A click highlights and captures the element under
// the cursor. A press-and-drag past DRAG_MIN instead rubber-bands a box and
// captures the area it covers, in document coordinates — the only way to
// target an image, a canvas or one corner of a diagram, none of which give us
// a usable selector or any text. Esc cancels.
//
// Not supported, same as element picking: a drag can't *start* inside an
// iframe, because the content script isn't injected into frames. One that
// starts in the main document and crosses an iframe is fine — mouse capture
// stays with the document where it began.
(() => {
  const NS = (window.__demoBuilder = window.__demoBuilder || {});
  if (NS.pickerLoaded) return; // guard against double injection
  NS.pickerLoaded = true;

  // One threshold, deliberately. A second "too small, treat it as a click"
  // minimum would pick whatever element was under the cursor when the drag
  // *began* — currentTarget stops updating the moment drag mode starts — so a
  // drag that shrank back would silently target the wrong thing.
  const DRAG_MIN = 8;

  function safeSend(msg) {
    try {
      chrome.runtime.sendMessage(msg);
    } catch (e) {
      stop(); // orphaned after extension reload
    }
  }

  let active = false;
  let box = null;
  let label = null;
  let regionBox = null;
  let currentTarget = null;

  let down = null;        // {px, py, cx, cy} while the left button is held
  let dragging = false;   // DRAG_MIN crossed — we're drawing a band
  let lastClient = null;  // latest viewport position, to redraw on scroll
  let pending = null;     // result waiting for the trailing click to be eaten
  let pendingTimer = 0;

  function isOwnNode(el) {
    return (
      el === box ||
      el === label ||
      el === regionBox ||
      (el.id && el.id === '__db-player-host') ||
      el.closest?.('#__db-player-host')
    );
  }

  function onMouseMove(e) {
    if (down) {
      lastClient = { cx: e.clientX, cy: e.clientY };
      // Released where we couldn't see it (over browser chrome, outside the
      // window): this move is the first we hear of it.
      if (e.buttons === 0) {
        if (dragging) finishDrag(e.pageX, e.pageY, false);
        else down = null;
        return;
      }
      if (
        !dragging &&
        Math.max(Math.abs(e.clientX - down.cx), Math.abs(e.clientY - down.cy)) >= DRAG_MIN
      ) {
        startDrag();
      }
      if (dragging) {
        e.preventDefault();
        drawBand(e.pageX, e.pageY);
      }
      return;
    }

    const el = e.target;
    if (!(el instanceof Element) || isOwnNode(el)) return;
    currentTarget = el;
    const r = el.getBoundingClientRect();
    box.style.left = `${r.left}px`;
    box.style.top = `${r.top}px`;
    box.style.width = `${r.width}px`;
    box.style.height = `${r.height}px`;
    box.style.display = 'block';

    label.textContent = NS.describeElement(el);
    label.style.display = 'block';
    const labelTop = r.top > 30 ? r.top - 26 : r.bottom + 6;
    label.style.left = `${Math.max(4, r.left)}px`;
    label.style.top = `${labelTop}px`;
  }

  // ---- area drag ----

  function startDrag() {
    dragging = true;
    box.style.display = 'none'; // one blue rectangle on screen, not two
    regionBox.style.display = 'block';
    // Scrolling mid-drag is allowed (wheel events are deliberately not
    // swallowed) — it's how you mark an area taller than the viewport.
    window.addEventListener('scroll', onDragScroll, true);
  }

  function drawBand(px, py) {
    const x = Math.min(down.px, px);
    const y = Math.min(down.py, py);
    const w = Math.abs(px - down.px);
    const h = Math.abs(py - down.py);
    // The band is position: fixed, so it draws in viewport coordinates; what
    // gets stored is the document rectangle.
    const vx = x - scrollX;
    const vy = y - scrollY;
    regionBox.style.left = `${vx}px`;
    regionBox.style.top = `${vy}px`;
    regionBox.style.width = `${w}px`;
    regionBox.style.height = `${h}px`;

    // Size and what letting go will do — the page coordinates meant nothing
    // to anyone drawing a box.
    label.textContent = `${Math.round(w)} × ${Math.round(h)} · release to mark this area`;
    label.style.display = 'block';
    label.style.left = `${Math.max(4, vx)}px`;
    label.style.top = `${vy > 30 ? vy - 26 : vy + h + 6}px`;
  }

  // The anchor corner is fixed in the document, so a stationary cursor still
  // moves in document space while the page scrolls under it.
  function onDragScroll() {
    if (!dragging || !lastClient) return;
    drawBand(lastClient.cx + scrollX, lastClient.cy + scrollY);
  }

  function resetDrag() {
    down = null;
    dragging = false;
    lastClient = null;
    window.removeEventListener('scroll', onDragScroll, true);
    if (regionBox) regionBox.style.display = 'none';
    if (label) label.style.display = 'none';
  }

  function finishDrag(px, py, expectClick) {
    const x = Math.max(0, Math.round(Math.min(down.px, px)));
    const y = Math.max(0, Math.round(Math.min(down.py, py)));
    // A 300×2 drag is a deliberate thin strip, not a mistake. Clamp so it
    // still has something to draw a ring around.
    const w = Math.max(4, Math.round(Math.abs(px - down.px)));
    const h = Math.max(4, Math.round(Math.abs(py - down.py)));
    resetDrag();

    // The dimensions are in the title because they're the only text an area
    // has: three steps reading "Area" would be indistinguishable in the step
    // list and in the presenter's jump list, mid-demo.
    const msg = {
      type: 'PICKER_RESULT',
      region: { x, y, w, h, pageWidth: NS.pageWidth() },
      url: location.href,
      label: `Area ${w}×${h}`,
    };

    if (!expectClick) {
      stop();
      safeSend(msg);
      return;
    }
    // Hand off to onClick, which is the only place allowed to tear the picker
    // down. The timer is just insurance: a mouseup outside the viewport
    // doesn't always produce a click, and click dispatch follows mouseup
    // near-synchronously, so 300ms can't beat a real one.
    pending = msg;
    pendingTimer = setTimeout(flushPending, 300);
  }

  function flushPending() {
    if (!pending) return;
    const msg = pending;
    pending = null;
    stop();
    safeSend(msg);
  }

  function swallow(e) {
    e.preventDefault();
    e.stopImmediatePropagation();
  }

  // pointerdown is kept from the page but NOT cancelled. Cancelling it makes
  // Chrome suppress the compatibility mousedown/mousemove/mouseup that follow
  // — only the click survives — so a drag would never start and every box you
  // drew would be picked as a click on whatever was under it.
  function stopOnly(e) {
    e.stopImmediatePropagation();
  }

  function onMouseDown(e) {
    // preventDefault() here is what keeps native image dragging and text
    // selection from fighting the band: Blink only starts either if mousedown's
    // default wasn't cancelled. Don't simplify this away.
    swallow(e);
    if (e.button !== 0) return; // middle/right never start an area
    down = { px: e.pageX, py: e.pageY, cx: e.clientX, cy: e.clientY };
    dragging = false;
  }

  function onMouseUp(e) {
    swallow(e);
    if (!dragging) {
      down = null; // a plain click: onClick picks the element
      return;
    }
    finishDrag(e.pageX, e.pageY, true);
  }

  function onClick(e) {
    // First statement on every path: no click ever escapes to the page. This
    // is also why a finished drag doesn't stop() from mouseup — a click always
    // follows a mouseup inside the document, and with the listeners already
    // gone it would reach the page, so a drag ending on a link would navigate
    // the tab out from under the user.
    swallow(e);
    if (pending) {
      clearTimeout(pendingTimer);
      flushPending();
      return;
    }
    if (down || dragging) {
      resetDrag(); // defensive: a drag we somehow never finished
      return;
    }
    const el = currentTarget || e.target;
    if (!(el instanceof Element) || isOwnNode(el)) return;
    const selector = NS.generateSelector(el);
    // Two caps, two jobs: a short one for the step title, a long one for
    // matching. Sharing a single 40-char string meant two slide bullets with
    // the same opening words were indistinguishable at playback.
    const text = NS.elementText(el);
    stop();
    safeSend({
      type: 'PICKER_RESULT',
      selector,
      fallbackSelector: NS.generateFallback(el),
      url: location.href,
      label: text.slice(0, 40),
      matchText: text.slice(0, 200),
    });
  }

  function onKeyDown(e) {
    if (e.key !== 'Escape') return;
    swallow(e);
    // Mid-drag, Esc throws away the box but keeps the picker armed — one
    // misjudged drag shouldn't cost you the whole gesture.
    if (down || dragging) {
      resetDrag();
      return;
    }
    stop();
    safeSend({ type: 'PICKER_CANCELLED' });
  }

  // Alt-tabbing or a cancelled pointer mid-drag shouldn't store a half-drawn
  // box; drop it and go back to hover mode.
  function onDragAbort() {
    if (down || dragging) resetDrag();
  }

  function start() {
    if (active) return;
    active = true;
    box = document.createElement('div');
    box.className = '__db-picker-box';
    label = document.createElement('div');
    label.className = '__db-picker-label';
    regionBox = document.createElement('div');
    regionBox.className = '__db-picker-region';
    // Label last: it shares the band's z-index and has to paint above it.
    document.documentElement.append(box, regionBox, label);
    document.documentElement.classList.add('__db-picking');

    // Mirrored with stop() — keep them in step.
    document.addEventListener('mousemove', onMouseMove, true);
    document.addEventListener('mousedown', onMouseDown, true);
    document.addEventListener('mouseup', onMouseUp, true);
    document.addEventListener('pointerdown', stopOnly, true);
    document.addEventListener('pointercancel', onDragAbort, true);
    // Insurance for a page that starts its own HTML5 drag from pointerdown,
    // which we stop-propagate but don't preventDefault.
    document.addEventListener('dragstart', swallow, true);
    document.addEventListener('selectstart', swallow, true);
    document.addEventListener('click', onClick, true);
    document.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('blur', onDragAbort, true);
  }

  function stop() {
    if (!active) return;
    active = false;
    resetDrag();
    clearTimeout(pendingTimer);
    pending = null;
    pendingTimer = 0;
    box?.remove();
    label?.remove();
    regionBox?.remove();
    box = label = regionBox = currentTarget = null;
    document.documentElement.classList.remove('__db-picking');

    document.removeEventListener('mousemove', onMouseMove, true);
    document.removeEventListener('mousedown', onMouseDown, true);
    document.removeEventListener('mouseup', onMouseUp, true);
    document.removeEventListener('pointerdown', stopOnly, true);
    document.removeEventListener('pointercancel', onDragAbort, true);
    document.removeEventListener('dragstart', swallow, true);
    document.removeEventListener('selectstart', swallow, true);
    document.removeEventListener('click', onClick, true);
    document.removeEventListener('keydown', onKeyDown, true);
    window.removeEventListener('blur', onDragAbort, true);
  }

  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (msg.type === 'START_PICKER') {
      start();
      sendResponse({ ok: true });
    } else if (msg.type === 'CANCEL_PICKER') {
      stop();
      sendResponse({ ok: true });
    }
  });
})();
