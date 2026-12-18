// Demo Training — build and play guided tooltip tours on any website.
// Copyright (C) 2026 Carlos Garcia. Business Source License 1.1: free for
// personal, educational and nonprofit use; see the LICENSE file for the terms.
// SPDX-License-Identifier: BUSL-1.1

// Demo Training — step targeting.
// Selector generation, in priority order: stable id → data-* attributes →
// aria-label/name → stable classes → hierarchical :nth-child path anchored at
// the nearest uniquely-selectable ancestor.
// Plus the geometry helpers for the other kind of step: an area marked by
// dragging a box, which targets document coordinates instead of an element.
(() => {
  const NS = (window.__demoBuilder = window.__demoBuilder || {});
  if (NS.selectorLoaded) return; // guard against double injection
  NS.selectorLoaded = true;

  const DATA_ATTRS = [
    'data-testid', 'data-test-id', 'data-test', 'data-cy', 'data-qa',
    'data-id', 'data-name', 'data-key', 'data-action',
  ];

  function isUnique(selector, el) {
    try {
      const found = document.querySelectorAll(selector);
      return found.length === 1 && found[0] === el;
    } catch (e) {
      return false;
    }
  }

  // Heuristic for framework-generated ids/classes (css-1a2b3c, sc-xyz, _abc,
  // hex hashes, long digit runs) that won't survive a rebuild or reload.
  function looksGenerated(value) {
    if (!value) return true;
    if (/^\d/.test(value)) return true;
    if (/^(css|sc|jsx|svelte|chakra|emotion|ember|radix)[-_:]/i.test(value)) return true;
    if (/^_/.test(value)) return true;
    if (/[0-9a-f]{6,}/i.test(value) && /\d/.test(value)) return true;
    if (/\d{3,}/.test(value)) return true;
    return false;
  }

  function stableClasses(el) {
    return Array.from(el.classList).filter((c) => !looksGenerated(c)).slice(0, 3);
  }

  // Candidate selectors for a single element, best-first. Uniqueness is
  // checked by the caller.
  function candidatesFor(el) {
    const tag = el.tagName.toLowerCase();
    const out = [];

    if (el.id && !looksGenerated(el.id)) {
      out.push(`#${CSS.escape(el.id)}`);
    }
    for (const attr of DATA_ATTRS) {
      const v = el.getAttribute(attr);
      if (v) out.push(`[${attr}="${CSS.escape(v)}"]`);
    }
    const aria = el.getAttribute('aria-label');
    if (aria && aria.length < 60) out.push(`${tag}[aria-label="${CSS.escape(aria)}"]`);
    const name = el.getAttribute('name');
    if (name) out.push(`${tag}[name="${CSS.escape(name)}"]`);

    const classes = stableClasses(el);
    if (classes.length) {
      out.push(`${tag}.${classes.map((c) => CSS.escape(c)).join('.')}`);
      out.push(`${tag}.${CSS.escape(classes[0])}`);
    }
    out.push(tag);
    return out;
  }

  function nthPart(el) {
    const tag = el.tagName.toLowerCase();
    if (tag === 'body' || tag === 'html') return tag;
    const parent = el.parentElement;
    if (!parent) return tag;
    const index = Array.prototype.indexOf.call(parent.children, el) + 1;
    return `${tag}:nth-child(${index})`;
  }

  function generateSelector(el) {
    if (!(el instanceof Element)) return null;

    for (const cand of candidatesFor(el)) {
      if (isUnique(cand, el)) return cand;
    }

    // Walk upward building a direct-child chain, trying to anchor the chain
    // at each ancestor that is itself uniquely selectable.
    const path = [];
    let node = el;
    while (node && node !== document.documentElement) {
      if (node !== el) {
        for (const cand of candidatesFor(node)) {
          if (!isUnique(cand, node)) continue;
          const full = `${cand} > ${path.join(' > ')}`;
          if (isUnique(full, el)) return full;
        }
      }
      path.unshift(nthPart(node));
      const full = path.join(' > ');
      if (isUnique(full, el)) return full;
      node = node.parentElement;
    }
    return path.join(' > ') || el.tagName.toLowerCase();
  }

  // Pure positional path (body > div:nth-child(2) > …). Ugly but unambiguous;
  // stored alongside the semantic selector as a tie-breaker for playback.
  function generateFallback(el) {
    const path = [];
    let node = el;
    while (node && node !== document.documentElement) {
      path.unshift(nthPart(node));
      node = node.parentElement;
    }
    return path.join(' > ');
  }

  // Cheap human-readable descriptor for picker hover labels.
  function describe(el) {
    const tag = el.tagName.toLowerCase();
    if (el.id) return `${tag}#${el.id}`;
    const classes = stableClasses(el);
    if (classes.length) return `${tag}.${classes.join('.')}`;
    return tag;
  }

  // The element's own words — what distinguishes it when the DOM can't.
  // Apps like Google Slides render sibling text boxes with identical tags and
  // generated classes, so the text is the only stable difference between them.
  // Form controls carry their content in .value, where textContent is empty.
  // Picker and player both call this so their normalisation can never drift
  // apart; a mismatch here would silently break matching.
  function elementText(el) {
    if (!el) return '';
    const tag = el.tagName ? el.tagName.toLowerCase() : '';
    const raw = (tag === 'input' || tag === 'textarea' || tag === 'select')
      ? (el.value || '')
      : (el.textContent || '');
    return raw.trim().replace(/\s+/g, ' ');
  }

  // ---- Area steps ----
  // An area step stores a rectangle in document pixels: {x, y, w, h} plus the
  // page width it was marked against. No element, no selector — which is the
  // point, since images and canvases often give us neither.

  // The one expression for "how wide was the page". The picker records it and
  // the player compares against it, so these two MUST agree: if they ever read
  // different properties the drift warning is permanently wrong.
  // clientWidth is the layout viewport minus the scrollbar — the width
  // responsive layout actually keys off, so it's what predicts a reflow.
  // scrollWidth would change whenever anything overflows sideways on a page
  // that never reflowed; innerWidth includes the scrollbar, so merely gaining
  // one would read as ~15px of drift.
  function pageWidth() {
    return document.documentElement.clientWidth;
  }

  function validRegion(r) {
    return !!r && typeof r === 'object' &&
      [r.x, r.y, r.w, r.h].every((n) => typeof n === 'number' && Number.isFinite(n)) &&
      r.w > 0 && r.h > 0;
  }

  function isRegion(step) {
    return validRegion(step && step.region);
  }

  // Document coordinates → viewport coordinates, shaped like a DOMRect so it
  // can feed the same ring and tooltip-placement math as a real element.
  function regionViewportRect(r) {
    if (!validRegion(r)) return null;
    const left = r.x - scrollX;
    const top = r.y - scrollY;
    return {
      left, top, width: r.w, height: r.h,
      right: left + r.w, bottom: top + r.h,
    };
  }

  NS.generateSelector = generateSelector;
  NS.generateFallback = generateFallback;
  NS.describeElement = describe;
  NS.elementText = elementText;
  NS.pageWidth = pageWidth;
  NS.validRegion = validRegion;
  NS.isRegion = isRegion;
  NS.regionViewportRect = regionViewportRect;
})();
