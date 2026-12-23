#!/usr/bin/env node
// The `captain` command: installs, updates and runs Captain from captain.udp.re.
//
//   captain start | password | update | autoupdate on|off | version
//
// Layout of ~/.captain (CAPTAIN_HOME):
//   app/<version>/   one folder per version; the current and previous are kept
//   current          the version in use
//   .env, out/       settings, run records and the panel's sign-in; an update never touches them
//
// Limits:
//   - a new version is unpacked beside the old one and must answer its health
//     check before `current` moves, so a failed update changes nothing
//   - the sha256 catches a damaged download. It comes from the same site as the
//     package, so it does not protect against that site being compromised
//   - automatic updates run only while `captain start` runs

import { spawn, spawnSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const SITE = (process.env.CAPTAIN_SITE ?? 'https://captain.udp.re').replace(/\/+$/, '');
const HOME = path.resolve(process.env.CAPTAIN_HOME ?? path.join(os.homedir(), '.captain'));
const APP = path.join(HOME, 'app');
const CURRENT = path.join(HOME, 'current');
const ENV_FILE = path.join(HOME, '.env');
const NO_AUTO = path.join(HOME, 'autoupdate-off');
const WIN = process.platform === 'win32';
const VERSION = /^\d+\.\d+\.\d+$/;
const MINUTE = 60_000;
// A finished task stays readable for 10 minutes, so restart only after that.
const IDLE_CHECKS = 11;

const ENV_TEMPLATE = `# Captain settings: https://captain.udp.re/guides/configuration/
OPENROUTER_API_KEY=
CAPTAIN_MODEL_URL=https://openrouter.ai
CAPTAIN_MODEL=liquid/d1.3
`;

// Two pixels per character cell. K body, W white, B blue, T the terminal's own text color.
const LOGO = `
................K..........................................................
...............KK..........................................................
..............KKK..............KK...KK.....................................
..............KKK..............KKK.KKK.....................................
.............KKKKK..............KKKKK...BBB...............T.........T......
.......KKKKKKKKKKKKKK............KKK...B...B..............T................
....KKKKKKKKKKKKKKKKKKKK........KKKKK..B......BBB..BBBB..TTTT..TTT..T.TTTT.
..KKKKWWWWKKKKKKKKKKKKKKKKK.....KKKKK..B.........B.B...B..T.......T.T.T...T
.KKKKWWWWWKKKKKKKKKKKKKKKKKKKKKKKKK....B......BBBB.B...B..T....TTTT.T.T...T
KKKEKKWWWKKKKKKKKKKWWWWKKKKKKKKKKK.....B...B.B...B.B...B..T...T...T.T.T...T
KKKKKKKKKKKKKKKKKWWWWKKKKKKKKKK.........BBB...BBBB.BBBB....TT..TTTT.T.T...T
.WWWWWWWWKKKKKKKKKKKKWWWKKKK.......................B.......................
..WWWWWWWWWKKKKWWWWWWWWKK..........................B.......................
....WWWWWWWKKKKKWWWWW......................................................
............KKKKK..........................................................
.............KKKK..........................................................
`.trim().split('\n');
const COLORS = { K: '5;24', W: '5;255', B: '5;31', E: '5;16' };

const FANCY = process.stdout.isTTY === true && process.stdout.hasColors(256);
const paint = (code, text) => (FANCY ? `\x1b[${code}m${text}\x1b[0m` : text);
const bold = (text) => paint('1', text);
const dim = (text) => paint('2', text);
const red = (text) => paint('38;5;160', text);
const blue = (text) => paint('38;5;31', text);
const green = (text) => paint('32', text);

function banner() {
  const width = Math.max(...LOGO.map((row) => row.length));
  if (!FANCY || process.stdout.columns < width + 3) return console.log(bold(blue('Captain')) + '\n');
  const fg = (c) => (c === 'T' ? '39' : '38;' + COLORS[c]);
  let out = '\n';
  for (let y = 0; y < LOGO.length; y += 2) {
    out += '  ';
    for (let x = 0; x < width; x++) {
      const [top, bottom] = [LOGO[y], LOGO[y + 1]].map((row) => (row?.[x] ?? '.').replace('.', ''));
      if (!top && !bottom) out += ' ';
      else if (top === bottom) out += paint(fg(top), '█');
      else if (!bottom) out += paint(fg(top), '▀');
      else if (!top) out += paint(fg(bottom), '▄');
      else out += paint(`${fg(top)};48;${COLORS[bottom]}`, '▀');
    }
    out += '\n';
  }
  console.log(out);
}

// Off while the API runs, whose log lines would mix with a spinner.
let spin = FANCY;

/** Runs one step. `work` may report progress, such as a percentage. */
async function step(label, work) {
  if (!spin) { console.log(label + '...'); return work(() => {}); }
  let note = '';
  let frame = 0;
  const draw = () => process.stdout.write(`\r\x1b[K  ${blue('⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏'[frame++ % 10])} ${label} ${dim(note)}`);
  const timer = setInterval(draw, 80);
  const end = (mark) => { clearInterval(timer); process.stdout.write(`\r\x1b[K  ${mark} ${label}\n`); };
  try {
    const value = await work((text) => { note = text; });
    end(green('✓'));
    return value;
  } catch (err) {
    end(red('✗'));
    throw err;
  }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const current = () => (existsSync(CURRENT) ? readFileSync(CURRENT, 'utf8').trim() : null);

export function isNewer(a, b) {
  if (!b) return true;
  const [x, y] = [a, b].map((v) => v.split('.').map(Number));
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i];
  return false;
}

async function download(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(2 * MINUTE) });
  if (!res.ok) throw new Error(`${url} answered ${res.status}`);
  return Buffer.from(await res.arrayBuffer());
}

/** Runs a command quietly. Its output is shown only if it fails. */
function run(command, args, cwd, { shell = false, progress = () => {} } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd, shell, stdio: ['ignore', 'pipe', 'pipe'] });
    let output = '';
    const collect = (chunk) => {
      output = (output + chunk).slice(-8000);
      const percent = /.*\b(\d{1,3}%)/s.exec(output);
      if (percent) progress(percent[1]);
    };
    child.stdout.on('data', collect);
    child.stderr.on('data', collect);
    child.on('error', reject);
    child.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`${path.basename(command)} failed with code ${code}\n${output.trim()}`))));
  });
}

/** The environment for the API: our Node first, and on Windows an openssl from its usual places. */
function apiEnv(extra = {}) {
  const dirs = [path.dirname(process.execPath)];
  if (WIN) {
    const files = process.env.ProgramFiles ?? 'C:\\Program Files';
    dirs.push(...['Git\\usr\\bin', 'Git\\mingw64\\bin', 'OpenSSL-Win64\\bin', 'OpenSSL-Win64-ARM\\bin']
      .map((dir) => path.join(files, dir))
      .filter((dir) => existsSync(path.join(dir, 'openssl.exe'))));
  }
  const env = { ...process.env, ...extra };
  // Windows names it Path; a second PATH key would be ignored or win at random.
  const key = Object.keys(env).find((name) => name.toUpperCase() === 'PATH') ?? 'PATH';
  // Appended on Windows, so Git's Unix tools never shadow the system ones.
  env[key] = WIN ? [env[key], ...dirs].join(path.delimiter) : [...dirs, env[key]].join(path.delimiter);
  return env;
}

/** Starts a version on a free port and waits for its health check. */
async function smokeTest(dir) {
  const child = spawn(process.execPath, ['dist/apps/api.js'], {
    cwd: dir,
    // Its own settings file, or it would create the panel's sign-in here and hide it.
    env: { ...process.env, CAPTAIN_API_HOST: '127.0.0.1', CAPTAIN_API_PORT: '0', CAPTAIN_SETTINGS_FILE: path.join(dir, 'smoke-test.json') },
    stdio: ['ignore', 'pipe', 'inherit']
  });
  try {
    const url = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('the new version did not start')), 30_000);
      const settle = (fn, value) => { clearTimeout(timer); fn(value); };
      let out = '';
      child.stdout.on('data', (chunk) => {
        out += chunk;
        const match = /listening on (http:\/\/\S+)\s/.exec(out);
        if (match) settle(resolve, match[1]);
      });
      child.on('error', (err) => settle(reject, err));
      child.on('exit', (code) => settle(reject, new Error(`the new version exited with code ${code}`)));
    });
    const res = await fetch(url + '/v1/health', { signal: AbortSignal.timeout(10_000) });
    if (!res.ok) throw new Error(`the new version's health check answered ${res.status}`);
  } finally {
    const exited = child.exitCode !== null || new Promise((resolve) => child.once('exit', resolve));
    child.kill();
    await exited;
    rmSync(path.join(dir, 'smoke-test.json'), { force: true });
  }
}

/** Installs the published version if it is newer. Returns it, or null when up to date. */
async function update() {
  const latest = JSON.parse((await download(SITE + '/release/latest.json')).toString('utf8'));
  if (!VERSION.test(latest.version) || !/^[0-9a-f]{64}$/.test(latest.sha256)) throw new Error('the release manifest is not valid');
  const { version } = latest;
  const before = current();
  if (!isNewer(version, before)) return null;

  console.log(`Installing Captain ${bold(version)}`);
  mkdirSync(APP, { recursive: true });
  const target = path.join(APP, version);
  const temp = path.join(APP, '.tmp-' + randomBytes(4).toString('hex'));
  mkdirSync(temp);
  try {
    await step('Download Captain', async () => {
      const archive = await download(`${SITE}/release/captain-${version}.tgz`);
      if (createHash('sha256').update(archive).digest('hex') !== latest.sha256) throw new Error('the download is damaged: its sha256 does not match');
      writeFileSync(path.join(temp, 'captain.tgz'), archive);
      // Windows ships its own tar; one from Git would misread drive letters.
      const tar = WIN ? path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe') : 'tar';
      await run(tar, ['-xzf', 'captain.tgz'], temp);
      rmSync(path.join(temp, 'captain.tgz'));
    });
    // A fixed string: npm is a .cmd file on Windows, which needs a shell.
    await step('Install packages', () => run('npm ci --omit=dev --ignore-scripts --no-audit --no-fund', [], temp, { shell: true }));
    await step('Install Chromium', (progress) => run(process.execPath, ['node_modules/patchright/cli.js', 'install', 'chromium'], temp, { progress }));
    await step('Check that it starts', () => smokeTest(temp));
    if (existsSync(target)) rmSync(target, { recursive: true, force: true }); // left by an interrupted install
    renameSync(temp, target);
  } catch (err) {
    rmSync(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    throw err;
  }
  writeFileSync(CURRENT + '.tmp', version + '\n');
  renameSync(CURRENT + '.tmp', CURRENT);
  for (const name of readdirSync(APP)) {
    if (!VERSION.test(name) || name === version || name === before) continue;
    try { rmSync(path.join(APP, name), { recursive: true, force: true }); } catch { /* still in use; the next update retries */ }
  }
  return version;
}

/** Prints a new random sign-in for the panel. With `--if-missing`, only if there is none yet. */
function newPassword(...args) {
  if (!current()) throw new Error('Captain is not installed; run the installer first');
  if (existsSync(ENV_FILE)) process.loadEnvFile(ENV_FILE);
  const script = path.join(APP, current(), 'dist/apps/cli/password.js');
  const result = spawnSync(process.execPath, [script, ...args], { cwd: HOME, encoding: 'utf8' });
  if (result.status !== 0) throw new Error('the panel password could not be set\n' + result.stderr);
  const { username, password } = JSON.parse(result.stdout);
  if (!password) return;
  const port = process.env.CAPTAIN_API_PORT || 8787;
  console.log(bold('Your panel sign-in') + dim('  shown only this once'));
  console.log(`  Address   ${bold(`http://127.0.0.1:${port}/panel/`)}`);
  console.log(`  Username  ${bold(username)}`);
  console.log(`  Password  ${bold(blue(password))}`);
  console.log(dim('  Change it on the Account page, or run: captain password') + '\n');
}

async function install() {
  banner();
  mkdirSync(HOME, { recursive: true });
  if (!existsSync(ENV_FILE)) writeFileSync(ENV_FILE, ENV_TEMPLATE, { mode: 0o600 });
  const version = await update();
  console.log(`\n${green(bold(version ? `Captain ${version} is installed.` : `Captain ${current()} is already up to date.`))}\n`);
  newPassword('--if-missing');
  console.log(`  ${blue('1.')} Add your model key to ${bold(ENV_FILE)}`);
  console.log(`  ${blue('2.')} Open a new terminal and run: ${bold('captain start')}`);
  console.log(`  ${blue('3.')} Open the panel in your browser and sign in`);
  if (spawnSync('openssl', ['version'], { env: apiEnv(), stdio: 'ignore' }).error) {
    console.log('\nCaptain also needs openssl. ' + (WIN ? 'Install it with: winget install ShiningLight.OpenSSL.Light' : 'Install it with your package manager.'));
  }
  if (process.platform === 'linux') {
    console.log(`\nIf the browser does not start, install its system libraries:\n  sudo "${process.execPath}" "${path.join(APP, current(), 'node_modules/patchright/cli.js')}" install-deps chromium`);
  }
  console.log(dim('\nUpdates install automatically while Captain runs. To stop that: captain autoupdate off'));
  console.log(dim('Docs: https://captain.udp.re'));
}

async function start() {
  if (!current()) throw new Error('Captain is not installed; run the installer first');
  if (existsSync(ENV_FILE)) process.loadEnvFile(ENV_FILE);
  const auto = () => !existsSync(NO_AUTO);
  const tryUpdate = () => update().catch((err) => (console.error('Update skipped:', err.message), null));
  if (auto()) await tryUpdate();
  spin = false;

  let child;
  let stopping = false;
  let restarting = false;
  const launch = () => {
    const proc = spawn(process.execPath, [path.join(APP, current(), 'dist/apps/api.js')], { cwd: HOME, env: apiEnv(), stdio: 'inherit' });
    child = proc;
    proc.on('error', (err) => { console.error(err.message); process.exit(1); });
    proc.on('exit', (code) => {
      if (restarting && !stopping) { restarting = false; launch(); } else process.exit(code ?? 0);
    });
  };
  // Ctrl+C already reaches the API through the terminal; SIGTERM does not.
  process.on('SIGINT', () => { stopping = true; });
  process.on('SIGTERM', () => { stopping = true; child.kill('SIGTERM'); });
  launch();

  const host = process.env.CAPTAIN_API_HOST;
  const health = `http://${!host || host === '0.0.0.0' || host === '::' ? '127.0.0.1' : host.includes(':') ? `[${host}]` : host}:${process.env.CAPTAIN_API_PORT || 8787}/v1/health`;
  const idle = async () => {
    try {
      const { queue } = await (await fetch(health, { signal: AbortSignal.timeout(5000) })).json();
      return queue.browser + queue.analyze === 0;
    } catch { return false; }
  };
  for (;;) {
    await sleep(6 * 60 * MINUTE);
    if (!auto() || !(await tryUpdate())) continue;
    console.log('Update ready. Captain restarts once it has been idle for 10 minutes.');
    for (let quiet = 0; quiet < IDLE_CHECKS; ) { await sleep(MINUTE); quiet = (await idle()) ? quiet + 1 : 0; }
    restarting = true;
    child.kill('SIGTERM');
  }
}

function usage() {
  console.log(`usage: captain <command>

  start              run the API, with settings from ${ENV_FILE}
  password           set a new random panel password
  update             install the latest version
  autoupdate on|off  install updates automatically (${existsSync(NO_AUTO) ? 'off' : 'on'})
  version            print the installed version`);
}

async function main([command, arg]) {
  if (command === 'install') await install();
  else if (command === 'start') await start();
  else if (command === 'password') newPassword();
  else if (command === 'update') {
    const version = await update();
    console.log(version ? `Updated to ${version}. Restart Captain if it is running.` : `Captain ${current()} is up to date.`);
  } else if (command === 'autoupdate' && (arg === 'on' || arg === 'off')) {
    if (arg === 'on') rmSync(NO_AUTO, { force: true });
    else writeFileSync(NO_AUTO, '');
    console.log('Automatic updates are ' + arg + '.');
  } else if (command === 'version') console.log(current() ?? 'not installed');
  else { usage(); if (command && !['help', '--help', '-h'].includes(command)) process.exitCode = 1; }
}

main(process.argv.slice(2)).catch((err) => {
  console.error(red('error: ') + err.message);
  process.exit(1);
});
