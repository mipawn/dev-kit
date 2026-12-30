#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { stat, workspace } from './workspace.mjs';
import { formatSearchResult, searchWorkspace } from './search.mjs';
import { parseArgs } from 'node:util';
import { randomUUID } from 'node:crypto';

const root = workspace();
const active = path.join(root, 'tasks');
const archive = path.join(root, 'archive');
const board = path.join(root, 'BOARD.html');
const labels = { decision:'待决策', blocked:'受阻', acceptance:'待验收', review:'待审查', working:'进行中', done:'已完成' };
const read = file => fs.readFileSync(file, 'utf8');
const date = () => new Date().toLocaleDateString('sv-SE');

function directories(dir) {
  if (!stat(dir)) return [];
  if (!stat(dir).isDirectory()) throw Error('需要本地目录 ' + dir);
  return fs.readdirSync(dir, {withFileTypes:true}).filter(d => d.isDirectory() && !d.name.startsWith('.'))
    .map(d => path.join(dir, d.name));
}

function setup() {
  for (const folder of [root, active, archive, ...['knowledge','knowledge/projects','knowledge/domains'].map(f => path.join(root,f))]) {
    if (stat(folder) && !stat(folder).isDirectory()) throw Error('工作区目录异常 ' + folder);
    fs.mkdirSync(folder, {recursive:true, mode:0o700});
  }
  const file = path.join(root, 'knowledge/INDEX.md');
  if (!stat(file)) fs.writeFileSync(file, '# 本机知识索引\n\n| 文档 | 类型 | 关联仓库 | 一句话说明 | 更新时间 |\n|---|---|---|---|---|\n',{flag:'wx', mode:0o600});
}

// 只解析用于展示的单行字段，正文始终由人和 AI 维护。
function parse(raw) {
  const fields = {};
  const header = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(raw)?.[1] || '';
  for (const row of header.split(/\r?\n/)) {
    const pair = /^(title|repos|next|next_action|status|stage):\s*(.*)$/.exec(row);
    if (!pair) continue;
    let value = pair[2].trim();
    if (value.startsWith('"')) {
      try { value = JSON.parse(value); } catch { /* 保留手写原文 */ }
    }
    fields[pair[1]] = value;
  }
  return fields;
}

function taskAt(dir) {
  const current = path.join(dir, 'TASK.md');
  const legacy = !stat(current);
  const file = legacy ? path.join(dir, 'status.md') : current;
  const info = stat(file);
  if (!info?.isFile()) return null;
  const raw = read(file);
  const meta = parse(raw);
  let status = meta.status;
  if (legacy) status = meta.stage === 'DONE' ? 'done' : meta.stage === 'UAT' ? 'acceptance'
    : meta.status === 'waiting' ? 'decision' : meta.stage === 'CR' ? 'review' : 'working';
  const issue = !Object.hasOwn(labels,status) || !meta.title;
  const id = path.basename(dir);
  const repos = legacy && !meta.repos
    ? [...raw.split('\n---\n')[0].matchAll(/^\s+- "([^"]+)"$/gm)].map(m=>m[1]).join(', ')
    : meta.repos || '';
  return {id, file, legacy, title:meta.title || id, repos, status:issue ? 'blocked' : status,
    next:issue ? '请检查 TASK.md 的 title 与 status' : meta.next || meta.next_action || '',
    updated:info.mtimeMs, raw};
}

function tasks(history = false) {
  const dirs = history ? directories(archive).flatMap(directories) : directories(active);
  return dirs.map(taskAt).filter(Boolean).sort((a,b)=>b.updated-a.updated);
}

function find(query, history) {
  if (!query) throw Error('指定任务 ID 或唯一关键词');
  const all = tasks(history);
  const exact = all.find(t => t.id === query);
  if (exact) return exact;
  const hits = all.filter(t => (t.id + ' ' + t.title).toLowerCase().includes(query.toLowerCase()));
  if (hits.length !== 1) throw Error(hits.length ? '匹配多个任务，请指定 ID' : '未找到任务');
  return hits[0];
}

function checkBoard() {
  if (stat(board) && (!stat(board).isFile() ||
      !/<title>(开发工作台 · Dev Kit|工作流实时看板 · dev-workflow)<\/title>/.test(read(board)))) {
    throw Error('已存在其他 BOARD.html，请先核实');
  }
}

function refresh() {
  const list = tasks();
  const data = JSON.stringify({labels, tasks:list.map(({file,...t})=>t), generated:Date.now()}).replaceAll('<','\\u003c');
  const html = read(new URL('./board.html',import.meta.url)).replace('__BOARD_DATA__',()=>data);
  const tmp = board + '.' + randomUUID();
  fs.writeFileSync(tmp,html,{flag:'wx',mode:0o600});
  fs.renameSync(tmp,board);
  console.log(board);
}

const TASK_TEMPLATES = {
  light: {
    next: '核对目标、基线与关键约束',
    sections: ['## 目标与关键决定', '## 分支与基线', '## 验收点与当前状态'],
  },
  bug: {
    next: '核对版本、线上现象与首个差异边界',
    sections: ['## 现象与根因', '## 最小修法与影响范围', '## 回归验证与知识沉淀'],
  },
  full: {
    next: '核对目标、当前基线和关键约束',
    sections: ['## 目标与边界', '## 决定与否决理由', '## 各仓基线与当前断点', '## 验收场景与证据', '## 审查与收口沉淀'],
  },
};

function create(slug, {title = slug, repos = '', kind = 'light'}) {
  if (!slug || !/^[a-z0-9][a-z0-9_-]*$/i.test(slug) || !title?.trim()) throw Error('使用英文、数字、短横线或下划线命名，标题不可空');
  if (!Object.hasOwn(TASK_TEMPLATES, kind)) throw Error('--kind 仅支持 light、bug 或 full');
  const template = TASK_TEMPLATES[kind];
  const id = date().replaceAll('-','') + '-' + slug;
  const dir = path.join(active,id);
  fs.mkdirSync(dir,{mode:0o700});
  const text = [
    '---',
    'title: '+JSON.stringify(title),
    'status: working',
    'repos: '+JSON.stringify(repos),
    'next: '+template.next,
    '---',
    '',
    ...template.sections.flatMap(section => [section, '']),
  ].join('\n');
  fs.writeFileSync(path.join(dir,'TASK.md'),text,{flag:'wx',mode:0o600});
  console.log(path.join(dir,'TASK.md'));
  refresh();
}

function finish(id) {
  const t = find(id,false);
  if (t.id !== id || t.legacy || t.status !== 'done') throw Error('只归档人工确认后标记 done 的 TASK.md，请给出完整 ID');
  const month = path.join(archive,date().slice(0,7));
  if (stat(month) && !stat(month).isDirectory()) throw Error('归档路径异常');
  fs.mkdirSync(month,{recursive:true,mode:0o700});
  const dest = path.join(month,id);
  if (stat(dest)) throw Error('同名归档已存在');
  fs.renameSync(path.dirname(t.file),dest);
  console.log(dest);
  refresh();
}

function main() {
  const {positionals, values} = parseArgs({allowPositionals:true,options:{
    title:{type:'string'},repos:{type:'string'},kind:{type:'string'},
    scope:{type:'string'},limit:{type:'string'},'max-chars':{type:'string'},
    json:{type:'boolean'},history:{type:'boolean'},help:{type:'boolean',short:'h'}
  }});
  const [cmd='list', id] = positionals;
  if (values.help || cmd === 'help') {
    console.log('create <slug> [--title 名称] [--repos a,b] [--kind light|bug|full]  |  list [--history]  |  show <ID或关键词> [--history]  |  search <关键词...> [--scope all|knowledge|tasks] [--history] [--limit N] [--max-chars N] [--json]  |  board  |  archive <完整ID>');
    return;
  }
  if (cmd === 'search') {
    const query = positionals.slice(1).join(' ').trim();
    const result = searchWorkspace(root, query, {
      scope: values.scope,
      history: values.history,
      limit: values.limit,
      maxChars: values['max-chars'],
    });
    if (values.json) console.log(JSON.stringify(result, null, 2));
    else console.log(formatSearchResult(result));
    return;
  }
  if (cmd === 'show') {
    const t = find(id,values.history);
    console.log(t.file, t.legacy ? '（旧记录，恢复前复核）' : '', '\n'+t.raw);
    return;
  }
  if (cmd === 'list') {
    const rows = tasks(values.history);
    for (const t of rows) console.log([t.id,labels[t.status],t.title,t.next,new Date(t.updated).toLocaleString()].join(' · '));
    if (!rows.length) console.log('暂无任务');
    return;
  }
  if (!['board','create','archive'].includes(cmd) || values.history) throw Error('不支持该命令组合，请用 help');
  checkBoard();
  setup();
  if (cmd === 'create') return create(id,values);
  if (cmd === 'archive') return finish(id);
  refresh();
}

try { main(); } catch (error) { console.error(error.message); process.exitCode = 1; }
