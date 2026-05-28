// 工作流 / 目录 / 设置 的持久化 CRUD (基于 config.ts)。
import { existsSync, statSync } from 'node:fs';
import crypto from 'node:crypto';
import * as config from './config.js';
import type {
  PersistedConfig,
  Workflow,
  WorkflowStep,
  ManagedDir,
} from './types.js';

function nowIso(): string {
  return new Date().toISOString();
}

/**
 * 持久化存储封装。每次操作都重新 load (单进程本地工具, 简单可靠)。
 * configFile 可注入用于测试。
 */
export class Store {
  constructor(private readonly configFile?: string) {}

  async read(): Promise<PersistedConfig> {
    return config.load(this.configFile);
  }

  private async write(cfg: PersistedConfig): Promise<void> {
    await config.save(cfg, this.configFile);
  }

  // ---- Workflows ----

  async listWorkflows(): Promise<Workflow[]> {
    return (await this.read()).workflows;
  }

  async createWorkflow(name: string, steps: WorkflowStep[]): Promise<Workflow> {
    const cfg = await this.read();
    const ts = nowIso();
    const workflow: Workflow = {
      id: crypto.randomUUID(),
      name,
      steps: steps ?? [],
      createdAt: ts,
      updatedAt: ts,
    };
    cfg.workflows.push(workflow);
    await this.write(cfg);
    return workflow;
  }

  async updateWorkflow(
    id: string,
    patch: { name?: string; steps?: WorkflowStep[] },
  ): Promise<Workflow> {
    const cfg = await this.read();
    const wf = cfg.workflows.find((w) => w.id === id);
    if (!wf) throw new Error('工作流不存在');
    if (patch.name !== undefined) wf.name = patch.name;
    if (patch.steps !== undefined) wf.steps = patch.steps;
    wf.updatedAt = nowIso();
    await this.write(cfg);
    return wf;
  }

  async deleteWorkflow(id: string): Promise<void> {
    const cfg = await this.read();
    const before = cfg.workflows.length;
    cfg.workflows = cfg.workflows.filter((w) => w.id !== id);
    if (cfg.workflows.length === before) throw new Error('工作流不存在');
    await this.write(cfg);
  }

  async getWorkflow(id: string): Promise<Workflow | undefined> {
    return (await this.read()).workflows.find((w) => w.id === id);
  }

  // ---- Directories ----

  async listDirectories(): Promise<ManagedDir[]> {
    return (await this.read()).directories;
  }

  async addDirectory(input: {
    path: string;
    label?: string;
    vendor?: string;
  }): Promise<ManagedDir> {
    if (!input.path || !existsSync(input.path) || !statSync(input.path).isDirectory()) {
      throw new Error('路径不存在或不是目录');
    }
    const cfg = await this.read();
    const dir: ManagedDir = {
      id: crypto.randomUUID(),
      path: input.path,
      label: input.label || input.path,
      vendor: input.vendor || 'custom',
      isDefault: false,
    };
    cfg.directories.push(dir);
    await this.write(cfg);
    return dir;
  }

  async deleteDirectory(id: string): Promise<void> {
    const cfg = await this.read();
    const dir = cfg.directories.find((d) => d.id === id);
    if (!dir) throw new Error('目录不存在');
    if (dir.isDefault) throw new Error('内置默认目录不可删除');
    cfg.directories = cfg.directories.filter((d) => d.id !== id);
    await this.write(cfg);
  }

  // ---- Settings ----

  async getSettings(): Promise<PersistedConfig['settings']> {
    return (await this.read()).settings;
  }

  async updateSettings(
    patch: Partial<PersistedConfig['settings']>,
  ): Promise<PersistedConfig['settings']> {
    const cfg = await this.read();
    cfg.settings = { ...cfg.settings, ...patch };
    await this.write(cfg);
    return cfg.settings;
  }
}
