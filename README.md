# Skill Studio · 技能工坊

本地可视化工具：管理本机已安装的 Agent 技能（Claude / Codex / 自定义目录）、拖放 zip 导入并 reload、用"基底 + 技能叠加"的可视化工作流编排来调用你自己的 agent（Claude CLI 为主，Anthropic API 备选）。完全运行在本机，操作你自己的账号。

## 功能
- **技能管理**：自动扫描 `~/.claude/skills`、`~/.claude/plugins/cache`、`~/.codex`，可手动添加任意自定义目录，按厂家分组展示 + 搜索 + 查看 SKILL.md 正文。
- **拖放导入**：拖入 `.zip` → 解压到所选受管目录 → 弹框确认后 reload，新技能立即可用（含 zip-slip / zip-bomb 防护）。
- **工作流编排**：拖拽排序"基底 + 技能"，命名保存/加载。
- **运行**：选工作流 + 输入提示词 + 选后端 → 把所选技能的 SKILL.md 按顺序拼成系统提示 → 流式输出 → 完成发系统通知 + 浏览器通知。
- **设置**：CLI 路径、默认后端/模型、API Key（仅本地存储、永不回传明文）、通知开关。

## 运行

```bash
# 安装依赖（首次）
npm install

# 开发模式（推荐：前端热更新）
npm run dev
# 打开 http://localhost:5173  （前端 5173 自动代理 /api 到后端 8787）

# 生产模式
npm run build
npm start
# 打开 http://localhost:8787
```

## 其他命令
```bash
npm test        # 后端单元测试 (vitest)
npm run typecheck
```

## 技术栈
- 后端：Express + TypeScript（multer / adm-zip / node-notifier / @anthropic-ai/sdk），vitest。
- 前端：React + Vite + TypeScript，@dnd-kit 拖拽，CSS Modules 设计系统。
- 持久化：`~/.skill-studio/config.json`（权限 600）。

## 安全
- zip-slip 路径穿越防护 + 解压条目数/总大小上限（防 zip-bomb）。
- API Key 仅本地存储，`GET /api/settings` 仅返回 `hasApiKey`。
- 默认仅监听本机；CORS 当前为本地工具放开，若改为非 loopback 监听请收紧。

详细 API 契约见 `docs/API.md`，规格见 `.omc/autopilot/spec.md`。
