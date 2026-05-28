// GET /api/health — 检测 claude CLI 是否可用。
import { Router } from 'express';
import { spawnSync } from 'node:child_process';
import type { Store } from '../workflowStore.js';

export function healthRouter(store: Store): Router {
  const router = Router();

  router.get('/', async (_req, res) => {
    let claudeCliPath = 'claude';
    try {
      claudeCliPath = (await store.getSettings()).claudeCliPath || 'claude';
    } catch {
      // 配置读取失败时退回默认
    }
    let claudeCliAvailable = false;
    let claudeVersion: string | undefined;
    try {
      const out = spawnSync(claudeCliPath, ['--version'], {
        encoding: 'utf8',
        timeout: 5000,
      });
      if (out.status === 0 && out.stdout) {
        claudeCliAvailable = true;
        claudeVersion = out.stdout.trim();
      }
    } catch {
      claudeCliAvailable = false;
    }
    res.json({ ok: true, claudeCliAvailable, claudeVersion });
  });

  return router;
}
