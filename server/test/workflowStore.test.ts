import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Store } from '../src/workflowStore.js';
import * as config from '../src/config.js';
import type { WorkflowStep } from '../src/types.js';

let tmp: string;
let configFile: string;
let store: Store;

beforeEach(async () => {
  tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'wfstore-'));
  configFile = path.join(tmp, 'config.json');
  store = new Store(configFile);
});

afterEach(async () => {
  await fs.rm(tmp, { recursive: true, force: true });
});

const sampleSteps: WorkflowStep[] = [
  { id: 's1', skillId: 'skill-a', role: 'base', order: 0 },
  { id: 's2', skillId: 'skill-b', role: 'skill', order: 1 },
];

describe('config defaults', () => {
  it('creates config with default settings on first load', async () => {
    const cfg = await config.load(configFile);
    expect(cfg.settings.claudeCliPath).toBe('claude');
    expect(cfg.settings.defaultBackend).toBe('cli');
    expect(cfg.settings.notificationsEnabled).toBe(true);
    expect(cfg.settings.apiKey).toBeUndefined();
    expect(Array.isArray(cfg.workflows)).toBe(true);
  });

  it('persists config file with 0600 permissions', async () => {
    await config.load(configFile);
    const st = await fs.stat(configFile);
    // 仅 owner 读写
    expect(st.mode & 0o777).toBe(0o600);
  });
});

describe('workflow CRUD', () => {
  it('round-trips create / list / update / delete', async () => {
    const created = await store.createWorkflow('wf1', sampleSteps);
    expect(created.id).toBeTruthy();
    expect(created.name).toBe('wf1');
    expect(created.createdAt).toBe(created.updatedAt);

    const list = await store.listWorkflows();
    expect(list).toHaveLength(1);
    expect(list[0].steps).toHaveLength(2);

    const updated = await store.updateWorkflow(created.id, { name: 'wf1-renamed' });
    expect(updated.name).toBe('wf1-renamed');
    expect(updated.updatedAt >= updated.createdAt).toBe(true);

    await store.deleteWorkflow(created.id);
    expect(await store.listWorkflows()).toHaveLength(0);
  });

  it('throws when updating/deleting unknown workflow', async () => {
    await expect(store.updateWorkflow('nope', { name: 'x' })).rejects.toThrow();
    await expect(store.deleteWorkflow('nope')).rejects.toThrow();
  });

  it('persists across store instances', async () => {
    const created = await store.createWorkflow('persisted', sampleSteps);
    const store2 = new Store(configFile);
    const list = await store2.listWorkflows();
    expect(list.map((w) => w.id)).toContain(created.id);
  });
});

describe('directories', () => {
  it('adds a directory that exists', async () => {
    const realDir = path.join(tmp, 'mydir');
    await fs.mkdir(realDir);
    const dir = await store.addDirectory({ path: realDir, label: 'Mine', vendor: 'custom' });
    expect(dir.path).toBe(realDir);
    expect(dir.isDefault).toBe(false);
    expect((await store.listDirectories()).some((d) => d.id === dir.id)).toBe(true);
  });

  it('rejects adding a non-existent directory', async () => {
    await expect(
      store.addDirectory({ path: path.join(tmp, 'ghost') }),
    ).rejects.toThrow();
  });

  it('rejects adding a file path (not a directory)', async () => {
    const file = path.join(tmp, 'afile.txt');
    await fs.writeFile(file, 'x');
    await expect(store.addDirectory({ path: file })).rejects.toThrow();
  });

  it('default directory cannot be deleted', async () => {
    // 手动注入一个 default 目录
    const cfg = await store.read();
    const realDir = path.join(tmp, 'builtin');
    await fs.mkdir(realDir);
    cfg.directories.push({
      id: 'default-1',
      path: realDir,
      label: 'Builtin',
      vendor: 'claude',
      isDefault: true,
    });
    await config.save(cfg, configFile);

    await expect(store.deleteDirectory('default-1')).rejects.toThrow(/不可删除/);
    // 仍存在
    expect((await store.listDirectories()).some((d) => d.id === 'default-1')).toBe(true);
  });

  it('custom directory can be deleted', async () => {
    const realDir = path.join(tmp, 'todelete');
    await fs.mkdir(realDir);
    const dir = await store.addDirectory({ path: realDir });
    await store.deleteDirectory(dir.id);
    expect((await store.listDirectories()).some((d) => d.id === dir.id)).toBe(false);
  });
});

describe('settings', () => {
  it('updates settings partially', async () => {
    const s = await store.updateSettings({ apiKey: 'secret', defaultModel: 'm1' });
    expect(s.apiKey).toBe('secret');
    expect(s.defaultModel).toBe('m1');
    // 其它字段保留默认
    expect(s.claudeCliPath).toBe('claude');
  });
});
