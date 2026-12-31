import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { selectedClients } from './clients.mjs';
import { manage } from './install.mjs';
import { hash, home, local, manifest, stateFile, stat } from './layout.mjs';
import { bunPackage, executable, manual, packageSkill } from './official.mjs';
import { note, ok, warn } from './report.mjs';

const REQUEST_TIMEOUT_MS = 10000;
const VERSION_TIMEOUT_MS = 5000;
const VERSION_PATTERN = /\b(\d+\.\d+\.\d+(?:\.\d+)?(?:-[0-9A-Za-z.-]+)?)\b/;
const SHA256_DIGEST_PATTERN = /^sha256:([a-f0-9]{64})$/i;

const NPM_REGISTRY = (process.env.DEVKIT_NPM_REGISTRY || 'https://registry.npmjs.org').replace(/\/+$/, '');
const DEVKIT_PKG_URL = process.env.DEVKIT_REMOTE_PACKAGE_URL
  || 'https://raw.githubusercontent.com/mipawn/dev-kit/master/package.json';
const APIFOX_INDEX_URL = process.env.DEVKIT_APIFOX_INDEX_URL
  || manifest.officialSkills['apifox-cli'].skillIndex;

function readState() {
  const file = local(stateFile);
  if (!stat(file)) return {};
  if (!stat(file).isFile()) throw Error('安装记录异常 '+file);
  const state = JSON.parse(fs.readFileSync(file,'utf8'));
  if (state.format!==1 || !state.hashes) throw Error('未知安装记录版本');
  return state;
}

function parseSemver(raw) {
  if (typeof raw!=='string') return null;
  const cleaned = raw.trim().replace(/^v/i,'').split('+')[0];
  const match = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/.exec(cleaned);
  if (!match) return null;
  return {
    core: [Number(match[1]),Number(match[2]),Number(match[3])],
    pre: match[4] ? match[4].split('.') : []
  };
}

function compareSemver(a,b) {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  if (!pa || !pb) return null;
  for (let i=0;i<3;i++) {
    if (pa.core[i]!==pb.core[i]) return pa.core[i]<pb.core[i] ? -1 : 1;
  }
  if (!pa.pre.length && !pb.pre.length) return 0;
  if (!pa.pre.length) return 1;
  if (!pb.pre.length) return -1;
  const len = Math.max(pa.pre.length,pb.pre.length);
  for (let i=0;i<len;i++) {
    const x = pa.pre[i];
    const y = pb.pre[i];
    if (x===undefined) return -1;
    if (y===undefined) return 1;
    if (x===y) continue;
    const xn = /^\d+$/.test(x);
    const yn = /^\d+$/.test(y);
    if (xn && yn) return Number(x)<Number(y) ? -1 : 1;
    if (xn) return -1;
    if (yn) return 1;
    return x<y ? -1 : 1;
  }
  return 0;
}

function runCommand(bin,args,options={}) {
  const isWinBatch = process.platform==='win32' && /\.(cmd|bat)$/i.test(bin);
  return spawnSync(bin,args,{
    encoding: 'utf8',
    shell: isWinBatch,
    ...options
  });
}

function readCliVersion(bin) {
  if (!bin) return null;
  const res = runCommand(bin,['--version'],{timeout:VERSION_TIMEOUT_MS,stdio:['ignore','pipe','pipe']});
  if (res.error || res.status!==0) return null;
  const text = `${res.stdout || ''}\n${res.stderr || ''}`;
  return VERSION_PATTERN.exec(text)?.[1] || null;
}

function bunBinPath(command) {
  const dir = path.join(home,'.bun','bin');
  const suffixes = process.platform==='win32' ? ['.exe','.cmd','.bat'] : [''];
  for (const ext of suffixes) {
    const file = path.join(dir,command+ext);
    try {
      fs.accessSync(file,fs.constants.X_OK);
      if (fs.statSync(file).isFile()) return file;
    } catch { /* 继续尝试下一个后缀 */ }
  }
  return null;
}

function commandBin(command,preferBun) {
  if (preferBun) {
    const bunFile = bunBinPath(command);
    if (bunFile) return bunFile;
  }
  return executable(command) || null;
}

async function fetchJson(url) {
  try {
    const res = await fetch(url,{
      headers:{'User-Agent':`dev-kit/${manifest.version}`},
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
    });
    if (!res.ok) return {error:`HTTP ${res.status}`};
    return {data:await res.json()};
  } catch (error) {
    return {error:error.message || '请求失败'};
  }
}

async function fetchBytes(url) {
  try {
    const res = await fetch(url,{
      headers:{'User-Agent':`dev-kit/${manifest.version}`},
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
    });
    if (!res.ok) return {error:`HTTP ${res.status}`};
    return {bytes:Buffer.from(await res.arrayBuffer())};
  } catch (error) {
    return {error:error.message || '请求失败'};
  }
}

function isAllowedSkillUrl(raw) {
  let parsed;
  try { parsed = new URL(raw); } catch { return false; }
  if (parsed.protocol==='https:') return true;
  if (process.env.DEVKIT_APIFOX_INDEX_URL && parsed.protocol==='http:') {
    return parsed.hostname==='127.0.0.1' || parsed.hostname==='localhost';
  }
  return false;
}

function hasValidSkillHeader(bytes,name) {
  const header = bytes.toString('utf8').split(/^---\s*$/m);
  if (header.length<3 || header[0].trim()) return false;
  return /^name:\s*["']?([\w-]+)["']?\s*$/m.exec(header[1])?.[1]===name;
}

function writeFileAtomic(dest,bytes) {
  fs.mkdirSync(path.dirname(dest),{recursive:true,mode:0o700});
  const tmp = path.join(path.dirname(dest),`.${path.basename(dest)}.${randomUUID().slice(0,8)}.tmp`);
  try {
    fs.writeFileSync(tmp,bytes,{mode:0o600,flag:'wx'});
    fs.renameSync(tmp,dest);
  } catch (error) {
    try { fs.rmSync(tmp,{force:true}); } catch { /* 清理失败保留原错误 */ }
    throw error;
  }
}

function copyDirReplace(srcDir,destDir) {
  const parent = path.dirname(destDir);
  fs.mkdirSync(parent,{recursive:true,mode:0o700});
  const tag = randomUUID().slice(0,8);
  const staging = path.join(parent,`.${path.basename(destDir)}.staging.${tag}`);
  const backup = path.join(parent,`.${path.basename(destDir)}.old.${tag}`);
  const hadDest = Boolean(stat(destDir));
  let backedUp = false;
  try {
    fs.cpSync(srcDir,staging,{recursive:true,verbatimSymlinks:false});
    if (hadDest) {
      fs.renameSync(destDir,backup);
      backedUp = true;
    }
    fs.renameSync(staging,destDir);
    if (backedUp) fs.rmSync(backup,{recursive:true,force:true});
  } catch (error) {
    if (backedUp && !stat(destDir)) {
      try { fs.renameSync(backup,destDir); } catch { /* 保留原异常 */ }
    }
    try { fs.rmSync(staging,{recursive:true,force:true}); } catch { /* 忽略清理错误 */ }
    throw error;
  }
}

function checkDbxSkill(bin,skillsDir) {
  const args = ['agent','status'];
  if (skillsDir) args.push('--skills-dir',skillsDir);
  args.push('--json');
  const res = runCommand(bin,args,{timeout:VERSION_TIMEOUT_MS,stdio:['ignore','pipe','pipe']});
  if (res.error || res.status!==0) return {error:'无法读取 dbx agent status'};
  try {
    const data = JSON.parse(res.stdout);
    return {
      status: data.status,
      bundledVersion: data.bundledVersion,
      installedVersion: data.installedVersion,
      managed: data.managed
    };
  } catch {
    return {error:'dbx agent status 返回非 JSON'};
  }
}

function isSymlink(rel) {
  return Boolean(stat(local(rel))?.isSymbolicLink());
}

async function checkDevKit() {
  const {data,error} = await fetchJson(DEVKIT_PKG_URL);
  if (error) return {local:manifest.version,remote:null,status:'error',error};
  const remote = typeof data?.version==='string' ? data.version : null;
  if (!remote) return {local:manifest.version,remote:null,status:'error',error:'远端 package.json 缺少 version'};
  const cmp = compareSemver(manifest.version,remote);
  const status = cmp===null ? 'unknown' : cmp<0 ? 'outdated' : cmp>0 ? 'ahead' : 'up_to_date';
  return {local:manifest.version,remote,status};
}

async function checkNpmTool(name,spec) {
  const installed = bunPackage(spec.package);
  const pathBin = executable(spec.command);
  const source = installed ? 'bun' : pathBin ? 'other' : 'missing';
  const localVersion = installed?.version || (pathBin ? readCliVersion(pathBin) : null);
  const encodedPkg = spec.package.split('/').map(encodeURIComponent).join('/');
  const {data,error} = await fetchJson(`${NPM_REGISTRY}/${encodedPkg}/latest`);
  if (error) {
    return {
      name,
      spec,
      source,
      installed: source!=='missing',
      bin: pathBin || null,
      local: localVersion,
      remote: null,
      status: source==='missing' ? 'missing' : 'error',
      error
    };
  }
  const remote = typeof data?.version==='string' ? data.version : null;
  if (!remote) {
    return {
      name,
      spec,
      source,
      installed: source!=='missing',
      bin: pathBin || null,
      local: localVersion,
      remote: null,
      status: 'error',
      error: '远端缺少 version'
    };
  }
  if (source==='missing') {
    return {name,spec,source,installed:false,bin:null,local:null,remote,status:'missing'};
  }
  const cmp = compareSemver(localVersion,remote);
  const status = cmp===null ? 'unknown' : cmp<0 ? 'outdated' : cmp>0 ? 'ahead' : 'up_to_date';
  return {name,spec,source,installed:true,bin:pathBin || null,local:localVersion,remote,status};
}

async function checkApifoxSkill(apifoxInstalled) {
  const rel = '.agents/skills/apifox-cli';
  const folder = local(rel);
  const symlink = isSymlink(rel);
  const localDigest = manual(folder,'apifox-cli') || null;
  const {data,error} = await fetchJson(APIFOX_INDEX_URL);
  if (error) return {symlink,localDigest,remoteDigest:null,url:null,status:'error',error};
  const entry = Array.isArray(data?.skills) ? data.skills.find(item=>item?.name==='apifox-cli') : null;
  const digestMatch = SHA256_DIGEST_PATTERN.exec(entry?.digest || '');
  if (!entry || !digestMatch || typeof entry.url!=='string') {
    return {symlink,localDigest,remoteDigest:null,url:null,status:'error',error:'index.json 缺少有效的 apifox-cli 项'};
  }
  const remoteDigest = digestMatch[1].toLowerCase();
  if (symlink) {
    const status = localDigest===remoteDigest ? 'up_to_date' : 'symlink';
    return {symlink:true,localDigest,remoteDigest,url:entry.url,status};
  }
  if (!localDigest) {
    return {symlink:false,localDigest:null,remoteDigest,url:entry.url,status:apifoxInstalled?'missing':'uninstalled'};
  }
  const status = localDigest===remoteDigest ? 'up_to_date' : 'outdated';
  return {symlink:false,localDigest,remoteDigest,url:entry.url,status};
}

function checkBundledSkills(copy) {
  const results = [];
  for (const [name,spec] of Object.entries(manifest.officialSkills)) {
    if (!spec.link || !spec.package) continue;
    const rel = '.agents/skills/'+name;
    const folder = local(rel);
    const symlink = isSymlink(rel);
    const upstream = packageSkill(spec.package,name);
    if (!upstream) {
      results.push({name,label:spec.label,symlink,copy,status:'no_bun_pkg'});
      continue;
    }
    const localDigest = manual(folder,name) || null;
    const match = localDigest===upstream.digest;
    results.push({
      name,
      label: spec.label,
      symlink,
      copy,
      version: upstream.version,
      folder: upstream.folder,
      digest: upstream.digest,
      status: symlink ? 'symlink' : !localDigest ? 'missing' : match ? 'up_to_date' : 'outdated'
    });
  }
  return results;
}

function checkEgoBrowser() {
  const bin = executable('ego-browser');
  if (!bin) return {installed:false,bin:null,version:null};
  return {installed:true,bin,version:readCliVersion(bin)};
}

function reportDevKit(devkit,old) {
  console.log('Dev Kit');
  if (devkit.status==='error') {
    warn(`当前 ${devkit.local} · 远端检查失败（${devkit.error}）`);
  } else if (devkit.status==='outdated') {
    warn(`发现新版本 · 当前 ${devkit.local} → 最新 ${devkit.remote}`);
  } else if (devkit.status==='ahead') {
    note(`当前 ${devkit.local} 高于远端 ${devkit.remote}`);
  } else if (devkit.status==='up_to_date') {
    ok(`已是最新 ${devkit.local}`);
  } else {
    note(`当前 ${devkit.local} · 远端 ${devkit.remote}`);
  }
  if (old.version && old.version!==devkit.local) {
    warn(`本机已安装版本为 ${old.version}，请运行 node devkit.mjs install --apply 同步入口`);
  }
}

function reportNpmTools(tools) {
  console.log('\nCLI 工具（Bun 全局）');
  for (const item of tools) {
    const label = item.spec.label;
    const origin = item.source==='other' ? ' [非 Bun 路径]' : '';
    if (item.status==='missing') {
      note(`${label} · 未安装（最新 ${item.remote}，按需：${item.spec.install}）`);
    } else if (item.status==='error') {
      warn(`${label} · ${item.local || '版本未知'}${origin} · 联网检查失败（${item.error}）`);
    } else if (item.status==='outdated') {
      warn(`${label} · ${item.local || '未知'} → ${item.remote}${origin}`);
    } else if (item.status==='ahead') {
      note(`${label} · ${item.local} 高于 npm latest ${item.remote}${origin}`);
    } else if (item.status==='up_to_date') {
      ok(`${label} · 已是最新 ${item.local}${origin}`);
    } else {
      warn(`${label} · 本地版本未识别（远端 ${item.remote}）${origin}`);
    }
  }
}

function reportSkills(apifox,dbxSkill,bundled) {
  console.log('\n官方 Skill');
  if (apifox.status==='error') {
    warn(`Apifox CLI · 远端 index.json 检查失败（${apifox.error}）`);
  } else if (apifox.status==='up_to_date') {
    ok(`Apifox CLI · 与远端 sha256 一致（${apifox.remoteDigest.slice(0,12)}）`);
  } else if (apifox.status==='symlink') {
    note(`Apifox CLI · 软链入口，跳过自动覆盖（远端 ${apifox.remoteDigest.slice(0,12)}）`);
  } else if (apifox.status==='outdated') {
    warn(`Apifox CLI · 本地 sha256 已过期（${apifox.localDigest.slice(0,12)} → ${apifox.remoteDigest.slice(0,12)}）`);
  } else if (apifox.status==='missing') {
    warn(`Apifox CLI · 缺少手册（远端 ${apifox.remoteDigest.slice(0,12)}）`);
  } else {
    note(`Apifox CLI · 未安装 CLI，跳过手册拉取`);
  }

  if (dbxSkill.skipped) {
    note('DBX · 未安装 CLI，跳过检查');
  } else if (dbxSkill.symlink) {
    note('DBX · 软链入口，跳过自动刷新');
  } else if (dbxSkill.error) {
    warn(`DBX · ${dbxSkill.error}`);
  } else if (dbxSkill.status==='up_to_date') {
    ok(`DBX · 已是最新 ${dbxSkill.installedVersion || dbxSkill.bundledVersion || ''}`.trim());
  } else {
    warn(`DBX · ${dbxSkill.status}（${dbxSkill.installedVersion || '未安装'} → ${dbxSkill.bundledVersion || '未知'}）${dbxSkill.managed===false?' [非厂商受管]':''}`);
  }

  for (const item of bundled) {
    if (item.status==='no_bun_pkg') {
      note(`${item.label} · 未在 Bun 全局目录定位随包手册`);
    } else if (item.status==='symlink') {
      ok(`${item.label} · 软链随包手册 ${item.version || ''}`.trim());
    } else if (item.status==='up_to_date') {
      ok(`${item.label} · 副本与随包手册一致 ${item.version || ''}`.trim());
    } else if (item.status==='outdated' || item.status==='missing') {
      const hint = item.copy ? '待刷新副本' : '非软链入口，需人工核对或重跑 install 转为软链';
      warn(`${item.label} · ${hint} ${item.version || ''}`.trim());
    }
  }
}

function reportEgo(ego) {
  console.log('\nEgo Browser');
  if (!ego.installed) {
    note('未安装 ego-browser（仅点名使用时需要）');
    return;
  }
  note(`当前版本 ${ego.version || '未知'} · 需单独升级：ego-browser upgrade（默认不自动重启应用）`);
}

function warnIfShadowed(command) {
  const bunFile = bunBinPath(command);
  const pathFile = executable(command);
  if (!bunFile || !pathFile) return;
  try {
    if (fs.realpathSync(bunFile)!==fs.realpathSync(pathFile)) {
      warn(`PATH 中 ${command} 仍指向 ${pathFile}，遮蔽了 Bun 版 ${bunFile}；请调整 PATH 或卸载旧渠道安装`);
    }
  } catch { /* realpath 失败忽略 */ }
}

function refreshDbxSkill({upgradedPkgs,copy,clients}) {
  const dbxRel = '.agents/skills/dbx';
  if (isSymlink(dbxRel)) {
    note('DBX · 共享入口为软链，跳过自动执行 dbx agent setup');
    return;
  }
  const preferBun = upgradedPkgs.has('@dbx-app/cli');
  const bin = commandBin('dbx',preferBun);
  if (!bin) return;
  const targets = [
    {label:'共享目录 ~/.agents/skills/dbx',dir:null},
  ];
  if (copy && clients.includes('claude') && !isSymlink('.claude/skills/dbx')) {
    targets.push({label:'Claude 目录 ~/.claude/skills/dbx',dir:local('.claude/skills')});
  }
  for (const target of targets) {
    const info = checkDbxSkill(bin,target.dir);
    if (info.error) {
      warn(`DBX · ${target.label} · ${info.error}`);
      continue;
    }
    if (info.managed===false) {
      warn(`DBX · ${target.label} 非厂商受管，已跳过（不使用 --force）`);
      continue;
    }
    if (info.status==='up_to_date') {
      ok(`DBX · ${target.label} 已是最新 ${info.installedVersion || info.bundledVersion || ''}`.trim());
      continue;
    }
    const args = ['agent','setup'];
    if (target.dir) args.push('--skills-dir',target.dir);
    const res = runCommand(bin,args,{stdio:'inherit'});
    if (res.error || res.status!==0) {
      throw Error(`刷新 ${target.label} 失败`);
    }
    ok(`DBX · 已刷新 ${target.label}`);
  }
}

async function refreshApifoxSkill({apifox,copy,clients}) {
  if (apifox.symlink || !['outdated','missing'].includes(apifox.status) || !apifox.url || !apifox.remoteDigest) {
    return;
  }
  if (!isAllowedSkillUrl(apifox.url)) {
    throw Error(`拒绝拉取非 HTTPS 地址：${apifox.url}`);
  }
  const {bytes,error} = await fetchBytes(apifox.url);
  if (error) throw Error(`拉取 apifox-cli/SKILL.md 失败：${error}`);
  const actualDigest = hash(bytes);
  if (actualDigest!==apifox.remoteDigest) {
    throw Error(`apifox-cli/SKILL.md 校验失败：期望 ${apifox.remoteDigest}，实际 ${actualDigest}`);
  }
  if (!hasValidSkillHeader(bytes,'apifox-cli')) {
    throw Error('apifox-cli/SKILL.md 缺少有效的 name: apifox-cli frontmatter');
  }
  const destinations = ['.agents/skills/apifox-cli'];
  if (copy && clients.includes('claude') && !isSymlink('.claude/skills/apifox-cli')) {
    destinations.push('.claude/skills/apifox-cli');
  }
  for (const rel of destinations) {
    if (isSymlink(rel)) continue;
    writeFileAtomic(local(rel+'/SKILL.md'),bytes);
    ok(`Apifox CLI · 已写入 ~/${rel}/SKILL.md（sha256 已校验）`);
  }
}

function refreshBundledCopies({copy,clients}) {
  for (const [name,spec] of Object.entries(manifest.officialSkills)) {
    if (!spec.link || !spec.package) continue;
    const upstream = packageSkill(spec.package,name);
    if (!upstream) continue;
    const sharedRel = '.agents/skills/'+name;
    if (!copy) {
      if (!isSymlink(sharedRel) && stat(local(sharedRel)) && manual(local(sharedRel),name)!==upstream.digest) {
        warn(`${spec.label} · ~/${sharedRel} 为非软链且已过期，确认无自定义后删除并运行 node devkit.mjs install --apply 转为软链`);
      }
      continue;
    }
    const destinations = [sharedRel];
    if (clients.includes('claude')) destinations.push('.claude/skills/'+name);
    for (const rel of destinations) {
      if (isSymlink(rel)) continue;
      const dest = local(rel);
      if (manual(dest,name)===upstream.digest) continue;
      copyDirReplace(upstream.folder,dest);
      ok(`${spec.label} · 已刷新副本 ~/${rel} (${upstream.version || ''})`);
    }
  }
}

export async function upgrade(opts={}) {
  const old = readState();
  const clients = selectedClients(opts.clients);
  const copy = Boolean(opts.copy || old.copy || process.platform==='win32');
  const npmEntries = Object.entries(manifest.officialSkills).filter(([,spec])=>spec.package);

  const [devkit,tools,ego] = await Promise.all([
    checkDevKit(),
    Promise.all(npmEntries.map(([name,spec])=>checkNpmTool(name,spec))),
    Promise.resolve(checkEgoBrowser())
  ]);

  const dbxTool = tools.find(item=>item.name==='dbx');
  const apifoxTool = tools.find(item=>item.name==='apifox-cli');
  const apifox = await checkApifoxSkill(Boolean(apifoxTool?.installed));
  const dbxSkill = !dbxTool?.installed
    ? {skipped:true}
    : isSymlink('.agents/skills/dbx')
      ? {symlink:true}
      : checkDbxSkill(dbxTool.bin || commandBin('dbx',true));
  const bundled = checkBundledSkills(copy);

  reportDevKit(devkit,old);
  reportNpmTools(tools);
  reportSkills(apifox,dbxSkill,bundled);
  reportEgo(ego);

  const outdatedTools = tools.filter(item=>item.installed && item.status==='outdated');
  const outdatedPkgs = outdatedTools.map(item=>item.spec.package);
  const dbxNeedsRefresh = Boolean(
    dbxTool?.installed && !isSymlink('.agents/skills/dbx') && dbxSkill.managed!==false && (
      outdatedPkgs.includes('@dbx-app/cli') || (dbxSkill.status && dbxSkill.status!=='up_to_date')
    )
  );
  const apifoxNeedsRefresh = !apifox.symlink && ['outdated','missing'].includes(apifox.status);
  const copyNeedsRefresh = copy && bundled.some(item=>['outdated','missing'].includes(item.status));

  console.log('\n升级计划');
  const hasActions = Boolean(outdatedPkgs.length || dbxNeedsRefresh || apifoxNeedsRefresh || copyNeedsRefresh);
  if (outdatedPkgs.length) {
    note(`bun add -g ${outdatedPkgs.map(pkg=>`${pkg}@latest`).join(' ')}`);
  }
  if (dbxNeedsRefresh) note('刷新非软链 DBX 手册（dbx agent setup）');
  if (apifoxNeedsRefresh) note('校验 sha256 并拉取 apifox-cli/SKILL.md');
  if (copyNeedsRefresh) note('刷新 --copy 模式随包 Skill 副本');
  if (outdatedPkgs.includes('chrome-devtools-mcp')) {
    warn('Chrome DevTools 升级后需重启 daemon：chrome-devtools stop && chrome-devtools start');
  }
  if (devkit.status==='outdated') {
    warn('Dev Kit 本身有新版本，请拉取最新仓库或重跑 npx -y github:mipawn/dev-kit install --apply');
  }
  if (!hasActions) {
    ok('CLI 与受管官方 Skill 均无需升级');
  }

  if (!opts.apply) {
    if (hasActions) console.log('\n预览完成，添加 --apply 执行升级');
    return;
  }

  console.log('\n执行升级');
  const upgradedPkgs = new Set();
  if (outdatedPkgs.length) {
    const bunBin = executable('bun');
    if (!bunBin) throw Error('未找到 bun，请先安装 Bun 后再执行 upgrade --apply');
    const args = ['add','-g',...outdatedPkgs.map(pkg=>`${pkg}@latest`)];
    note(`执行：bun ${args.join(' ')}`);
    const res = runCommand(bunBin,args,{stdio:'inherit'});
    if (res.error || res.status!==0) throw Error('bun add -g 执行失败');
    for (const item of outdatedTools) {
      upgradedPkgs.add(item.spec.package);
      warnIfShadowed(item.spec.command);
    }
  }

  refreshDbxSkill({upgradedPkgs,copy,clients});
  await refreshApifoxSkill({apifox,copy,clients});
  refreshBundledCopies({copy,clients});

  if (upgradedPkgs.has('chrome-devtools-mcp')) {
    warn('Chrome DevTools 已升级，请重启 daemon：chrome-devtools stop && chrome-devtools start');
  }
  if (ego.installed) {
    note('Ego Browser 需单独升级：ego-browser upgrade（默认不自动重启应用）');
  }

  console.log('\n重跑 doctor 验证六端入口');
  manage('doctor',undefined,{verbose:opts.verbose,copy:opts.copy,clients:opts.clients});
}
