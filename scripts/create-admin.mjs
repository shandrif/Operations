#!/usr/bin/env node
// Creates an admin account with a random temporary password (changed at first sign-in).
// Usage: node scripts/create-admin.mjs --email you@example.com --name "Your Name" [--local]
import { execFileSync } from 'node:child_process';
import { webcrypto as crypto } from 'node:crypto';

const args = {};
const argv = process.argv.slice(2);
for (let i = 0; i < argv.length; i++) {
  if (!argv[i].startsWith('--')) continue;
  const next = argv[i + 1];
  args[argv[i].slice(2)] = next && !next.startsWith('--') ? next : true;
}
if (!args.email || !args.name) {
  console.error('Usage: node scripts/create-admin.mjs --email you@example.com --name "Your Name" [--local]');
  process.exit(1);
}

const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
const password = [...crypto.getRandomValues(new Uint8Array(14))].map((b) => alphabet[b % alphabet.length]).join('');
const salt = crypto.getRandomValues(new Uint8Array(16));
const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 100000 }, key, 256);
const hash = `pbkdf2$100000$${Buffer.from(salt).toString('base64')}$${Buffer.from(bits).toString('base64')}`;

const quote = (s) => "'" + String(s).split("'").join("''") + "'";
const sql =
  'INSERT INTO users (email, name, password_hash, role, department_id, must_change_password) VALUES (' +
  [quote(String(args.email).toLowerCase()), quote(args.name), quote(hash), "'admin'", 'NULL', '1'].join(', ') +
  ');';

execFileSync('npx', ['wrangler', 'd1', 'execute', 'hm-ops-db', args.local ? '--local' : '--remote', '--command', sql], {
  stdio: ['ignore', 'ignore', 'inherit'],
});
console.log(`\nAdmin created: ${args.email}\nTemporary password: ${password}\nYou will be asked to change it at first sign-in.`);
