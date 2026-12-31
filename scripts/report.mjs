import { findDbx } from '../skills/redis-inspection/scripts/dbx-stdio.mjs';
import { clientWarnings } from './clients.mjs';
import { local, manifest, stat } from './layout.mjs';
import { executable } from './official.mjs';

function mark(icon,color,stream=process.stdout) {
  if (!stream.isTTY || process.env.TERM==='dumb' || 'NO_COLOR' in process.env) return icon;
  return '\x1b['+color+'m'+icon+'\x1b[0m';
}

export function printError(message) {
  console.error(mark('✗',31,process.stderr)+' '+message);
}

export const ok = text => console.log('  '+mark('✓',32)+' '+text);
export const note = text => console.log('  '+mark('·',36)+' '+text);
export const warn = text => console.log('  '+mark('!',33)+' '+text);

function clientsSummary(clients,copy,opts,actions) {
  console.log('\n客户端入口（按目录识别）');
  let missing=false;
  for (const [key,client] of Object.entries(manifest.clients)) {
    const selected=clients.includes(key);
    const mode=client.skills ? (copy?'自有副本':'逐项链接') : '原生共享';
    const folder=client.skills ? client.dir+'/skills' : '.agents/skills';
    const labels=Object.values(client.entries).join(' / ');
    if (!selected && opts.clients===undefined) missing=true;
    const status=selected ? mode : opts.clients===undefined ? '未发现目录' : '未选择';
    note(labels+' · '+status);
    if (opts.verbose) note(Object.keys(client.entries).join(', ')+' · ~/'+client.dir+'/'+client.rules+' · ~/'+folder);
  }
  if (missing) actions.push('未发现配置目录的客户端请先启动一次，再重跑安装。不用的客户端可跳过。');
  actions.push(...clientWarnings(clients));
}

const toolHints = {
  git:process.platform==='win32'?'winget install --id Git.Git -e --source winget':'https://git-scm.com/downloads',
  rg:process.platform==='win32'?'winget install BurntSushi.ripgrep.MSVC':'brew install ripgrep',
  fnm:process.platform==='win32'?'winget install Schniz.fnm':'brew install fnm',
  pnpm:'已有项目优先指定版本，无约束时可用\n    npm install -g pnpm@latest',
  java:'按项目版本安装 JDK，核对 java -version 和 javac -version',
  python3:'仅 HTML 报告需要，查看 https://www.python.org/downloads/',
  curl:'按需安装 https://curl.se/download.html',
  'dbx-mcp':'Redis 需要 DBX 原生服务，查看 https://dbxio.com/cn/docs/mcp'
};

function toolSummary(verbose,actions) {
  let found=0;
  for (const [purpose,command] of Object.entries(manifest.tools)) {
    const file=command==='dbx-mcp'?findDbx():executable(command);
    if (file) {
      found++;
      if (verbose) ok(purpose+' · '+file);
    } else {
      const hint=process.platform==='linux' && ['rg','fnm'].includes(command)
        ? '用系统包管理器或上游安装指南补装' : toolHints[command];
      actions.push(purpose+' · 未定位 '+command+'\n    '+(hint || '按需补装'));
    }
  }
  note('其他工具已定位 '+found+'/'+Object.keys(manifest.tools).length+' · 仅检查路径');
}

export function summarize({old,clients,copy,opts,messages,notices,doctor}) {
  const actions=[...notices];
  console.log('Dev Kit '+manifest.version+' · 本机 '+(old.version || '尚未安装')+' · '+process.platform+' '+process.version);
  note('自有 Skill '+Object.keys(manifest.skills).length+' 项 · ~/.agents/skills');
  clientsSummary(clients,copy,opts,actions);
  console.log('\n官方 Skill');
  const show={warn,ok,info:note};
  for (const {name,label,text,action,level} of messages) {
    show[level](label+' · '+text.trim());
    if (action) actions.push(label+' · '+action);
    if (opts.verbose) {
      const bin=executable(manifest.officialSkills[name].command);
      note((bin || '命令未定位')+' · ~/.agents/skills/'+name);
    }
  }
  if (doctor) toolSummary(opts.verbose,actions);
  if (stat(local('AGENTS.md'))) actions.push('主目录存在 AGENTS.md，请核对是否重复加载。');
  return actions;
}

export function describeChanges(items,opts,actions=[],restore=false) {
  const verbose=restore || opts.verbose;
  const adopt=opts.adopt;
  console.log(restore?'\n恢复计划':'\n变更计划');
  const conflicts=items.filter(item=>item.conflict);
  if (items.length) {
    const links=items.filter(item=>item.after?.startsWith('link:')).length;
    const retired=items.filter(item=>item.after===null).length;
    note('链接 '+links+' · 文件或副本 '+(items.length-links-retired)+' · 移入备份 '+retired+(adopt?' · 拟接管 ':' · 需确认 ')+conflicts.length);
    for (const item of items) {
      if (item.conflict) {
        if (adopt) warn('拟接管 · '+(item.after===null?'移入备份':'更新')+' · '+item.name);
        continue;
      }
      if (verbose || item.after===null) {
        const op=item.after===null?'移入备份':item.before===null?'新增':'更新';
        note(op+'  '+item.name);
      }
    }
    if (!verbose) note('加 --verbose 查看全部变更路径');
  } else ok(restore?'受管入口与备份一致':'受管入口与安装源一致');
  console.log('\n需要手动处理');
  if (!adopt) for (const item of conflicts) warn('需确认归属 · '+(item.after===null?'移入备份':'更新')+' · '+item.name);
  for (const action of new Set(actions)) warn(action);
  if ((!conflicts.length || adopt) && !actions.length) ok('无');
  if (actions.length) note('可选工具按需补装，完成后重跑 doctor。详见 docs/installation.md。');
}

export function completed(count) {
  ok('已写入并核对 '+count+' 项。');
}
