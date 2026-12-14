import fs from 'node:fs';
import { findDbx } from '../skills/redis-inspection/scripts/dbx-stdio.mjs';
import { legacyPaths, migrate } from './legacy.mjs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import {
  backups, existing, fingerprint, home, json, local, manifest, materialize,
  selectedClients, stateFile, stat, targets
} from './layout.mjs';

function readState() {
  const file = local(stateFile);
  if (!stat(file)) return {};
  if (!stat(file).isFile()) throw Error('安装记录异常 '+file);
  const state=JSON.parse(fs.readFileSync(file,'utf8'));
  if (state.format!==1 || !state.hashes) throw Error('未知安装记录版本');
  return state;
}

function changes(plan, previous) {
  const items=[];
  for (const [name,entry] of plan) {
    const before=fingerprint(existing(local(name)));
    const after=fingerprint(entry);
    if (before===after) continue;
    const managed=previous[name]===before;
    items.push({name,before,after,conflict:before!==null && !managed});
  }
  return items;
}

function describe(items) {
  for (const item of items) {
    const op = item.after===null ? '移入备份' : item.before===null ? '新增' : '更新';
    console.log((item.conflict?'需确认 ':'')+op+'  '+item.name);
  }
  if (!items.length) console.log('已与安装源一致');
}

function saveBundle(items,plan,apply) {
  const id=new Date().toISOString().replace(/\D/g,'')+'-'+randomUUID().slice(0,8);
  const folder=local(backups+'/'+id);
  fs.mkdirSync(path.dirname(folder),{recursive:true,mode:0o700});
  fs.mkdirSync(folder,{mode:0o700});
  const record={format:1,version:manifest.version,applying:apply,items};
  fs.writeFileSync(path.join(folder,'snapshot.json'),json(record),{flag:'wx',mode:0o600});
  const moved=[];
  try {
    for (const [i,item] of items.entries()) {
      const dest=local(item.name);
      if (fingerprint(existing(dest))!==item.before) throw Error('操作期间文件改变 '+dest);
      const original=path.join(folder,String(i));
      if (!apply) {
        if (item.before!==null) fs.cpSync(dest,original,{recursive:true,verbatimSymlinks:true});
        continue;
      }
      if (item.before!==null) fs.renameSync(dest,original);
      moved.push({dest,original,index:i});
      materialize(dest,plan.get(item.name));
      if (fingerprint(existing(dest))!==item.after) throw Error('写入核对失败 '+dest);
    }
    if (apply) {
      const skillsRoot = local('.agents/skills');
      for (const item of items) {
        if (item.after!==null || !item.name.startsWith('.agents/skills/')) continue;
        let dir = path.dirname(local(item.name));
        while (dir !== skillsRoot && dir.startsWith(skillsRoot + path.sep)) {
          try { fs.rmdirSync(dir); } catch { break; }
          dir = path.dirname(dir);
        }
      }
    }
    fs.writeFileSync(path.join(folder,'complete'),id,{flag:'wx'});
  } catch(error) {
    for (const {dest,original,index} of moved.reverse()) {
      if (stat(dest)) fs.renameSync(dest,path.join(folder,'partial-'+index));
      if (stat(original)) fs.renameSync(original,dest);
    }
    throw error;
  }
  console.log('本机备份 '+folder);
}

function restore(id,opts) {
  if (!/^\d{17}-[a-f0-9]{8}$/.test(id||'')) throw Error('请指定备份目录的完整 ID');
  const prefix=backups+'/'+id+'/';
  const marker=local(prefix+'complete');
  const complete=stat(marker)?.isFile() && fs.readFileSync(marker,'utf8')===id;
  const record=JSON.parse(fs.readFileSync(local(prefix+'snapshot.json'),'utf8'));
  if (record.format!==1) throw Error('无法读取备份格式');
  if (!complete && !record.applying) throw Error('不完整的手工快照');
  if (!complete) console.log('检测到中断，逐项核实原件并仅恢复已经改动的入口。');
  const allowed=new Set(targets(Object.keys(manifest.clients),false).keys());
  for (const retired of legacyPaths()) allowed.add(retired);
  allowed.add(stateFile);
  allowed.add('AGENTS.md');
  const plan=new Map(), expected={};
  for (const [i,item] of record.items.entries()) {
    if (!allowed.has(item.name)) throw Error('备份包含本版本未管理的路径 '+item.name);
    const original=local(prefix+i);
    if (!complete && fingerprint(existing(local(item.name)))===item.before) continue;
    const entry=existing(original);
    if (fingerprint(entry)!==item.before) throw Error('备份内容不一致 '+item.name);
    if (item.name==='AGENTS.md') {
      const link = entry ? fingerprint(entry) : item.after;
      if (!link?.startsWith('link:') || path.resolve(home,link.slice(5))!==local('.agents/AGENTS.md')) {
        throw Error('拒绝还原未知主目录指令');
      }
    }
    if (entry) entry.restoreFrom=original;
    plan.set(item.name,entry);
    expected[item.name]=item.after;
  }
  applyPlan(plan,expected,opts);
}

function applyPlan(plan,previous,opts) {
  const items=changes(plan,previous);
  describe(items);
  if (!items.length) return;
  if (items.some(item=>item.conflict) && !opts.adopt) {
    throw Error('有未接管或被本机改过的内容。核对差异后才可加 --adopt。未写入。');
  }
  if (!opts.apply) return console.log('预览完成，添加 --apply 才会写入');
  saveBundle(items,plan,true);
}

function onPath(command) {
  const suffixes=process.platform==='win32'?['.exe','.cmd','.bat']:[''];
  return (process.env.PATH||'').split(path.delimiter).filter(Boolean).some(dir=>
    suffixes.some(ext=>{
      try {
        const file=path.join(dir,command+ext);
        fs.accessSync(file,fs.constants.X_OK);
        return fs.statSync(file).isFile();
      } catch { return false; }
    }));
}

export function manage(cmd,id,opts) {
  if (cmd==='restore') return restore(id,opts);
  const old=readState();
  const clients=selectedClients(opts.clients);
  const copy=opts.copy || old.copy || process.platform==='win32';
  const plan=targets(clients,copy);
  const previous={...old.hashes,[stateFile]:fingerprint(existing(local(stateFile)))};
  const legacy = legacyPaths();
  const upgrading = old.version?.startsWith('1.') || legacy.some(rel => Object.hasOwn(old.hashes || {}, rel));
  if (upgrading) migrate(plan,previous,clients);
  const hashes={...old.hashes};
  if (upgrading) {
    for (const rel of legacy) delete hashes[rel];
  }
  for (const [name,entry] of plan) {
    if (entry===null) delete hashes[name];
    else hashes[name]=fingerprint(entry);
  }
  const state={format:1,version:manifest.version,clients,copy,hashes};
  plan.set(stateFile,{type:'file',bytes:Buffer.from(json(state))});

  if (cmd==='doctor') {
    console.log('Dev Kit '+manifest.version+' · 本机 '+(old.version||'尚未安装')+' · '+process.platform+' '+process.version);
    console.log('客户端目录 '+(clients.join(', ')||'未检测到')+' · '+(copy?'复制':'链接'));
    console.log('通用技能 '+Object.keys(manifest.skills).length+' 项。仅检查命令路径，不连接服务。');
    for (const [purpose,command] of Object.entries(manifest.tools)) {
      const found = command==='dbx-mcp' ? findDbx() : onPath(command);
      console.log((found?'已定位':'按需补装')+'  '+purpose+' · '+command);
    }
    if (stat(local('AGENTS.md'))) console.log('注意主目录存在 AGENTS.md，可能重复注入。');
    const items=changes(plan,previous);
    describe(items);
    if (items.length) process.exitCode=2;
    return;
  }
  if (cmd==='backup') {
    const items=[...plan.keys()].map(name=>{
      const before=fingerprint(existing(local(name)));
      return {name,before,after:before};
    });
    return saveBundle(items,plan,false);
  }
  if (cmd==='update' && !old.version) throw Error('首次使用请运行 install');
  applyPlan(plan,previous,opts);
}
