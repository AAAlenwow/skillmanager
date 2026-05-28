// 入口: 创建应用 + 生产托管 client/dist + 监听 8787。
import express from 'express';
import path from 'node:path';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.js';

const PORT = Number(process.env.PORT) || 8787;

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/** 解析 client/dist 路径: 兼容 src (tsx) 与 dist (构建) 两种运行位置。 */
function resolveClientDist(): string | null {
  // src 运行: server/src/index.ts -> ../../client/dist
  // dist 运行: server/dist/index.js -> ../../client/dist
  const candidates = [
    path.resolve(__dirname, '../../client/dist'),
    path.resolve(__dirname, '../client/dist'),
  ];
  for (const c of candidates) {
    if (existsSync(path.join(c, 'index.html'))) return c;
  }
  return null;
}

const app = createApp();

// 生产: 若 client/dist 存在则托管静态资源 + SPA fallback。
const clientDist = resolveClientDist();
if (clientDist) {
  app.use(express.static(clientDist));
  // SPA fallback: 非 /api 请求都回 index.html
  app.get(/^(?!\/api\/).*/, (_req, res) => {
    res.sendFile(path.join(clientDist, 'index.html'));
  });
}

app.listen(PORT, () => {
  console.log(`[skill-studio] server listening on http://localhost:${PORT}`);
  if (clientDist) console.log(`[skill-studio] serving client from ${clientDist}`);
});
