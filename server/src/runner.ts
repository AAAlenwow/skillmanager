// 运行器: 组合系统提示 (基底 + 技能叠加), 调用 CLI 或 Anthropic API, 流式输出。
import { spawn as nodeSpawn } from 'node:child_process';
import type { ChildProcessWithoutNullStreams } from 'node:child_process';
import crypto from 'node:crypto';
import Anthropic from '@anthropic-ai/sdk';
import type { WorkflowStep, Backend, ManagedDir } from './types.js';
import { scanAll, readSkillBody } from './skillRegistry.js';
import type { Store } from './workflowStore.js';
import { notify } from './notifier.js';

// ---- 可注入依赖 (测试用) ----

export type SpawnFn = (
  command: string,
  args: string[],
) => ChildProcessWithoutNullStreams;

export interface StreamLike {
  on(event: 'text', listener: (delta: string, snapshot: string) => void): unknown;
  on(event: 'error', listener: (err: unknown) => void): unknown;
  done(): Promise<void>;
}

export interface ClientLike {
  messages: {
    stream(params: {
      model: string;
      system: string;
      max_tokens: number;
      messages: Array<{ role: 'user'; content: string }>;
    }): StreamLike;
  };
}

export type CreateClientFn = (apiKey: string) => ClientLike;

export interface RunnerDeps {
  store: Store;
  spawn?: SpawnFn;
  createClient?: CreateClientFn;
}

// ---- 事件回调 ----

export interface RunEvents {
  onStart: (info: {
    runId: string;
    backend: Backend;
    skillCount: number;
    systemPromptChars: number;
  }) => void;
  onChunk: (text: string) => void;
  onError: (message: string) => void;
  onDone: (info: { runId: string; durationMs: number }) => void;
}

export interface RunInput {
  steps?: WorkflowStep[];
  workflowId?: string;
  prompt: string;
  backend: Backend;
  model?: string;
}

const DEFAULT_API_MODEL = 'claude-sonnet-4-6';

/**
 * 组合系统提示: steps 按 order 升序, 逐个取 skill 正文拼接。
 * 返回 { composed, skillCount }。
 */
export async function composeSystemPrompt(
  steps: WorkflowStep[],
  dirs: ManagedDir[],
): Promise<{ composed: string; skillCount: number }> {
  const ordered = [...steps].sort((a, b) => a.order - b.order);
  const sources = await scanAll(dirs);
  const byId = new Map<string, { name: string; vendor: string; skill: typeof sources[number]['skills'][number] }>();
  for (const source of sources) {
    for (const skill of source.skills) {
      byId.set(skill.id, { name: skill.name, vendor: String(skill.vendor), skill });
    }
  }

  let composed = '';
  let skillCount = 0;
  for (const step of ordered) {
    const found = byId.get(step.skillId);
    if (!found) continue; // 技能已不存在, 跳过
    const body = await readSkillBody(found.skill);
    composed += `\n\n===== SKILL: ${found.name} (${found.vendor}) =====\n${body}\n`;
    skillCount++;
  }
  return { composed, skillCount };
}

export class Runner {
  private readonly store: Store;
  private readonly spawnFn: SpawnFn;
  private readonly createClient: CreateClientFn;

  constructor(deps: RunnerDeps) {
    this.store = deps.store;
    this.spawnFn = deps.spawn ?? (nodeSpawn as unknown as SpawnFn);
    this.createClient =
      deps.createClient ?? ((apiKey: string) => new Anthropic({ apiKey }) as unknown as ClientLike);
  }

  /** 执行一次运行, 通过 events 回调推送进度。 */
  async run(input: RunInput, events: RunEvents, signal?: AbortSignal): Promise<void> {
    const runId = crypto.randomUUID();
    const startedAt = Date.now();

    // 包装 events 以追踪是否发生过错误, 用于区分完成/失败通知。
    let errored = false;
    const wrapped: RunEvents = {
      onStart: events.onStart,
      onChunk: events.onChunk,
      onError: (message: string) => {
        errored = true;
        events.onError(message);
      },
      onDone: events.onDone,
    };

    const cfg = await this.store.read();
    const dirs = cfg.directories;
    const settings = cfg.settings;

    // 解析 steps
    let steps: WorkflowStep[];
    if (input.steps && input.steps.length > 0) {
      steps = input.steps;
    } else if (input.workflowId) {
      const wf = await this.store.getWorkflow(input.workflowId);
      if (!wf) {
        wrapped.onError('工作流不存在');
        wrapped.onDone({ runId, durationMs: Date.now() - startedAt });
        return;
      }
      steps = wf.steps;
    } else {
      steps = [];
    }

    const { composed, skillCount } = await composeSystemPrompt(steps, dirs);

    wrapped.onStart({
      runId,
      backend: input.backend,
      skillCount,
      systemPromptChars: composed.length,
    });

    try {
      if (input.backend === 'cli') {
        await this.runCli(composed, input, settings.claudeCliPath, wrapped, signal);
      } else {
        await this.runApi(composed, input, settings.apiKey, wrapped);
      }
    } catch (err) {
      wrapped.onError(err instanceof Error ? err.message : String(err));
    }

    const durationMs = Date.now() - startedAt;
    const aborted = signal?.aborted ?? false;
    // 中止时不发通知; 否则按成功/失败发送对应消息, 避免失败仍提示"完成"。
    if (settings.notificationsEnabled && !aborted) {
      await notify({
        title: 'Skill Studio',
        message: errored ? `运行失败 (${durationMs}ms)` : `运行完成 (${durationMs}ms)`,
      });
    }
    wrapped.onDone({ runId, durationMs });
  }

  /** CLI 后端: 通过 stdin 传入完整输入, 规避 argv 长度限制。 */
  private runCli(
    composed: string,
    input: RunInput,
    claudeCliPath: string,
    events: RunEvents,
    signal?: AbortSignal,
  ): Promise<void> {
    return new Promise<void>((resolve) => {
      if (signal?.aborted) {
        resolve();
        return;
      }
      const model = input.model || undefined;
      const args = ['-p'];
      if (model) args.push('--model', model);

      const fullInput = `${composed}\n\n# 用户请求\n${input.prompt}`;

      let child: ChildProcessWithoutNullStreams;
      try {
        child = this.spawnFn(claudeCliPath, args);
      } catch (err) {
        events.onError(`无法启动 CLI: ${err instanceof Error ? err.message : String(err)}`);
        resolve();
        return;
      }

      let settled = false;
      const onAbort = (): void => {
        try {
          child.kill();
        } catch {
          /* ignore */
        }
        finish();
      };
      const finish = (): void => {
        if (settled) return;
        settled = true;
        signal?.removeEventListener('abort', onAbort);
        resolve();
      };
      signal?.addEventListener('abort', onAbort);

      let stderr = '';
      child.stdout.on('data', (data: Buffer) => {
        events.onChunk(data.toString());
      });
      child.stderr.on('data', (data: Buffer) => {
        stderr += data.toString();
      });
      child.on('error', (err: Error) => {
        events.onError(`CLI 执行错误: ${err.message}`);
        finish();
      });
      child.on('close', (code: number | null) => {
        if (!signal?.aborted && code && code !== 0) {
          events.onError(`CLI 退出码 ${code}${stderr ? `: ${stderr.trim()}` : ''}`);
        }
        finish();
      });

      // 子进程提前退出时写 stdin 会抛 EPIPE, 静默忽略 (fake 的 stdin 无 on, 用可选链跳过)
      child.stdin.on?.('error', () => {});
      // 通过 stdin 传入, 然后 end
      child.stdin.write(fullInput);
      child.stdin.end();
    });
  }

  /** API 后端: @anthropic-ai/sdk 流式。 */
  private async runApi(
    composed: string,
    input: RunInput,
    apiKey: string | undefined,
    events: RunEvents,
  ): Promise<void> {
    if (!apiKey) {
      events.onError('未配置 API Key, 无法使用 API 后端');
      return;
    }
    const client = this.createClient(apiKey);
    const stream = client.messages.stream({
      model: input.model || DEFAULT_API_MODEL,
      system: composed,
      max_tokens: 4096,
      messages: [{ role: 'user', content: input.prompt }],
    });
    stream.on('text', (delta: string) => {
      events.onChunk(delta);
    });
    let streamError: string | null = null;
    stream.on('error', (err: unknown) => {
      streamError = err instanceof Error ? err.message : String(err);
    });
    await stream.done();
    if (streamError) {
      events.onError(streamError);
    }
  }
}
