#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { manage } from './scripts/install.mjs';

const help = `Dev Kit  ·  本机开发能力与任务管理
  node devkit.mjs doctor                 检查配置、工具与官方 Skill（不联网）
  node devkit.mjs install                预览首次安装
  node devkit.mjs update                 预览更新及旧入口迁移
  node devkit.mjs backup                 备份受管文件与入口
  node devkit.mjs restore <备份ID>       预览恢复
  node devkit.mjs redis --help          查看 DBX Redis 命令用法
  node devkit.mjs workspace help         任务、历史与本机看板
  --apply            执行安装、更新或恢复，并自动备份
  --adopt            接管预览中标出的冲突，事先核对
  --clients a,b      指定 codex,claude,antigravity,dsh，默认按已有目录识别
  --copy             自有技能用副本，官方入口仅检查，Windows 默认开启`;

async function main() {
  if (process.argv[2]==='redis') {
    process.argv.splice(2,1);
    await import('./skills/redis-inspection/scripts/redis.mjs');
    return;
  }
  if (process.argv[2]==='workspace') {
    process.argv.splice(2,1);
    await import('./skills/task-workspace/scripts/workflow.mjs');
    return;
  }
  const {positionals:[command,id,...extra],values}=parseArgs({
    allowPositionals:true,options:{
      apply:{type:'boolean'},adopt:{type:'boolean'},copy:{type:'boolean'},
      clients:{type:'string'},help:{type:'boolean',short:'h'}
    }
  });
  if (!command || command==='help' || values.help) return console.log(help);
  if (extra.length || (id && command!=='restore')) throw Error('参数多余，请查看 --help');
  if (!['install','update','doctor','backup','restore'].includes(command)) throw Error('未知命令，请查看 --help');
  manage(command,id,values);
}

try { await main(); } catch (error) {
  console.error(error.message);
  process.exitCode=1;
}
