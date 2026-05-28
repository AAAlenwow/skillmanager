// zip 导入: 校验 + 防 zip-slip + 解压到受管目录。
import { promises as fs } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import multer from 'multer';
import AdmZip from 'adm-zip';

export const MAX_ZIP_BYTES = 50 * 1024 * 1024; // 压缩包上限 50MB
export const MAX_TOTAL_UNCOMPRESSED = 200 * 1024 * 1024; // 解压总大小上限 200MB (防 zip-bomb)
export const MAX_ENTRIES = 5000; // 条目数上限 (防 zip-bomb)

/** multer 实例: 内存存储, 限制大小 50MB, 单文件字段 `file`。 */
export const uploadZip = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_ZIP_BYTES },
});

export interface ImportResult {
  installedPath: string;
  skillName: string;
  fileCount: number;
}

/** 推断 zip 内技能名: 若某顶层目录含 SKILL.md 用该目录名, 否则用 zip 文件名 (去扩展名)。 */
function inferSkillName(entries: AdmZip.IZipEntry[], zipFileName: string): string {
  for (const entry of entries) {
    if (entry.isDirectory) continue;
    const norm = entry.entryName.replace(/\\/g, '/');
    const parts = norm.split('/').filter(Boolean);
    // 顶层目录下直接的 SKILL.md: parts == [<dir>, 'SKILL.md']
    if (parts.length === 2 && parts[1].toLowerCase() === 'skill.md') {
      return parts[0];
    }
  }
  return path.basename(zipFileName, path.extname(zipFileName));
}

/**
 * 解压 zip buffer 到 targetDir, 含 zip-slip 防护。
 * 校验: 文件名 .zip 扩展。出现越界 entry 时整体拒绝并清理。
 */
export async function importZip(
  buffer: Buffer,
  originalName: string,
  targetDir: string,
): Promise<ImportResult> {
  if (!originalName.toLowerCase().endsWith('.zip')) {
    throw new Error('仅支持 .zip 文件');
  }
  if (buffer.length > MAX_ZIP_BYTES) {
    throw new Error('文件超过大小上限 (50MB)');
  }

  let zip: AdmZip;
  try {
    zip = new AdmZip(buffer);
  } catch (err) {
    throw new Error(`无法读取 zip: ${err instanceof Error ? err.message : String(err)}`);
  }

  const resolvedTarget = path.resolve(targetDir);
  const entries = zip.getEntries();

  if (entries.length > MAX_ENTRIES) {
    throw new Error(`zip 条目过多 (>${MAX_ENTRIES}), 已拒绝`);
  }

  // zip-slip 防护: 先全量校验, 任一越界则整体拒绝。
  for (const entry of entries) {
    const dest = path.resolve(resolvedTarget, entry.entryName);
    const isInside =
      dest === resolvedTarget || dest.startsWith(resolvedTarget + path.sep);
    if (!isInside) {
      throw new Error(`检测到非法路径 (zip-slip): ${entry.entryName}`);
    }
  }

  await fs.mkdir(resolvedTarget, { recursive: true });

  // 解压到临时目录, 校验通过后移动, 失败时清理。
  const stage = await fs.mkdtemp(path.join(os.tmpdir(), 'skill-import-'));
  let fileCount = 0;
  let totalBytes = 0;
  try {
    for (const entry of entries) {
      const dest = path.resolve(stage, entry.entryName);
      // 二次防护 (针对 stage)
      if (dest !== stage && !dest.startsWith(stage + path.sep)) {
        throw new Error(`检测到非法路径 (zip-slip): ${entry.entryName}`);
      }
      if (entry.isDirectory) {
        await fs.mkdir(dest, { recursive: true });
      } else {
        const data = entry.getData();
        totalBytes += data.length;
        if (totalBytes > MAX_TOTAL_UNCOMPRESSED) {
          throw new Error('解压后总大小超过上限 (200MB), 已拒绝');
        }
        await fs.mkdir(path.dirname(dest), { recursive: true });
        await fs.writeFile(dest, data);
        fileCount++;
      }
    }
    // 从 stage 复制到目标
    await copyDir(stage, resolvedTarget);
  } finally {
    await fs.rm(stage, { recursive: true, force: true });
  }

  const skillName = inferSkillName(entries, originalName);
  return {
    installedPath: resolvedTarget,
    skillName,
    fileCount,
  };
}

/** 递归复制目录内容。 */
async function copyDir(src: string, dest: string): Promise<void> {
  await fs.mkdir(dest, { recursive: true });
  const entries = await fs.readdir(src, { withFileTypes: true });
  for (const entry of entries) {
    const from = path.join(src, entry.name);
    const to = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      await copyDir(from, to);
    } else {
      await fs.copyFile(from, to);
    }
  }
}
