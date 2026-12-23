import fs from 'node:fs';
import { findDbx } from '../skills/redis-inspection/scripts/dbx-stdio.mjs';
import { connectOfficial, executable, officialPaths } from './official.mjs';
import { describeClients, nextStep, selectedClients } from './clients.mjs';
import { legacyPaths, migrate } from './legacy.mjs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import {
  backups, existing, fingerprint, home, json, local, manifest, materialize,
  stateFile, stat, targets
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
  const official=new Set(officialPaths());
  for (const [name,entry] of plan) {
    const before=fingerprint(existing(local(name)));
    const after=fingerprint(entry);
    if (before===after) continue;
    const managed=previous[name]===before;
    if (official.has(name) && before!==null && !managed) throw Error('官方入口已变化，请重新预览 '+name);
    items.push({name,before,after,conflict:before!==null && !managed});
  }
  return items;
}

function describe(items) {
  for (const item of items) {
    const op = item.after===null ? '移入备份' : item.before===null ? '新增' : '更新';
    console.log((item.conflict?'需确认 ':'')+op+'  '+item.name);
  }
  if (!items.length) return console.log('受管入口已与安装源一致。可选工具提示请单独核对。');
  const links=items.filter(item=>item.after?.startsWith('link:')).length;
  const retired=items.filter(item=>item.after===null).length;
  const conflicts=items.filter(item=>item.conflict).length;
  console.log('变更计划 · 链接 '+links+' · 文件或副本 '+(items.length-links-retired)+' · 移入备份 '+retired+' · 需确认 '+conflicts);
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
  const official=new Set(officialPaths());
  for (const rel of official) allowed.add(rel);
  for (const retired of legacyPaths()) allowed.add(retired);
  allowed.add(stateFile);
  allowed.add('AGENTS.md');
  const plan=new Map(), expected={};
  for (const [i,item] of record.items.entries()) {
    if (!allowed.has(item.name)) throw Error('备份包含本版本未管理的路径 '+item.name);
    const original=local(prefix+i);
    if (official.has(item.name)) {
      const dest=local(item.name);
      const info=stat(dest);
      if (info) {
        // 旧复制模式的迁移可能在移动此目录之前就中断。
        if (!complete && item.before?.startsWith('dir:') && fingerprint(existing(dest))===item.before) continue;
        if (!info.isSymbolicLink()) throw Error('保留已替换的官方入口 '+item.name);
        const current='link:'+fs.readlinkSync(dest);
        if (current===item.before) continue;
        if (current!==item.after) throw Error('官方链接已变化，请手动核对 '+item.name);
      }
    }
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
  console.log('已写入并核对 '+items.length+' 项。');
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
  const migrated = upgrading && migrate(plan,previous,clients,cmd==='doctor');
  const hashes={...old.hashes};
  if (migrated) {
    for (const rel of legacy) delete hashes[rel];
  }
  for (const [name,entry] of plan) {
    if (entry===null) delete hashes[name];
    else hashes[name]=fingerprint(entry);
  }
  // 厂商链接与退休的同名旧版文件分别记账，避免下一次更新再次触发迁移。
  const {links,messages}=connectOfficial(plan,clients,copy,old.officialLinks);
  for (const [name,entry] of plan) {
    if (entry?.official) previous[name]=old.officialLinks?.[name];
  }
  const state={format:1,version:manifest.version,clients,copy,hashes,officialLinks:links};
  plan.set(stateFile,{type:'file',bytes:Buffer.from(json(state))});

  if (cmd!=='backup') {
    console.log('Dev Kit '+manifest.version+' · 本机 '+(old.version||'尚未安装')+' · '+process.platform+' '+process.version);
    console.log('自有 Skill '+Object.keys(manifest.skills).length+' 项 · 共享目录 ~/.agents/skills');
    describeClients(clients,copy,opts.clients!==undefined);
    console.log('\n官方 Skill（不自动安装或升级工具）');
    for (const message of messages) console.log('  '+message);
  }
  if (cmd==='doctor') {
    console.log('\n可选工具（只检查本机路径）');
    for (const [purpose,command] of Object.entries(manifest.tools)) {
      const found = command==='dbx-mcp' ? findDbx() : executable(command);
      console.log((found?'已定位':'按需补装')+'  '+purpose+' · '+command);
    }
    if (stat(local('AGENTS.md'))) console.log('注意主目录存在 AGENTS.md，可能重复注入。');
    const items=changes(plan,previous);
    describe(items);
    const partial=upgrading && !migrated;
    if (items.length || partial) {
      process.exitCode=2;
      if (!partial && items.some(item=>item.conflict)) console.log('先核对需确认的路径，不要覆盖个人或公司配置。');
      else console.log(nextStep(opts,clients,partial));
    }
    return;
  }
  if (cmd==='backup') {
    const items=[];
    for (const rel of officialPaths()) {
      if (!old.officialLinks?.[rel]) continue;
      const file=local(rel);
      if (stat(file)?.isSymbolicLink() && 'link:'+fs.readlinkSync(file)===old.officialLinks[rel]) {
        items.push({name:rel,before:old.officialLinks[rel],after:old.officialLinks[rel]});
      }
    }
    for (const [name,entry] of plan) {
      if (entry?.official || old.officialLinks?.[name]) continue;
      const before=fingerprint(existing(local(name)));
      items.push({name,before,after:before});
    }
    return saveBundle(items,plan,false);
  }
  console.log('\n本机变更');
  if (cmd==='update' && !old.version) throw Error('首次使用请运行 install');
  applyPlan(plan,previous,opts);
  if (opts.apply) {
    console.log('新建本地会话检查 feature-delivery。客户端未识别时，启动一次后重新安装。');
    if (clients.includes('claude')) console.log('Claude Code 可用 /skills 核对。Desktop 请选本地 Code 会话。');
  }
}
