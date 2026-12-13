#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { withDbx } from './dbx-stdio.mjs';

const help = `dev-kit redis --connection <DBX别名> --db <库号> --command "GET demo:key"
将一条 Redis 命令交给 DBX 执行，权限和确认按 DBX 设置。不传密码或连接串。
原快捷用法仍可用：dev-kit redis <inspect|exists|type|ttl> --connection <别名> --db 0 --key <键>`;

const sizes = new Map([
  ['string', ['STRLEN', 'bytes']], ['hash', ['HLEN', 'fields']],
  ['list', ['LLEN', 'items']], ['set', ['SCARD', 'members']],
  ['zset', ['ZCARD', 'members']], ['stream', ['XLEN', 'entries']],
]);

const errors = {
  USAGE: '请指定连接别名、库号和一条命令，用法见 redis --help。',
  CREDENTIALS: '命令涉及凭据，未发送。请在 DBX 中管理认证。',
  HIDDEN_RESULT: '命令已发送，结果疑似含凭据，已隐藏。请先核对状态，不要重复写入。',
  MISSING_DBX: '未找到本机 dbx-mcp，请核对安装位置。',
  REMOTE_DISABLED: '仅支持本地 DBX，已配置 Web 后端，未发起查询。',
  INVALID_DIRECTORY: 'DBX 数据目录必须为绝对路径。',
  TIMEOUT: '请求超时，执行状态未知，未重试。请先核对写入状态。',
  DBX_CLOSED: 'DBX 进程不可用或提前结束，执行状态未知。请先核实。',
  DBX_REJECTED: 'DBX 拒绝或未完成请求，请核实连接、权限和命令。',
  INVALID_RESPONSE: 'DBX 返回异常或过大，未输出原文。请先核实写入状态。',
  CHANGED: '观测期间键状态不一致，无法确认结果。',
};

function parseInput() {
  let args;
  try {
    args = parseArgs({ allowPositionals: true, tokens: true, options: {
      connection: { type: 'string' }, db: { type: 'string' }, command: { type: 'string' }, key: { type: 'string' },
    } });
  } catch { throw Error('USAGE'); }
  const options = args.tokens.filter(t => t.kind === 'option');
  if (options.length !== 3 || new Set(options.map(t => t.name)).size !== 3) throw Error('USAGE');
  const { connection, db, key, command } = args.values;
  if (!connection || !/^[\p{L}\p{N}_. -]{1,100}$/u.test(connection) || connection !== connection.trim() ||
      !db || !/^(0|[1-9][0-9]{0,4})$/.test(db) || Number(db) > 65535) throw Error('USAGE');

  const target = { connection_name: connection, db: Number(db) };
  if (command !== undefined) {
    if (args.positionals.length || !/^[A-Za-z][\w.:-]*(?:\s|$)/.test(command.trim()) ||
        /[\r\n\0]/.test(command)) throw Error('USAGE');
    if (hasCredentials(command.trim())) throw Error('CREDENTIALS');
    return { ...target, command: command.trim() };
  }
  const [action] = args.positionals;
  if (args.positionals.length !== 1 || !['inspect', 'exists', 'type', 'ttl'].includes(action) ||
      !key || !/^[\p{L}\p{N}._:{}-]{1,256}$/u.test(key)) throw Error('USAGE');
  return { ...target, action, key };
}

// 连接鉴权由 DBX 完成。这里只阻止明显的凭据交换，不能识别无标记的业务明文。
function hasCredentials(text) {
  return /^(?:AUTH\b|ACL\s+SETUSER\b|(?:HELLO|MIGRATE)\s+.*\bAUTH2?\b)/i.test(text) ||
      /^(?:CONFIG\s+GET|SENTINEL\s+CONFIG\s+GET)\s+.*[*?\[\\]/i.test(text) ||
      /(?:requirepass|masterauth|(?:auth|sentinel|tls-(?:client-)?key-file)-pass|password|passwd|\bpwd\b|密码|:\/\/[^\s/]*@)/iu.test(text);
}

function resultText(result, operation) {
  const items = result.content;
  const text = Array.isArray(items) && items.length === 1 && items[0]?.type === 'text' && items[0].text;
  const match = typeof text === 'string' && /^Command: (\S+)\r?\nSafety: (\w+)\r?\n\r?\n([\s\S]*)$/.exec(text);
  if (!match || match[1] !== operation) throw Error('INVALID_RESPONSE');
  return { safety: match[2], value: match[3] };
}

function scalar(result, operation) {
  const { safety, value } = resultText(result, operation);
  if (safety !== 'allowed') throw Error('INVALID_RESPONSE');
  if (operation === 'TYPE') {
    if (value === 'none' || sizes.has(value)) return value;
  } else if (/^-?\d+$/.test(value) && Number.isSafeInteger(Number(value))) {
    const n = Number(value);
    if (operation === 'EXISTS' && (n === 0 || n === 1)) return n;
    if (operation === 'PTTL' && n >= -2) return n;
    if (!['EXISTS', 'PTTL'].includes(operation) && n >= 0) return n;
  }
  throw Error('INVALID_RESPONSE');
}

async function execute({ action, connection_name, db, key, command }) {
  return withDbx(async call => {
    if (command) {
      const operation = command.split(/\s/, 1)[0].toUpperCase();
      const response = await call({ connection_name, db, command });
      const { value } = resultText(response, operation);
      if (hasCredentials(value)) throw Error('HIDDEN_RESULT');
      return { result: value };
    }
    async function read(op) {
      return scalar(await call({ connection_name, db, command: op + ' ' + key }), op);
    }
    if (action === 'exists') return { exists: Boolean(await read('EXISTS')) };
    if (action === 'ttl') return { ttlMs: await read('PTTL') };

    const type = await read('TYPE');
    const exists = type !== 'none';
    if (action === 'type') return { type };
    if (!exists) return { exists, type };
    const [op, unit] = sizes.get(type);
    const size = await read(op);
    const ttlMs = await read('PTTL');
    // 分次观察只能发现一部分竞态，同类型覆盖仍需结合业务时序判断。
    if (ttlMs === -2 || await read('TYPE') !== type) throw Error('CHANGED');
    return { exists, type, ttlMs, size, unit };
  });
}

try {
  if (process.argv.length === 2 || ['help', '--help', '-h'].includes(process.argv[2])) {
    console.log(help);
  } else {
    console.log(JSON.stringify(await execute(parseInput())));
  }
} catch (error) {
  const code = Object.hasOwn(errors, error?.message) ? error.message : 'INVALID_RESPONSE';
  console.error(JSON.stringify({ error: code, message: errors[code] }));
  process.exitCode = code === 'USAGE' ? 2 : 1;
}
