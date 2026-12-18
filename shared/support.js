// Demo Training — build and play guided tooltip tours on any website.
// Copyright (C) 2026 Carlos Garcia. Business Source License 1.1: free for
// personal, educational and nonprofit use; see the LICENSE file for the terms.
// SPDX-License-Identifier: BUSL-1.1

// Business-licence reminder + offline license check. Loaded by sidepanel.html.
//
// Licensing (see LICENSE, BSL 1.1): free for personal, educational and
// nonprofit use; work use is free for a 30-day evaluation and then needs a
// business licence. The extension never enforces that — nothing here gates a
// feature. A license key only silences the reminder, which is why the
// check can be done entirely offline: there is nothing worth revoking, so
// there is no server to ask. (The names still say "support" for history; the
// thing sold is a business licence.) Keys are signed with an ECDSA P-256 private key
// that never leaves the developer's machine; the public half lives in
// SUPPORT.publicKeyJwk below and verifies signatures locally. No network, no
// account, no data leaves the browser.
//
// Everything in SUPPORT is a placeholder until a payment provider is chosen.
// With `enabled: false` nothing in this file is user-visible: no reminder, no
// license UI. Flipping it on is a config edit, not a code change.
const SUPPORT = {
  // Master switch. false = the reminder and license UI are fully inert.
  enabled: false,

  // Where "Buy a license" goes. Empty string = no provider picked yet,
  // so the button explains itself instead of opening a dead tab.
  url: '',

  // ECDSA P-256 public key as a JWK, from `node tools/make-license-key.mjs keygen`.
  // null = key entry is switched off rather than silently rejecting real keys.
  publicKeyJwk: null,

  // Matches the 30-day evaluation for work use in LICENSE. After that the
  // note shows every time the panel is opened until a key is entered — the
  // WinRAR rhythm, shown to everyone. Calling it an evaluation period is
  // accurate (the licence sets one for work use); never say anything stops
  // working, expires or gets locked, because nothing does.
  showAfterDays: 30,
};

const LICENSE_PREFIX = 'DB1-';

function b64urlToBytes(s) {
  const pad = s.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(pad + '='.repeat((4 - (pad.length % 4)) % 4));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function supportConfigured() {
  return Boolean(SUPPORT.enabled && SUPPORT.publicKeyJwk);
}

// Returns {ok:true, name, issuedAt} or {ok:false, reason}. Never throws —
// a malformed paste is a normal thing for a user to do.
async function verifyLicenseKey(raw) {
  const key = String(raw || '').trim();
  if (!key) return { ok: false, reason: 'empty' };
  if (!SUPPORT.publicKeyJwk) return { ok: false, reason: 'not_configured' };

  const body = key.startsWith(LICENSE_PREFIX) ? key.slice(LICENSE_PREFIX.length) : key;
  const dot = body.indexOf('.');
  if (dot < 1) return { ok: false, reason: 'malformed' };

  try {
    const payloadBytes = b64urlToBytes(body.slice(0, dot));
    const sigBytes = b64urlToBytes(body.slice(dot + 1));
    const pub = await crypto.subtle.importKey(
      'jwk', SUPPORT.publicKeyJwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']
    );
    const ok = await crypto.subtle.verify(
      { name: 'ECDSA', hash: 'SHA-256' }, pub, sigBytes, payloadBytes
    );
    if (!ok) return { ok: false, reason: 'invalid' };
    const payload = JSON.parse(new TextDecoder().decode(payloadBytes));
    return { ok: true, name: payload.n || '', issuedAt: payload.d || '' };
  } catch (e) {
    return { ok: false, reason: 'malformed' };
  }
}

// Re-verifies the stored key on every load rather than trusting a cached
// boolean — the signature check is local and instant, so there's no reason to
// keep a "yes, licensed" flag around that could be flipped by hand.
async function loadLicense() {
  const { license } = await chrome.storage.local.get('license');
  if (!license || !license.key) return null;
  const res = await verifyLicenseKey(license.key);
  if (!res.ok) return { ...license, valid: false, reason: res.reason };
  return { ...license, valid: true, name: res.name, issuedAt: res.issuedAt };
}

async function saveLicense(key, name) {
  await chrome.storage.local.set({ license: { key: key.trim(), name: name || '' } });
}

async function clearLicense() {
  await chrome.storage.local.remove('license');
}

// `dismissed` is "Not now" in this panel session: it lasts until the panel
// closes, so the next open asks again. `hasTours`: someone who never made a
// tour hasn't used it yet, and the welcome screen is no place to ask.
function shouldShowSupport({ licensed, firstUsedAt, dismissed, hasTours }) {
  if (!supportConfigured()) return false;
  if (licensed || dismissed || !hasTours) return false;
  if (!firstUsedAt) return false;
  return Date.now() - firstUsedAt >= SUPPORT.showAfterDays * 24 * 60 * 60 * 1000;
}
