import { useCallback, useEffect, useState } from 'react';
import { ToastProvider } from './components/Toast';
import { getHealth } from './lib/api';
import { cx } from './lib/util';
import { SkillsPage } from './pages/SkillsPage';
import { WorkflowPage } from './pages/WorkflowPage';
import { RunPage } from './pages/RunPage';
import { SettingsPage } from './pages/SettingsPage';
import type { WorkflowStep } from './types';
import styles from './App.module.css';

type TabId = 'skills' | 'workflow' | 'run' | 'settings';

interface TabDef {
  id: TabId;
  label: string;
  sub: string;
  glyph: string;
}

const TABS: TabDef[] = [
  { id: 'skills', label: '技能', sub: 'Skills', glyph: '◈' },
  { id: 'workflow', label: '工作流', sub: 'Workflow', glyph: '⌬' },
  { id: 'run', label: '运行', sub: 'Run', glyph: '⏵' },
  { id: 'settings', label: '设置', sub: 'Settings', glyph: '⚙' },
];

type HealthState =
  | { phase: 'loading' }
  | { phase: 'ok'; cliAvailable: boolean; version?: string }
  | { phase: 'down' };

function Brand({ health }: { health: HealthState }) {
  let cls = 'is-loading';
  let label = '连接中…';
  if (health.phase === 'down') {
    cls = 'is-err';
    label = '后端离线';
  } else if (health.phase === 'ok') {
    if (health.cliAvailable) {
      cls = 'is-ok';
      label = health.version ? `CLI · ${health.version}` : 'CLI 可用';
    } else {
      cls = 'is-loading';
      label = 'CLI 未配置';
    }
  }
  return (
    <header className={styles.brand}>
      <div className={styles.mark} aria-hidden>
        <span className={styles.markGlow} />
        <span className={styles.markStack}>
          <i style={{ width: 26 }} />
          <i style={{ width: 20 }} />
          <i style={{ width: 13 }} />
        </span>
      </div>
      <div className={styles.brandText}>
        <h1 className={styles.brandTitle}>
          Skill&nbsp;Studio
          <span className={styles.brandZh}>技能工坊</span>
        </h1>
        <p className={styles.brandSub}>
          可视化管理 Agent 技能 · 拖放导入 · 基底叠加工作流编排
        </p>
      </div>
      <div className={cx('statpill', styles.health, `is-${cls.replace('is-', '')}`)}>
        <span className="led" />
        <span>{label}</span>
      </div>
    </header>
  );
}

export default function App() {
  const [tab, setTab] = useState<TabId>('skills');
  const [health, setHealth] = useState<HealthState>({ phase: 'loading' });

  // shared draft workflow steps so Run page can use the current arrangement
  const [draftSteps, setDraftSteps] = useState<WorkflowStep[]>([]);

  const pollHealth = useCallback(async () => {
    try {
      const h = await getHealth();
      setHealth({ phase: 'ok', cliAvailable: h.claudeCliAvailable, version: h.claudeVersion });
    } catch {
      setHealth({ phase: 'down' });
    }
  }, []);

  useEffect(() => {
    pollHealth();
    const t = window.setInterval(pollHealth, 15000);
    return () => window.clearInterval(t);
  }, [pollHealth]);

  return (
    <ToastProvider>
      <div className={styles.shell}>
        <Brand health={health} />

        <nav className={styles.tabs} aria-label="主导航">
          {TABS.map((t) => (
            <button
              key={t.id}
              className={cx(styles.tab, tab === t.id && styles.tabActive)}
              onClick={() => setTab(t.id)}
              aria-current={tab === t.id ? 'page' : undefined}
            >
              <span className={styles.tabGlyph} aria-hidden>
                {t.glyph}
              </span>
              <span className={styles.tabLabel}>{t.label}</span>
              <span className={styles.tabSub}>{t.sub}</span>
            </button>
          ))}
          <span
            className={styles.tabRail}
            style={{ '--idx': TABS.findIndex((t) => t.id === tab) } as React.CSSProperties}
            aria-hidden
          />
        </nav>

        <main className={styles.main} key={tab}>
          {tab === 'skills' && <SkillsPage />}
          {tab === 'workflow' && (
            <WorkflowPage draftSteps={draftSteps} onDraftChange={setDraftSteps} />
          )}
          {tab === 'run' && (
            <RunPage
              draftSteps={draftSteps}
              backendOffline={health.phase === 'down'}
              goToWorkflow={() => setTab('workflow')}
            />
          )}
          {tab === 'settings' && <SettingsPage health={health} onSaved={pollHealth} />}
        </main>

        <footer className={styles.footer}>
          <span className="mono faint">Skill Studio · 本地运行 · 端口 8787</span>
          <span className="mono faint">forge your agents</span>
        </footer>
      </div>
    </ToastProvider>
  );
}
