// Demo Training — build and play guided tooltip tours on any website.
// Copyright (C) 2026 Carlos Garcia. Business Source License 1.1: free for
// personal, educational and nonprofit use; see the LICENSE file for the terms.
// SPDX-License-Identifier: BUSL-1.1

// Shared URL matcher. Loaded by background.js (importScripts) and sidepanel.html.
// Matches on origin + pathname. A trailing "*" on the pattern's path makes it a
// prefix match. If the pattern has a hash (SPA hash routing), the hash must
// match as a prefix too. Query strings are ignored.
function urlMatches(pattern, url) {
  if (!pattern) return true;
  let p, u;
  try {
    p = new URL(pattern.replace(/\*+$/, ''));
    u = new URL(url);
  } catch (e) {
    return false;
  }
  if (p.origin !== u.origin) return false;

  const wildcard = /\*\s*$/.test(pattern);
  const norm = (path) => (path.replace(/\/+$/, '') || '/');
  const pPath = norm(p.pathname);
  const uPath = norm(u.pathname);

  if (wildcard && !p.hash) {
    if (!(uPath === pPath || uPath.startsWith(pPath === '/' ? '/' : pPath + '/'))) return false;
  } else if (pPath !== uPath) {
    return false;
  }

  if (p.hash) {
    if (wildcard) return u.hash.startsWith(p.hash);
    return u.hash === p.hash;
  }
  return true;
}
