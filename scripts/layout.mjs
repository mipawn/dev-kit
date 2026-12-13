import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';

export const root = fileURLToPath(new URL('../',import.meta.url));
export const home = fs.realpathSync(os.homedir());
const pkg = JSON.parse(fs.readFileSync(path.join(root,'package.json'),'utf8'));
export const manifest = JSON.parse(fs.readFileSync(path.join(root,'manifest.json'),'utf8'));
manifest.version = pkg.version;
// npm 白名单同时就是安装源清单，避免两处声明技能文件。
manifest.skills = Object.create(null);
for (const file of pkg.files) {
  const match = /^skills\/([a-z0-9-]+)\/(.+)$/.exec(file);
  if (match) (manifest.skills[match[1]] ??= []).push(match[2]);
}
export const stateFile = '.agents/dev-kit.json';
export const backups = '.agents/backups/dev-kit';
export const stat = file => fs.lstatSync(file,{throwIfNoEntry:false});
export const hash = bytes => createHash('sha256').update(bytes).digest('hex');
export const json = value => JSON.stringify(value,null,2)+'\n';

function parts(rel) {
  if (typeof rel !== 'string' || !rel.split('/').every(x=>/^[a-zA-Z0-9_.-]+$/.test(x) && x!=='.' && x!=='..')) {
    throw Error('路径不合法 '+rel);
  }
  return rel.split('/');
}

// 不穿过安装目标的父级软链接去改另一套配置。
export function local(rel) {
  const names = parts(rel);
  let dir = home;
  for (const name of names.slice(0,-1)) {
    dir = path.join(dir,name);
    const info = stat(dir);
    if (info && !info.isDirectory()) throw Error('父目录为链接或文件，请手动核实 '+dir);
  }
  return path.join(dir,names.at(-1));
}

export function source(rel) {
  let file = root;
  for (const name of parts(rel)) {
    file = path.join(file,name);
    if (stat(file)?.isSymbolicLink()) throw Error('不收录链接 '+rel);
  }
  if (!stat(file)?.isFile()) throw Error('缺少源文件 '+rel);
  return file;
}

export function selectedClients(names) {
  const selected = names ? names.split(',') :
    Object.keys(manifest.clients).filter(name=>stat(local(manifest.clients[name].dir))?.isDirectory());
  for (const name of selected) {
    if (!Object.hasOwn(manifest.clients,name)) throw Error('未知客户端 '+name);
  }
  return [...new Set(selected)].sort();
}

export function targets(clients,copy) {
  const plan = new Map();
  const file = name => ({type:'file', bytes:fs.readFileSync(source(name))});
  const rule = file('rules/AGENTS.md');
  plan.set('.agents/AGENTS.md',rule);
  const skills = new Map();
  for (const [name,paths] of Object.entries(manifest.skills)) {
    const dir='skills/'+name;
    const entries = Object.fromEntries(paths.map(f=>[f,file(dir+'/'+f)]));
    const bundle = {type:'dir',entries};
    skills.set(name,bundle);
    for (const [f,entry] of Object.entries(entries)) plan.set('.agents/'+dir+'/'+f,entry);
  }
  for (const name of clients) {
    const client=manifest.clients[name];
    const link = (rel,to,entry) => {
      if (copy) plan.set(rel,entry);
      else plan.set(rel,{type:'link',to:path.posix.relative(path.posix.dirname(rel),to)});
    };
    link(client.dir+'/'+client.rules,'.agents/AGENTS.md',rule);
    if (client.skills) {
      for (const [skill,entry] of skills) link(client.dir+'/skills/'+skill,'.agents/skills/'+skill,entry);
    }
  }
  const homeEntry=stat(local('AGENTS.md'));
  if (homeEntry?.isSymbolicLink() && path.resolve(home,fs.readlinkSync(local('AGENTS.md')))===local('.agents/AGENTS.md')) {
    plan.set('AGENTS.md',null);
  }
  return plan;
}

export function fingerprint(entry) {
  if (!entry) return null;
  if (entry.type==='link') return 'link:'+entry.to;
  if (entry.type==='file') return 'file:'+hash(entry.bytes);
  const members=Object.keys(entry.entries).sort().map(key=>[key,fingerprint(entry.entries[key])]);
  return 'dir:'+hash(JSON.stringify(members));
}

export function existing(file) {
  const info=stat(file);
  if (!info) return null;
  if (info.isSymbolicLink()) return {type:'link',to:fs.readlinkSync(file)};
  if (info.isFile()) return {type:'file',bytes:fs.readFileSync(file)};
  if (!info.isDirectory()) throw Error('不接管特殊文件 '+file);
  const entries={};
  function collect(dir, prefix) {
    for (const name of fs.readdirSync(dir)) {
      const child=path.join(dir,name);
      if (stat(child).isDirectory()) collect(child,prefix+name+'/');
      else entries[prefix+name]=existing(child);
    }
  }
  collect(file,'');
  return {type:'dir',entries};
}

export function materialize(file,entry) {
  if (!entry) return;
  fs.mkdirSync(path.dirname(file),{recursive:true,mode:0o700});
  if (entry.restoreFrom) {
    return fs.cpSync(entry.restoreFrom,file,{recursive:true,verbatimSymlinks:true,force:false,errorOnExist:true});
  }
  if (entry.type==='link') return fs.symlinkSync(entry.to,file,'file');
  if (entry.type==='file') return fs.writeFileSync(file,entry.bytes,{mode:0o600,flag:'wx'});
  fs.mkdirSync(file,{mode:0o700});
  for (const [name,child] of Object.entries(entry.entries)) {
    if (path.isAbsolute(name)||name.split(/[\\/]/).includes('..')) throw Error('非法备份路径');
    materialize(path.join(file,name),child);
  }
}
