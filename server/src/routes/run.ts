// POST /api/run — SSE 流式运行。
import { Router } from 'express';
import type { Runner, RunInput } from '../runner.js';
import type {
  RunStartEvent,
  RunChunkEvent,
  RunErrorEvent,
  RunDoneEvent,
} from '../types.js';

export function runRouter(runner: Runner): Router {
  const router = Router();

  router.post('/', async (req, res) => {
    const { workflowId, steps, prompt, backend, model } = req.body ?? {};

    // 校验: 必须 workflowId 或 steps 之一; prompt 必填; backend 合法。
    if (!prompt || typeof prompt !== 'string') {
      res.status(400).json({ error: 'prompt 必填' });
      return;
    }
    if (backend !== 'cli' && backend !== 'api') {
      res.status(400).json({ error: "backend 必须为 'cli' 或 'api'" });
      return;
    }
    const hasSteps = Array.isArray(steps) && steps.length > 0;
    if (!hasSteps && !workflowId) {
      res.status(400).json({ error: '必须提供 workflowId 或 steps 之一' });
      return;
    }

    // 建立 SSE
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
    });
    // 立即 flush 头部 (若可用)
    (res as unknown as { flushHeaders?: () => void }).flushHeaders?.();

    // 客户端在流结束前断开时中止运行并停止写入。
    // 用 res 'close' (而非 req 'close', 后者在请求体读完即触发, 非断连信号)。
    const ac = new AbortController();
    let closed = false;
    res.on('close', () => {
      if (!res.writableEnded) {
        closed = true;
        ac.abort();
      }
    });

    const send = (event: string, data: unknown): void => {
      if (closed || res.writableEnded) return;
      res.write(`event: ${event}\n`);
      res.write(`data: ${JSON.stringify(data)}\n\n`);
    };

    const input: RunInput = {
      workflowId: typeof workflowId === 'string' ? workflowId : undefined,
      steps: hasSteps ? steps : undefined,
      prompt,
      backend,
      model: typeof model === 'string' && model ? model : undefined,
    };

    try {
      await runner.run(
        input,
        {
          onStart: (info: RunStartEvent) => send('start', info),
          onChunk: (text: string) => {
            const payload: RunChunkEvent = { text };
            send('chunk', payload);
          },
          onError: (message: string) => {
            const payload: RunErrorEvent = { message };
            send('error', payload);
          },
          onDone: (info: RunDoneEvent) => send('done', info),
        },
        ac.signal,
      );
    } catch (err) {
      const payload: RunErrorEvent = {
        message: err instanceof Error ? err.message : String(err),
      };
      send('error', payload);
    } finally {
      if (!res.writableEnded) res.end();
    }
  });

  return router;
}
