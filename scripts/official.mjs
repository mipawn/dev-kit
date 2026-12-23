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
  if (plan.has(base+'/SKILL.md')) return report('旧入口待迁移','完成迁移后重新运行 doctor');
  const folder = local(base);
  const bin = executable(spec.command);
  const digest = manual(folder,name);
  if (!bin) {
    const step = stat(folder) || spec.link ? '重跑 doctor 检查入口' : spec.hint;
    const reason = digest ? '已有手册，未找到命令 ' : '未找到命令 ';
    return report(reason+spec.command,spec.purpose+'。先查 PATH，确认缺失后按需安装\n    '+spec.install+'\n    '+step);
  }
  const upstream = source(name,spec,bin);
  const planned = new Map();
  const link = (rel,target) => {
    const to = path.relative(path.dirname(local(rel)),target);
    planned.set(rel,{type:'link',to,official:true});
  };

  if (spec.link && upstream && !copy && canLink(base,links)) {
    link(base,upstream.folder);
    report('已定位随包手册 '+(upstream.version || ''));
  } else if (!digest) {
    return stat(folder) ? report('入口异常，已保留','先核对 ~/'+base+' 的指向和归属，不覆盖现有内容') : report('缺少手册',spec.hint);
  } else if (name==='dbx') {
    const {issue,version} = checkDbx(folder,digest);
    if (issue) return report(issue,spec.hint);
    report('入口与厂商清单匹配 '+(version || ''));
  } else if (upstream) {
    if (digest!==upstream.digest) return report('与随包手册不一致，已保留','先核对 ~/'+base+'。'+spec.hint);
    report('入口与随包手册一致'+(upstream.version ? ' '+upstream.version : ''));
  } else {
    report('入口可用，版本未核实',undefined,'info');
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
    const label=Object.values(client.entries).join(' / ');
    if (!stat(dest)) {
      // 当前 Antigravity 也扫描共享根目录，复制模式无需再补一份。
      if (key==='claude') report(label+' 缺少独立入口','复制模式请按指南将官方手册接入 ~/'+client.dir+'/skills');
    } else if (!digest || manual(dest,name)!==digest) {
      report(label+' 保留独立入口','请核对 ~/'+alias+' 是否需要更新');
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
    const report = (text,action,level=action?'warn':'ok') => messages.push({name,label:spec.label,text,action,level});
    try {
      inspect(name,spec,{clients,copy,plan,links,report});
    } catch {
      report('无法可靠识别，已保留',spec.hint);
    }
  }
  return {links,messages};
}
