import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

export const stat = file => fs.lstatSync(file,{throwIfNoEntry:false});

export function workspace() {
  const custom = process.env.AI_WORKSPACE_DIR?.trim();
  const dir = custom || path.join(os.homedir(), '.agents/workspace');
  if (!path.isAbsolute(dir)) throw Error('AI_WORKSPACE_DIR 需要使用独立的绝对路径');
  const root = path.resolve(dir);
  if (root === path.parse(root).root || root === path.resolve(os.homedir())) throw Error('请选择独立工作区');
  for (let folder=root; ; folder=path.dirname(folder)) {
    if (stat(folder)?.isSymbolicLink()) throw Error('工作区路径包含软链接，请改用独立的真实路径 '+folder);
    if (stat(path.join(folder,'.git')) || (stat(path.join(folder,'devkit.mjs')) && stat(path.join(folder,'manifest.json')))) {
      throw Error('私有工作区必须位于仓库和分发目录之外');
    }
    if (path.dirname(folder)===folder) break;
  }
  for (const sub of ['knowledge','knowledge/INDEX.md']) {
    if (stat(path.join(root,sub))?.isSymbolicLink()) throw Error('知识库路径不能指向其他目录');
  }
  return root;
}
