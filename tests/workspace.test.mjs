import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const root = fileURLToPath(new URL('../', import.meta.url));
const baseTmp = fs.realpathSync(os.tmpdir());

function withTempWorkspace(fn) {
  const dir = fs.mkdtempSync(path.join(baseTmp, 'devkit-ws-'));
  try {
    fn(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

function runWorkspace(wsDir, args) {
  const env = { ...process.env, AI_WORKSPACE_DIR: wsDir };
  return spawnSync(process.execPath, ['devkit.mjs', 'workspace', ...args], {
    cwd: root,
    env,
    encoding: 'utf8',
    timeout: 10000,
  });
}

function writeFile(filePath, content) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, content, 'utf8');
}

test('create 支持 default(light)、bug、full 三档骨架，并拒绝非法 kind', () => {
  withTempWorkspace(ws => {
    const rLight = runWorkspace(ws, ['create', 'feat-a', '--title', '需求A', '--repos', 'web']);
    assert.equal(rLight.status, 0, rLight.stderr);
    const lightTask = fs.readFileSync(path.join(ws, 'tasks', rLight.stdout.split('\n')[0].split('/').slice(-2, -1)[0], 'TASK.md'), 'utf8');
    assert.match(lightTask, /## 目标与关键决定/);
    assert.match(lightTask, /## 分支与基线/);
    assert.match(lightTask, /## 验收点与当前状态/);
    assert.match(lightTask, /status: working/);

    const rBug = runWorkspace(ws, ['create', 'prod-dup', '--title', '线上重复', '--repos', 'svc', '--kind', 'bug']);
    assert.equal(rBug.status, 0, rBug.stderr);
    const bugTask = fs.readFileSync(rBug.stdout.split('\n')[0], 'utf8');
    assert.match(bugTask, /## 现象与根因/);
    assert.match(bugTask, /## 最小修法与影响范围/);
    assert.match(bugTask, /## 回归验证与知识沉淀/);

    const rFull = runWorkspace(ws, ['create', 'refactor-x', '--title', '跨仓改造', '--repos', 'web,svc', '--kind', 'full']);
    assert.equal(rFull.status, 0, rFull.stderr);
    const fullTask = fs.readFileSync(rFull.stdout.split('\n')[0], 'utf8');
    assert.match(fullTask, /## 目标与边界/);
    assert.match(fullTask, /## 决定与否决理由/);
    assert.match(fullTask, /## 各仓基线与当前断点/);
    assert.match(fullTask, /## 验收场景与证据/);
    assert.match(fullTask, /## 审查与收口沉淀/);

    const rBad = runWorkspace(ws, ['create', 'bad-kind', '--title', '错误类型', '--kind', 'invalid']);
    assert.notEqual(rBad.status, 0);
    assert.match(rBad.stderr, /--kind/);

    assert.equal(fs.existsSync(path.join(ws, 'BOARD.html')), true);
  });
});

test('search 在空工作区保持纯只读，不创建目录或文件', () => {
  withTempWorkspace(parent => {
    const emptyWs = path.join(parent, 'nonexistent');
    const r = runWorkspace(emptyWs, ['search', '回调']);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /未找到匹配记录/);
    assert.equal(fs.existsSync(emptyWs), false);

    const rJson = runWorkspace(emptyWs, ['search', '回调', '--json']);
    assert.equal(rJson.status, 0, rJson.stderr);
    const data = JSON.parse(rJson.stdout);
    assert.equal(data.totalHits, 0);
    assert.equal(data.returned, 0);
    assert.equal(data.truncated, false);
    assert.equal(fs.existsSync(emptyWs), false);
  });
});

test('search 支持多词检索与精确编号边界（P0-3 不误中 P0-30）', () => {
  withTempWorkspace(ws => {
    writeFile(path.join(ws, 'knowledge/domains/rule-a.md'), [
      '---',
      'title: 编号P0-3回调规则',
      '---',
      '# 回调幂等',
      '针对 P0-3 场景，回调重试必须携带幂等键，避免重复入账。',
    ].join('\n'));
    writeFile(path.join(ws, 'knowledge/domains/rule-b.md'), [
      '---',
      'title: 编号P0-30导出规则',
      '---',
      '# 导出规则',
      '针对 P0-30 场景，异步回调生成导出文件。',
    ].join('\n'));

    const rId = runWorkspace(ws, ['search', 'P0-3', '--json']);
    assert.equal(rId.status, 0, rId.stderr);
    const idData = JSON.parse(rId.stdout);
    assert.equal(idData.totalHits, 1);
    assert.equal(idData.hits[0].path, 'knowledge/domains/rule-a.md');

    const rMulti = runWorkspace(ws, ['search', '回调 幂等键', '--json']);
    assert.equal(rMulti.status, 0, rMulti.stderr);
    const multiData = JSON.parse(rMulti.stdout);
    assert.equal(multiData.hits[0].path, 'knowledge/domains/rule-a.md');
    assert.deepEqual(multiData.hits[0].matchedTerms.sort(), ['回调', '幂等键'].sort());
  });
});

test('search 支持 scope、history 开关，并跳过 INDEX.md 与软链接', () => {
  withTempWorkspace(ws => {
    writeFile(path.join(ws, 'knowledge/INDEX.md'), '| 文档 |\n| 特殊锚词 |');
    writeFile(path.join(ws, 'knowledge/projects/app.md'), '# 应用\n包含 特殊锚词 与 结算 说明');
    writeFile(path.join(ws, 'tasks/20261201-active/TASK.md'), '---\ntitle: 活动结算\nstatus: working\nrepos: "svc"\n---\n# 细节\n正在处理 特殊锚词');
    writeFile(path.join(ws, 'archive/2026-11/20261101-old/TASK.md'), '---\ntitle: 归档结算\nstatus: done\n---\n# 细节\n历史 特殊锚词');

    const outside = path.join(ws, 'outside-secret.md');
    writeFile(outside, '# 外部文件\n包含 特殊锚词');
    fs.symlinkSync(outside, path.join(ws, 'knowledge/linked.md'));

    const rKnowledge = runWorkspace(ws, ['search', '特殊锚词', '--scope', 'knowledge', '--json']);
    assert.equal(rKnowledge.status, 0, rKnowledge.stderr);
    const kPaths = JSON.parse(rKnowledge.stdout).hits.map(h => h.path);
    assert.deepEqual(kPaths, ['knowledge/projects/app.md']);

    const rTasks = runWorkspace(ws, ['search', '特殊锚词', '--scope', 'tasks', '--json']);
    assert.equal(rTasks.status, 0, rTasks.stderr);
    assert.deepEqual(JSON.parse(rTasks.stdout).hits.map(h => h.path), ['tasks/20261201-active/TASK.md']);

    const rHistory = runWorkspace(ws, ['search', '特殊锚词', '--scope', 'tasks', '--history', '--json']);
    assert.equal(rHistory.status, 0, rHistory.stderr);
    const hPaths = JSON.parse(rHistory.stdout).hits.map(h => h.path).sort();
    assert.deepEqual(hPaths, ['archive/2026-11/20261101-old/TASK.md', 'tasks/20261201-active/TASK.md']);
  });
});

test('search 正确处理 superseded_by 替代链、循环、缺失与越界路径', () => {
  withTempWorkspace(ws => {
    writeFile(path.join(ws, 'knowledge/domains/retry-v1.md'), [
      '---',
      'title: 旧重试策略',
      'status: superseded',
      'superseded_by: domains/retry-v2.md',
      '---',
      '# 重试策略',
      '旧规则：重试三次。',
    ].join('\n'));
    writeFile(path.join(ws, 'knowledge/domains/retry-v2.md'), [
      '---',
      'title: 过渡重试策略',
      'status: superseded',
      'superseded_by: knowledge/domains/retry-v3.md',
      '---',
      '# 重试策略',
      '过渡规则。',
    ].join('\n'));
    writeFile(path.join(ws, 'knowledge/domains/retry-v3.md'), [
      '---',
      'title: 现行重试策略',
      '---',
      '# 重试策略',
      '现行规则：仅幂等回调最多重试四次。',
    ].join('\n'));

    writeFile(path.join(ws, 'knowledge/domains/cycle-a.md'), '---\ntitle: 循环A\nstatus: superseded\nsuperseded_by: domains/cycle-b.md\n---\n循环词');
    writeFile(path.join(ws, 'knowledge/domains/cycle-b.md'), '---\ntitle: 循环B\nstatus: superseded\nsuperseded_by: domains/cycle-a.md\n---\n循环词');

    writeFile(path.join(ws, 'knowledge/domains/missing.md'), '---\ntitle: 缺失目标\nstatus: superseded\nsuperseded_by: domains/not-exist.md\n---\n缺失词');
    writeFile(path.join(ws, 'knowledge/domains/escape.md'), '---\ntitle: 越界目标\nstatus: superseded\nsuperseded_by: ../tasks/a/TASK.md\n---\n越界词');

    const rRetry = runWorkspace(ws, ['search', '重试', '--json']);
    assert.equal(rRetry.status, 0, rRetry.stderr);
    const retryData = JSON.parse(rRetry.stdout);
    assert.equal(retryData.hits[0].path, 'knowledge/domains/retry-v3.md');
    const v1 = retryData.hits.find(h => h.path === 'knowledge/domains/retry-v1.md');
    assert.equal(v1.superseded, true);
    assert.equal(v1.supersededBy, 'knowledge/domains/retry-v3.md');
    assert.equal(v1.successorTitle, '现行重试策略');

    const rRetryText = runWorkspace(ws, ['search', '重试']);
    assert.equal(rRetryText.status, 0, rRetryText.stderr);
    assert.match(rRetryText.stdout, /已替代 → knowledge\/domains\/retry-v3\.md/);

    const rCycle = JSON.parse(runWorkspace(ws, ['search', '循环词', '--json']).stdout);
    assert.equal(rCycle.hits[0].lineageIssue, 'cycle');

    const rMissing = JSON.parse(runWorkspace(ws, ['search', '缺失词', '--json']).stdout);
    assert.equal(rMissing.hits[0].lineageIssue, 'missing');

    const rEscape = JSON.parse(runWorkspace(ws, ['search', '越界词', '--json']).stdout);
    assert.equal(rEscape.hits[0].lineageIssue, 'missing');
  });
});

test('search 严格遵守 --max-chars 预算并标记 truncated', () => {
  withTempWorkspace(ws => {
    const longBody = '预算关键词 '.repeat(120);
    for (let i = 1; i <= 6; i++) {
      writeFile(path.join(ws, `knowledge/domains/doc-${i}.md`), `# 文档${i}\n${longBody}`);
    }
    const rJson = runWorkspace(ws, ['search', '预算关键词', '--limit', '10', '--max-chars', '500', '--json']);
    assert.equal(rJson.status, 0, rJson.stderr);
    const data = JSON.parse(rJson.stdout);
    assert.equal(data.totalHits, 6);
    assert.equal(data.truncated, true);
    assert.ok(data.returned < data.totalHits);

    const rText = runWorkspace(ws, ['search', '预算关键词', '--limit', '10', '--max-chars', '500']);
    assert.equal(rText.status, 0, rText.stderr);
    assert.ok(rText.stdout.trimEnd().length <= 500);
    assert.match(rText.stdout, /另有 \d+ 条未展示/);
  });
});

test('list / show / board / archive 基础流程回归', () => {
  withTempWorkspace(ws => {
    const rCreate = runWorkspace(ws, ['create', 'reg-demo', '--title', '回归演示', '--repos', 'web']);
    assert.equal(rCreate.status, 0, rCreate.stderr);
    const taskFile = rCreate.stdout.split('\n')[0];
    const id = path.basename(path.dirname(taskFile));

    const rList = runWorkspace(ws, ['list']);
    assert.equal(rList.status, 0, rList.stderr);
    assert.match(rList.stdout, /回归演示/);

    const rShow = runWorkspace(ws, ['show', id]);
    assert.equal(rShow.status, 0, rShow.stderr);
    assert.match(rShow.stdout, /## 目标与关键决定/);

    // 标为 done 后允许归档
    const raw = fs.readFileSync(taskFile, 'utf8').replace('status: working', 'status: done');
    fs.writeFileSync(taskFile, raw, 'utf8');
    const rArchive = runWorkspace(ws, ['archive', id]);
    assert.equal(rArchive.status, 0, rArchive.stderr);

    const rHistory = runWorkspace(ws, ['list', '--history']);
    assert.equal(rHistory.status, 0, rHistory.stderr);
    assert.match(rHistory.stdout, /回归演示/);
  });
});
