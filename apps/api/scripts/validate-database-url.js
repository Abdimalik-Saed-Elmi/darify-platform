#!/usr/bin/env node
/**
 * Pre-flight check for DATABASE_URL before prisma db push.
 * Catches unencoded special characters in the MongoDB password.
 */
const path = require('path');

require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const url = process.env.DATABASE_URL;

if (!url) {
  console.error('ERROR: DATABASE_URL is not set in .env');
  process.exit(1);
}

const prefixMatch = url.match(/^mongodb(\+srv)?:\/\//);
if (!prefixMatch) {
  console.error('ERROR: DATABASE_URL must start with mongodb:// or mongodb+srv://');
  process.exit(1);
}

const afterScheme = url.slice(prefixMatch[0].length);
const atParts = afterScheme.split('@');

if (atParts.length > 2) {
  console.error('');
  console.error('ERROR: DATABASE_URL password contains "@" and must be URL-encoded.');
  console.error('');
  console.error('  Encode "@" as %40 in the password portion of the connection string.');
  console.error('  Example: mypass@word  →  mypass%40word');
  console.error('');
  console.error('  To encode your password on the server:');
  console.error('    node -e "console.log(encodeURIComponent(\'YOUR_PASSWORD\'))"');
  console.error('');
  console.error('  Then update /root/server-skyproperty/.env and redeploy.');
  process.exit(1);
}

const creds = atParts[0];
const colonIdx = creds.indexOf(':');
if (colonIdx === -1) {
  console.error('ERROR: DATABASE_URL is missing user:password before the host.');
  process.exit(1);
}

const password = creds.slice(colonIdx + 1);
const unsafe = /[#?&=%\s]/.exec(password);
if (unsafe) {
  console.error('');
  console.error(
    `ERROR: DATABASE_URL password contains "${unsafe[0]}" and must be URL-encoded.`
  );
  console.error('');
  console.error('  Run: node -e "console.log(encodeURIComponent(\'YOUR_PASSWORD\'))"');
  process.exit(1);
}

try {
  const { ConnectionString } = require('mongodb-connection-string-url');
  const parsed = new ConnectionString(url);
  if (!parsed.hosts?.length) {
    throw new Error('no hosts');
  }
} catch (err) {
  console.error('');
  console.error('ERROR: DATABASE_URL is invalid:', err.message);
  console.error('');
  console.error('  Special characters in the password must be percent-encoded.');
  console.error('  See: https://pris.ly/d/connection-urls');
  process.exit(1);
}

console.log('DATABASE_URL format OK');
