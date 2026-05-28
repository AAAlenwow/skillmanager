// Express 应用工厂 (可注入 Store / Runner 以便测试)。
import express from 'express';
import type { Express } from 'express';
import cors from 'cors';
import { Store } from './workflowStore.js';
import { Runner } from './runner.js';
import { healthRouter } from './routes/health.js';
import { skillsRouter } from './routes/skills.js';
import { directoriesRouter } from './routes/directories.js';
import { workflowsRouter } from './routes/workflows.js';
import { settingsRouter } from './routes/settings.js';
import { importRouter } from './routes/import.js';
import { runRouter } from './routes/run.js';

export interface AppDeps {
  store?: Store;
  runner?: Runner;
}

export function createApp(deps: AppDeps = {}): Express {
  const store = deps.store ?? new Store();
  const runner = deps.runner ?? new Runner({ store });

  const app = express();
  app.use(cors());
  app.use(express.json());

  app.use('/api/health', healthRouter(store));
  app.use('/api/skills', skillsRouter(store));
  app.use('/api/directories', directoriesRouter(store));
  app.use('/api/workflows', workflowsRouter(store));
  app.use('/api/settings', settingsRouter(store));
  app.use('/api/import', importRouter(store));
  app.use('/api/run', runRouter(runner));

  return app;
}
