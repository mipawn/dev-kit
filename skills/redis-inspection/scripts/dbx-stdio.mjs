import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const REQUEST_TIMEOUT = 12_000;
const MAX_OUTPUT = 128 * 1024;
const PROTOCOL = '2025-06-18';

export function findDbx() {
  const binary = process.platform === 'win32' ? 'dbx-mcp.exe' : 'dbx-mcp';
  const directories = [path.join(os.homedir(), '.dbx', 'bin')];
  if (process.platform !== 'win32') directories.push('/opt/homebrew/bin', '/usr/local/bin', '/usr/bin');
  for (const dir of directories) {
    const file = path.join(dir, binary);
    try {
      fs.accessSync(file, fs.constants.X_OK);
      if (fs.statSync(file).isFile()) return file;
    } catch { /* 尝试下一个固定位置，不在当前项目或 npx 缓存里找后端。 */ }
  }
}

// 只让原生进程定位本机 DBX，禁止把调用端的凭据和远程服务设置一并传入。
function localEnvironment() {
  const keys = ['HOME', 'USERPROFILE', 'APPDATA', 'LOCALAPPDATA', 'SystemRoot',
    'XDG_DATA_HOME', 'XDG_CONFIG_HOME', 'DBX_DATA_DIR', 'LANG', 'TMPDIR', 'TEMP', 'TMP'];
  return Object.fromEntries(keys.filter(k => process.env[k]).map(k => [k, process.env[k]]));
}

async function* responses(stream) {
  let pending = '';
  let total = 0;
  stream.setEncoding('utf8');
  for await (const chunk of stream) {
    total += Buffer.byteLength(chunk);
    if (total > MAX_OUTPUT) throw Error('INVALID_RESPONSE');
    const lines = (pending + chunk).split('\n');
    pending = lines.pop();
    for (const line of lines) {
      if (line.trim()) yield JSON.parse(line);
    }
  }
  throw Error('DBX_CLOSED');
}

export async function withDbx(run) {
  const executable = findDbx();
  if (!executable) throw Error('MISSING_DBX');
  if ('DBX_WEB_URL' in process.env) throw Error('REMOTE_DISABLED');
  if (process.env.DBX_DATA_DIR && !path.isAbsolute(process.env.DBX_DATA_DIR)) throw Error('INVALID_DIRECTORY');

  const child = spawn(executable, ['--stdio'], {
    cwd: os.homedir(), env: localEnvironment(), stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true,
  });
  const replies = responses(child.stdout);
  let sequence = 0;
  let timedOut = false;
  const abort = () => {
    child.kill('SIGKILL');
    child.stdout.destroy();
  };
  const timer = setTimeout(() => { timedOut = true; abort(); }, REQUEST_TIMEOUT);
  child.on('error', () => child.stdout.destroy());
  child.stdin.on('error', () => child.stdout.destroy());

  function send(message) {
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', ...message }) + '\n');
  }

  async function request(method, params) {
    const id = ++sequence;
    send({ id, method, params });
    for (;;) {
      const { value: reply } = await replies.next();
      if (reply?.jsonrpc !== '2.0') throw Error('INVALID_RESPONSE');
      if (reply.id === undefined && typeof reply.method === 'string') continue;
      if (reply.method || reply.id !== id || reply.error || !reply.result || reply.result.isError) {
        throw Error('DBX_REJECTED');
      }
      return reply.result;
    }
  }

  try {
    const hello = await request('initialize', {
      protocolVersion: PROTOCOL, capabilities: {}, clientInfo: { name: 'dev-kit-redis', version: '1' },
    });
    if (!hello.capabilities?.tools || hello.protocolVersion !== PROTOCOL) throw Error('INVALID_RESPONSE');
    send({ method: 'notifications/initialized' });
    // 不枚举工具或连接，不提供通用 RPC 转发。
    return await run(args => request('tools/call', { name: 'dbx_execute_redis_command', arguments: args }));
  } catch (error) {
    if (timedOut) throw Error('TIMEOUT');
    throw error;
  } finally {
    clearTimeout(timer);
    child.stdin.end();
    if (child.exitCode === null && child.signalCode === null) {
      const stop = setTimeout(abort, 500);
      stop.unref();
      child.once('close', () => clearTimeout(stop));
    }
  }
}
