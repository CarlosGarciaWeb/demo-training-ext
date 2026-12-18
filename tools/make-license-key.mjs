#!/usr/bin/env node
// Demo Training — build and play guided tooltip tours on any website.
// Copyright (C) 2026 Carlos Garcia. Business Source License 1.1: free for
// personal, educational and nonprofit use; see the LICENSE file for the terms.
// SPDX-License-Identifier: BUSL-1.1

// Offline license key generator for Demo Training. No dependencies.
//
//   node tools/make-license-key.mjs keygen
//       Creates a keypair. Paste the public JWK into SUPPORT.publicKeyJwk in
//       shared/support.js; keep license-private.jwk somewhere safe and OFF
//       this repo. Lose it and you can't sign new keys. Leak it and anyone can.
//
//   node tools/make-license-key.mjs sign "Jane Doe"
//       Prints a license key for that name, signed with license-private.jwk.
//
// Keys cannot be revoked — by design. They unlock nothing, they only silence
// the support reminder, so there is nothing to claw back and no server needed.
import crypto from 'node:crypto';
import fs from 'node:fs';

const PRIVATE_FILE = 'license-private.jwk';
const b64url = (buf) => Buffer.from(buf).toString('base64url');

function keygen() {
  if (fs.existsSync(PRIVATE_FILE)) {
    console.error(`Refusing to overwrite ${PRIVATE_FILE} — delete it first if you really mean to.`);
    console.error('Every key you have already issued was signed with it and would stop verifying.');
    process.exit(1);
  }
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
  fs.writeFileSync(PRIVATE_FILE, JSON.stringify(privateKey.export({ format: 'jwk' }), null, 2));
  fs.chmodSync(PRIVATE_FILE, 0o600);

  console.log(`Private key written to ${PRIVATE_FILE} (keep it off the repo and backed up).\n`);
  console.log('Paste this into SUPPORT.publicKeyJwk in shared/support.js:\n');
  console.log(JSON.stringify(publicKey.export({ format: 'jwk' })));
}

function sign(name) {
  if (!name) {
    console.error('Usage: node tools/make-license-key.mjs sign "Jane Doe"');
    process.exit(1);
  }
  if (!fs.existsSync(PRIVATE_FILE)) {
    console.error(`No ${PRIVATE_FILE} found. Run "keygen" first.`);
    process.exit(1);
  }
  const jwk = JSON.parse(fs.readFileSync(PRIVATE_FILE, 'utf8'));
  const privateKey = crypto.createPrivateKey({ key: jwk, format: 'jwk' });

  const payload = Buffer.from(JSON.stringify({
    n: name,
    d: new Date().toISOString().slice(0, 10),
  }));
  // ieee-p1363 (raw r||s) is what WebCrypto expects; Node's default DER
  // encoding would verify as false in the extension.
  const sig = crypto.sign('sha256', payload, { key: privateKey, dsaEncoding: 'ieee-p1363' });

  console.log(`DB1-${b64url(payload)}.${b64url(sig)}`);
}

const [cmd, ...rest] = process.argv.slice(2);
if (cmd === 'keygen') keygen();
else if (cmd === 'sign') sign(rest.join(' '));
else {
  console.error('Usage:\n  node tools/make-license-key.mjs keygen\n  node tools/make-license-key.mjs sign "Jane Doe"');
  process.exit(1);
}
