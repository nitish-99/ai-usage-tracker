const aliases = {
  codex:'Codex', claude:'Claude Code', qwen:'Qwen Code', gemini:'Gemini CLI', antigravity:'Antigravity',
  'copilot':'GitHub Copilot CLI', 'copilot-cli':'GitHub Copilot CLI', 'github copilot cli':'GitHub Copilot CLI',
  'antigrav…':'Antigravity', github:'GitHub Copilot CLI', hermes:'Hermes', opencode:'OpenCode',
  muse:'Muse Code', 'muse-code':'Muse Code', 'all':'All local tools',
};

export const providerName = value => aliases[String(value).toLowerCase()] ?? String(value).slice(0,50);
const metric = value => Number.isSafeInteger(value) && value >= 0 ? value : null;
const dollars = value => Number.isFinite(value) && value >= 0 ? value : null;

function normalizeDay(item, date, provider) {
  const total = metric(item.totalTokens);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || total === null) return null;
  return {
    date, provider:providerName(provider), total,
    input:metric(item.inputTokens), output:metric(item.outputTokens),
    read:metric(item.cacheReadTokens ?? item.cachedInputTokens), write:metric(item.cacheCreationTokens),
    cost:dollars(item.totalCost ?? item.costUSD ?? item.cost),
  };
}

function fromJson(report, label) {
  const rows = [];
  if (!Array.isArray(report.daily)) throw new Error('Choose a ccusage daily JSON export.');
  for (const item of report.daily) {
    const date = item.period ?? item.date;
    const list = Array.isArray(item.agents) && item.agents.length ? item.agents : [item];
    for (const agent of list) {
      const provider = agent.agent ?? (Array.isArray(item.metadata?.agents) && item.metadata.agents.length === 1 ? item.metadata.agents[0] : label);
      const row = normalizeDay(agent, date, provider);
      if (row) rows.push(row);
    }
  }
  return rows;
}

function fromTable(text) {
  const lines = text.split('\n').filter(line => line.trim());
  let year = '';
  let date = '';
  const rows = [];
  for (let i = 0; i < lines.length; i++) {
    const cells = lines[i].split('│').map(cell => cell.trim());
    if (cells.length < 11) continue;
    if (/^\d{4}$/.test(cells[1]) && cells[2] === 'All') {
      year = cells[1];
      const day = lines[i+1]?.split('│')[1]?.trim();
      date = /^\d{2}-\d{2}$/.test(day) ? year + '-' + day : '';
    }
    if (/^\d{4}-\d{2}-\d{2}$/.test(cells[1])) date = cells[1];
    if (!date || !cells[2].startsWith('- ')) continue;
    const [inputTokens,outputTokens,cacheCreationTokens,cacheReadTokens,totalTokens,totalCost] = cells.slice(4,10).map(cell => cell ? Number(cell.replace(/[$,]/g,'')) : null);
    const row = normalizeDay({inputTokens,outputTokens,cacheCreationTokens,cacheReadTokens,totalTokens,totalCost}, date, cells[2].slice(2));
    if (row) rows.push(row);
  }
  return rows;
}

export function parseReport(source, label = 'All local tools', allowEmpty = false) {
  const text = source.replace(/^\uFEFF/,'').trim();
  const rows = text.startsWith('{') ? fromJson(JSON.parse(text), label) : fromTable(text);
  if (!rows.length && !allowEmpty) throw new Error('No usage rows found. Export daily usage with --by-agent --json, or select your pasted table.');
  const seen = new Set();
  for (const row of rows) {
    const key = row.date + '|' + row.provider;
    if (seen.has(key)) throw new Error('The report has overlapping daily rows for ' + row.provider + '. Choose one daily snapshot per source.');
    seen.add(key);
  }
  return rows;
}

const connectedProviders = new Map([
  ['codex','Codex'], ['claude','Claude'], ['muse','Muse Code'], ['musecode','Muse Code'], ['muse-code','Muse Code'], ['museai','Muse'],
  ['qwencloud','Qwen Cloud'], ['qwen','Qwen Cloud'], ['alibaba','Alibaba Model Studio'],
  ['alibabatokenplan','Alibaba Token Plan'], ['gemini','Gemini'], ['gemini-web','Gemini app'], ['antigravity','Antigravity'],
  ['grok','Grok'], ['bedrock','Amazon Bedrock'], ['openai','OpenAI API'],
]);

function accountProvider(item, profile) {
  const provider = connectedProviders.get(item.id);
  if (item.id !== 'gemini') return provider;
  const source = String(profile.source ?? item.source ?? '').trim().toLowerCase();
  if (/^(?:gemini[- ](?:app|web)|web(?:[ -]api)?|browser)$/.test(source)) return 'Gemini app';
  if (/^(?:gemini[- ]cli|oauth|api|cli)$/.test(source)) return 'Gemini CLI';
  // Some dashboard versions omit the adapter name. Identify browser quota only
  // when both of the Gemini app's subscription windows are present.
  const windows = Array.isArray(profile.windows) ? profile.windows : [];
  const names = windows.map(window => String(window?.label ?? '').toLowerCase());
  if (names.some(name => /(?:current usage|5[ -]?hour|five[ -]?hour)/.test(name))
      && names.some(name => /week/.test(name))) return 'Gemini app';
  return provider;
}

export function parseAccountSnapshot(text) {
  const data = JSON.parse(text);
  if (!data || !Array.isArray(data.providers)) throw new Error('Choose a CodexBar dashboard snapshot.');
  const accounts = [];
  for (const item of data.providers) {
    if (!connectedProviders.has(item?.id) || item.enabled === false) continue;
    const profiles = Array.isArray(item.accounts) && item.accounts.length ? item.accounts : [item];
    profiles.forEach((profile,index) => {
      if (!profile || typeof profile !== 'object') return;
      const label = profiles === item.accounts ? 'Account ' + (index + 1) : 'Current local sign-in';
      const windows = (Array.isArray(profile.windows) ? profile.windows : [])
        .filter(window => window && Number.isFinite(window.usedPercent) && window.usedPercent >= 0 && window.usedPercent <= 100)
        .slice(0,12)
        .map(window => ({
          label: (typeof window.label === 'string' ? window.label.replace(/[\u0000-\u001f]/g,' ').trim().slice(0,50) : '') || 'Plan limit',
          percent: window.usedPercent,
          reset: timestamp(window.resetAt),
        }));
      accounts.push({provider:accountProvider(item,profile),label,windows,updatedAt:timestamp(profile.updatedAt ?? profile.status?.updatedAt)});
    });
  }
  return {observed:timestamp(data.generatedAt ?? data.timestamp),accounts:accounts.slice(0,80)};
}

function timestamp(value) {
  return typeof value === 'string' && Number.isFinite(Date.parse(value)) ? new Date(value).toISOString() : null;
}

import { execFile } from 'node:child_process';
import { copyFile, mkdir, readFile, writeFile, chmod } from 'node:fs/promises';
import { homedir, userInfo } from 'node:os';
import { join, resolve, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { createHash } from 'node:crypto';

const exec = promisify(execFile);
const home = homedir();
const appDir = join(home, 'Library/Application Support/AI Usage Monitor');
const plist = join(home, 'Library/LaunchAgents/tech.ai-usage-monitor.plist');
const settings = join(appDir, 'connection.json');
const paths = [process.env.PATH, '/opt/homebrew/bin', '/usr/local/bin', join(home,'.local/bin'), '/usr/bin', '/bin'];
const cli = (program, args, extra = {}) => exec(program, args, {
  env:{...process.env, PATH:paths.filter(Boolean).join(':')}, timeout:45000, maxBuffer:8 * 1024 * 1024, ...extra,
});
const sourceKey = (kind, label) => kind + '-' + createHash('sha256').update(kind + '::' + label.toLowerCase() + '::').digest('hex').slice(0,24);
const label = 'My Mac';
const clients = [
  {name:'Codex', bin:'codex', args:['mcp','list','--json'], json:true},
  {name:'Claude Code', bin:'claude', args:['mcp','list']},
  {name:'Gemini CLI', bin:'gemini', args:['mcp','list']},
  {name:'Qwen Code', bin:'qwen', args:['mcp','list']},
];

function safeName(value) {
  return typeof value === 'string' && /^[\w .:@/+()-]{1,96}$/.test(value)
    && !value.includes('@') && !value.includes('/') && !value.includes(':');
}

function parseMcpList(client, output) {
  if (client.json) {
    const rows = JSON.parse(output);
    if (!Array.isArray(rows)) throw new Error('Unexpected Codex MCP output');
    return rows.filter(row => safeName(row.name)).map(row => ({
      name:row.name, status:row.enabled === false ? 'disabled' : 'configured',
    }));
  }
  const plain = output.replace(/\x1b\[[0-9;]*[A-Za-z]/g,'').trim();
  const servers = plain.split('\n').flatMap(line => {
    const entry = /^\s*(?:[✓✔✗✘!○●\-]\s*)?([A-Za-z0-9_.-]+):\s+(.+)$/.exec(line);
    if (!entry || !safeName(entry[1]) || /^(?:error|warning|info|notice|config|cached)$/i.test(entry[1])) return [];
    const detail = entry[2];
    const status = /(?:failed to connect|disconnected|not connected|connection failed)\b/i.test(detail) ? 'failed'
      : /\b(?:connected|ready)\s*$/i.test(detail) ? 'connected' : /\bdisabled\s*$/i.test(detail) ? 'disabled' : 'configured';
    return [{name:entry[1],status}];
  });
  if (!servers.length && !/no (?:MCP )?servers (?:are )?(?:configured|found)/i.test(plain)) throw new Error('Unsupported MCP list output');
  return servers;
}

async function mcpInventory() {
  return await Promise.all(clients.map(async client => {
    try {
      const {stdout} = await cli(client.bin,client.args,{cwd:home,timeout:12000});
      const servers = [...new Map(parseMcpList(client,stdout).map(server => [server.name,server])).values()].slice(0,80);
      return {client:client.name,status:'checked',servers};
    } catch (error) {
      return {client:client.name,status:error.code === 'ENOENT' ? 'cli-unavailable' : 'check-failed',servers:[]};
    }
  }));
}

function validateConfig(config) {
  const origin = new URL(config.origin);
  const loopback = origin.hostname === '127.0.0.1' && origin.protocol === 'http:';
  if ((!loopback && origin.protocol !== 'https:') || origin.origin !== config.origin ||
      typeof config.service !== 'string' || !config.service || /[\r\n]/.test(config.service)) {
    throw Error('Invalid monitor connection file.');
  }
  return config;
}

async function upload(config, payload) {
  const url = new URL('/api/collector/' + sourceKey(payload.kind,label),config.origin);
  const response = await fetch(url,{
    method:'PUT', redirect:'error', signal:AbortSignal.timeout(20000),
    headers:{'Content-Type':'application/json','OAI-Sites-Authorization':'Bearer ' + config.service},
    body:JSON.stringify({label,observed:new Date().toISOString(),...payload}),
  });
  if (!response.ok) throw Error(payload.kind + ' upload returned HTTP ' + response.status);
}

const tokenArgs = ['daily','--by-agent','--json','--timezone','Australia/Sydney'];
const codexBarHelper = 'CodexBar.app/Contents/Helpers/CodexBarCLI';

async function localTokenReport() {
  try { return await cli('ccusage',tokenArgs,{timeout:90000,maxBuffer:32*1024*1024}); }
  catch {
    const fallback = ['--yes','ccusage@20.1.2',...tokenArgs];
    return await cli('npx',fallback,{timeout:120000,maxBuffer:32*1024*1024});
  }
}

async function accountReport() {
  const args = ['dashboard','--no-cost','--all-accounts','--identity','redacted','--timeout','35'];
  for (const program of ['/Applications/'+codexBarHelper,join(home,'Applications',codexBarHelper),'codexbar']) {
    try {
      try { return await cli(program,args,{timeout:48000}); }
      catch (error) {
        if (error.code === 'ENOENT') continue;
        const output = String(error.stderr ?? '') + ' ' + String(error.stdout ?? '');
        if (!/(unknown|unrecognized|unsupported|unexpected).{0,70}--(?:no-cost|all-accounts)/i.test(output)) throw error;
        return await cli(program,args.filter(arg=>!['--no-cost','--all-accounts'].includes(arg)),{timeout:48000});
      }
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  }
  throw Object.assign(Error('CodexBar is unavailable'),{code:'CODEXBAR_UNAVAILABLE'});
}

const feedLabels = {
  synced:'Synced', 'cli-missing':'Required command unavailable', 'command-failed':'Local command failed',
  'no-readings':'No usable readings returned', 'upload-failed':'Upload failed',
};

async function syncFeed(config, kind, read) {
  let payload;
  let status;
  try { payload = await read(); }
  catch (error) {
    status = ['ENOENT','CODEXBAR_UNAVAILABLE'].includes(error.code) ? 'cli-missing'
      : error.code === 'NO_READINGS' ? 'no-readings' : 'command-failed';
  }
  if (payload) {
    try { await upload(config,{kind,...payload}); status = 'synced'; }
    catch { status = 'upload-failed'; }
  }
  console.log(kind + ': ' + feedLabels[status]);
  return status;
}

async function collect() {
  if (process.platform !== 'darwin') throw Error('The Mac collector must run on the Mac.');
  const config = validateConfig(JSON.parse(await readFile(settings,'utf8')));
  const [tokens,accounts,inventory] = await Promise.all([
    syncFeed(config,'tokens',async () => {
      const {stdout} = await localTokenReport();
      return {rows:parseReport(stdout)};
    }),
    syncFeed(config,'accounts',async () => {
      const {stdout} = await accountReport();
      const snapshot = parseAccountSnapshot(stdout);
      if (!snapshot.accounts.length) throw Object.assign(Error('No providers reported'),{code:'NO_READINGS'});
      return {...snapshot,observed:snapshot.observed ?? new Date().toISOString()};
    }),
    mcpInventory(),
  ]);
  await upload(config,{kind:'mcp',clients:inventory,feeds:{tokens,accounts}});
  console.log('MCP inventory: Synced');
}

const xml = str => str.replace(/[&<>"']/g,char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'})[char]);

async function install(configPath) {
  if (process.platform !== 'darwin') throw Error('Run the installer on the Mac.');
  if (Number(process.versions.node.split('.')[0]) < 22) throw Error('Node.js 22 or newer is required.');
  const config = validateConfig(JSON.parse(await readFile(resolve(configPath),'utf8')));
  await mkdir(appDir,{recursive:true,mode:0o700});
  await mkdir(join(home,'Library/LaunchAgents'),{recursive:true});
  const installed = join(appDir,'mac-monitor.mjs');
  if (fileURLToPath(import.meta.url) !== installed) await copyFile(fileURLToPath(import.meta.url),installed);
  await writeFile(settings,JSON.stringify(config),{mode:0o600});
  await chmod(settings,0o600);
  const domain = 'gui/' + userInfo().uid;
  await exec('/bin/launchctl',['bootout',domain,plist]).catch(() => {});
  await writeFile(plist,`<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>Label</key><string>tech.ai-usage-monitor</string>
<key>ProgramArguments</key><array><string>${xml(process.execPath)}</string><string>${xml(installed)}</string></array>
<key>EnvironmentVariables</key><dict><key>PATH</key><string>${xml(paths.filter(Boolean).join(':'))}</string></dict>
<key>RunAtLoad</key><true/><key>StartInterval</key><integer>300</integer>
<key>WorkingDirectory</key><string>${xml(home)}</string>
</dict></plist>
`);
  await exec('/bin/launchctl',['bootstrap',domain,plist]);
  console.log('Mac collector installed. It runs at login and every five minutes.');
}

const invoked = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invoked) {
  try {
    if (process.argv[2] === '--install') {
      let config = process.argv[3];
      if (!config) {
        try { await readFile(settings); config = settings; }
        catch (error) {
          if (error.code !== 'ENOENT') throw error;
          config = join(home,'Downloads/ai-usage-connection.json');
        }
      }
      await install(config);
    } else {
      await collect();
    }
  } catch (error) {
    console.error(basename(process.argv[1]) + ': ' + error.message);
    process.exitCode = 1;
  }
}

export {parseMcpList, localTokenReport, accountReport};
