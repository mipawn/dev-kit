// 零依赖本机工作区检索：仅扫描 knowledge/、tasks/ 和可选 archive/，绝不读取外部或对话日志。
import fs from 'node:fs';
import path from 'node:path';
import { stat } from './workspace.mjs';

const VALID_SCOPES = new Set(['all', 'knowledge', 'tasks']);
const MAX_LINEAGE_HOPS = 5;
const MAX_FILE_BYTES = 512 * 1024;
const SUCCESSOR_SNIPPET_LIMIT = 180;
const EXCERPT_LIMIT = 220;
const TYPE_LABELS = { knowledge: '知识', task: '任务', archive: '归档' };

const toPosix = p => p.split(path.sep).join('/');
const escapeRegex = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function stripQuotes(raw) {
  const value = raw.trim();
  if (value.startsWith('"') && value.endsWith('"')) {
    try { return JSON.parse(value); } catch { return value.slice(1, -1); }
  }
  if (value.startsWith("'") && value.endsWith("'")) return value.slice(1, -1);
  return value;
}

function parseDocument(raw) {
  const meta = {};
  let body = raw;
  let bodyStartLine = 1;
  const fm = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(raw);
  if (fm) {
    for (const row of fm[1].split(/\r?\n/)) {
      const match = /^(title|status|superseded_by|repos|next|next_action|stage):\s*(.*)$/.exec(row);
      if (!match) continue;
      meta[match[1]] = stripQuotes(match[2]);
    }
    body = raw.slice(fm[0].length);
    bodyStartLine = fm[0].split(/\r?\n/).length;
  }
  return { meta, body, bodyStartLine };
}

function isSafeDir(dir) {
  const info = stat(dir);
  return Boolean(info && !info.isSymbolicLink() && info.isDirectory());
}

function isSafeFile(file) {
  const info = stat(file);
  return Boolean(info && !info.isSymbolicLink() && info.isFile() && info.size <= MAX_FILE_BYTES);
}

function readSafeFile(file) {
  if (!isSafeFile(file)) return null;
  try { return fs.readFileSync(file, 'utf8'); } catch { return null; }
}

function collectMarkdown(root, dir, results, skipRootIndex = false) {
  if (!isSafeDir(dir)) return;
  let entries;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue;
    const full = path.join(dir, entry.name);
    const info = stat(full);
    if (!info || info.isSymbolicLink()) continue;
    if (info.isDirectory()) {
      collectMarkdown(root, full, results, false);
    } else if (info.isFile() && entry.name.toLowerCase().endsWith('.md')) {
      if (skipRootIndex && entry.name === 'INDEX.md') continue;
      results.push({ type: 'knowledge', full, rel: toPosix(path.relative(root, full)) });
    }
  }
}

function collectTaskDir(root, dir, type, results) {
  if (!isSafeDir(dir)) return;
  const current = path.join(dir, 'TASK.md');
  const legacy = path.join(dir, 'status.md');
  const chosen = isSafeFile(current) ? current : isSafeFile(legacy) ? legacy : null;
  if (!chosen) return;
  results.push({ type, full: chosen, rel: toPosix(path.relative(root, chosen)), legacy: chosen === legacy });
}

function collectDocuments(root, scope, history) {
  const docs = [];
  if (scope === 'all' || scope === 'knowledge') {
    collectMarkdown(root, path.join(root, 'knowledge'), docs, true);
  }
  if (scope === 'all' || scope === 'tasks') {
    const tasksDir = path.join(root, 'tasks');
    if (isSafeDir(tasksDir)) {
      for (const entry of fs.readdirSync(tasksDir, { withFileTypes: true })) {
        if (entry.name.startsWith('.')) continue;
        collectTaskDir(root, path.join(tasksDir, entry.name), 'task', docs);
      }
    }
    if (history) {
      const archiveDir = path.join(root, 'archive');
      if (isSafeDir(archiveDir)) {
        for (const month of fs.readdirSync(archiveDir, { withFileTypes: true })) {
          if (month.name.startsWith('.')) continue;
          const monthDir = path.join(archiveDir, month.name);
          if (!isSafeDir(monthDir)) continue;
          for (const task of fs.readdirSync(monthDir, { withFileTypes: true })) {
            if (task.name.startsWith('.')) continue;
            collectTaskDir(root, path.join(monthDir, task.name), 'archive', docs);
          }
        }
      }
    }
  }
  return docs;
}

function resolveKnowledgeTarget(root, targetRaw) {
  if (!targetRaw || typeof targetRaw !== 'string') return null;
  const cleaned = targetRaw.trim().replaceAll('\\', '/');
  if (!cleaned || path.isAbsolute(cleaned) || /^[a-zA-Z]:/.test(cleaned)) return null;
  const parts = cleaned.split('/').filter(Boolean);
  if (!parts.length || parts.some(seg => seg === '.' || seg === '..' || seg.startsWith('.'))) return null;

  const knowledgeRoot = path.join(root, 'knowledge');
  const full = parts[0] === 'knowledge'
    ? path.join(root, ...parts)
    : path.join(knowledgeRoot, ...parts);

  // 逐级检查路径，确保不穿越软链接且严格位于 knowledge/ 内。
  const relFromKnowledge = path.relative(knowledgeRoot, full);
  if (!relFromKnowledge || relFromKnowledge.startsWith('..') || path.isAbsolute(relFromKnowledge)) return null;
  if (!isSafeDir(knowledgeRoot)) return null;
  let cursor = knowledgeRoot;
  const segments = relFromKnowledge.split(path.sep);
  for (let i = 0; i < segments.length; i++) {
    cursor = path.join(cursor, segments[i]);
    const info = stat(cursor);
    if (!info || info.isSymbolicLink()) return null;
    if (i < segments.length - 1 && !info.isDirectory()) return null;
    if (i === segments.length - 1 && !info.isFile()) return null;
  }
  return { full: cursor, rel: toPosix(path.relative(root, cursor)) };
}

function summarizeBody(body) {
  const lines = body.split(/\r?\n/).map(line => line.trim()).filter(line => line && !line.startsWith('---'));
  const compact = lines.join(' ').replace(/\s+/g, ' ').trim();
  if (compact.length <= SUCCESSOR_SNIPPET_LIMIT) return compact;
  return compact.slice(0, SUCCESSOR_SNIPPET_LIMIT - 1) + '…';
}

function resolveLineage(root, startRel, meta) {
  const isSuperseded = meta.status === 'superseded' || Boolean(meta.superseded_by);
  if (!isSuperseded) return { superseded: false };
  if (!meta.superseded_by) return { superseded: true, lineageIssue: 'missing' };

  const visited = new Set([startRel]);
  let nextRaw = meta.superseded_by;
  let hops = 0;
  let lastValid = null;

  while (nextRaw) {
    const resolved = resolveKnowledgeTarget(root, nextRaw);
    if (!resolved) return { superseded: true, lineageIssue: 'missing', supersededBy: lastValid?.rel };
    if (visited.has(resolved.rel)) return { superseded: true, lineageIssue: 'cycle', supersededBy: lastValid?.rel };
    if (hops >= MAX_LINEAGE_HOPS) return { superseded: true, lineageIssue: 'bounded', supersededBy: lastValid?.rel };
    const raw = readSafeFile(resolved.full);
    if (raw === null) return { superseded: true, lineageIssue: 'missing', supersededBy: lastValid?.rel };

    visited.add(resolved.rel);
    hops++;
    const parsed = parseDocument(raw);
    const title = parsed.meta.title || extractFirstHeading(parsed.body) || path.basename(resolved.rel, '.md');
    lastValid = {
      rel: resolved.rel,
      title,
      snippet: summarizeBody(parsed.body),
      meta: parsed.meta,
    };

    if (!parsed.meta.superseded_by) {
      if (parsed.meta.status === 'superseded') {
        return { superseded: true, lineageIssue: 'missing', supersededBy: lastValid.rel, successorTitle: lastValid.title, successorSnippet: lastValid.snippet };
      }
      return { superseded: true, supersededBy: lastValid.rel, successorTitle: lastValid.title, successorSnippet: lastValid.snippet };
    }
    nextRaw = parsed.meta.superseded_by;
  }
  return { superseded: true, lineageIssue: 'missing' };
}

function extractFirstHeading(body) {
  const match = /^#\s+(.+)$/m.exec(body);
  return match ? match[1].trim() : '';
}

function tokenizeQuery(query) {
  if (typeof query !== 'string') throw Error('请输入检索关键词');
  const normalized = query.replaceAll('\u3000', ' ').trim();
  if (!normalized) throw Error('请输入检索关键词');
  const seen = new Set();
  const terms = [];
  for (const part of normalized.split(/\s+/)) {
    const key = part.toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    const isAsciiId = /[A-Za-z0-9]/.test(part);
    const regex = isAsciiId
      ? new RegExp(`(?<![A-Za-z0-9_-])${escapeRegex(part)}(?![A-Za-z0-9_-])`, 'gi')
      : null;
    terms.push({ raw: part, lower: key, regex });
  }
  if (!terms.length) throw Error('请输入检索关键词');
  return terms;
}

function countMatches(text, term) {
  if (!text) return 0;
  if (term.regex) {
    term.regex.lastIndex = 0;
    let count = 0;
    while (term.regex.exec(text) !== null) count++;
    return count;
  }
  const haystack = text.toLowerCase();
  let count = 0;
  let pos = 0;
  while (true) {
    const idx = haystack.indexOf(term.lower, pos);
    if (idx === -1) break;
    count++;
    pos = idx + term.lower.length;
  }
  return count;
}

function splitSections(body, bodyStartLine) {
  const lines = body.split(/\r?\n/);
  const sections = [];
  let current = { heading: '', startLine: bodyStartLine, lines: [] };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const headingMatch = /^#{1,3}\s+(.+)$/.exec(line);
    if (headingMatch) {
      if (current.heading || current.lines.some(l => l.trim())) sections.push(current);
      current = { heading: headingMatch[1].trim(), startLine: bodyStartLine + i, lines: [] };
    } else {
      current.lines.push(line);
    }
  }
  if (current.heading || current.lines.some(l => l.trim())) sections.push(current);
  return sections;
}

function makeExcerpt(section, terms) {
  let firstHitOffset = -1;
  for (let i = 0; i < section.lines.length; i++) {
    if (terms.some(term => countMatches(section.lines[i], term) > 0)) {
      firstHitOffset = i;
      break;
    }
  }
  const line = firstHitOffset >= 0 ? section.startLine + firstHitOffset : section.startLine;
  const start = firstHitOffset >= 0 ? Math.max(0, firstHitOffset - 1) : 0;
  const slice = section.lines.slice(start, start + 5).map(l => l.trim()).filter(Boolean).join(' ');
  const rawText = (slice || section.heading).replace(/\s+/g, ' ').trim();
  const text = rawText.length > EXCERPT_LIMIT ? rawText.slice(0, EXCERPT_LIMIT - 1) + '…' : rawText;
  return { heading: section.heading, line, text };
}

function scoreDocument(root, doc, terms) {
  const raw = readSafeFile(doc.full);
  if (raw === null) return null;
  const { meta, body, bodyStartLine } = parseDocument(raw);
  const title = meta.title || extractFirstHeading(body) || path.basename(doc.rel, '.md');
  const repos = meta.repos || '';
  const sections = splitSections(body, bodyStartLine);

  const matched = new Set();
  let totalOcc = 0;
  let score = 0;

  for (const term of terms) {
    const pathHits = countMatches(doc.rel, term);
    const titleHits = countMatches(title, term);
    const repoHits = countMatches(repos, term);
    const bodyHits = countMatches(body, term);
    const termTotal = pathHits + titleHits + repoHits + bodyHits;
    if (termTotal === 0) continue;
    matched.add(term.lower);
    totalOcc += bodyHits + titleHits;
    score += 10;
    if (pathHits > 0) score += 12;
    if (titleHits > 0) score += 15;
    if (repoHits > 0) score += 8;
  }

  if (!matched.size) return null;
  if (matched.size === terms.length) score += 50;
  score += Math.min(totalOcc, 10) * 1.5;

  const scoredSections = [];
  for (const section of sections) {
    const sectionText = section.lines.join('\n');
    let sectionScore = 0;
    let distinct = 0;
    for (const term of terms) {
      const hHits = countMatches(section.heading, term);
      const tHits = countMatches(sectionText, term);
      if (hHits > 0 || tHits > 0) {
        distinct++;
        sectionScore += 6;
        if (hHits > 0) sectionScore += 10;
        sectionScore += Math.min(tHits, 3);
      }
    }
    if (distinct > 0) {
      if (distinct >= 2) sectionScore += (distinct - 1) * 8;
      scoredSections.push({ section, sectionScore });
    }
  }
  scoredSections.sort((a, b) => b.sectionScore - a.sectionScore || a.section.startLine - b.section.startLine);
  if (scoredSections.length) score += Math.min(scoredSections[0].sectionScore, 36);

  if (doc.type === 'knowledge') score += 8;
  else if (doc.type === 'task') score += 4;
  else score -= 4;

  const lineage = resolveLineage(root, doc.rel, meta);
  if (lineage.superseded) score -= 45;

  const excerpts = scoredSections.slice(0, 2).map(item => makeExcerpt(item.section, terms));
  if (!excerpts.length) {
    excerpts.push({
      heading: title,
      line: 1,
      text: summarizeBody(body) || title,
    });
  }

  return {
    type: doc.type,
    path: doc.rel,
    title,
    status: meta.status || (doc.type === 'knowledge' ? 'active' : ''),
    repos: repos || undefined,
    legacy: doc.legacy || undefined,
    score: Math.round(score * 10) / 10,
    matchedTerms: [...matched],
    excerpts,
    ...lineage,
  };
}

function normalizeInt(value, name, fallback, min, max) {
  if (value === undefined) return fallback;
  const num = Number(value);
  if (!Number.isInteger(num) || num < min || num > max) {
    throw Error(`${name} 需为 ${min}..${max} 的整数`);
  }
  return num;
}

function formatHitBlock(hit, maxExcerpts = 2, snippetLimit = EXCERPT_LIMIT) {
  const tag = `[${TYPE_LABELS[hit.type] || hit.type}]`;
  const primaryLine = hit.excerpts[0]?.line || 1;
  const header = `${tag} ${hit.path}:${primaryLine}  ${hit.title}`;
  const notes = [];
  if (hit.status && hit.status !== 'active') notes.push(`状态: ${hit.status}`);
  if (hit.repos) notes.push(`仓库: ${hit.repos}`);
  if (hit.superseded) {
    if (hit.lineageIssue === 'cycle') notes.push('警告: superseded_by 循环引用');
    else if (hit.lineageIssue === 'bounded') notes.push(`警告: superseded_by 超过 ${MAX_LINEAGE_HOPS} 跳${hit.supersededBy ? `，最近: ${hit.supersededBy}` : ''}`);
    else if (hit.lineageIssue === 'missing') notes.push('警告: superseded_by 目标缺失或非法');
    else if (hit.supersededBy) notes.push(`已替代 → ${hit.supersededBy}${hit.successorTitle ? ` (${hit.successorTitle})` : ''}`);
  }
  const lines = [header];
  if (notes.length) lines.push(`  ${notes.join(' | ')}`);
  if (hit.superseded && hit.successorSnippet && !hit.lineageIssue) {
    lines.push(`  现行摘要: ${hit.successorSnippet}`);
  }
  for (const ex of hit.excerpts.slice(0, maxExcerpts)) {
    const label = ex.heading ? `§ ${ex.heading}: ` : '';
    const text = ex.text.length > snippetLimit ? ex.text.slice(0, Math.max(10, snippetLimit - 1)) + '…' : ex.text;
    lines.push(`  ${label}${text}`);
  }
  return lines.join('\n');
}

function fitToBudget(hits, totalHits, maxChars) {
  if (!totalHits) return { selected: [], text: '未找到匹配记录', truncated: false };
  const footerReserve = 72;
  const parts = [];
  const selected = [];
  let used = 0;

  for (const hit of hits) {
    let block = formatHitBlock(hit, 2, EXCERPT_LIMIT);
    const sep = parts.length ? 2 : 0;
    if (used + sep + block.length + footerReserve > maxChars) {
      block = formatHitBlock(hit, 1, 100);
    }
    if (used + sep + block.length + footerReserve > maxChars) {
      if (!parts.length) {
        const room = Math.max(40, maxChars - footerReserve);
        const clipped = block.length > room ? block.slice(0, room - 1) + '…' : block;
        parts.push(clipped);
        selected.push(hit);
      }
      break;
    }
    parts.push(block);
    selected.push(hit);
    used += sep + block.length;
  }

  const remaining = totalHits - selected.length;
  const truncated = remaining > 0;
  let text = parts.join('\n\n');
  if (truncated) {
    const footer = `\n\n… 另有 ${remaining} 条未展示（可加 --max-chars 或缩小 --scope/--limit）`;
    if (text.length + footer.length <= maxChars) text += footer;
    else text = text.slice(0, Math.max(0, maxChars - footer.length)) + footer;
  }
  return { selected, text, truncated };
}

export function searchWorkspace(root, query, options = {}) {
  const scope = options.scope || 'all';
  if (!VALID_SCOPES.has(scope)) throw Error('--scope 仅支持 all、knowledge 或 tasks');
  const history = Boolean(options.history);
  const limit = normalizeInt(options.limit, '--limit', 5, 1, 20);
  const maxChars = normalizeInt(options.maxChars, '--max-chars', 3000, 400, 12000);
  const terms = tokenizeQuery(query);

  const docs = collectDocuments(root, scope, history);
  const ranked = docs
    .map(doc => scoreDocument(root, doc, terms))
    .filter(Boolean)
    .sort((a, b) => b.score - a.score || a.path.localeCompare(b.path));

  const limited = ranked.slice(0, limit);
  const { selected, truncated } = fitToBudget(limited, ranked.length, maxChars);

  return {
    query: query.trim(),
    scope,
    history,
    maxChars,
    totalHits: ranked.length,
    returned: selected.length,
    truncated,
    hits: selected,
  };
}

export function formatSearchResult(result) {
  return fitToBudget(result.hits, result.totalHits, result.maxChars || 3000).text;
}
