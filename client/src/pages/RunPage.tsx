import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ApiError,
  getSettings,
  getWorkflows,
  runStream,
  type RunRequest,
} from '../lib/api';
import { useSkills } from '../lib/useSkills';
import { copyText, cx, formatDuration } from '../lib/util';
import { useToast } from '../components/Toast';
import type { Backend, Workflow, WorkflowStep } from '../types';
import styles from './RunPage.module.css';

interface Props {
  draftSteps: WorkflowStep[];
  backendOffline: boolean;
  goToWorkflow: () => void;
}

type RunPhase = 'idle' | 'running' | 'done' | 'error';

interface RunMeta {
  skillCount?: number;
  systemPromptChars?: number;
  durationMs?: number;
  backend?: Backend;
}

const DRAFT_VALUE = '__draft__';

export function RunPage({ draftSteps, backendOffline, goToWorkflow }: Props) {
  const toast = useToast();
  const { byId } = useSkills();

  const [workflows, setWorkflows] = useState<Workflow[]>([]);
  const [selected, setSelected] = useState<string>(DRAFT_VALUE);
  const [prompt, setPrompt] = useState('');
  const [backend, setBackend] = useState<Backend>('cli');
  const [model, setModel] = useState('');

  const [phase, setPhase] = useState<RunPhase>('idle');
  const [output, setOutput] = useState('');
  const [meta, setMeta] = useState<RunMeta>({});
  const [errMsg, setErrMsg] = useState('');
  const [notifyOk, setNotifyOk] = useState(false);

  const abortRef = useRef<AbortController | null>(null);
  const consoleRef = useRef<HTMLDivElement>(null);
  const stickToBottom = useRef(true);
  const erroredRef = useRef(false);
  const durationSetRef = useRef(false);

  // ---- load defaults + workflows ----
  useEffect(() => {
    getWorkflows()
      .then(setWorkflows)
      .catch(() => {});
    getSettings()
      .then((s) => {
        setBackend(s.defaultBackend);
        setModel(s.defaultModel ?? '');
        setNotifyOk(s.notificationsEnabled);
      })
      .catch(() => {});
  }, []);

  // pick draft automatically when present and nothing chosen
  useEffect(() => {
    if (draftSteps.length > 0 && selected !== DRAFT_VALUE && !workflows.some((w) => w.id === selected)) {
      setSelected(DRAFT_VALUE);
    }
  }, [draftSteps, workflows, selected]);

  // ---- autoscroll console ----
  useEffect(() => {
    if (stickToBottom.current && consoleRef.current) {
      consoleRef.current.scrollTop = consoleRef.current.scrollHeight;
    }
  }, [output]);

  const onConsoleScroll = () => {
    const el = consoleRef.current;
    if (!el) return;
    stickToBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
  };

  const activeSteps = useMemo<WorkflowStep[]>(() => {
    if (selected === DRAFT_VALUE) return draftSteps;
    const wf = workflows.find((w) => w.id === selected);
    return wf ? [...wf.steps].sort((a, b) => a.order - b.order) : [];
  }, [selected, draftSteps, workflows]);

  const canRun =
    phase !== 'running' &&
    !backendOffline &&
    prompt.trim().length > 0 &&
    (selected !== DRAFT_VALUE || draftSteps.length > 0);

  // ---- notification ----
  const notify = useCallback(
    (title: string, body: string) => {
      if (!notifyOk) return;
      if (!('Notification' in window)) return;
      if (Notification.permission === 'granted') {
        new Notification(title, { body, silent: false });
      }
    },
    [notifyOk],
  );

  const requestNotifyPermission = useCallback(async () => {
    if (!('Notification' in window)) {
      toast.error('此浏览器不支持通知');
      return;
    }
    const perm = await Notification.requestPermission();
    if (perm === 'granted') toast.success('已开启浏览器通知');
    else toast.info('已忽略通知权限');
  }, [toast]);

  // ---- run ----
  const run = useCallback(async () => {
    if (!canRun) return;
    // request notification permission up front (first run)
    if (notifyOk && 'Notification' in window && Notification.permission === 'default') {
      try {
        await Notification.requestPermission();
      } catch {
        /* ignore */
      }
    }

    setPhase('running');
    setOutput('');
    setErrMsg('');
    setMeta({});
    stickToBottom.current = true;
    erroredRef.current = false;
    durationSetRef.current = false;

    const req: RunRequest = {
      prompt: prompt.trim(),
      backend,
      model: model.trim() || undefined,
    };
    if (selected === DRAFT_VALUE) req.steps = draftSteps;
    else req.workflowId = selected;

    const controller = new AbortController();
    abortRef.current = controller;
    const startedAt = performance.now();

    try {
      await runStream(
        req,
        {
          onStart: (e) =>
            setMeta({
              skillCount: e.skillCount,
              systemPromptChars: e.systemPromptChars,
              backend: e.backend,
            }),
          onChunk: (e) => setOutput((o) => o + e.text),
          onError: (e) => {
            erroredRef.current = true;
            setErrMsg(e.message);
            setPhase('error');
            notify('Skill Studio · 运行失败', e.message.slice(0, 120));
          },
          onDone: (e) => {
            durationSetRef.current = true;
            setMeta((m) => ({ ...m, durationMs: e.durationMs }));
            setPhase((p) => (p === 'error' ? p : 'done'));
            // 失败时已发过"失败"通知, 这里不再发"完成", 避免重复
            if (!erroredRef.current) {
              notify('Skill Studio · 运行完成', `耗时 ${formatDuration(e.durationMs)}`);
            }
          },
        },
        controller.signal,
      );
      // stream ended without explicit done event
      setPhase((p) => (p === 'running' ? 'done' : p));
    } catch (e) {
      if (controller.signal.aborted) {
        setPhase('idle');
        return;
      }
      const msg = e instanceof ApiError ? e.message : '运行失败，请检查后端与配置';
      setErrMsg(msg);
      setPhase('error');
      toast.error('运行失败', msg);
      notify('Skill Studio · 运行失败', msg.slice(0, 120));
    } finally {
      abortRef.current = null;
      // 服务端正常会发 done 事件; 仅当未收到时用本地耗时兜底
      if (!durationSetRef.current) {
        setMeta((m) => ({ ...m, durationMs: Math.round(performance.now() - startedAt) }));
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canRun, prompt, backend, model, selected, draftSteps, notifyOk, notify, toast]);

  const stop = useCallback(() => {
    abortRef.current?.abort();
  }, []);

  const copyOut = useCallback(async () => {
    const ok = await copyText(output);
    if (ok) toast.success('已复制输出');
    else toast.error('复制失败');
  }, [output, toast]);

  const stepCount = activeSteps.length;

  return (
    <div className={styles.page}>
      {/* ---------------- LEFT: controls ---------------- */}
      <section className={cx('card', styles.controls)}>
        <div className={styles.colHead}>
          <span className="eyebrow">配置</span>
          <h2 className={styles.colTitle}>运行参数</h2>
        </div>

        <div className="field">
          <label htmlFor="wf-select">工作流</label>
          <select
            id="wf-select"
            className="select"
            value={selected}
            onChange={(e) => setSelected(e.target.value)}
          >
            <option value={DRAFT_VALUE}>
              当前编排（草稿 · {draftSteps.length} 层）
            </option>
            {workflows.map((w) => (
              <option key={w.id} value={w.id}>
                {w.name} · {w.steps.length} 层
              </option>
            ))}
          </select>
        </div>

        {/* injection preview */}
        <div className={styles.inject}>
          <div className={styles.injectHead}>
            <span className="eyebrow">注入顺序</span>
            <span className="mono muted">{stepCount} 技能</span>
          </div>
          {stepCount === 0 ? (
            <div className={styles.injectEmpty}>
              <span>未选择技能。</span>
              <button className="btn btn--sm btn--ghost" onClick={goToWorkflow}>
                去编排 →
              </button>
            </div>
          ) : (
            <ol className={styles.injectList}>
              {activeSteps.map((s, i) => {
                const skill = byId.get(s.skillId);
                return (
                  <li key={s.id} className={styles.injectItem}>
                    <span className={styles.injectIdx}>{i + 1}</span>
                    <span
                      className={cx(
                        styles.injectRole,
                        s.role === 'base' ? styles.injectBase : styles.injectSkill,
                      )}
                    >
                      {s.role === 'base' ? '基底' : '叠加'}
                    </span>
                    <span className={styles.injectName}>{skill?.name ?? s.skillId}</span>
                  </li>
                );
              })}
            </ol>
          )}
        </div>

        <div className="field">
          <label htmlFor="prompt">提示词</label>
          <textarea
            id="prompt"
            className="textarea"
            placeholder="描述你想让 agent 完成的任务…"
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            rows={5}
          />
        </div>

        <div className={styles.dualRow}>
          <div className="field">
            <label>执行后端</label>
            <div className={styles.segment} role="group" aria-label="执行后端">
              {(['cli', 'api'] as Backend[]).map((b) => (
                <button
                  key={b}
                  className={cx(styles.segBtn, backend === b && styles.segActive)}
                  onClick={() => setBackend(b)}
                  aria-pressed={backend === b}
                >
                  {b === 'cli' ? 'Claude CLI' : 'API'}
                </button>
              ))}
            </div>
          </div>
          <div className="field">
            <label htmlFor="model">模型（可选）</label>
            <input
              id="model"
              className="input"
              placeholder="如 sonnet / opus"
              value={model}
              onChange={(e) => setModel(e.target.value)}
            />
          </div>
        </div>

        {backendOffline && (
          <div className="alert alert--warn">
            <span>⚠</span>
            <span>后端当前离线，运行将失败。请先启动 server。</span>
          </div>
        )}

        <div className={styles.runRow}>
          {phase === 'running' ? (
            <button className="btn btn--danger grow" onClick={stop}>
              ■ 停止
            </button>
          ) : (
            <button className="btn btn--primary grow" onClick={run} disabled={!canRun}>
              ⏵ 运行工作流
            </button>
          )}
        </div>
        {'Notification' in window && Notification.permission === 'default' && notifyOk && (
          <button className={styles.notifyHint} onClick={requestNotifyPermission}>
            🔔 点击允许浏览器在完成时通知你
          </button>
        )}
      </section>

      {/* ---------------- RIGHT: console ---------------- */}
      <section className={styles.consoleCol}>
        <div className={styles.consoleHead}>
          <div className={styles.consoleTitle}>
            <span className={styles.dots} aria-hidden>
              <i /> <i /> <i />
            </span>
            <span className="mono">output · console</span>
          </div>
          <div className={styles.consoleStat}>
            {phase === 'running' && (
              <span className={cx(styles.statChip, styles.statLive)}>
                <span className={styles.liveDot} /> streaming
              </span>
            )}
            {meta.skillCount !== undefined && (
              <span className={styles.statChip}>{meta.skillCount} 技能注入</span>
            )}
            {meta.systemPromptChars !== undefined && (
              <span className={styles.statChip}>
                {meta.systemPromptChars.toLocaleString()} 字符系统提示
              </span>
            )}
            {phase === 'done' && meta.durationMs !== undefined && (
              <span className={cx(styles.statChip, styles.statDone)}>
                ✓ {formatDuration(meta.durationMs)}
              </span>
            )}
            <button
              className={cx('btn', 'btn--ghost', 'btn--sm')}
              onClick={copyOut}
              disabled={!output}
              title="复制输出"
            >
              ⧉ 复制
            </button>
          </div>
        </div>

        <div className={styles.console} ref={consoleRef} onScroll={onConsoleScroll}>
          {phase === 'idle' && !output && (
            <div className={styles.consoleEmpty}>
              <span className={styles.cursor}>▍</span>
              <p>配置左侧参数后点击运行。</p>
              <p className="faint">输出会在此处实时流式呈现。</p>
            </div>
          )}

          {meta.backend && (
            <div className={styles.logStart}>
              <span className={styles.logBadge}>start</span>
              <span>
                backend=<b>{meta.backend}</b> · skills=<b>{meta.skillCount}</b> · sysPrompt=
                <b>{meta.systemPromptChars?.toLocaleString()}</b> chars
              </span>
            </div>
          )}

          {output && <pre className={styles.outputText}>{output}</pre>}

          {phase === 'running' && <span className={styles.streamCursor} aria-hidden />}

          {phase === 'error' && (
            <div className={styles.logError}>
              <span className={styles.logBadgeErr}>error</span>
              <span>{errMsg}</span>
            </div>
          )}

          {phase === 'done' && meta.durationMs !== undefined && (
            <div className={styles.logDone}>
              <span className={styles.logBadgeDone}>done</span>
              <span>完成 · {formatDuration(meta.durationMs)}</span>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
