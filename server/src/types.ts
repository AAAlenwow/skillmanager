// Skill Studio 共享类型契约 (server)
// 注意: client/src/types.ts 必须与此保持一致。

export type Vendor = 'claude' | 'codex' | 'custom' | string;

export interface Skill {
  id: string; // 稳定 id, 基于来源+路径派生
  name: string; // 来自 SKILL.md frontmatter, 缺省用目录名
  description: string;
  path: string; // SKILL.md 所在目录绝对路径
  skillFile: string; // SKILL.md 文件绝对路径
  source: string; // SkillSource.id
  vendor: Vendor;
  hasError?: boolean;
  error?: string;
}

export interface SkillSource {
  id: string;
  vendor: Vendor;
  label: string; // 展示名, 如 "Claude · 用户技能"
  path: string;
  kind: 'builtin' | 'custom';
  skills: Skill[];
}

export interface ManagedDir {
  id: string;
  path: string;
  label: string;
  vendor: Vendor;
  isDefault: boolean; // 内置默认目录不可删除
}

export type StepRole = 'base' | 'skill';

export interface WorkflowStep {
  id: string; // step 自身 id
  skillId: string; // 引用 Skill.id
  role: StepRole; // 仅作可视化标签; order 决定拼接顺序
  order: number;
}

export interface Workflow {
  id: string;
  name: string;
  steps: WorkflowStep[];
  createdAt: string;
  updatedAt: string;
}

export type Backend = 'cli' | 'api';

export interface PublicSettings {
  claudeCliPath: string; // 默认 'claude'
  hasApiKey: boolean;
  defaultBackend: Backend;
  defaultModel: string;
  notificationsEnabled: boolean;
}

// 持久化文件结构 (~/.skill-studio/config.json)
export interface PersistedConfig {
  directories: ManagedDir[];
  workflows: Workflow[];
  settings: {
    claudeCliPath: string;
    apiKey?: string; // 仅本地存储
    defaultBackend: Backend;
    defaultModel: string;
    notificationsEnabled: boolean;
  };
}

// SSE 事件 data 负载
export interface RunStartEvent {
  runId: string;
  backend: Backend;
  skillCount: number;
  systemPromptChars: number;
}
export interface RunChunkEvent { text: string; }
export interface RunErrorEvent { message: string; }
export interface RunDoneEvent { runId: string; durationMs: number; }
