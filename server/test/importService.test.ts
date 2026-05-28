import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { promises as fs } from 'node:fs';
import { existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import AdmZip from 'adm-zip';
import { importZip } from '../src/importService.js';

let tmp: string;

beforeEach(async () => {
  tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'import-'));
});

afterEach(async () => {
  await fs.rm(tmp, { recursive: true, force: true });
});

describe('importZip', () => {
  it('rejects non-zip extension', async () => {
    const zip = new AdmZip();
    zip.addFile('a.txt', Buffer.from('hi'));
    await expect(importZip(zip.toBuffer(), 'file.tar', tmp)).rejects.toThrow(/\.zip/);
  });

  it('extracts a normal zip and infers skill name from top-level dir with SKILL.md', async () => {
    const zip = new AdmZip();
    zip.addFile('my-skill/SKILL.md', Buffer.from('---\nname: My\n---\nbody'));
    zip.addFile('my-skill/extra.txt', Buffer.from('more'));
    const target = path.join(tmp, 'target');
    const result = await importZip(zip.toBuffer(), 'archive.zip', target);
    expect(result.skillName).toBe('my-skill');
    expect(result.fileCount).toBe(2);
    expect(result.installedPath).toBe(path.resolve(target));
    expect(existsSync(path.join(target, 'my-skill', 'SKILL.md'))).toBe(true);
    expect(existsSync(path.join(target, 'my-skill', 'extra.txt'))).toBe(true);
  });

  it('falls back to zip file name when no top-level SKILL.md', async () => {
    const zip = new AdmZip();
    zip.addFile('docs/readme.txt', Buffer.from('x'));
    const target = path.join(tmp, 't2');
    const result = await importZip(zip.toBuffer(), 'cool-skill.zip', target);
    expect(result.skillName).toBe('cool-skill');
  });

  it('rejects zip-slip entry and does not write outside target', async () => {
    const zip = new AdmZip();
    // adm-zip 的 addFile 会清洗 ../, 故直接设置 entryName 注入真实越界路径。
    zip.addFile('placeholder.txt', Buffer.from('evil'));
    zip.getEntries()[0].entryName = '../escape.txt';
    const target = path.join(tmp, 'target');
    await expect(importZip(zip.toBuffer(), 'evil.zip', target)).rejects.toThrow(/zip-slip/i);
    // 确认未写到 target 之外 (tmp/escape.txt 不应存在)
    expect(existsSync(path.join(tmp, 'escape.txt'))).toBe(false);
  });

  it('rejects absolute-path zip-slip entry', async () => {
    const zip = new AdmZip();
    zip.addFile('placeholder.txt', Buffer.from('evil'));
    // 通过 deep relative 逃逸到目标父目录
    zip.getEntries()[0].entryName = '../../outside/evil.txt';
    const target = path.join(tmp, 'sub', 'target');
    await expect(importZip(zip.toBuffer(), 'evil2.zip', target)).rejects.toThrow(/zip-slip/i);
    expect(existsSync(path.join(tmp, 'outside', 'evil.txt'))).toBe(false);
  });
});
