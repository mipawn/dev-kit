#!/usr/bin/env node
// 仅读取项目入口，不执行仓库脚本或读取凭据。
import fs from 'node:fs';
import path from 'node:path';
import { workspace } from './workspace.mjs';
import { spawnSync } from 'node:child_process';

const root = workspace();
const indexFile = path.join(root, 'knowledge/INDEX.md');
const args = process.argv.slice(2).filter(arg => arg !== '--no-git');
const skipGit = process.argv.includes('--no-git');
const entries = ['pnpm-lock.yaml', 'yarn.lock', 'package-lock.json', '.nvmrc', '.node-version',
  'tsconfig.json', 'webpack.config.js', 'vite.config.ts', 'gradlew', 'build.gradle',
  'build.gradle.kts', 'settings.gradle', 'settings.gradle.kts', 'mvnw', 'pom.xml',
  'Cargo.toml', 'src-tauri', 'AGENTS.md', 'AGENTS.override.md', 'CLAUDE.md'];

function git(dir, ...args) {
  if (skipGit) return '';
  const result = spawnSync('git', ['--no-optional-locks', '-c', 'core.fsmonitor=false', '-C', dir, ...args],
    { encoding: 'utf8', timeout: 3000 });
  return result.status === 0 ? result.stdout.trimEnd() : '';
}

function readManifest(dir) {
  const file = path.join(dir, 'package.json');
  if (!fs.existsSync(file)) return {};
  const pkg = JSON.parse(fs.readFileSync(file, 'utf8'));
  const deps = { ...pkg.devDependencies, ...pkg.dependencies };
  const versions = {};
  for (const name of ['react', 'react-dom', 'antd', 'webpack', 'vite', 'typescript', 'umi']) {
    const value = deps[name];
    if (value) versions[name] = /^[~^v0-9.*<>= |+-]+$/.test(value) ? value : '另查锁文件';
  }
  return {
    package: pkg.name, node: pkg.engines?.node, packageManager: pkg.packageManager?.split('+')[0],
    declared: versions, commands: Object.keys(pkg.scripts || {}).filter(k => /^(start|dev|build|test|lint|typecheck)(:|$)/.test(k)).slice(0, 15)
  };
}

function inspect(input, rows) {
  const dir = fs.realpathSync(input);
  if (!fs.statSync(dir).isDirectory()) throw new Error('需要仓库或模块目录');
  const repo = git(dir, 'rev-parse', '--show-toplevel');
  const status = repo && spawnSync('git', ['--no-optional-locks', '-c', 'core.fsmonitor=false', '-C', repo,
    'status', '--porcelain=v1', '-z', '--untracked-files=normal', '--no-renames', '--ignore-submodules=all'],
    { encoding: 'utf8', timeout: 4500 });
  const changes = status?.status === 0 ? status.stdout.split('\0').filter(Boolean) : null;
  const names = new Set([path.basename(dir), path.basename(repo || dir)]);
  const matches = rows.filter(line => line.startsWith('| `') &&
    [...names].some(name => line.split('|')[3]?.includes('`' + name + '`')));
  return {
    dir, repo: repo || null, branch: git(dir, 'branch', '--show-current') || null,
    head: git(dir, 'rev-parse', '--short', 'HEAD') || null,
    changes: changes && {
      staged: changes.filter(row => ![' ', '?'].includes(row[0])).length,
      unstaged: changes.filter(row => ![' ', '?'].includes(row[1])).length,
      untrackedEntries: changes.filter(row => row.startsWith('??')).length,
    },
    entries: entries.filter(name => fs.existsSync(path.join(dir, name))),
    ...readManifest(dir), knowledge: matches.slice(0, 4), hits: matches.length
  };
}

if (args.includes('--help')) {
  console.log('node inspect.mjs [--no-git] [仓库或模块目录...]  默认当前目录。依赖为声明范围，实际版本看锁文件。');
} else {
  const rows = fs.existsSync(indexFile) ? fs.readFileSync(indexFile, 'utf8').split(/\r?\n/) : [];
  for (const dir of args.length ? args : ['.']) {
    try {
      console.log(JSON.stringify(inspect(dir, rows), null, 2));
    } catch (error) {
      console.error(dir, error.code || '无法读取目录或解析项目清单');
      process.exitCode = 1;
    }
  }
}
