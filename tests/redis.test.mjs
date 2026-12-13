import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';

const root = fileURLToPath(new URL('../', import.meta.url));
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'devkit-fake-'));
const mock = path.join(home, '.dbx', 'bin', 'dbx-mcp');
const quote = value => "'" + value.replaceAll("'", "'\\''") + "'";
const fixture = path.join(root, 'tests/fake-dbx.mjs');
fs.mkdirSync(path.dirname(mock), { recursive: true });
fs.writeFileSync(mock, '#!/bin/sh\nexec '+quote(process.execPath)+' '+quote(fixture)+' "$@"\n', { mode: 0o700 });

// 在同一子进程校验解析路径，避免意外退回到真实 DBX。
const launch = `
  import { findDbx } from '${pathToFileURL(path.join(root, 'skills/redis-inspection/scripts/dbx-stdio.mjs')).href}';
  if (findDbx() !== process.env.EXPECTED_MOCK) throw Error('fixture unavailable');
`;
function run(params, options = {}) {
  const args = ['--import','data:text/javascript,'+encodeURIComponent(launch),'devkit.mjs','redis',...params];
  const env = { HOME:home, EXPECTED_MOCK:mock, DBX_WEB_PASSWORD:'FICTIONAL_MARKER',
    REDISCLI_AUTH:'FICTIONAL_MARKER', ...options };
  const result = spawnSync(process.execPath, args, { cwd:root, env, encoding:'utf8', timeout:16000 });
  assert.equal(result.error, undefined);
  assert.doesNotMatch(result.stdout+result.stderr, /FICTIONAL_MARKER|sample-alias|sample:|Command:|Safety:/);
  return result;
}
function call(action, kind, more = [], options = {}) {
  return run([action,'--connection','sample-alias','--db','3','--key','sample:'+kind,...more],options);
}
function command(text, ...extra) {
  return run(['--connection','sample-alias','--db','3','--command',text,...extra]);
}
function success(action,kind) {
  const r = call(action,kind);
  assert.equal(r.status,0,r.stderr);
  assert.equal(r.stderr,'');
  return JSON.parse(r.stdout);
}
function failed(r,code) {
  assert.equal(r.status,code === 'USAGE' ? 2 : 1,r.stderr);
  assert.equal(r.stdout,'');
  assert.equal(JSON.parse(r.stderr).error,code);
}

test('保留单键摘要快捷方式，不枚举工具或连接', () => {
  const kinds = [['string',10,'bytes'],['hash',11,'fields'],['list',12,'items'],
    ['set',13,'members'],['zset',14,'members'],['stream',15,'entries']];
  for (const [type,size,unit] of kinds) {
    assert.deepEqual(success('inspect',type),{exists:true,type,size,unit,ttlMs:1234});
  }
});
test('单项观察、缺失和永久有效', () => {
  assert.deepEqual(success('exists','hash'),{exists:true});
  assert.deepEqual(success('type','set'),{type:'set'});
  assert.deepEqual(success('ttl','persist'),{ttlMs:-1});
  assert.deepEqual(success('ttl','expired'),{ttlMs:-2});
  assert.deepEqual(success('inspect','none'),{exists:false,type:'none'});
});
test('快捷方式拒绝歧义、额外参数、重复选择器及连接串', () => {
  for (const op of ['get','set','del','scan','raw']) failed(call(op,'hash'),'USAGE');
  for (const kind of ['*','a b','a\nGET','x;DEL','://host','x\ty']) failed(call('inspect',kind),'USAGE');
  for (const extra of [['--password','FICTIONAL_MARKER'],['--db=1'],['--key','other'],
    ['--connection','other'],['--connection=other']]) failed(call('inspect','string',extra),'USAGE');
  failed(call('inspect','string',[],{DBX_WEB_URL:'https://invalid.example'}),'REMOTE_DISABLED');
});
test('拒绝异常数据，错误响应与日志永不原样返回', () => {
  for (const kind of ['value','extra','unsafe','badJson','large']) failed(call('inspect',kind),'INVALID_RESPONSE');
  for (const kind of ['rpc','rejected']) failed(call('inspect',kind),'DBX_REJECTED');
  failed(call('inspect','exit'),'DBX_CLOSED');
});
test('过期或观测到类型变化时丢弃混合结果', () => {
  for (const kind of ['expired','changed']) failed(call('inspect',kind),'CHANGED');
});

test('通用命令保留引号、模块名和扫描参数，读写按照 DBX 结果处理', () => {
  for (const [text,expected] of [
    ['get sample:count','12'],
    ['HGET sample:profile nickname','tester'],
    ['JSON.GET sample:profile $.age','[28]'],
    ['SCAN 0 MATCH sample:* COUNT 5','["0",["example"]]'],
    ['SET sample:note "two words" EX 30','OK'],
    ['DEL sample:note','1'],
  ]) {
    const r = command(text);
    assert.equal(r.status,0,r.stderr);
    assert.deepEqual(JSON.parse(r.stdout),{result:expected});
    assert.equal(r.stderr,'');
  }
  failed(command('SET sample:denied 1'),'DBX_REJECTED');
});

test('不接受凭据交换，隐藏明显的密码字段及连接串', () => {
  for (const text of ['AUTH FICTIONAL_MARKER','HELLO 3 AUTH user FICTIONAL_MARKER',
    'CONFIG GET requirepass','CONFIG GET *','ACL SETUSER test >FICTIONAL_MARKER',
    'CONFIG GET tls-key-file-pass','CONFIG SET tls-client-key-file-pass FICTIONAL_MARKER',
    'SENTINEL CONFIG GET sentinel-pass']) failed(command(text),'CREDENTIALS');
  for (const text of ['GET sample:config','GET sample:profile','GET sample:uri','GETDEL sample:profile']) {
    failed(command(text),'HIDDEN_RESULT');
  }
  failed(command('GET sample:count','--db','12'),'USAGE');
  failed(command('GET sample:count','--command','DEL sample:note'),'USAGE');
  failed(command('GET a\nGET b'),'USAGE');
  failed(run(['--connection','redis://u:FICTIONAL_MARKER@host','--db','0','--command','GET a']),'USAGE');
});
