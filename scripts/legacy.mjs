// 退休入口迁移。仅收回本工具有指纹的旧文件、以及指向它们的兼容链接。
import path from 'node:path';
import fs from 'node:fs';
import { existing, fingerprint, home, local, manifest, stat } from './layout.mjs';

const retired = {
  'dev-workflow': [''],
  'database-query': ['SKILL.md'],
  'backend-e2e': ['SKILL.md'],
  'web-e2e': ['SKILL.md','references/playwright-cli.md','references/report.md',
    'scripts/build-report.py','templates/report-template.html'],
  dbx: ['SKILL.md','references/commands.md','references/safety.md','references/workflows.md'],
  'apifox-cli': ['SKILL.md'],
  'cua-driver': ['SKILL.md'],
  'desktop-operations': ['SKILL.md'],
  'chrome-devtools-cli': ['SKILL.md'],
  'playwright-cli': ['SKILL.md'],
  'ego-browser': ['SKILL.md'],
};

function paths(name) {
  const base = '.agents/skills/' + name;
  const originals = retired[name].map(f=>f ? base+'/'+f : base);
  const aliases = ['.claude','.gemini/config','.dsh'].map(dir=>dir+'/skills/'+name);
  return {base, originals, aliases};
}

export function legacyPaths() {
  return Object.keys(retired).flatMap(name=>{
    const {originals,aliases}=paths(name);
    return [...originals,...aliases];
  });
}

function unchanged(name, previous) {
  const current = fingerprint(existing(local(name)));
  return current===null || current===previous[name];
}

// 保留共享文件，避免未接管的客户端链接在升级后悬空。
function hasCustomLink(base, aliases, previous, clients) {
  return aliases.some(alias => {
    const dest = local(alias);
    if (!stat(dest)?.isSymbolicLink()) return false;
    const target = fs.readlinkSync(dest);
    if (path.resolve(path.dirname(dest),target)!==local(base)) return false;
    const selected = clients.some(key => alias.startsWith(manifest.clients[key].dir+'/'));
    return !selected || previous[alias]!=='link:'+target;
  });
}

// 旧版曾和 DBX 共用文件名。仍与厂商清单相符的文件留给厂商维护。
function vendorFiles(base) {
  const marker=local(base+'/.dbx-managed.json');
  if (!stat(marker)?.isFile()) return {};
  const data=JSON.parse(fs.readFileSync(marker,'utf8'));
  if (data.skillName!=='dbx' || !data.files) throw Error('无法核对 DBX 厂商清单');
  return data.files;
}

export function migrate(plan, previous, clients, diagnose=false, notices=[]) {
  // 共享入口一旦退休，所有已接入的客户端必须同时拿到新入口。
  const omitted = Object.entries(manifest.clients).filter(([key,client])=>{
    if (clients.includes(key)) return false;
    const prefix = client.dir + '/';
    return Object.keys(previous).some(name => name.startsWith(prefix)) && stat(local(client.dir));
  });
  if (omitted.length) {
    const message='首次迁移需一并选择已接入的客户端 '+omitted.map(([key])=>key).join(', ')+'。请去掉 --clients 后先预览完整安装。';
    if (!diagnose) throw Error(message);
    notices.push('仅检查所选入口，本次不预览旧入口迁移。'+message);
    return false;
  }
  for (const name of Object.keys(retired)) {
    const {base,originals,aliases}=paths(name);
    if (!previous[originals[0]]) continue;
    if (stat(local(base))?.isSymbolicLink() || originals.some(file=>!unchanged(file,previous))) {
      notices.push('保留已被本机或厂商修改的旧入口 '+base);
      continue;
    }
    if ((name==='database-query' || manifest.officialSkills[name]) && hasCustomLink(base,aliases,previous,clients)) {
      notices.push('保留自定义链接及其共享入口 '+base);
      continue;
    }
    const vendor = name==='dbx' ? vendorFiles(base) : {};
    if ('file:'+vendor['SKILL.md']===previous[originals[0]]) continue;
    for (const file of originals) {
      const key=file.slice(base.length+1);
      if (previous[file] && 'file:'+vendor[key]!==previous[file]) plan.set(file,null);
    }
    for (const alias of aliases) {
      const client = Object.keys(manifest.clients).find(key=>alias.startsWith(manifest.clients[key].dir+'/'));
      if (!clients.includes(client)) continue;
      const dest=local(alias);
      const info=stat(dest);
      if (!info) continue;
      if (info.isSymbolicLink()) {
        const link=fingerprint(existing(dest));
        if (path.resolve(home,path.dirname(alias),link.slice(5))!==local(base)) continue;
        previous[alias]=link;
        plan.set(alias,null);
      } else if (previous[alias] && unchanged(alias,previous)) {
        plan.set(alias,null);
      }
    }
  }
  return true;
}
