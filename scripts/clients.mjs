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
    return '请核对 '+label+' 的 ~/'+dir+'，同名入口可能优先加载，已保留 '+conflicts.join(', ');
  }
}

export function clientWarnings(clients) {
  const warnings=[];
  if (clients.includes('antigravity')) {
    warnings.push(checkOverrides('.gemini/antigravity-cli/skills','Antigravity CLI'));
    warnings.push(checkOverrides('.gemini/skills','Antigravity CLI'));
  }
  if (clients.includes('dsh')) warnings.push(checkOverrides('.dsh/skills','DSH Desktop'));
  return warnings.filter(Boolean);
}

export function nextStep(opts,clients,partial) {
  const flags = opts.copy ? ' --copy' : '';
  if (partial) return '迁移范围不完整，请先去掉 --clients 重新运行 doctor'+flags;
  const scope = opts.clients===undefined ? '' : ' --clients '+clients.join(',');
  return '确认变更后使用相同来源运行 install'+scope+flags+' --apply。';
}
