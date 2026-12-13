// 只对虚构连接应答。不加载 DBX，不打开网络。
import { createInterface } from 'node:readline';
import assert from 'node:assert/strict';

const sentinel = 'FICTIONAL_MARKER';
const send = (id, result) => console.log(JSON.stringify({ jsonrpc: '2.0', id, result }));
const input = createInterface({ input: process.stdin });
let ready = false;
let types = 0;
assert.deepEqual(process.argv.slice(2), ['--stdio']);
assert.equal(process.env.DBX_WEB_PASSWORD, undefined);
assert.equal(process.env.REDISCLI_AUTH, undefined);
console.error(sentinel);
for await (const line of input) {
  const { id, method, params } = JSON.parse(line);
  if (method === 'initialize') {
    send(id, { protocolVersion: params.protocolVersion, capabilities: { tools: {} } });
    continue;
  }
  if (method === 'notifications/initialized') {
    ready = true;
    continue;
  }
  assert.ok(ready);
  assert.equal(method, 'tools/call');
  assert.equal(params.name, 'dbx_execute_redis_command');
  const { command, connection_name, db } = params.arguments;
  assert.deepEqual(Object.keys(params.arguments).sort(), ['command', 'connection_name', 'db']);
  assert.equal(connection_name, 'sample-alias');
  assert.equal(db, 3);
  const [op, key, ...extra] = command.split(' ');
  const examples = new Map([
    ['get sample:count', '12'],
    ['HGET sample:profile nickname', 'tester'],
    ['JSON.GET sample:profile $.age', '[28]'],
    ['SCAN 0 MATCH sample:* COUNT 5', '["0",["example"]]'],
    ['SET sample:note "two words" EX 30', 'OK'],
    ['DEL sample:note', '1'],
    ['GET sample:profile', JSON.stringify({password:sentinel})],
    ['GETDEL sample:profile', JSON.stringify({password:sentinel})],
    ['GET sample:config', JSON.stringify(['tls-key-file-pass',sentinel])],
    ['GET sample:uri', 'redis://user:'+sentinel+'@invalid.example'],
  ]);
  if (command === 'SET sample:denied 1') {
    send(id, { isError: true, content: [{ type: 'text', text: sentinel }] });
    continue;
  }
  if (examples.has(command)) {
    const safety = ['SET','DEL','GETDEL'].includes(op) ? 'write' : 'allowed';
    const text = 'Command: '+op.toUpperCase()+'\nSafety: '+safety+'\n\n'+examples.get(command);
    send(id, { content: [{type:'text',text}] });
    continue;
  }
  assert.deepEqual(extra, []);
  assert.match(op, /^(TYPE|EXISTS|PTTL|STRLEN|HLEN|LLEN|SCARD|ZCARD|XLEN)$/);
  const kind = key.split(':')[1];
  if (kind === 'exit') process.exit(1);
  if (kind === 'badJson') { console.log(sentinel); continue; }
  if (kind === 'large') { console.log(sentinel.repeat(13000)); continue; }
  if (kind === 'rejected') {
    send(id, { isError: true, content: [{ type: 'text', text: sentinel }] });
    continue;
  }
  if (kind === 'rpc') {
    console.log(JSON.stringify({jsonrpc:'2.0', id, error:{code:-32600,message:sentinel}}));
    continue;
  }
  const values = {
    EXISTS: 1, TYPE: kind, PTTL: 1234, STRLEN: 10, HLEN: 11, LLEN: 12, SCARD: 13, ZCARD: 14, XLEN: 15,
  };
  if (kind === 'changed') values.TYPE = types++ === 0 ? 'string' : 'hash';
  if (kind === 'expired') { values.TYPE = 'string'; values.PTTL = -2; }
  if (kind === 'persist') values.PTTL = -1;
  if (kind === 'unsafe') values.TYPE = 'string';
  if (kind === 'value') values.TYPE = sentinel;
  if (kind === 'extra') values.TYPE = 'string\n' + sentinel;
  const safety = kind === 'unsafe' ? 'write' : 'allowed';
  const text = 'Command: '+op+'\nSafety: '+safety+'\n\n'+values[op];
  send(id, { content: [{ type: 'text', text }] });
}
