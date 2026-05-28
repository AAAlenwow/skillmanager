// /api/directories — 受管目录 CRUD。
import { Router } from 'express';
import type { Store } from '../workflowStore.js';

export function directoriesRouter(store: Store): Router {
  const router = Router();

  router.get('/', async (_req, res) => {
    try {
      const directories = await store.listDirectories();
      res.json({ directories });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post('/', async (req, res) => {
    const { path: dirPath, label, vendor } = req.body ?? {};
    if (!dirPath || typeof dirPath !== 'string') {
      res.status(400).json({ error: 'path 必填' });
      return;
    }
    try {
      const directory = await store.addDirectory({ path: dirPath, label, vendor });
      res.json({ directory });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.delete('/:id', async (req, res) => {
    try {
      await store.deleteDirectory(req.params.id);
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  return router;
}
