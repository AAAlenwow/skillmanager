import { useCallback, useEffect, useState } from 'react';
import { ApiError, getSettings, updateSettings } from '../lib/api';
import { cx } from '../lib/util';
import { useToast } from '../components/Toast';
import type { Backend, PublicSettings } from '../types';
import styles from './SettingsPage.module.css';

type HealthState =
  | { phase: 'loading' }
  | { phase: 'ok'; cliAvailable: boolean; version?: string }
  | { phase: 'down' };

interface Props {
  health: HealthState;
  onSaved: () => void;
}

export function SettingsPage({ health, onSaved }: Props) {
  const toast = useToast();
  const [settings, setSettings] = useState<PublicSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // local form fields
  const [claudeCliPath, setCliPath] = useState('');
  const [defaultBackend, setBackend] = useState<Backend>('cli');
  const [defaultModel, setModel] = useState('');
  const [notificationsEnabled, setNotify] = useState(true);
  const [apiKey, setApiKey] = useState(''); // write-only
  const [clearKey, setClearKey] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const s = await getSettings();
      setSettings(s);
      setCliPath(s.claudeCliPath ?? '');
      setBackend(s.defaultBackend);
      setModel(s.defaultModel ?? '');
      setNotify(s.notificationsEnabled);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : '无法读取设置，请确认后端已启动。');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const save = useCallback(async () => {
    setSaving(true);
    try {
      const patch: Parameters<typeof updateSettings>[0] = {
        claudeCliPath: claudeCliPath.trim(),
        defaultBackend,
        defaultModel: defaultModel.trim(),
        notificationsEnabled,
      };
      if (clearKey) patch.apiKey = '';
      else if (apiKey.trim()) patch.apiKey = apiKey.trim();

      const s = await updateSettings(patch);
      setSettings(s);
      setApiKey('');
      setClearKey(false);
      toast.success('设置已保存');
      onSaved();
    } catch (e) {
      toast.error('保存失败', e instanceof ApiError ? e.message : '请稍后再试');
    } finally {
      setSaving(false);
    }
  }, [
    claudeCliPath,
    defaultBackend,
    defaultModel,
    notificationsEnabled,
    apiKey,
    clearKey,
    toast,
    onSaved,
  ]);

  if (loading) {
    return (
      <div className={styles.page}>
        <div className={cx('card', styles.panel)}>
          {Array.from({ length: 5 }).map((_, i) => (
            <span key={i} className="skel" style={{ height: 46, marginBottom: 16 }} />
          ))}
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className={styles.page}>
        <div className="alert alert--err" role="alert">
          <span>⚠</span>
          <div>
            <strong>{error}</strong>
            <div style={{ marginTop: 8 }}>
              <button className="btn btn--sm btn--ghost" onClick={load}>
                ↻ 重试
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className={styles.page}>
      <div className={styles.grid}>
        {/* ---- health card ---- */}
        <div className={cx('card', styles.healthCard)}>
          <span className="eyebrow">环境</span>
          <h2 className={styles.cardTitle}>Claude CLI 状态</h2>
          <div className={styles.healthBody}>
            {health.phase === 'loading' && (
              <div className={cx('statpill', 'is-loading')}>
                <span className="led" /> 检测中…
              </div>
            )}
            {health.phase === 'down' && (
              <div className={cx('statpill', 'is-err')}>
                <span className="led" /> 后端离线
              </div>
            )}
            {health.phase === 'ok' && health.cliAvailable && (
              <div className={cx('statpill', 'is-ok')}>
                <span className="led" /> 可用
                {health.version ? ` · ${health.version}` : ''}
              </div>
            )}
            {health.phase === 'ok' && !health.cliAvailable && (
              <div className={cx('statpill', 'is-loading')}>
                <span className="led" /> CLI 未检测到
              </div>
            )}
            <p className={styles.healthNote}>
              CLI 后端使用 <span className="mono">claude -p … --append-system-prompt …</span>{' '}
              注入技能。若不可用，请配置下方 CLI 路径或改用 API 后端。
            </p>
          </div>
        </div>

        {/* ---- main settings ---- */}
        <div className={cx('card', styles.panel)}>
          <span className="eyebrow">配置</span>
          <h2 className={styles.cardTitle}>常规设置</h2>

          <div className="field">
            <label htmlFor="cli">Claude CLI 路径</label>
            <input
              id="cli"
              className="input"
              placeholder="留空使用 PATH 中的 claude"
              value={claudeCliPath}
              onChange={(e) => setCliPath(e.target.value)}
            />
          </div>

          <div className={styles.dual}>
            <div className="field">
              <label>默认后端</label>
              <div className={styles.segment} role="group" aria-label="默认后端">
                {(['cli', 'api'] as Backend[]).map((b) => (
                  <button
                    key={b}
                    className={cx(styles.segBtn, defaultBackend === b && styles.segActive)}
                    onClick={() => setBackend(b)}
                    aria-pressed={defaultBackend === b}
                  >
                    {b === 'cli' ? 'Claude CLI' : 'API'}
                  </button>
                ))}
              </div>
            </div>
            <div className="field">
              <label htmlFor="model">默认模型</label>
              <input
                id="model"
                className="input"
                placeholder="如 sonnet / opus"
                value={defaultModel}
                onChange={(e) => setModel(e.target.value)}
              />
            </div>
          </div>

          {/* API key */}
          <div className="field">
            <label htmlFor="key">
              Anthropic API Key
              {settings?.hasApiKey && !clearKey && (
                <span className={styles.keySet}> · 已设置</span>
              )}
            </label>
            <div className={styles.keyRow}>
              <input
                id="key"
                type="password"
                className="input"
                placeholder={
                  settings?.hasApiKey ? '已保存（留空保持不变）' : 'sk-ant-…（仅本地存储）'
                }
                value={apiKey}
                onChange={(e) => {
                  setApiKey(e.target.value);
                  if (e.target.value) setClearKey(false);
                }}
                disabled={clearKey}
                autoComplete="off"
              />
              {settings?.hasApiKey && (
                <button
                  className={cx('btn', clearKey ? 'btn--danger' : 'btn--ghost')}
                  onClick={() => {
                    setClearKey((v) => !v);
                    setApiKey('');
                  }}
                  type="button"
                >
                  {clearKey ? '将清除' : '清除'}
                </button>
              )}
            </div>
            <span className={styles.keyHint}>
              永不回传明文 · 仅用于 API 后端
            </span>
          </div>

          {/* notifications */}
          <label className={styles.toggleRow}>
            <span className={styles.toggleText}>
              <strong>系统通知</strong>
              <span className="muted">运行完成时发送系统 / 浏览器通知</span>
            </span>
            <button
              type="button"
              role="switch"
              aria-checked={notificationsEnabled}
              className={cx(styles.switch, notificationsEnabled && styles.switchOn)}
              onClick={() => setNotify((v) => !v)}
            >
              <span className={styles.knob} />
            </button>
          </label>

          <div className={styles.saveRow}>
            <button className="btn btn--ghost" onClick={load} disabled={saving}>
              重置
            </button>
            <button className="btn btn--primary" onClick={save} disabled={saving}>
              {saving ? <span className="spinner" /> : '⤓'} 保存设置
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
