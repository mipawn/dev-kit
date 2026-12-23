import fs from 'node:fs';
import path from 'node:path';
import { home, local, manifest, stat } from './layout.mjs';

// 参数面向客户端，安装记录沿用四个目录标识。共用物理目录的客户端无法彼此隔离。
const groups = Object.entries(manifest.clients);
const aliases = new Map(groups.flatMap(([key,client]) =>
  [key,...Object.keys(client.entries)].map(name => [name,key])
));

function detected(client) {
  return [client.dir,...(client.detect || [])].some(dir => stat(local(dir))?.isDirectory());
}

export function selectedClients(names) {
  if (names===undefined) return groups.filter(([,client])=>detected(client)).map(([key])=>key).sort();
  const keys = names.split(',').map(name => {
    const key = aliases.get(name.trim());
    if (!key) throw Error('未知客户端 '+name+'。请用 --help 查看可用名称。');
    return key;
  });
  return [...new Set(keys)].sort();
}

// 检查高优先级目录的同名入口；只比较目录目标，不读取第三方正文。
function checkOverrides(dir,label) {
  const names = [...Object.keys(manifest.skills),...Object.keys(manifest.officialSkills)];
  const conflicts = [];
  for (const name of names) {
    const file = path.join(home,dir,name);
    try {
      const info=stat(file);
      if (!info) continue;
      const expected=local('.agents/skills/'+name);
      if (info.isSymbolicLink() && path.resolve(path.dirname(file),fs.readlinkSync(file))===expected) continue;
      if (fs.realpathSync(file)!==fs.realpathSync(expected)) conflicts.push(name);
    } catch { conflicts.push(name); }
  }
  if (conflicts.length) {
    console.log('请核对 '+label+' 的 ~/'+dir+'，同名入口可能优先加载，已保留 '+conflicts.join(', '));
  }
}

export function describeClients(clients,copy,explicit) {
  console.log('\n客户端入口（按配置目录判断，未启动应用）');
  for (const [key,client] of groups) {
    const selected=clients.includes(key);
    const dest=client.skills ? '~/'+client.dir+'/skills（'+(copy?'自有副本':'逐项链接')+'）' : '~/.agents/skills（原生共享）';
    const inactive=explicit ? '未选择' : '未发现标准目录，按需启动客户端后重跑安装';
    const status=selected ? dest : inactive;
    for (const [id,label] of Object.entries(client.entries)) {
      console.log('  '+label+' ['+id+']  '+status);
    }
  }
  if (clients.includes('antigravity')) {
    checkOverrides('.gemini/antigravity-cli/skills','Antigravity CLI');
    checkOverrides('.gemini/skills','Antigravity CLI');
  }
  if (clients.includes('dsh')) checkOverrides('.dsh/skills','DSH Desktop');
  if (clients.includes('claude')) {
    console.log('Claude Code 与 Desktop 共用本地入口。Cowork、云端及远端主机需另行配置。');
  }
}

export function nextStep(opts,clients,partial) {
  const flags = opts.copy ? ' --copy' : '';
  if (partial) return '迁移范围不完整，请先去掉 --clients 重新运行 doctor'+flags;
  const scope = opts.clients===undefined ? '' : ' --clients '+clients.join(',');
  return '确认变更后使用相同来源运行 install'+scope+flags+' --apply。';
}
