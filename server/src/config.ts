// 配置持久化: ~/.skill-studio/config.json
import { promises as fs } from 'node:fs';
import { existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import type { PersistedConfig, ManagedDir } from './types.js';

export const DATA_DIR = path.join(os.homedir(), '.skill-studio');
export const CONFIG_FILE = path.join(DATA_DIR, 'config.json');

interface DefaultDirSeed {
  rel: string; // 相对 homedir 的路径
  vendor: string;
  label: string;
}

const DEFAULT_DIR_SEEDS: DefaultDirSeed[] = [
  { rel: '.claude/skills', vendor: 'claude', label: 'Claude · 用户技能' },
  { rel: '.claude/plugins/cache', vendor: 'claude', label: 'Claude · 插件技能' },
  { rel: '.codex', vendor: 'codex', label: 'Codex · 技能' },
];

export function defaultSettings(): PersistedConfig['settings'] {
  return {
    claudeCliPath: 'claude',
    defaultBackend: 'cli',
    defaultModel: '',
    notificationsEnabled: true,
  };
}

function seedDefaultDirectories(): ManagedDir[] {
  const home = os.homedir();
  const dirs: ManagedDir[] = [];
  for (const seed of DEFAULT_DIR_SEEDS) {
    const abs = path.join(home, seed.rel);
    // 仅 seed 实际存在的目录; 不存在的跳过 (用户后续可手动添加)
    if (!existsSync(abs)) continue;
    dirs.push({
      id: crypto.randomUUID(),
      path: abs,
      label: seed.label,
      vendor: seed.vendor,
      isDefault: true,
    });
  }
  return dirs;
}

function buildDefaultConfig(): PersistedConfig {
  return {
    directories: seedDefaultDirectories(),
    workflows: [],
    settings: defaultSettings(),
  };
}

/**
 * 读取配置; 首次运行时创建数据目录并写入默认配置 (含 seed 默认目录)。
 * @param configFile 可选, 测试时注入临时配置文件路径。
 */
export async function load(configFile: string = CONFIG_FILE): Promise<PersistedConfig> {
  const dir = path.dirname(configFile);
  await fs.mkdir(dir, { recursive: true });
  if (!existsSync(configFile)) {
    const cfg = buildDefaultConfig();
    await save(cfg, configFile);
    return cfg;
  }
  const raw = await fs.readFile(configFile, 'utf8');
  const parsed = JSON.parse(raw) as Partial<PersistedConfig>;
  // 容错: 合并缺失字段
  return {
    directories: Array.isArray(parsed.directories) ? parsed.directories : [],
    workflows: Array.isArray(parsed.workflows) ? parsed.workflows : [],
    settings: { ...defaultSettings(), ...(parsed.settings ?? {}) },
  };
}

/**
 * 写入配置并把文件权限设为 0600。
 * @param configFile 可选, 测试时注入临时配置文件路径。
 */
export async function save(
  config: PersistedConfig,
  configFile: string = CONFIG_FILE,
): Promise<void> {
  const dir = path.dirname(configFile);
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(configFile, JSON.stringify(config, null, 2), 'utf8');
  try {
    await fs.chmod(configFile, 0o600);
  } catch {
    // chmod 在某些平台/文件系统可能失败, 忽略
  }
}
