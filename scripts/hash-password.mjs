#!/usr/bin/env node
import crypto from 'node:crypto';

const password = process.argv[2];
if (!password) {
  console.error('Usage: node scripts/hash-password.mjs <password>');
  process.exit(1);
}

const iterations = 100000;
const salt = crypto.randomBytes(16);
const derivedKey = crypto.pbkdf2Sync(password, salt, iterations, 32, 'sha256');

const hexSalt = salt.toString('hex');
const hexKey = derivedKey.toString('hex');

const formatted = `pbkdf2_sha256$${iterations}$${hexSalt}$${hexKey}`;
console.log(formatted);
