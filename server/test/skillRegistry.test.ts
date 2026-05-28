import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  scanSource,
  scanAll,
  getSkillContent,
  parseFrontmatter,
  skillIdFor,
} from '../src/skillRegistry.js';
import type { ManagedDir } from '../src/types.js';

let tmp: string;

beforeEach(async () => {
  tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'skreg-'));
});

afterEach(async () => {
  await fs.rm(tmp, { recursive: true, force: true });
});

function dir(p: string): ManagedDir {
  return { id: 'src-1', path: p, label: 'Test', vendor: 'custom', isDefault: false };
}

async function writeSkill(rel: string, content: string): Promise<string> {
  const file = path.join(tmp, rel);
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, content, 'utf8');
  return file;
}

describe('parseFrontmatter', () => {
  it('parses name and description, strips quotes', () => {
    const raw = `---\nname: "My Skill"\ndescription: 'does things'\n---\n# Body\nhello`;
    const fm = parseFrontmatter(raw);
    expect(fm.name).toBe('My Skill');
    expect(fm.description).toBe('does things');
    expect(fm.body).toBe('# Body\nhello');
  });

  it('returns raw body when no frontmatter', () => {
    const raw = `# No frontmatter\ncontent`;
    const fm = parseFrontmatter(raw);
    expect(fm.name).toBeUndefined();
    expect(fm.body).toBe(raw);
  });

  it('handles unterminated frontmatter gracefully', () => {
    const raw = `---\nname: broken\nno closing fence`;
    const fm = parseFrontmatter(raw);
    expect(fm.body).toBe(raw);
  });
});

describe('skillIdFor', () => {
  it('is stable for same path', () => {
    expect(skillIdFor('/a/b/SKILL.md')).toBe(skillIdFor('/a/b/SKILL.md'));
    expect(skillIdFor('/a/b/SKILL.md')).toHaveLength(16);
  });
  it('differs for different paths', () => {
    expect(skillIdFor('/a/SKILL.md')).not.toBe(skillIdFor('/b/SKILL.md'));
  });
});

describe('scanSource', () => {
  it('recursively finds SKILL.md and parses frontmatter', async () => {
    await writeSkill(
      'alpha/SKILL.md',
      `---\nname: Alpha\ndescription: alpha desc\n---\nAlpha body`,
    );
    await writeSkill(
      'nested/deep/beta/skill.md',
      `---\nname: Beta\n---\nBeta body`,
    );
    const source = await scanSource(dir(tmp));
    expect(source.skills).toHaveLength(2);
    const names = source.skills.map((s) => s.name).sort();
    expect(names).toEqual(['Alpha', 'Beta']);
    const alpha = source.skills.find((s) => s.name === 'Alpha')!;
    expect(alpha.description).toBe('alpha desc');
    expect(alpha.id).toBe(skillIdFor(alpha.skillFile));
    expect(alpha.hasError).toBeUndefined();
  });

  it('falls back to parent dir name when name missing', async () => {
    await writeSkill('mydir/SKILL.md', `---\ndescription: x\n---\nbody`);
    const source = await scanSource(dir(tmp));
    expect(source.skills[0].name).toBe('mydir');
    expect(source.skills[0].description).toBe('x');
  });

  it('skips node_modules / .git', async () => {
    await writeSkill('node_modules/pkg/SKILL.md', `---\nname: ShouldSkip\n---\nx`);
    await writeSkill('.git/SKILL.md', `---\nname: AlsoSkip\n---\nx`);
    await writeSkill('real/SKILL.md', `---\nname: Real\n---\nx`);
    const source = await scanSource(dir(tmp));
    expect(source.skills).toHaveLength(1);
    expect(source.skills[0].name).toBe('Real');
  });

  it('does not crash on bad frontmatter content; produces skill', async () => {
    // 二进制/无法解析为 frontmatter 仍应产出 skill (name 回退目录名)
    await writeSkill('weird/SKILL.md', `not really frontmatter: ::: \x00`);
    const source = await scanSource(dir(tmp));
    expect(source.skills).toHaveLength(1);
    expect(source.skills[0].name).toBe('weird');
  });

  it('builtin kind for default dir', async () => {
    await writeSkill('a/SKILL.md', `---\nname: A\n---\nx`);
    const d: ManagedDir = { ...dir(tmp), isDefault: true };
    const source = await scanSource(d);
    expect(source.kind).toBe('builtin');
  });

  it('returns empty for nonexistent directory without throwing', async () => {
    const source = await scanSource(dir(path.join(tmp, 'does-not-exist')));
    expect(source.skills).toEqual([]);
  });
});

describe('getSkillContent', () => {
  it('returns skill + body without frontmatter', async () => {
    const file = await writeSkill(
      'gamma/SKILL.md',
      `---\nname: Gamma\n---\nGamma body line`,
    );
    const id = skillIdFor(file);
    const result = await getSkillContent(id, [dir(tmp)]);
    expect(result).not.toBeNull();
    expect(result!.skill.name).toBe('Gamma');
    expect(result!.content).toBe('Gamma body line');
  });

  it('returns null for unknown id', async () => {
    await writeSkill('x/SKILL.md', `---\nname: X\n---\nx`);
    const result = await getSkillContent('deadbeef', [dir(tmp)]);
    expect(result).toBeNull();
  });
});

describe('scanAll', () => {
  it('scans multiple sources', async () => {
    await writeSkill('s1/SKILL.md', `---\nname: S1\n---\nx`);
    const tmp2 = await fs.mkdtemp(path.join(os.tmpdir(), 'skreg2-'));
    await fs.mkdir(path.join(tmp2, 's2'), { recursive: true });
    await fs.writeFile(path.join(tmp2, 's2', 'SKILL.md'), `---\nname: S2\n---\nx`);
    const d2: ManagedDir = { id: 'src-2', path: tmp2, label: 'T2', vendor: 'custom', isDefault: false };
    const sources = await scanAll([dir(tmp), d2]);
    expect(sources).toHaveLength(2);
    expect(sources[0].skills[0].name).toBe('S1');
    expect(sources[1].skills[0].name).toBe('S2');
    await fs.rm(tmp2, { recursive: true, force: true });
  });
});
