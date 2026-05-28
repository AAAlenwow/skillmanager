# Skill Studio — API 契约 (前后端解耦接口)

Base URL: `http://localhost:8787/api`
所有响应 JSON (除 `/run` 为 `text/event-stream`)。错误响应：`{ "error": string }` + 合适的 HTTP 状态码。

共享类型定义见 `server/src/types.ts` 与 `client/src/types.ts` (两份保持一致)。

## Health
- `GET /api/health` → `{ ok: true, claudeCliAvailable: boolean, claudeVersion?: string }`

## Skills
- `GET /api/skills` → `{ sources: SkillSource[] }`
  - 扫描所有受管目录 (厂家内置 + 自定义)，返回按来源分组的技能。
- `POST /api/skills/reload` → `{ sources: SkillSource[] }`
  - 重新扫描并返回最新索引 (= reload)。
- `GET /api/skills/:id` → `{ skill: Skill, content: string }`
  - content 为该技能 SKILL.md 的完整正文 (供工作流注入预览)。

## Managed Directories
- `GET /api/directories` → `{ directories: ManagedDir[] }`
- `POST /api/directories` body `{ path: string, label?: string, vendor?: string }`
  → `{ directory: ManagedDir }` (校验 path 存在，否则 400)
- `DELETE /api/directories/:id` → `{ ok: true }` (内置默认目录不可删，返回 400)

## Import (zip)
- `POST /api/import` (multipart/form-data: `file`=zip, `targetDirId`=string)
  → `{ installedPath: string, skillName: string, fileCount: number }`
  - 校验 .zip + 大小上限 (默认 50MB) + 防 zip-slip；解压进 targetDir。
  - 不自动 reload；前端弹框确认后调用 `POST /api/skills/reload`。

## Workflows
- `GET /api/workflows` → `{ workflows: Workflow[] }`
- `POST /api/workflows` body `{ name: string, steps: WorkflowStep[] }` → `{ workflow: Workflow }`
- `PUT /api/workflows/:id` body `{ name?, steps? }` → `{ workflow: Workflow }`
- `DELETE /api/workflows/:id` → `{ ok: true }`

## Run (SSE)
- `POST /api/run` body `{ workflowId?: string, steps?: WorkflowStep[], prompt: string, backend: 'cli'|'api', model?: string }`
  → `Content-Type: text/event-stream`
  - 事件序列：
    - `event: start`  data `{ runId, backend, skillCount, systemPromptChars }`
    - `event: chunk`  data `{ text }`        (可多次)
    - `event: error`  data `{ message }`     (出错时)
    - `event: done`   data `{ runId, durationMs }`
  - `done` 时后端触发 node-notifier 系统通知 (若 notificationsEnabled)。
  - 必须传 workflowId 或 steps 之一；prompt 必填。

## Settings
- `GET /api/settings` → `{ settings: PublicSettings }` (绝不返回明文 apiKey，仅 hasApiKey)
- `PUT /api/settings` body `Partial<{ claudeCliPath, apiKey, defaultBackend, defaultModel, notificationsEnabled }>`
  → `{ settings: PublicSettings }` (apiKey 只写)
