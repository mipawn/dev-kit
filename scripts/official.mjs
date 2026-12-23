import fs from 'node:fs';
import path from 'node:path';
import { fingerprint, hash, home, local, manifest, stat } from './layout.mjs';

export function executable(command) {
  const suffixes = process.platform==='win32' ? ['.exe','.cmd','.bat'] : [''];
  for (const dir of (process.env.PATH || '').split(path.delimiter)) {
    // 不把项目依赖或临时 npx 环境发布到全局。
    if (!path.isAbsolute(dir) || dir.split(path.sep).includes('node_modules')) continue;
    for (const ext of suffixes) {
      const file = path.join(dir,command+ext);
      try {
        fs.accessSync(file,fs.constants.X_OK);
        if (fs.statSync(file).isFile()) return file;
      } catch { /* 继续找下一个 PATH 入口 */ }
    }
  }
}

function manual(dir,name) {
  const file = path.join(dir,'SKILL.md');
  const info = stat(file);
  if (!info?.isFile() || info.size>1024*1024) return;
  const bytes = fs.readFileSync(file);
  const header = bytes.toString('utf8').split(/^---\s*$/m);
  if (header.length<3 || header[0].trim()) return;
  const id = /^name:\s*["']?([\w-]+)["']?\s*$/m.exec(header[1])?.[1];
  if (id===name) return hash(bytes);
}

// 只探测本机全局安装。保留稳定包路径，避免链接到 pnpm 内部的版本目录。
function packageSkill(bin,pkg,name) {
  const dir = fs.realpathSync(path.dirname(bin));
  const roots = [path.join(dir,'node_modules'),path.resolve(dir,'../lib/node_modules')];
  const global = path.join(dir,'global');
  if (stat(global)?.isDirectory()) {
    for (const v of fs.readdirSync(global)) {
      if (/^\d+$/.test(v)) roots.push(path.join(global,v,'node_modules'));
    }
  }
  if (dir===path.join(home,'.local/bin')) {
    roots.push(path.join(home,'.local/share/codex-cli-tools/node_modules'));
  }
  const found = new Map();
  for (const root of roots) {
    const base = path.join(root,pkg);
    const file = path.join(base,'package.json');
    if (!stat(file)?.isFile()) continue;
    const data = JSON.parse(fs.readFileSync(file,'utf8'));
    const folder = path.join(base,'skills',name);
    const digest = data.name===pkg && manual(folder,name);
    if (digest) found.set(fs.realpathSync(folder),{folder,digest,version:data.version});
  }
  if (found.size>1) throw Error('多个候选安装源');
  return found.values().next().value;
}

function source(name,spec,bin) {
  if (spec.package) return packageSkill(bin,spec.package,name);
  if (!spec.directory) return;
  const folder = path.join(home,spec.directory);
  const digest = manual(folder,name);
  if (digest) return {folder,digest};
}

function checkDbx(folder,digest) {
  const file = path.join(folder,'.dbx-managed.json');
  if (!stat(file)?.isFile()) return {issue:'没有厂商清单'};
  const data = JSON.parse(fs.readFileSync(file,'utf8'));
  if (data.skillName!=='dbx' || data.files?.['SKILL.md']!==digest) return {issue:'与厂商清单不符'};
  return {version:data.skillVersion};
}

function shared(name) {
  return '.agents/skills/'+name;
}

export function officialPaths() {
  const dirs = Object.values(manifest.clients).filter(c=>c.skills).map(c=>c.dir);
  return Object.keys(manifest.officialSkills).flatMap(name=>[
    shared(name), ...dirs.map(dir=>dir+'/skills/'+name)
  ]);
}

// 只补空位或更新本工具创建且指纹未变的链接。现有厂商入口不会自动转为受管。
function canLink(rel,links) {
  const file = local(rel);
  const info = stat(file);
  if (!info) return true;
  return info.isSymbolicLink() && links[rel]==='link:'+fs.readlinkSync(file);
}

function inspect(name,spec,{clients,copy,plan,links,report}) {
  const base = shared(name);
  if (plan.has(base+'/SKILL.md')) return report('旧版入口迁移后再检查');
  const bin = executable(spec.command);
  if (!bin) return report('未定位 '+spec.command+'，按需安装官方工具');
  const folder = local(base);
  const upstream = source(name,spec,bin);
  const digest = manual(folder,name);
  const planned = new Map();
  const link = (rel,target) => {
    const to = path.relative(path.dirname(local(rel)),target);
    planned.set(rel,{type:'link',to,official:true});
  };

  if (spec.link && upstream && !copy && canLink(base,links)) {
    link(base,upstream.folder);
    report('随包链接 · '+(upstream.version || '已定位源目录'));
  } else if (!digest) {
    return report((stat(folder)?'原入口无效，保留待核对':'缺少手册')+' · '+spec.hint);
  } else if (name==='dbx') {
    const {issue,version} = checkDbx(folder,digest);
    if (issue) return report(issue+' · '+spec.hint);
    report('入口与厂商清单匹配 '+(version || ''));
  } else if (upstream) {
    if (digest!==upstream.digest) return report('入口与随包版本不同，保留 · '+spec.hint);
    report('入口与随包手册一致'+(upstream.version ? ' '+upstream.version : ''));
  } else {
    report('入口可用，版本未核实 · '+spec.hint);
  }

  for (const key of clients) {
    const client = manifest.clients[key];
    if (!client.skills) continue;
    const alias = client.dir+'/skills/'+name;
    if (plan.has(alias)) continue;
    if (!copy && canLink(alias,links)) {
      link(alias,folder);
      continue;
    }
    const dest = local(alias);
    if (!stat(dest)) report(key+' · 复制模式请通过厂商接入');
    else if (!stat(dest).isSymbolicLink() || !digest || manual(dest,name)!==digest) {
      report(key+' · 保留独立入口，请核对');
    }
  }
  for (const [rel,entry] of planned) {
    plan.set(rel,entry);
    links[rel]=fingerprint(entry);
  }
}

export function connectOfficial(plan,clients,copy,old) {
  const links = {...old};
  const messages = [];
  for (const [name,spec] of Object.entries(manifest.officialSkills)) {
    const report = text => messages.push(name+' · '+text);
    try {
      inspect(name,spec,{clients,copy,plan,links,report});
    } catch {
      report('无法可靠识别，保留现状 · '+spec.hint);
    }
  }
  return {links,messages};
}
