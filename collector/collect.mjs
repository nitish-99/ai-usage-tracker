#!/usr/bin/env node
// AI usage collector: reads local usage every 5 minutes and publishes it to the public dashboard
// (branch `data` of github.com/nitish-99/ai-usage-tracker). Pushing to a public repo is free and
// spends no GitHub Actions minutes or AI allowance.
//
// Built-in sources
//   tokens   – ccusage --by-agent: Claude Code, Codex, Gemini CLI, Qwen Code, OpenCode, Muse Code… (whatever is installed)
//   accounts – CodexBar dashboard (if installed): plan-limit % for Claude, Codex, Gemini app, Grok, Muse, Qwen…
// Future tools: add an entry to sources.json (see README). No code changes needed.
import { execFile } from 'node:child_process';
import { mkdir, readFile, writeFile, readdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { homedir, hostname } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { parseReport, parseAccountSnapshot, localTokenReport, accountReport } from './monitor-lib.mjs';

const exec = promisify(execFile);
const here = dirname(fileURLToPath(import.meta.url));
const REPO = process.env.TRACKER_REPO || 'nitish-99/ai-usage-tracker';
const work = join(homedir(), 'Library/Application Support/AI Usage Tracker');
const dataDir = join(work, 'data-repo');
const label = process.env.TRACKER_LABEL || 'My Mac';
const slug = label.toLowerCase().replace(/[^a-z0-9]+/g, '-');
const PATH = ['/opt/homebrew/bin', '/usr/local/bin', '/usr/bin', '/bin', process.env.PATH].filter(Boolean).join(':');
const git = (...args) => exec('git', args, { cwd: dataDir, env: { ...process.env, PATH, GIT_TERMINAL_PROMPT: '0' } });

async function extraSources() {
  let list = [];
  try { list = JSON.parse(await readFile(join(here, 'sources.json'), 'utf8')); } catch { return { rows: [], status: {} }; }
  const rows = [], status = {};
  for (const s of list.filter(s => s && s.enabled !== false && s.command)) {
    try {
      const { stdout } = await exec(s.command, s.args || [], { env: { ...process.env, PATH }, timeout: 90000, maxBuffer: 16 << 20 });
      if (s.format === 'ccusage') rows.push(...parseReport(stdout, s.name, true).map(r => ({ ...r, provider: s.provider || r.provider })));
      else for (const r of JSON.parse(stdout).rows || []) rows.push({ ...r, provider: r.provider || s.name });
      status[s.name] = 'synced';
    } catch { status[s.name] = 'failed'; }
  }
  return { rows, status };
}

async function ensureRepo() {
  await mkdir(work, { recursive: true });
  if (existsSync(join(dataDir, '.git'))) { await git('fetch', '-q', 'origin', 'data').catch(() => {}); return; }
  await exec('git', ['clone', '-q', '--depth', '1', '--branch', 'data', `https://github.com/${REPO}.git`, dataDir], { env: { ...process.env, PATH } })
    .catch(async () => { await mkdir(dataDir, { recursive: true }); await git('init', '-q', '-b', 'data'); await git('remote', 'add', 'origin', `https://github.com/${REPO}.git`); });
}

async function main() {
  const feeds = {};
  let rows = [], accounts = [];
  try { rows = parseReport((await localTokenReport()).stdout, 'All local tools', true); feeds.tokens = 'synced'; }
  catch (e) { feeds.tokens = e.code === 'ENOENT' ? 'cli-missing' : 'failed'; }
  try { accounts = parseAccountSnapshot((await accountReport()).stdout).accounts; feeds.accounts = 'synced'; }
  catch (e) { feeds.accounts = e.code === 'CODEXBAR_UNAVAILABLE' ? 'codexbar-not-installed' : 'failed'; }
  const extra = await extraSources();
  rows.push(...extra.rows); Object.assign(feeds, extra.status);

  await ensureRepo();
  await mkdir(join(dataDir, 'machines'), { recursive: true });
  const doc = { label, generatedAt: new Date().toISOString(), feeds, rows, accounts };
  await writeFile(join(dataDir, 'machines', slug + '.json'), JSON.stringify(doc));
  const machines = (await readdir(join(dataDir, 'machines'))).filter(f => f.endsWith('.json')).sort();
  await writeFile(join(dataDir, 'index.json'), JSON.stringify({ machines, updatedAt: doc.generatedAt }));
  await git('add', '-A');
  // Keep the data branch to a single commit so the public repo stays tiny.
  await git('-c', 'user.name=ai-usage-tracker', '-c', 'user.email=tracker@localhost', 'commit', '-q', '--allow-empty', '--amend', '-m', 'usage data')
    .catch(() => git('-c', 'user.name=ai-usage-tracker', '-c', 'user.email=tracker@localhost', 'commit', '-q', '-m', 'usage data'));
  await git('push', '-q', '-f', 'origin', 'HEAD:refs/heads/data');
  console.log(new Date().toISOString(), 'published', rows.length, 'rows,', accounts.length, 'accounts', JSON.stringify(feeds));
}

main().catch(e => { console.error(new Date().toISOString(), 'collector failed:', e.message); process.exitCode = 1; });
