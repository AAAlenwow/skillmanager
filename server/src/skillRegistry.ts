// 技能扫描与解析: 递归查找 SKILL.md, 解析 frontmatter。
import { promises as fs } from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import type { Skill, SkillSource, ManagedDir } from './types.js';

const MAX_DEPTH = 6;
const SKILL_FILENAMES = new Set(['skill.md']); // 小写匹配 SKILL.md / skill.md
const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', '.vite']);

/** 基于 SKILL.md 绝对路径派生的稳定 id。 */
export function skillIdFor(skillFile: string): string {
  return crypto.createHash('sha1').update(skillFile).digest('hex').slice(0, 16);
}

/** 去引号 (单/双)。 */
function stripQuotes(value: string): string {
  const v = value.trim();
  if (v.length >= 2) {
    const first = v[0];
    const last = v[v.length - 1];
    if ((first === '"' && last === '"') || (first === "'" && last === "'")) {
      return v.slice(1, -1);
    }
  }
  return v;
}

interface ParsedFrontmatter {
  name?: string;
  description?: string;
  /** frontmatter 之后的正文 (不含分隔符)。 */
  body: string;
}

/**
 * 解析 SKILL.md frontmatter (简单逐行解析, 无需 YAML 库)。
 * 文件以 `---\n ... \n---` 开头时解析其中的 name / description。
 */
export function parseFrontmatter(raw: string): ParsedFrontmatter {
  // 规范化换行
  const text = raw.replace(/\r\n/g, '\n');
  if (!text.startsWith('---\n')) {
    return { body: raw };
  }
  const end = text.indexOf('\n---', 4);
  if (end === -1) {
    // 没有闭合分隔符, 视为无 frontmatter
    return { body: raw };
  }
  const fmBlock = text.slice(4, end);
  // 正文从闭合 `---` 行之后开始
  const afterFence = text.indexOf('\n', end + 1);
  const body = afterFence === -1 ? '' : text.slice(afterFence + 1);

  const result: ParsedFrontmatter = { body };
  for (const line of fmBlock.split('\n')) {
    const idx = line.indexOf(':');
    if (idx === -1) continue;
    const key = line.slice(0, idx).trim().toLowerCase();
    const value = stripQuotes(line.slice(idx + 1));
    if (key === 'name' && value) result.name = value;
    else if (key === 'description' && value) result.description = value;
  }
  return result;
}

/** 递归收集目录下所有 SKILL.md 的绝对路径。 */
async function findSkillFiles(dir: string, depth: number, out: string[]): Promise<void> {
  if (depth > MAX_DEPTH) return;
  let entries;
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch {
    return; // 目录不可读, 跳过
  }
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) continue;
      await findSkillFiles(full, depth + 1, out);
    } else if (entry.isFile() && SKILL_FILENAMES.has(entry.name.toLowerCase())) {
      out.push(full);
    }
  }
}

/** 解析单个 SKILL.md 为 Skill (出错时返回 hasError, 不抛)。 */
async function buildSkill(skillFile: string, sourceId: string, vendor: string): Promise<Skill> {
  const id = skillIdFor(skillFile);
  const dir = path.dirname(skillFile);
  const fallbackName = path.basename(dir);
  try {
    const raw = await fs.readFile(skillFile, 'utf8');
    const fm = parseFrontmatter(raw);
    return {
      id,
      name: fm.name || fallbackName,
      description: fm.description ?? '',
      path: dir,
      skillFile,
      source: sourceId,
      vendor,
    };
  } catch (err) {
    return {
      id,
      name: fallbackName,
      description: '',
      path: dir,
      skillFile,
      source: sourceId,
      vendor,
      hasError: true,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

/** 扫描单个受管目录, 返回该来源及其技能。 */
export async function scanSource(dir: ManagedDir): Promise<SkillSource> {
  const source: SkillSource = {
    id: dir.id,
    vendor: dir.vendor,
    label: dir.label,
    path: dir.path,
    kind: dir.isDefault ? 'builtin' : 'custom',
    skills: [],
  };
  const files: string[] = [];
  await findSkillFiles(dir.path, 0, files);
  files.sort();
  for (const file of files) {
    source.skills.push(await buildSkill(file, dir.id, dir.vendor));
  }
  return source;
}

/** 扫描所有受管目录。 */
export async function scanAll(dirs: ManagedDir[]): Promise<SkillSource[]> {
  return Promise.all(dirs.map((d) => scanSource(d)));
}

/**
 * 按 id 查找技能并返回其 SKILL.md 正文 (去 frontmatter)。
 * 找不到返回 null (由 route 处理 404)。
 */
export async function getSkillContent(
  id: string,
  dirs: ManagedDir[],
): Promise<{ skill: Skill; content: string } | null> {
  const sources = await scanAll(dirs);
  for (const source of sources) {
    for (const skill of source.skills) {
      if (skill.id === id) {
        let content = '';
        try {
          const raw = await fs.readFile(skill.skillFile, 'utf8');
          content = parseFrontmatter(raw).body;
        } catch {
          content = '';
        }
        return { skill, content };
      }
    }
  }
  return null;
}

/** 同 getSkillContent 但返回原始正文用于工作流注入 (内部复用)。 */
export async function readSkillBody(skill: Skill): Promise<string> {
  try {
    const raw = await fs.readFile(skill.skillFile, 'utf8');
    return parseFrontmatter(raw).body;
  } catch {
    return '';
  }
}
