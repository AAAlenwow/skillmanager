// Skill Studio 共享类型契约 (client) — 必须与 server/src/types.ts 保持一致。

export type Vendor = 'claude' | 'codex' | 'custom' | string;

export interface Skill {
  id: string;
  name: string;
  description: string;
  path: string;
  skillFile: string;
  source: string;
  vendor: Vendor;
  hasError?: boolean;
  error?: string;
}

export interface SkillSource {
  id: string;
  vendor: Vendor;
  label: string;
  path: string;
  kind: 'builtin' | 'custom';
  skills: Skill[];
}

export interface ManagedDir {
  id: string;
  path: string;
  label: string;
  vendor: Vendor;
  isDefault: boolean;
}

export type StepRole = 'base' | 'skill';

export interface WorkflowStep {
  id: string;
  skillId: string;
  role: StepRole;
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
  claudeCliPath: string;
  hasApiKey: boolean;
  defaultBackend: Backend;
  defaultModel: string;
  notificationsEnabled: boolean;
}

export interface RunStartEvent {
  runId: string;
  backend: Backend;
  skillCount: number;
  systemPromptChars: number;
}
export interface RunChunkEvent { text: string; }
export interface RunErrorEvent { message: string; }
export interface RunDoneEvent { runId: string; durationMs: number; }
