// /api/settings — 读取 PublicSettings (绝不含明文 apiKey) / 写入 partial。
import { Router } from 'express';
import type { Store } from '../workflowStore.js';
import type { PublicSettings, PersistedConfig } from '../types.js';

function toPublic(settings: PersistedConfig['settings']): PublicSettings {
  return {
    claudeCliPath: settings.claudeCliPath,
    hasApiKey: Boolean(settings.apiKey),
    defaultBackend: settings.defaultBackend,
    defaultModel: settings.defaultModel,
    notificationsEnabled: settings.notificationsEnabled,
  };
}

export function settingsRouter(store: Store): Router {
  const router = Router();

  router.get('/', async (_req, res) => {
    try {
      const settings = await store.getSettings();
      res.json({ settings: toPublic(settings) });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.put('/', async (req, res) => {
    const body = (req.body ?? {}) as Partial<PersistedConfig['settings']>;
    const patch: Partial<PersistedConfig['settings']> = {};
    if (typeof body.claudeCliPath === 'string') patch.claudeCliPath = body.claudeCliPath;
    if (typeof body.apiKey === 'string') patch.apiKey = body.apiKey;
    if (body.defaultBackend === 'cli' || body.defaultBackend === 'api') {
      patch.defaultBackend = body.defaultBackend;
    }
    if (typeof body.defaultModel === 'string') patch.defaultModel = body.defaultModel;
    if (typeof body.notificationsEnabled === 'boolean') {
      patch.notificationsEnabled = body.notificationsEnabled;
    }
    try {
      const settings = await store.updateSettings(patch);
      res.json({ settings: toPublic(settings) });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  return router;
}
