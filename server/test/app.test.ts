import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { promises as fs } from 'node:fs';
import { EventEmitter } from 'node:events';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { Store } from '../src/workflowStore.js';
import { Runner } from '../src/runner.js';
import type { SpawnFn } from '../src/runner.js';

let tmp: string;
let configFile: string;
let store: Store;
let app: ReturnType<typeof createApp>;

const fakeSpawn: SpawnFn = () => {
  const child = new EventEmitter() as any;
  child.stdout = new EventEmitter();
  child.stderr = new EventEmitter();
  child.stdin = {
    write: () => {},
    end: () =>
      setImmediate(() => {
        child.stdout.emit('data', Buffer.from('hi'));
        child.emit('close', 0);
      }),
  };
  return child;
};

beforeEach(async () => {
  tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'app-'));
  configFile = path.join(tmp, 'config.json');
  store = new Store(configFile);
  const runner = new Runner({ store, spawn: fakeSpawn });
  app = createApp({ store, runner });
});

afterEach(async () => {
  await fs.rm(tmp, { recursive: true, force: true });
});

describe('GET /api/settings', () => {
  it('never returns plaintext apiKey, only hasApiKey', async () => {
    await store.updateSettings({ apiKey: 'super-secret' });
    const res = await request(app).get('/api/settings');
    expect(res.status).toBe(200);
    expect(res.body.settings.hasApiKey).toBe(true);
    expect(res.body.settings).not.toHaveProperty('apiKey');
    expect(JSON.stringify(res.body)).not.toContain('super-secret');
  });

  it('PUT writes apiKey but GET still hides it', async () => {
    const put = await request(app).put('/api/settings').send({ apiKey: 'k', defaultModel: 'm' });
    expect(put.status).toBe(200);
    expect(put.body.settings.hasApiKey).toBe(true);
    expect(put.body.settings).not.toHaveProperty('apiKey');
    expect(put.body.settings.defaultModel).toBe('m');
  });
});

describe('workflows route', () => {
  it('CRUD via HTTP', async () => {
    const create = await request(app)
      .post('/api/workflows')
      .send({ name: 'wf', steps: [] });
    expect(create.status).toBe(200);
    const id = create.body.workflow.id;

    const list = await request(app).get('/api/workflows');
    expect(list.body.workflows).toHaveLength(1);

    const upd = await request(app).put(`/api/workflows/${id}`).send({ name: 'wf2' });
    expect(upd.body.workflow.name).toBe('wf2');

    const del = await request(app).delete(`/api/workflows/${id}`);
    expect(del.body).toEqual({ ok: true });
  });

  it('rejects missing name', async () => {
    const res = await request(app).post('/api/workflows').send({ steps: [] });
    expect(res.status).toBe(400);
  });
});

describe('directories route', () => {
  it('400 on non-existent path', async () => {
    const res = await request(app)
      .post('/api/directories')
      .send({ path: path.join(tmp, 'ghost') });
    expect(res.status).toBe(400);
  });

  it('adds and lists a real directory', async () => {
    const real = path.join(tmp, 'realdir');
    await fs.mkdir(real);
    const add = await request(app).post('/api/directories').send({ path: real, label: 'R' });
    expect(add.status).toBe(200);
    const list = await request(app).get('/api/directories');
    expect(list.body.directories.some((d: any) => d.id === add.body.directory.id)).toBe(true);
  });
});

describe('skills route', () => {
  it('returns sources array', async () => {
    const res = await request(app).get('/api/skills');
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.sources)).toBe(true);
  });

  it('reload returns sources', async () => {
    const res = await request(app).post('/api/skills/reload');
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.sources)).toBe(true);
  });

  it('404 for unknown skill id', async () => {
    const res = await request(app).get('/api/skills/unknownid');
    expect(res.status).toBe(404);
  });
});

describe('run route validation', () => {
  it('400 when prompt missing', async () => {
    const res = await request(app).post('/api/run').send({ backend: 'cli', steps: [] });
    expect(res.status).toBe(400);
  });

  it('400 when backend invalid', async () => {
    const res = await request(app).post('/api/run').send({ prompt: 'p', backend: 'bad', steps: [{ id: 's', skillId: 'x', role: 'base', order: 0 }] });
    expect(res.status).toBe(400);
  });

  it('400 when neither workflowId nor steps', async () => {
    const res = await request(app).post('/api/run').send({ prompt: 'p', backend: 'cli' });
    expect(res.status).toBe(400);
  });

  it('streams SSE events on valid run', async () => {
    const res = await request(app)
      .post('/api/run')
      .send({ prompt: 'p', backend: 'cli', steps: [{ id: 's', skillId: 'x', role: 'base', order: 0 }] });
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('text/event-stream');
    expect(res.text).toContain('event: start');
    expect(res.text).toContain('event: chunk');
    expect(res.text).toContain('event: done');
  });
});

describe('GET /api/health', () => {
  it('returns ok and boolean claudeCliAvailable', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
    expect(typeof res.body.claudeCliAvailable).toBe('boolean');
  });
});
