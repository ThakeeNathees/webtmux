'use strict';

// Sets the password that other devices on the network log in with.
// Usage: node scripts/set-password.js   (or pipe the password on stdin)

const readline = require('readline');
const { Writable } = require('stream');
const auth = require('../src/lib/auth');

function ask(prompt) {
  return new Promise((resolve, reject) => {
    // The muted output keeps the typed password off the screen.
    const muted = new Writable({ write: (_chunk, _enc, done) => done() });
    const rl = readline.createInterface({ input: process.stdin, output: muted, terminal: true });
    process.stdout.write(prompt);
    let answered = false;
    rl.question('', (answer) => { answered = true; rl.close(); process.stdout.write('\n'); resolve(answer); });
    rl.on('close', () => { if (!answered) reject(new Error('cancelled')); });
  });
}

function readPiped() {
  return new Promise((resolve) => {
    let text = '';
    process.stdin.on('data', (c) => { text += c; });
    process.stdin.on('end', () => resolve(text.split(/\r?\n/)[0]));
  });
}

async function main() {
  let password;
  if (process.stdin.isTTY) {
    password = await ask('New password: ');
    if (password !== await ask('Again: ')) throw new Error('passwords do not match');
  } else {
    password = await readPiped();
  }
  console.log(`Password saved to ${await auth.setPassword(password)}`);
}

main().catch((err) => {
  console.error(`webtmux: ${err.message}`);
  process.exit(1);
});
