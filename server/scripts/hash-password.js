#!/usr/bin/env node
/**
 * Generates a bcrypt hash for ADMIN_PASSWORD_HASH.
 * Usage: node server/scripts/hash-password.js "your-password"
 */
const bcrypt = require('bcryptjs');

const password = process.argv[2];
if (!password) {
  console.error('Usage: node server/scripts/hash-password.js "<password>"');
  process.exit(1);
}
if (password.length < 8) {
  console.error('Password must be at least 8 characters.');
  process.exit(1);
}
const hash = bcrypt.hashSync(password, 10);
console.log(hash);
console.error('Store this value as ADMIN_PASSWORD_HASH. Do not commit it.');
