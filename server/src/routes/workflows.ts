// /api/workflows — 工作流 CRUD。
import { Router } from 'express';
import type { Store } from '../workflowStore.js';

export function workflowsRouter(store: Store): Router {
  const router = Router();

  router.get('/', async (_req, res) => {
    try {
      const workflows = await store.listWorkflows();
      res.json({ workflows });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post('/', async (req, res) => {
    const { name, steps } = req.body ?? {};
    if (!name || typeof name !== 'string') {
      res.status(400).json({ error: 'name 必填' });
      return;
    }
    if (!Array.isArray(steps)) {
      res.status(400).json({ error: 'steps 必须为数组' });
      return;
    }
    try {
      const workflow = await store.createWorkflow(name, steps);
      res.json({ workflow });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.put('/:id', async (req, res) => {
    const { name, steps } = req.body ?? {};
    try {
      const workflow = await store.updateWorkflow(req.params.id, { name, steps });
      res.json({ workflow });
    } catch (err) {
      res.status(404).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.delete('/:id', async (req, res) => {
    try {
      await store.deleteWorkflow(req.params.id);
      res.json({ ok: true });
    } catch (err) {
      res.status(404).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  return router;
}
