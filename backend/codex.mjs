// Relay Studio delegates all authentication and model execution to the installed Codex CLI.
// No auth files, session tokens or raw CLI logs are read or returned to the browser.
import { spawn, execFile } from 'node:child_process';
import { access, stat } from 'node:fs/promises';
import { constants } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const windows = process.platform === 'win32';
const appRoot = fileURLToPath(new URL('../', import.meta.url));
const missingCLI = 'Install or update the Codex CLI, then restart Relay Studio. In a terminal, run npm install -g @openai/codex@latest.';
const noLogin = 'Sign in to Codex, then check the connection again.';
const runTimeout = 30 * 60 * 1000;
const allowedEfforts = new Set(['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max', 'ultra']);

// Resolve both current and earlier official npm layouts. Never invoke cmd.exe,
// a .cmd shim, PowerShell, or an executable selected by a workflow file.
export function windowsNpmBinaries(prefix, arch) {
  const { join } = path.win32;
  const triple = arch === 'arm64' ? 'aarch64-pc-windows-msvc' : 'x86_64-pc-windows-msvc';
  const base = join(prefix, 'node_modules', '@openai');
  const cli = join(base, 'codex');
  const native = 'codex-win32-' + (arch === 'arm64' ? 'arm64' : 'x64');
  return [join(cli, 'node_modules', '@openai', native), join(base, native), cli]
    .flatMap(pkg => ['bin', 'codex'].map(dir => join(pkg, 'vendor', triple, dir, 'codex.exe')));
}

function localDir(dir) {
  return !!dir && path.isAbsolute(dir) && (!windows || /^[A-Za-z]:[\\/]/.test(dir));
}

function executableDirs() {
  const e = process.env;
  const candidates = windows ? [
    e.CODEX_INSTALL_DIR,
    e.LOCALAPPDATA && path.join(e.LOCALAPPDATA, 'Programs', 'OpenAI', 'Codex', 'bin'),
    e.APPDATA && path.join(e.APPDATA, 'npm'),
    e.LOCALAPPDATA && path.join(e.LOCALAPPDATA, 'Microsoft', 'WinGet', 'Links'),
    path.join(homedir(), '.local', 'bin'),
  ] : [];
  candidates.push(...(e.PATH || '').split(path.delimiter).map(s => s.trim().replace(/^"|"$/g, '')));
  return [...new Set(candidates.filter(localDir).map(s => path.resolve(s)))].filter(s => {
    const rel = path.relative(appRoot, s);
    return rel === '..' || rel.startsWith('..' + path.sep) || path.isAbsolute(rel);
  });
}

async function locateCLI() {
  for (const dir of executableDirs()) {
    const files = windows ? [path.join(dir, 'codex.exe'), ...windowsNpmBinaries(dir, process.arch),
      path.join(dir,'node_modules','@openai','codex','bin','codex.js')]
      : [path.join(dir, 'codex')];
    for (const file of files) {
      try {
        if ((await stat(file)).isFile()) {
          await access(file, constants.X_OK);
          return file;
        }
      } catch { /* Continue to the next registered location. */ }
    }
  }
  throw new Error(missingCLI);
}

function childOptions(file) {
  // The CLI uses its own saved sign-in. Never forward provider keys or custom
  // tool secrets, Node flags, or an arbitrary inherited subprocess environment.
  const allowed = new Set(('APPDATA LOCALAPPDATA PROGRAMDATA PROGRAMFILES PROGRAMFILES(X86) PROGRAMW6432 ' +
    'SYSTEMROOT SYSTEMDRIVE WINDIR USERPROFILE USERNAME USERDOMAIN HOMEDRIVE HOMEPATH COMSPEC ' +
    'PATHEXT TEMP TMP TMPDIR HOME LANG LC_ALL USER CODEX_HOME XDG_CONFIG_HOME').split(' '));
  const env = { NO_COLOR: '1' };
  for (const [k,v] of Object.entries(process.env)) if (allowed.has(k.toUpperCase())) env[k] = v;
  env.PATH = [path.dirname(file), ...executableDirs()].join(path.delimiter);
  return { env, cwd: path.dirname(file), windowsHide: true, shell: false };
}

// Fall back to the official npm package's Node entry point if its native
// binary resides in a newer layout. Never dispatch a Windows shell shim.
function cli(file,args) {
  return windows && file.endsWith('.js') ? [process.execPath,[file,...args]] : [file,args];
}

function probe(file, args) {
  return new Promise(resolve => {
    execFile(...cli(file,args), { ...childOptions(file), timeout: 8000, maxBuffer: 128 * 1024 },
      (err, stdout, stderr) => resolve({ ok: !err, output: stdout + '\n' + stderr }));
  });
}

export async function codexStatus() {
  let file;
  try { file = await locateCLI(); } catch {
    return { installed: false, signedIn: false, version: '', detail: missingCLI };
  }
  const versionResult = await probe(file, ['--version']);
  const version = versionResult.output.match(/\b\d+\.\d+\.\d+(?:[-.][a-z0-9.]+)?/i)?.[0] || '';
  if (!versionResult.ok || !version) {
    return { installed: false, signedIn: false, version: '', detail: 'Codex could not start. ' + missingCLI };
  }
  const status = await probe(file, ['login', 'status']);
  let detail = noLogin;
  if (status.ok) {
    detail = /api[ _-]?key/i.test(status.output) ? 'Codex is signed in with an API key. API charges apply.'
      : /chatgpt/i.test(status.output) ? 'Codex is signed in with ChatGPT.'
      : 'Codex has saved credentials. Check codex login status for the sign-in method.';
  }
  return { installed: true, signedIn: status.ok, version, detail };
}

let signingIn = false;
export async function codexLogin() {
  const file = await locateCLI();
  if (signingIn) return { started: true, detail: 'Finish the existing browser sign-in, then check the connection.' };
  signingIn = true;
  try {
    return await new Promise((resolve, reject) => {
      // Authentication URLs and one-time codes stay with the official CLI and browser.
      const proc = spawn(...cli(file,['login']), { ...childOptions(file), stdio: 'ignore', timeout: 5 * 60 * 1000 });
      const wait = setTimeout(() => {
        proc.unref();
        resolve({ started: true, detail: 'Complete sign-in in your browser, then check the connection. If no browser opens, run codex login in a terminal.' });
      }, 700);
      const done = code => {
        clearTimeout(wait);
        signingIn = false;
        if (code === 0) resolve({ started: true, detail: 'Codex sign-in finished. Check the connection.' });
        else reject(new Error('Browser sign-in could not start. Run codex login in a terminal, then check the connection.'));
      };
      proc.once('error', () => done(-1));
      proc.once('close', done);
    });
  } catch (err) {
    signingIn = false;
    throw err;
  }
}

function stopTree(proc) {
  if (!proc.pid || proc.exitCode != null || proc.signalCode != null) return;
  if (windows) {
    const taskkill = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'taskkill.exe');
    execFile(taskkill, ['/PID', String(proc.pid), '/T', '/F'],
      { shell: false, windowsHide: true, timeout: 4000, env: childOptions(taskkill).env },
      error => { if (error && proc.exitCode == null) proc.kill(); });
  } else {
    try { process.kill(-proc.pid, 'SIGKILL'); } catch { proc.kill(); }
  }
}

// Never echo arbitrary log text. It can contain prompts, tokens and tool output.
function explainFailure(log) {
  if (/not logged in|not authenticated|unauthorized|\b401\b|please log in|refresh token/i.test(log)) return noLogin;
  if (/quota|usage limit|rate limit|\b429\b/i.test(log)) return 'Codex reached a usage limit. Check your account and retry later.';
  if (/unexpected argument|unrecognized option|unknown option/i.test(log)) return 'Update the Codex CLI and retry. The installed version does not support a required option.';
  if (/reasoning.effort|unsupported value|model.{0,80}(not supported|not found|unavailable)|unsupported model|model_not_found/i.test(log))
    return 'Codex could not use this model or reasoning effort. Try the CLI defaults.';
  if (/windows sandbox|sandbox setup|sandbox initialization|sandbox failed/i.test(log))
    return 'Open Codex in a Windows terminal and complete sandbox setup, then retry.';
  if (/context window|context length|too many tokens/i.test(log)) return 'The Codex input is too long. Shorten the instructions or upstream results.';
  if (/mcp server/i.test(log)) return 'Codex could not start a required tool. Check codex mcp list and the server connection.';
  return 'Codex did not complete the step. Check codex login status, model availability, CLI updates and local sandbox settings.';
}

const progress = {
  web_search: 'Codex searched the web.',
  command_execution: 'Codex finished a command.',
  mcp_tool_call: 'Codex finished a tool call.',
  file_change: 'Codex updated files.'
};
function count(value) { return Number.isSafeInteger(value) && value > 0 ? value : 0; }

export async function runCodex({ prompt, model = '', effort = '', web = false, cwd, write = false,
  config = false, planning = false, signal, onEvent = () => {} }) {
  signal?.throwIfAborted();
  // Planning is a text-only request, even if a future caller passes agent flags.
  if (planning) web = write = config = false;
  if (!localDir(cwd) || !(await stat(cwd)).isDirectory()) throw new Error('Codex needs a local run folder.');
  if (typeof prompt !== 'string' || !prompt.trim()) throw new Error('Codex needs a non-empty task.');
  if (typeof model !== 'string' || (model && !/^[a-z0-9][a-z0-9./:_-]{0,159}$/i.test(model))) throw new Error('Use a valid Codex model ID.');
  if (effort !== '' && !allowedEfforts.has(effort)) throw new Error('Choose a supported reasoning effort.');
  const file = await locateCLI();
  const args = ['exec', '--json', '--ephemeral', '--skip-git-repo-check', '--cd', cwd,
    '--sandbox', write === true ? 'workspace-write' : 'read-only',
    '-c', web === true ? 'web_search="live"' : 'web_search="disabled"'];
  if (config !== true) args.push('--ignore-user-config');
  if (planning) for (const feature of ['shell_tool', 'view_image', 'apps', 'multi_agent']) {
    args.push('-c', 'features.' + feature + '=false');
  }
  if (write === true) args.push('-c', 'sandbox_workspace_write.network_access=false',
    '-c', 'sandbox_workspace_write.writable_roots=[]',
    '-c', 'sandbox_workspace_write.exclude_slash_tmp=true',
    '-c', 'sandbox_workspace_write.exclude_tmpdir_env_var=true');
  if (model) args.push('--model', model);
  if (effort) args.push('-c', 'model_reasoning_effort=' + JSON.stringify(effort));
  args.push('-');
  signal?.throwIfAborted();

  return new Promise((resolve, reject) => {
    const proc = spawn(...cli(file,args), { ...childOptions(file), detached: !windows, stdio: ['pipe', 'pipe', 'pipe'] });
    const usage = { input: 0, output: 0, cached: 0, searches: 0 };
    let buffer = '', log = '', text = '', failed = false, complete = false, done = false;
    const finish = err => {
      if (done) return;
      done = true;
      signal?.removeEventListener('abort', abort);
      clearTimeout(timeout);
      if (err) reject(err);
      else resolve({ text, usage });
    };
    const stop = err => {
      if (done) return;
      stopTree(proc);
      finish(err);
    };
    const abort = () => stop(new DOMException('Codex run cancelled.', 'AbortError'));
    const timeout = setTimeout(() => stop(new Error('The Codex step exceeded 30 minutes.')), runTimeout);
    signal?.addEventListener('abort', abort, { once: true });
    const note = msg => { if (typeof msg === 'string') log = (log + msg).slice(-16384); };
    const handle = line => {
      if (done || !line.trim()) return;
      let event;
      try { event = JSON.parse(line); } catch { return; }
      if (event?.type === 'item.completed') {
        const item = event.item;
        if (item?.type === 'agent_message' && typeof item.text === 'string') text = item.text;
        if (item?.type === 'web_search') usage.searches++;
        if (item && Object.hasOwn(progress, item.type)) onEvent(progress[item.type]);
      } else if (event?.type === 'turn.completed') {
        complete = true;
        usage.input += count(event.usage?.input_tokens);
        usage.output += count(event.usage?.output_tokens);
        usage.cached += count(event.usage?.cached_input_tokens);
      } else if (event?.type === 'turn.failed' || event?.type === 'error') {
        if (event.type === 'turn.failed') failed = true;
        note(event.error?.message || event.message);
      }
    };
    proc.once('error', () => finish(new Error('Could not launch Codex. ' + missingCLI)));
    proc.stderr.setEncoding('utf8').on('data', note);
    proc.stdout.setEncoding('utf8').on('data', chunk => {
      if (done) return;
      buffer += chunk;
      if (buffer.length > 8 * 1024 * 1024) return stop(new Error('A Codex event was too large. Request smaller tool output.'));
      const lines = buffer.split('\n');
      buffer = lines.pop();
      for (const line of lines) handle(line);
    });
    proc.once('close', code => {
      if (done) return;
      handle(buffer);
      if (code !== 0 || failed || !complete) finish(new Error(explainFailure(log)));
      else if (!text.trim()) finish(new Error('Codex returned no final text. Ask the agent to include a written result.'));
      else finish();
    });
    proc.stdin.on('error', err => {
      if (err.code !== 'EPIPE') stop(new Error('Unable to pass the task to Codex.'));
    });
    proc.stdin.end(prompt, 'utf8');
  });
}
