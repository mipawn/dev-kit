import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const root = fileURLToPath(new URL('../', import.meta.url));
const baseTmp = fs.realpathSync(os.tmpdir());

const sha256 = content => crypto.createHash('sha256').update(content).digest('hex');

function writeFile(filePath, content, mode = 0o644) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, content, { encoding: 'utf8', mode });
}

function writeExec(filePath, script) {
  writeFile(filePath, `#!/usr/bin/env node\n${script}\n`, 0o755);
}

function writeBunPkg(home, pkg, version, skillName, skillBody) {
  const pkgDir = path.join(home, '.bun/install/global/node_modules', ...pkg.split('/'));
  writeFile(path.join(pkgDir, 'package.json'), JSON.stringify({ name: pkg, version }, null, 2));
  if (skillName && skillBody) {
    writeFile(path.join(pkgDir, 'skills', skillName, 'SKILL.md'), skillBody);
    writeFile(path.join(pkgDir, 'skills', skillName, 'references', 'guide.md'), `# ${skillName} ${version}\n`);
  }
}

async function withEnv(fn) {
  const home = fs.mkdtempSync(path.join(baseTmp, 'devkit-upgrade-'));
  const binDir = path.join(home, 'bin');
  const logFile = path.join(home, 'calls.log');
  fs.mkdirSync(binDir, { recursive: true });
  const state = {
    npmVersions: {
      '@playwright/cli': '0.2.0',
      'chrome-devtools-mcp': '1.2.0',
      '@dbx-app/cli': '0.5.0',
      'apifox-cli': '2.3.0',
    },
    remoteDevKitVersion: '9.9.9',
    apifoxRemoteSkill: '---\nname: apifox-cli\n---\n# Remote Apifox v2\n',
    apifoxDigestOverride: null,
  };
  let baseUrl = '';
  const server = http.createServer((req, res) => {
    const reqPath = decodeURIComponent(req.url.split('?')[0]);
    if (reqPath === '/devkit/package.json') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ version: state.remoteDevKitVersion }));
      return;
    }
    if (reqPath.startsWith('/npm/') && reqPath.endsWith('/latest')) {
      const pkg = reqPath.slice('/npm/'.length, -'/latest'.length);
      const version = state.npmVersions[pkg];
      if (!version) {
        res.writeHead(404);
        res.end('not found');
        return;
      }
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ version }));
      return;
    }
    if (reqPath === '/apifox/index.json') {
      const digest = state.apifoxDigestOverride || `sha256:${sha256(state.apifoxRemoteSkill)}`;
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({
        skills: [{
          name: 'apifox-cli',
          type: 'skill-md',
          url: `${baseUrl}/apifox/SKILL.md`,
          digest,
        }],
      }));
      return;
    }
    if (reqPath === '/apifox/SKILL.md') {
      res.writeHead(200, { 'content-type': 'text/markdown; charset=utf-8' });
      res.end(state.apifoxRemoteSkill);
      return;
    }
    res.writeHead(404);
    res.end('not found');
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
  try {
    await fn({ home, binDir, logFile, state, baseUrl });
  } finally {
    await new Promise(resolve => server.close(resolve));
    fs.rmSync(home, { recursive: true, force: true });
  }
}

function runDevkit(home, binDir, baseUrl, args) {
  return spawnSync(process.execPath, ['devkit.mjs', ...args], {
    cwd: root,
    env: {
      ...process.env,
      HOME: home,
      USERPROFILE: home,
      PATH: `${binDir}${path.delimiter}${process.env.PATH || ''}`,
      NO_COLOR: '1',
      DEVKIT_NPM_REGISTRY: `${baseUrl}/npm`,
      DEVKIT_REMOTE_PACKAGE_URL: `${baseUrl}/devkit/package.json`,
      DEVKIT_APIFOX_INDEX_URL: `${baseUrl}/apifox/index.json`,
    },
    encoding: 'utf8',
    timeout: 15000,
  });
}

function setupFakeTools(home, binDir, logFile, { dbxStatus = 'outdated', copyMode = false } = {}) {
  const dbxStateFile = path.join(home, '.dbx-status.json');
  writeFile(dbxStateFile, JSON.stringify({
    status: dbxStatus,
    bundledVersion: '1.1.0',
    installedVersion: dbxStatus === 'up_to_date' ? '1.1.0' : '1.0.0',
    managed: true,
  }));

  writeBunPkg(home, '@playwright/cli', '0.1.0', 'playwright-cli', '---\nname: playwright-cli\n---\n# PW v1\n');
  writeBunPkg(home, 'chrome-devtools-mcp', '1.1.0', 'chrome-devtools-cli', '---\nname: chrome-devtools-cli\n---\n# CDT v1\n');
  writeBunPkg(home, '@dbx-app/cli', '0.4.0');
  writeBunPkg(home, 'apifox-cli', '2.3.0');

  writeFile(path.join(home, '.agents/skills/apifox-cli/SKILL.md'), '---\nname: apifox-cli\n---\n# Old Apifox v1\n');
  writeFile(path.join(home, '.agents/skills/dbx/SKILL.md'), '---\nname: dbx\n---\n# DBX\n');
  if (copyMode) {
    writeFile(path.join(home, '.agents/skills/playwright-cli/SKILL.md'), '---\nname: playwright-cli\n---\n# PW v1\n');
    writeFile(path.join(home, '.claude/skills/playwright-cli/SKILL.md'), '---\nname: playwright-cli\n---\n# PW v1\n');
    writeFile(path.join(home, '.agents/dev-kit.json'), JSON.stringify({
      format: 1,
      version: '2.7.0',
      clients: ['claude'],
      copy: true,
      hashes: {},
    }));
  } else {
    fs.symlinkSync(
      path.join(home, '.bun/install/global/node_modules/@playwright/cli/skills/playwright-cli'),
      path.join(home, '.agents/skills/playwright-cli')
    );
    fs.symlinkSync(
      path.join(home, '.bun/install/global/node_modules/chrome-devtools-mcp/skills/chrome-devtools-cli'),
      path.join(home, '.agents/skills/chrome-devtools-cli')
    );
  }

  const logLine = `fs.appendFileSync(${JSON.stringify(logFile)}, JSON.stringify(process.argv.slice(2)) + '\\n');`;
  writeExec(path.join(binDir, 'bun'), `
const fs = require('node:fs');
const path = require('node:path');
${logLine}
const args = process.argv.slice(2);
if (args[0] === 'add' && args[1] === '-g') {
  for (const spec of args.slice(2)) {
    const pkg = spec.replace(/@latest$/, '');
    const pkgDir = path.join(${JSON.stringify(home)}, '.bun/install/global/node_modules', ...pkg.split('/'));
    const next = {
      '@playwright/cli': '0.2.0',
      'chrome-devtools-mcp': '1.2.0',
      '@dbx-app/cli': '0.5.0',
      'apifox-cli': '2.3.0',
    }[pkg];
    fs.writeFileSync(path.join(pkgDir, 'package.json'), JSON.stringify({ name: pkg, version: next }, null, 2));
    if (pkg === '@playwright/cli') {
      fs.writeFileSync(path.join(pkgDir, 'skills/playwright-cli/SKILL.md'), '---\\nname: playwright-cli\\n---\\n# PW v2\\n');
    }
    if (pkg === 'chrome-devtools-mcp') {
      fs.writeFileSync(path.join(pkgDir, 'skills/chrome-devtools-cli/SKILL.md'), '---\\nname: chrome-devtools-cli\\n---\\n# CDT v2\\n');
    }
  }
}
`);
  writeExec(path.join(binDir, 'playwright-cli'), `console.log('0.1.0');`);
  writeExec(path.join(binDir, 'chrome-devtools'), `console.log('1.1.0');`);
  writeExec(path.join(binDir, 'apifox'), `console.log('2.3.0');`);
  writeExec(path.join(binDir, 'ego-browser'), `
const fs = require('node:fs');
${logLine}
if (process.argv[2] === '--version') console.log('ego-browser 0.6.6.28');
`);
  writeExec(path.join(binDir, 'dbx'), `
const fs = require('node:fs');
const args = process.argv.slice(2);
if (args[0] === '--version') { console.log('0.4.0'); process.exit(0); }
if (args[0] === 'agent' && args[1] === 'status') {
  console.log(fs.readFileSync(${JSON.stringify(dbxStateFile)}, 'utf8'));
  process.exit(0);
}
if (args[0] === 'agent' && args[1] === 'setup') {
  fs.appendFileSync(${JSON.stringify(logFile)}, JSON.stringify(['dbx', ...args]) + '\\n');
  fs.writeFileSync(${JSON.stringify(dbxStateFile)}, JSON.stringify({
    status: 'up_to_date',
    bundledVersion: '1.1.0',
    installedVersion: '1.1.0',
    managed: true,
  }));
  process.exit(0);
}
`);
}

test('manifest.json 统一使用 Bun 全局安装并为 playwright-cli 开启 link', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'), 'utf8'));
  assert.equal(manifest.officialSkills['playwright-cli'].link, true);
  assert.equal(manifest.officialSkills['chrome-devtools-cli'].link, true);
  assert.equal(manifest.officialSkills['playwright-cli'].install, 'bun add -g @playwright/cli@latest');
  assert.equal(manifest.officialSkills['chrome-devtools-cli'].install, 'bun add -g chrome-devtools-mcp@latest');
  assert.equal(manifest.officialSkills['dbx'].install, 'bun add -g @dbx-app/cli@latest');
  assert.equal(manifest.officialSkills['apifox-cli'].install, 'bun add -g apifox-cli@latest');
  assert.equal(manifest.officialSkills['dbx'].package, '@dbx-app/cli');
  assert.equal(manifest.officialSkills['apifox-cli'].package, 'apifox-cli');
  assert.match(manifest.officialSkills['apifox-cli'].skillIndex, /apifox\.com\/\.well-known\/agent-skills\/index\.json/);
});

test('packageSkill 只定位 ~/.bun/install/global/node_modules/<pkg>，忽略旧路径', async () => {
  await withEnv(async ({ home }) => {
    const legacyDir = path.join(home, '.local/share/codex-cli-tools/node_modules/@playwright/cli');
    writeFile(path.join(legacyDir, 'package.json'), JSON.stringify({ name: '@playwright/cli', version: '0.9.9' }));
    writeFile(path.join(legacyDir, 'skills/playwright-cli/SKILL.md'), '---\nname: playwright-cli\n---\n# Legacy\n');

    const checkCode = `
      import { packageSkill } from './scripts/official.mjs';
      console.log(JSON.stringify(packageSkill('@playwright/cli', 'playwright-cli') || null));
    `;
    const rMissing = spawnSync(process.execPath, ['--input-type=module', '-e', checkCode], {
      cwd: root,
      env: { ...process.env, HOME: home, USERPROFILE: home },
      encoding: 'utf8',
    });
    assert.equal(rMissing.status, 0, rMissing.stderr);
    assert.equal(JSON.parse(rMissing.stdout), null);

    writeBunPkg(home, '@playwright/cli', '0.1.27', 'playwright-cli', '---\nname: playwright-cli\n---\n# Bun\n');
    const rFound = spawnSync(process.execPath, ['--input-type=module', '-e', checkCode], {
      cwd: root,
      env: { ...process.env, HOME: home, USERPROFILE: home },
      encoding: 'utf8',
    });
    assert.equal(rFound.status, 0, rFound.stderr);
    const info = JSON.parse(rFound.stdout);
    assert.equal(info.version, '0.1.27');
    assert.ok(info.folder.includes(path.join('.bun', 'install', 'global', 'node_modules', '@playwright', 'cli')));
  });
});

test('upgrade 默认预览不执行写入，正确比对 npm/apifox/dev-kit 与 ego 提示', async () => {
  await withEnv(async ({ home, binDir, logFile, baseUrl }) => {
    setupFakeTools(home, binDir, logFile);
    const res = runDevkit(home, binDir, baseUrl, ['upgrade']);
    assert.equal(res.status, 0, res.stderr);
    assert.match(res.stdout, /发现新版本.*9\.9\.9/);
    assert.match(res.stdout, /bun add -g @playwright\/cli@latest chrome-devtools-mcp@latest @dbx-app\/cli@latest/);
    assert.doesNotMatch(res.stdout, /bun add -g.*apifox-cli@latest/);
    assert.match(res.stdout, /Apifox CLI · 本地 sha256 已过期/);
    assert.match(res.stdout, /ego-browser upgrade/);
    assert.match(res.stdout, /预览完成，添加 --apply 执行升级/);
    assert.equal(fs.existsSync(logFile), false);
    assert.match(fs.readFileSync(path.join(home, '.agents/skills/apifox-cli/SKILL.md'), 'utf8'), /Old Apifox v1/);
  });
});

test('upgrade --apply 执行单条 bun add -g、刷新非软链 Skill、提示重启 daemon 并重跑 doctor', async () => {
  await withEnv(async ({ home, binDir, logFile, state, baseUrl }) => {
    setupFakeTools(home, binDir, logFile);
    const res = runDevkit(home, binDir, baseUrl, ['upgrade', '--apply']);
    assert.equal(res.status === 0 || res.status === 2, true, `${res.stdout}\n${res.stderr}`);
    const calls = fs.readFileSync(logFile, 'utf8').trim().split('\n').map(line => JSON.parse(line));
    const bunCalls = calls.filter(args => args[0] === 'add' && args[1] === '-g');
    assert.equal(bunCalls.length, 1);
    assert.deepEqual(bunCalls[0], ['add', '-g', '@playwright/cli@latest', 'chrome-devtools-mcp@latest', '@dbx-app/cli@latest']);
    assert.ok(calls.some(args => args[0] === 'dbx' && args[1] === 'agent' && args[2] === 'setup'));
    assert.equal(calls.some(args => args[0] === 'upgrade'), false);
    assert.equal(fs.readFileSync(path.join(home, '.agents/skills/apifox-cli/SKILL.md'), 'utf8'), state.apifoxRemoteSkill);
    assert.match(res.stdout, /chrome-devtools stop && chrome-devtools start/);
    assert.match(res.stdout, /ego-browser upgrade/);
    assert.match(res.stdout, /重跑 doctor 验证六端入口/);
  });
});

test('upgrade --apply 在 --copy 模式下刷新随包副本，并在 apifox sha256 不匹配时拒绝写入', async () => {
  await withEnv(async ({ home, binDir, logFile, state, baseUrl }) => {
    setupFakeTools(home, binDir, logFile, { copyMode: true });
    state.apifoxDigestOverride = `sha256:${'0'.repeat(64)}`;
    const res = runDevkit(home, binDir, baseUrl, ['upgrade', '--apply', '--copy', '--clients', 'claude']);
    assert.equal(res.status, 1);
    assert.match(res.stderr, /校验失败/);
    assert.match(fs.readFileSync(path.join(home, '.agents/skills/apifox-cli/SKILL.md'), 'utf8'), /Old Apifox v1/);
  });

  await withEnv(async ({ home, binDir, logFile, baseUrl }) => {
    setupFakeTools(home, binDir, logFile, { copyMode: true, dbxStatus: 'up_to_date' });
    const res = runDevkit(home, binDir, baseUrl, ['upgrade', '--apply', '--copy', '--clients', 'claude']);
    assert.equal(res.status === 0 || res.status === 2, true, `${res.stdout}\n${res.stderr}`);
    assert.match(fs.readFileSync(path.join(home, '.agents/skills/playwright-cli/SKILL.md'), 'utf8'), /PW v2/);
    assert.match(fs.readFileSync(path.join(home, '.claude/skills/playwright-cli/SKILL.md'), 'utf8'), /PW v2/);
  });
});
