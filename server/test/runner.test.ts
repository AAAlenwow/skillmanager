import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { promises as fs } from 'node:fs';
import { EventEmitter } from 'node:events';
import os from 'node:os';
import path from 'node:path';
import { Runner, composeSystemPrompt } from '../src/runner.js';
import type { SpawnFn, ClientLike, StreamLike, RunEvents } from '../src/runner.js';
import { Store } from '../src/workflowStore.js';
import { skillIdFor } from '../src/skillRegistry.js';
import type { WorkflowStep } from '../src/types.js';

let tmp: string;
let skillsDir: string;
let configFile: string;
let store: Store;
let skillAId: string;
let skillBId: string;

beforeEach(async () => {
  tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'runner-'));
  skillsDir = path.join(tmp, 'skills');
  configFile = path.join(tmp, 'config.json');

  // 创建两个技能
  const aFile = path.join(skillsDir, 'alpha', 'SKILL.md');
  const bFile = path.join(skillsDir, 'beta', 'SKILL.md');
  await fs.mkdir(path.dirname(aFile), { recursive: true });
  await fs.mkdir(path.dirname(bFile), { recursive: true });
  await fs.writeFile(aFile, `---\nname: Alpha\n---\nALPHA_BODY`, 'utf8');
  await fs.writeFile(bFile, `---\nname: Beta\nvendor: x\n---\nBETA_BODY`, 'utf8');
  skillAId = skillIdFor(aFile);
  skillBId = skillIdFor(bFile);

  store = new Store(configFile);
  // 注入一个受管目录指向 skillsDir
  const cfg = await store.read();
  cfg.directories.push({
    id: 'd1',
    path: skillsDir,
    label: 'Test',
    vendor: 'custom',
    isDefault: false,
  });
  cfg.settings.notificationsEnabled = false; // 测试不发通知
  await new Store(configFile); // noop
  const { save } = await import('../src/config.js');
  await save(cfg, configFile);
});

afterEach(async () => {
  await fs.rm(tmp, { recursive: true, force: true });
});

function collector() {
  const out = {
    start: [] as any[],
    chunks: [] as string[],
    errors: [] as string[],
    done: [] as any[],
  };
  const events: RunEvents = {
    onStart: (i) => out.start.push(i),
    onChunk: (t) => out.chunks.push(t),
    onError: (m) => out.errors.push(m),
    onDone: (i) => out.done.push(i),
  };
  return { out, events };
}

describe('composeSystemPrompt', () => {
  it('composes skills in ascending order with header format', async () => {
    const dirs = await store.listDirectories();
    const wfSteps: WorkflowStep[] = [
      { id: 's-b', skillId: skillBId, role: 'skill', order: 2 },
      { id: 's-a', skillId: skillAId, role: 'base', order: 1 },
    ];
    const { composed, skillCount } = await composeSystemPrompt(wfSteps, dirs);
    expect(skillCount).toBe(2);
    // Alpha (order 1) 在 Beta (order 2) 之前
    const alphaIdx = composed.indexOf('ALPHA_BODY');
    const betaIdx = composed.indexOf('BETA_BODY');
    expect(alphaIdx).toBeGreaterThan(-1);
    expect(betaIdx).toBeGreaterThan(alphaIdx);
    expect(composed).toContain('===== SKILL: Alpha (custom) =====');
    expect(composed).toContain('===== SKILL: Beta (custom) =====');
  });

  it('skips unknown skill ids', async () => {
    const dirs = await store.listDirectories();
    const { skillCount } = await composeSystemPrompt(
      [{ id: 'x', skillId: 'unknown', role: 'skill', order: 0 }],
      dirs,
    );
    expect(skillCount).toBe(0);
  });
});

describe('Runner CLI backend (fake spawn)', () => {
  it('forwards stdout chunks, passes input via stdin, emits start/done', async () => {
    let capturedStdin = '';
    let capturedArgs: string[] = [];
    const fakeSpawn: SpawnFn = (_cmd, args) => {
      capturedArgs = args;
      const child = new EventEmitter() as any;
      child.stdout = new EventEmitter();
      child.stderr = new EventEmitter();
      child.stdin = {
        write: (s: string) => {
          capturedStdin += s;
        },
        end: () => {
          // 模拟异步输出
          setImmediate(() => {
            child.stdout.emit('data', Buffer.from('Hello '));
            child.stdout.emit('data', Buffer.from('World'));
            child.emit('close', 0);
          });
        },
      };
      return child;
    };

    const runner = new Runner({ store, spawn: fakeSpawn });
    const { out, events } = collector();
    const wfSteps: WorkflowStep[] = [
      { id: 's-a', skillId: skillAId, role: 'base', order: 1 },
      { id: 's-b', skillId: skillBId, role: 'skill', order: 2 },
    ];
    await runner.run({ steps: wfSteps, prompt: 'do it', backend: 'cli' }, events);

    expect(out.chunks.join('')).toBe('Hello World');
    expect(out.errors).toHaveLength(0);
    expect(out.start[0].skillCount).toBe(2);
    expect(out.start[0].backend).toBe('cli');
    expect(out.start[0].systemPromptChars).toBeGreaterThan(0);
    expect(out.done[0].runId).toBeTruthy();
    expect(typeof out.done[0].durationMs).toBe('number');
    // stdin 包含组合提示和用户请求
    expect(capturedStdin).toContain('ALPHA_BODY');
    expect(capturedStdin).toContain('BETA_BODY');
    expect(capturedStdin).toContain('# 用户请求');
    expect(capturedStdin).toContain('do it');
    expect(capturedArgs).toContain('-p');
  });

  it('passes --model when model provided', async () => {
    let capturedArgs: string[] = [];
    const fakeSpawn: SpawnFn = (_cmd, args) => {
      capturedArgs = args;
      const child = new EventEmitter() as any;
      child.stdout = new EventEmitter();
      child.stderr = new EventEmitter();
      child.stdin = {
        write: () => {},
        end: () => setImmediate(() => child.emit('close', 0)),
      };
      return child;
    };
    const runner = new Runner({ store, spawn: fakeSpawn });
    const { events } = collector();
    await runner.run(
      { steps: [{ id: 's', skillId: skillAId, role: 'base', order: 0 }], prompt: 'p', backend: 'cli', model: 'claude-x' },
      events,
    );
    expect(capturedArgs).toEqual(['-p', '--model', 'claude-x']);
  });

  it('emits error on non-zero exit code', async () => {
    const fakeSpawn: SpawnFn = () => {
      const child = new EventEmitter() as any;
      child.stdout = new EventEmitter();
      child.stderr = new EventEmitter();
      child.stdin = {
        write: () => {},
        end: () =>
          setImmediate(() => {
            child.stderr.emit('data', Buffer.from('boom'));
            child.emit('close', 1);
          }),
      };
      return child;
    };
    const runner = new Runner({ store, spawn: fakeSpawn });
    const { out, events } = collector();
    await runner.run(
      { steps: [{ id: 's', skillId: skillAId, role: 'base', order: 0 }], prompt: 'p', backend: 'cli' },
      events,
    );
    expect(out.errors.join(' ')).toContain('boom');
    expect(out.done).toHaveLength(1);
  });
});

describe('Runner API backend (fake client)', () => {
  it('forwards text deltas as chunks', async () => {
    await store.updateSettings({ apiKey: 'test-key' });

    let capturedSystem = '';
    let capturedModel = '';
    const fakeCreateClient = (apiKey: string): ClientLike => {
      expect(apiKey).toBe('test-key');
      return {
        messages: {
          stream(params): StreamLike {
            capturedSystem = params.system;
            capturedModel = params.model;
            const handlers: Record<string, Function[]> = { text: [], error: [] };
            const stream: StreamLike = {
              on(event: any, listener: any) {
                handlers[event].push(listener);
                return stream;
              },
              async done() {
                handlers.text.forEach((h) => h('chunk1', 'chunk1'));
                handlers.text.forEach((h) => h('chunk2', 'chunk1chunk2'));
              },
            };
            return stream;
          },
        },
      };
    };

    const runner = new Runner({ store, createClient: fakeCreateClient });
    const { out, events } = collector();
    await runner.run(
      {
        steps: [{ id: 's', skillId: skillAId, role: 'base', order: 0 }],
        prompt: 'hello',
        backend: 'api',
        model: 'claude-test',
      },
      events,
    );
    expect(out.chunks).toEqual(['chunk1', 'chunk2']);
    expect(capturedSystem).toContain('ALPHA_BODY');
    expect(capturedModel).toBe('claude-test');
    expect(out.errors).toHaveLength(0);
  });

  it('errors when no api key configured', async () => {
    const runner = new Runner({ store, createClient: () => { throw new Error('should not be called'); } });
    const { out, events } = collector();
    await runner.run(
      { steps: [{ id: 's', skillId: skillAId, role: 'base', order: 0 }], prompt: 'p', backend: 'api' },
      events,
    );
    expect(out.errors.join(' ')).toContain('API Key');
  });
});

describe('Runner workflowId resolution', () => {
  it('loads steps from stored workflow', async () => {
    const wf = await store.createWorkflow('wf', [
      { id: 's', skillId: skillAId, role: 'base', order: 0 },
    ]);
    const fakeSpawn: SpawnFn = () => {
      const child = new EventEmitter() as any;
      child.stdout = new EventEmitter();
      child.stderr = new EventEmitter();
      child.stdin = {
        write: () => {},
        end: () =>
          setImmediate(() => {
            child.stdout.emit('data', Buffer.from('ok'));
            child.emit('close', 0);
          }),
      };
      return child;
    };
    const runner = new Runner({ store, spawn: fakeSpawn });
    const { out, events } = collector();
    await runner.run({ workflowId: wf.id, prompt: 'p', backend: 'cli' }, events);
    expect(out.start[0].skillCount).toBe(1);
    expect(out.chunks.join('')).toBe('ok');
  });

  it('errors on unknown workflowId', async () => {
    const runner = new Runner({ store });
    const { out, events } = collector();
    await runner.run({ workflowId: 'nope', prompt: 'p', backend: 'cli' }, events);
    expect(out.errors.join(' ')).toContain('工作流不存在');
    expect(out.done).toHaveLength(1);
  });
});
