// /api/skills — 扫描 / reload / 单技能内容。
import { Router } from 'express';
import type { Store } from '../workflowStore.js';
import { scanAll, getSkillContent } from '../skillRegistry.js';

export function skillsRouter(store: Store): Router {
  const router = Router();

  // GET /api/skills — 扫描所有受管目录
  router.get('/', async (_req, res) => {
    try {
      const dirs = await store.listDirectories();
      const sources = await scanAll(dirs);
      res.json({ sources });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  // POST /api/skills/reload — 重新扫描
  router.post('/reload', async (_req, res) => {
    try {
      const dirs = await store.listDirectories();
      const sources = await scanAll(dirs);
      res.json({ sources });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  // GET /api/skills/:id — 单技能正文
  router.get('/:id', async (req, res) => {
    try {
      const dirs = await store.listDirectories();
      const result = await getSkillContent(req.params.id, dirs);
      if (!result) {
        res.status(404).json({ error: '技能不存在' });
        return;
      }
      res.json(result);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  return router;
}
