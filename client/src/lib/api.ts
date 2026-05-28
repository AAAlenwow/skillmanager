// Typed API client for Skill Studio. All requests use relative /api/* paths
// (Vite proxies to backend :8787). Errors surface the server's { error } body.

import type {
  SkillSource,
  Skill,
  ManagedDir,
  Workflow,
  WorkflowStep,
  PublicSettings,
  Backend,
  RunStartEvent,
  RunChunkEvent,
  RunErrorEvent,
  RunDoneEvent,
} from '../types';

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

async function parseError(res: Response): Promise<never> {
  let msg = `请求失败 (${res.status})`;
  try {
    const body = await res.json();
    if (body && typeof body.error === 'string') msg = body.error;
  } catch {
    /* non-JSON body */
  }
  throw new ApiError(msg, res.status);
}

async function json<T>(res: Response): Promise<T> {
  if (!res.ok) return parseError(res);
  return res.json() as Promise<T>;
}

const BASE = '/api';

// ----------------------------------------------------------------- health
export async function getHealth(): Promise<{
  ok: boolean;
  claudeCliAvailable: boolean;
  claudeVersion?: string;
}> {
  const res = await fetch(`${BASE}/health`);
  return json(res);
}

// ----------------------------------------------------------------- skills
export async function getSkills(): Promise<SkillSource[]> {
  const res = await fetch(`${BASE}/skills`);
  const data = await json<{ sources: SkillSource[] }>(res);
  return data.sources;
}

export async function reloadSkills(): Promise<SkillSource[]> {
  const res = await fetch(`${BASE}/skills/reload`, { method: 'POST' });
  const data = await json<{ sources: SkillSource[] }>(res);
  return data.sources;
}

export async function getSkillContent(
  id: string,
): Promise<{ skill: Skill; content: string }> {
  const res = await fetch(`${BASE}/skills/${encodeURIComponent(id)}`);
  return json(res);
}

// --------------------------------------------------------- managed dirs
export async function getDirectories(): Promise<ManagedDir[]> {
  const res = await fetch(`${BASE}/directories`);
  const data = await json<{ directories: ManagedDir[] }>(res);
  return data.directories;
}

export async function createDirectory(input: {
  path: string;
  label?: string;
  vendor?: string;
}): Promise<ManagedDir> {
  const res = await fetch(`${BASE}/directories`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  const data = await json<{ directory: ManagedDir }>(res);
  return data.directory;
}

export async function deleteDirectory(id: string): Promise<void> {
  const res = await fetch(`${BASE}/directories/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
  await json<{ ok: true }>(res);
}

// --------------------------------------------------------------- import
export async function importZip(
  file: File,
  targetDirId: string,
): Promise<{ installedPath: string; skillName: string; fileCount: number }> {
  const form = new FormData();
  form.append('file', file);
  form.append('targetDirId', targetDirId);
  const res = await fetch(`${BASE}/import`, { method: 'POST', body: form });
  return json(res);
}

// ------------------------------------------------------------- workflows
export async function getWorkflows(): Promise<Workflow[]> {
  const res = await fetch(`${BASE}/workflows`);
  const data = await json<{ workflows: Workflow[] }>(res);
  return data.workflows;
}

export async function createWorkflow(input: {
  name: string;
  steps: WorkflowStep[];
}): Promise<Workflow> {
  const res = await fetch(`${BASE}/workflows`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  const data = await json<{ workflow: Workflow }>(res);
  return data.workflow;
}

export async function updateWorkflow(
  id: string,
  input: { name?: string; steps?: WorkflowStep[] },
): Promise<Workflow> {
  const res = await fetch(`${BASE}/workflows/${encodeURIComponent(id)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  const data = await json<{ workflow: Workflow }>(res);
  return data.workflow;
}

export async function deleteWorkflow(id: string): Promise<void> {
  const res = await fetch(`${BASE}/workflows/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
  await json<{ ok: true }>(res);
}

// --------------------------------------------------------------- settings
export async function getSettings(): Promise<PublicSettings> {
  const res = await fetch(`${BASE}/settings`);
  const data = await json<{ settings: PublicSettings }>(res);
  return data.settings;
}

export async function updateSettings(
  patch: Partial<{
    claudeCliPath: string;
    apiKey: string;
    defaultBackend: Backend;
    defaultModel: string;
    notificationsEnabled: boolean;
  }>,
): Promise<PublicSettings> {
  const res = await fetch(`${BASE}/settings`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  });
  const data = await json<{ settings: PublicSettings }>(res);
  return data.settings;
}

// ------------------------------------------------------------ run (SSE)
export interface RunRequest {
  workflowId?: string;
  steps?: WorkflowStep[];
  prompt: string;
  backend: Backend;
  model?: string;
}

export interface RunHandlers {
  onStart?: (e: RunStartEvent) => void;
  onChunk?: (e: RunChunkEvent) => void;
  onError?: (e: RunErrorEvent) => void;
  onDone?: (e: RunDoneEvent) => void;
}

/**
 * POST /api/run and consume the text/event-stream response manually
 * (EventSource cannot POST). Parses `event:` / `data:` frames from the
 * ReadableStream. Returns when the stream completes. Pass an AbortSignal
 * to cancel mid-run.
 */
export async function runStream(
  req: RunRequest,
  handlers: RunHandlers,
  signal?: AbortSignal,
): Promise<void> {
  const res = await fetch(`${BASE}/run`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
    body: JSON.stringify(req),
    signal,
  });

  if (!res.ok || !res.body) {
    if (!res.ok) return parseError(res);
    throw new ApiError('无响应流', 500);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  const dispatch = (rawEvent: string) => {
    // an SSE frame: lines of `event:` and `data:`
    let eventName = 'message';
    const dataLines: string[] = [];
    for (const line of rawEvent.split('\n')) {
      if (line.startsWith('event:')) eventName = line.slice(6).trim();
      else if (line.startsWith('data:')) dataLines.push(line.slice(5).trimStart());
      // ignore comment lines (`:`), id:, retry:
    }
    if (dataLines.length === 0) return;
    const dataStr = dataLines.join('\n');
    let payload: unknown;
    try {
      payload = JSON.parse(dataStr);
    } catch {
      payload = { text: dataStr };
    }
    switch (eventName) {
      case 'start':
        handlers.onStart?.(payload as RunStartEvent);
        break;
      case 'chunk':
        handlers.onChunk?.(payload as RunChunkEvent);
        break;
      case 'error':
        handlers.onError?.(payload as RunErrorEvent);
        break;
      case 'done':
        handlers.onDone?.(payload as RunDoneEvent);
        break;
      default:
        break;
    }
  };

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      // frames separated by blank line
      let idx: number;
      while ((idx = buffer.indexOf('\n\n')) !== -1) {
        const frame = buffer.slice(0, idx);
        buffer = buffer.slice(idx + 2);
        if (frame.trim()) dispatch(frame);
      }
    }
    // flush any trailing frame
    buffer += decoder.decode();
    if (buffer.trim()) dispatch(buffer);
  } finally {
    reader.releaseLock();
  }
}
