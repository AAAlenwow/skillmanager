# Skill Studio — 技术规格 (spec)

本地 Web 应用，用于可视化管理本机已安装的 Agent 技能 (Claude / Codex / 自定义)，
支持拖放 zip 导入并 reload，以及"基底 + 技能叠加"的可视化工作流编排与执行。

## 决策 (用户已确认)
- 形态：本地 Web 应用 (Node/Express(TS) 后端 + React+Vite(TS) 前端)。
- 执行后端：Claude CLI 为主 (`claude -p ... --append-system-prompt ...`)，Anthropic API 为备选。
- 技能注入：把所选技能的 `SKILL.md` 正文按拖拽顺序拼接成系统提示词。
- 交付：全量一次交付。
- 设计：用 frontend-design 技能保证视觉吸引力与体验 (用户重点要求)。

## 模块
1. 技能管理：自动扫描厂家目录 + 自定义目录；解析 SKILL.md frontmatter；分组展示 + 搜索。
2. zip 导入：上传 → 校验 (仅 .zip / 大小限制 / 防 zip-slip) → 解压到受管目录 → 弹框确认后 reload。
3. 工作流编排：可视化拖拽排序 (基底 + 叠加技能)；命名保存/加载。
4. 运行：选工作流 + 输入提示词 + 选后端 → 拼接系统提示 → 调 CLI/API → SSE 流式输出 → 完成发系统通知。
5. 设置：受管目录、后端配置 (CLI 路径 / API Key)、通知开关。

## 技术栈
- 后端：Express, multer (上传), adm-zip (解压), node-notifier (通知), @anthropic-ai/sdk (API 备选), vitest (测试)。
- 前端：React, Vite, @dnd-kit (拖拽), 原生 fetch+ReadableStream 读 SSE。
- 持久化：`~/.skill-studio/config.json` (受管目录、工作流、设置；文件权限 600)。
- 端口：后端 8787；前端 Vite dev 5173，代理 `/api` → 8787；生产由后端托管 client/dist。

## 安全
- zip-slip 防护 (解压时校验目标路径在受管目录内)。
- 上传类型/大小校验。
- API Key 仅本地存储、永不回传明文 (GET settings 只返回 hasApiKey)。

## 验收 (PM)
- 启动服务、端到端走查所有流程；功能 + 体验/视觉校验；安全 + 代码质量审查。
- 通过后系统通知 + 消息提醒用户。

详细 API 契约见 `docs/API.md`。
