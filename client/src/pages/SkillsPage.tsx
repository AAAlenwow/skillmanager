import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ApiError,
  createDirectory,
  deleteDirectory,
  getDirectories,
  getSkillContent,
  getSkills,
  importZip,
  reloadSkills,
} from '../lib/api';
import { cx, shortPath, vendorClass, vendorLabel } from '../lib/util';
import { useToast } from '../components/Toast';
import { Modal } from '../components/Modal';
import { ImportDropzone } from '../components/ImportDropzone';
import type { ManagedDir, Skill, SkillSource, Vendor } from '../types';
import styles from './SkillsPage.module.css';

interface PendingImport {
  skillName: string;
  fileCount: number;
  installedPath: string;
}

interface SkillViewerState {
  skill: Skill;
  loading: boolean;
  content?: string;
  error?: string;
}

/* ------------------------------------------------------------------ helpers */

/** Derive a stable "source key" from vendor + kind + path for visual identity. */
function sourceKey(src: SkillSource): 'mine' | 'claude' | 'codex' | 'custom' | 'other' {
  const p = src.path.toLowerCase();
  // Custom user-added directories
  if (src.kind === 'custom') return 'custom';
  // ~/.claude/skills  — user's own skills
  if (p.includes('.claude/skills') && !p.includes('plugin')) return 'mine';
  // ~/.claude/plugins/cache — marketplace/plugin skills
  if (p.includes('.claude/plugins') || p.includes('plugin')) return 'claude';
  if (src.vendor === 'claude') return 'claude';
  if (src.vendor === 'codex') return 'codex';
  return 'other';
}

const SOURCE_META: Record<
  'mine' | 'claude' | 'codex' | 'custom' | 'other',
  { icon: string; label: string; hint: string; barClass: string; iconClass: string; badgeClass: string }
> = {
  mine: {
    icon: '★',
    label: '我的技能',
    hint: '本机 ~/.claude/skills — 你自己创建或安装的技能',
    barClass: styles['groupBar--mine'],
    iconClass: styles['groupIcon--mine'],
    badgeClass: styles.mineBadge,
  },
  claude: {
    icon: '◈',
    label: '插件市场',
    hint: '~/.claude/plugins/cache — 插件市场分发的厂家技能',
    barClass: styles['groupBar--claude'],
    iconClass: styles['groupIcon--claude'],
    badgeClass: '',
  },
  codex: {
    icon: '⌬',
    label: 'Codex',
    hint: '~/.codex — OpenAI Codex agent 技能',
    barClass: styles['groupBar--codex'],
    iconClass: styles['groupIcon--codex'],
    badgeClass: '',
  },
  custom: {
    icon: '⊕',
    label: '自定义目录',
    hint: '手动添加的受管目录',
    barClass: styles['groupBar--custom'],
    iconClass: styles['groupIcon--custom'],
    badgeClass: '',
  },
  other: {
    icon: '◫',
    label: '其他来源',
    hint: '',
    barClass: styles['groupBar--other'],
    iconClass: '',
    badgeClass: '',
  },
};

/** Sort sources: mine first, then claude, codex, custom, other */
const SOURCE_ORDER: Record<string, number> = { mine: 0, claude: 1, codex: 2, custom: 3, other: 4 };

function sortedSources(sources: SkillSource[]): SkillSource[] {
  return [...sources].sort(
    (a, b) => (SOURCE_ORDER[sourceKey(a)] ?? 9) - (SOURCE_ORDER[sourceKey(b)] ?? 9),
  );
}

/** Card vendor modifier for light theme */
function cardVendorClass(vendor: Vendor): string {
  if (vendor === 'claude') return styles['skillCard--claude'];
  if (vendor === 'codex')  return styles['skillCard--codex'];
  if (vendor === 'custom') return styles['skillCard--custom'];
  return styles['skillCard--mine'];
}

/* ================================================================ page */
export function SkillsPage() {
  const toast = useToast();
  const [sources, setSources] = useState<SkillSource[]>([]);
  const [dirs, setDirs] = useState<ManagedDir[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [reloading, setReloading] = useState(false);

  const [viewer, setViewer] = useState<SkillViewerState | null>(null);
  const [pendingImport, setPendingImport] = useState<PendingImport | null>(null);
  const [confirmingReload, setConfirmingReload] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [s, d] = await Promise.all([getSkills(), getDirectories()]);
      setSources(s);
      setDirs(d);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : '无法连接后端，请确认服务已启动。');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const handleReload = useCallback(async () => {
    setReloading(true);
    try {
      const s = await reloadSkills();
      setSources(s);
      toast.success('已重新扫描技能索引', `共 ${s.reduce((n, g) => n + g.skills.length, 0)} 个技能`);
    } catch (e) {
      toast.error('重载失败', e instanceof ApiError ? e.message : '请稍后再试');
    } finally {
      setReloading(false);
    }
  }, [toast]);

  // import flow
  const onImported = useCallback((res: PendingImport) => { setPendingImport(res); }, []);

  const confirmReloadAfterImport = useCallback(async () => {
    if (!pendingImport) return;
    setConfirmingReload(true);
    try {
      const s = await reloadSkills();
      setSources(s);
      toast.success(`${pendingImport.skillName} 已可用`, '索引已刷新');
    } catch (e) {
      toast.error('刷新索引失败', e instanceof ApiError ? e.message : '可稍后手动重载');
    } finally {
      setConfirmingReload(false);
      setPendingImport(null);
    }
  }, [pendingImport, toast]);

  // skill viewer
  const openSkill = useCallback(async (skill: Skill) => {
    setViewer({ skill, loading: true });
    try {
      const res = await getSkillContent(skill.id);
      setViewer({ skill: res.skill, loading: false, content: res.content });
    } catch (e) {
      setViewer({ skill, loading: false, error: e instanceof ApiError ? e.message : '无法读取技能正文' });
    }
  }, []);

  // filtering + sorting
  const sorted = useMemo(() => sortedSources(sources), [sources]);
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return sorted;
    return sorted
      .map((src) => ({
        ...src,
        skills: src.skills.filter(
          (s) =>
            s.name.toLowerCase().includes(q) ||
            s.description.toLowerCase().includes(q) ||
            s.id.toLowerCase().includes(q),
        ),
      }))
      .filter((src) => src.skills.length > 0);
  }, [sorted, query]);

  const totalSkills   = sources.reduce((n, g) => n + g.skills.length, 0);
  const visibleSkills = filtered.reduce((n, g) => n + g.skills.length, 0);

  return (
    <div className={styles.page}>
      {/* toolbar */}
      <div className={styles.toolbar}>
        <div className={styles.searchWrap}>
          <span className={styles.searchIcon} aria-hidden>⌕</span>
          <input
            className={cx('input', styles.search)}
            placeholder="搜索技能名称或描述…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label="搜索技能"
          />
          {query && (
            <button className={styles.clear} onClick={() => setQuery('')} aria-label="清除搜索">✕</button>
          )}
        </div>
        <div className={styles.toolMeta}>
          <span className="mono muted">
            {query ? `${visibleSkills} / ${totalSkills}` : totalSkills} 技能
          </span>
          <button
            className={cx('btn', 'btn--ghost', 'btn--sm')}
            onClick={handleReload}
            disabled={reloading || loading}
          >
            {reloading ? <span className="spinner" /> : '↻'} 重载
          </button>
        </div>
      </div>

      <div className={styles.layout}>
        {/* left: skills */}
        <section className={styles.main}>
          {loading && <SkeletonGrid />}

          {!loading && error && (
            <div className="alert alert--err" role="alert">
              <span>⚠</span>
              <div>
                <strong>{error}</strong>
                <div style={{ marginTop: 8 }}>
                  <button className="btn btn--sm btn--ghost" onClick={load}>↻ 重试</button>
                </div>
              </div>
            </div>
          )}

          {!loading && !error && totalSkills === 0 && (
            <div className="empty">
              <span className="glyph">◌</span>
              <strong>还没有任何技能</strong>
              <span>拖入一个 .zip 技能包，或添加包含 SKILL.md 的目录。</span>
            </div>
          )}

          {!loading && !error && totalSkills > 0 && visibleSkills === 0 && (
            <div className="empty">
              <span className="glyph">⌕</span>
              <strong>没有匹配「{query}」的技能</strong>
              <button className="btn btn--sm btn--ghost" onClick={() => setQuery('')}>清除搜索</button>
            </div>
          )}

          {!loading && !error && filtered.map((src, gi) => (
            <SourceGroup
              key={src.id}
              src={src}
              animDelay={gi * 60}
              onOpenSkill={openSkill}
            />
          ))}
        </section>

        {/* right: rail */}
        <aside className={styles.rail}>
          <ImportDropzone
            dirs={dirs}
            onImported={onImported}
            onError={(m) => toast.error('导入失败', m)}
          />
          <DirectoryManager
            dirs={dirs}
            onChange={setDirs}
            afterAdd={load}
            toast={toast}
          />
        </aside>
      </div>

      {/* skill content viewer */}
      <Modal
        open={!!viewer}
        onClose={() => setViewer(null)}
        size="lg"
        eyebrow={viewer ? vendorLabel(viewer.skill.vendor) + ' · SKILL.md' : ''}
        title={viewer?.skill.name}
        footer={<button className="btn btn--ghost" onClick={() => setViewer(null)}>关闭</button>}
      >
        {viewer?.loading && (
          <div className={styles.viewerLoading}><span className="spinner" /> 正在读取正文…</div>
        )}
        {viewer?.error && (
          <div className="alert alert--err"><span>⚠</span><span>{viewer.error}</span></div>
        )}
        {viewer?.content !== undefined && (
          <>
            <p className={styles.viewerDesc}>{viewer.skill.description}</p>
            <div className={cx('mono', styles.viewerPath)}>{viewer.skill.path}</div>
            <pre className={styles.viewerBody}>{viewer.content}</pre>
          </>
        )}
      </Modal>

      {/* import → reload confirmation */}
      <Modal
        open={!!pendingImport}
        onClose={() => setPendingImport(null)}
        size="sm"
        eyebrow="导入完成"
        title={`已导入 ${pendingImport?.skillName ?? ''}`}
        footer={
          <>
            <button className="btn btn--ghost" onClick={() => setPendingImport(null)} disabled={confirmingReload}>稍后</button>
            <button className="btn btn--primary" onClick={confirmReloadAfterImport} disabled={confirmingReload}>
              {confirmingReload ? <span className="spinner" /> : '↻'} 立即重载
            </button>
          </>
        }
      >
        <p>
          技能包已解压（<span className="mono">{pendingImport?.fileCount}</span> 个文件）到受管目录。
          是否立即 reload 让它在技能列表中可用？
        </p>
        {pendingImport && (
          <div className={cx('mono', styles.viewerPath)} style={{ marginTop: 12 }}>
            {pendingImport.installedPath}
          </div>
        )}
      </Modal>
    </div>
  );
}

/* --------------------------------------------------------- SourceGroup */
function SourceGroup({
  src,
  animDelay,
  onOpenSkill,
}: {
  src: SkillSource;
  animDelay: number;
  onOpenSkill: (s: Skill) => void;
}) {
  const key = sourceKey(src);
  const meta = SOURCE_META[key];

  return (
    <div
      className={cx(styles.group, 'reveal')}
      style={{ animationDelay: `${animDelay}ms` }}
    >
      {/* coloured top bar */}
      <div className={cx(styles.groupBar, meta.barClass)} aria-hidden />

      <div className={styles.groupHead}>
        {/* source icon */}
        <div
          className={cx(styles.groupIcon, meta.iconClass)}
          aria-hidden
          title={meta.hint}
        >
          {meta.icon}
        </div>

        <div className={styles.groupHeadMeta}>
          <div className={styles.groupTitleRow}>
            <h2 className={styles.groupTitle}>{src.label}</h2>
            <span className={styles.groupCount}>{src.skills.length} 个技能</span>
          </div>
          <span className={styles.groupPath} title={src.path}>
            {shortPath(src.path, 56)}
          </span>
        </div>

        {/* badges — right side */}
        <div className={styles.groupBadges}>
          {/* "我的技能" special badge for user's own skills */}
          {key === 'mine' && (
            <span className={styles.mineBadge} title="你自己创建或安装的技能">我的技能</span>
          )}
          {/* vendor badge */}
          <span className={cx('badge', vendorClass(src.vendor))}>
            <span className="dot" />
            {vendorLabel(src.vendor)}
          </span>
          {/* custom dir badge */}
          {src.kind === 'custom' && (
            <span className="badge badge--ember">自定义目录</span>
          )}
        </div>
      </div>

      {/* skill cards grid */}
      <div className={styles.cards}>
        {src.skills.map((skill) => (
          <SkillCard
            key={skill.id}
            skill={skill}
            sourceKey={key}
            onOpen={() => onOpenSkill(skill)}
          />
        ))}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------- SkillCard */
function SkillCard({
  skill,
  sourceKey: sk,
  onOpen,
}: {
  skill: Skill;
  sourceKey: string;
  onOpen: () => void;
}) {
  return (
    <button
      className={cx(
        styles.skillCard,
        cardVendorClass(skill.vendor),
        sk === 'mine' && styles['skillCard--mine'],
        skill.hasError && styles.skillError,
      )}
      onClick={onOpen}
    >
      <div className={styles.skillTop}>
        <span className={styles.skillName}>{skill.name}</span>
        <span className={styles.skillArrow} aria-hidden>→</span>
      </div>
      <p className={styles.skillDesc}>
        {skill.description || (skill.hasError ? skill.error : '（无描述）')}
      </p>
      <div className={styles.skillFoot}>
        <span className={cx('badge', vendorClass(skill.vendor))}>
          {vendorLabel(skill.vendor)}
        </span>
        {skill.hasError && <span className={cx('badge', styles.errBadge)}>解析错误</span>}
        <span className={cx('mono', styles.skillPath)} title={skill.path}>
          {shortPath(skill.path, 30)}
        </span>
      </div>
    </button>
  );
}

/* -------------------------------------------------- DirectoryManager */
function DirectoryManager({
  dirs,
  onChange,
  afterAdd,
  toast,
}: {
  dirs: ManagedDir[];
  onChange: (d: ManagedDir[]) => void;
  afterAdd: () => void;
  toast: ReturnType<typeof useToast>;
}) {
  const [path, setPath] = useState('');
  const [label, setLabel] = useState('');
  const [busy, setBusy] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const add = useCallback(async () => {
    const p = path.trim();
    if (!p) { inputRef.current?.focus(); return; }
    setBusy(true);
    try {
      const dir = await createDirectory({ path: p, label: label.trim() || undefined, vendor: 'custom' });
      onChange([...dirs, dir]);
      setPath('');
      setLabel('');
      toast.success('已添加目录', dir.label);
      afterAdd();
    } catch (e) {
      toast.error('添加目录失败', e instanceof ApiError ? e.message : '请确认路径存在');
    } finally {
      setBusy(false);
    }
  }, [path, label, dirs, onChange, afterAdd, toast]);

  const remove = useCallback(
    async (dir: ManagedDir) => {
      try {
        await deleteDirectory(dir.id);
        onChange(dirs.filter((d) => d.id !== dir.id));
        toast.info('已移除目录', dir.label);
        afterAdd();
      } catch (e) {
        toast.error('移除失败', e instanceof ApiError ? e.message : '默认目录不可删除');
      }
    },
    [dirs, onChange, afterAdd, toast],
  );

  return (
    <div className={cx('card', styles.dirCard)}>
      <div className={styles.railHead}>
        <span className="eyebrow">受管目录</span>
        <span className="mono faint">{dirs.length}</span>
      </div>
      <ul className={styles.dirList}>
        {dirs.map((d) => (
          <li key={d.id} className={styles.dirItem}>
            <span className={cx('badge', vendorClass(d.vendor), styles.dirVendor)}>
              {vendorLabel(d.vendor)}
            </span>
            <div className={styles.dirMeta}>
              <span className={styles.dirLabel}>{d.label}</span>
              <span className={cx('mono', styles.dirPath)} title={d.path}>
                {shortPath(d.path, 34)}
              </span>
            </div>
            {d.isDefault ? (
              <span className={styles.dirLock} title="内置默认目录，不可删除">内置</span>
            ) : (
              <button
                className={styles.dirDel}
                onClick={() => remove(d)}
                aria-label={`移除目录 ${d.label}`}
                title="移除目录"
              >✕</button>
            )}
          </li>
        ))}
      </ul>
      <div className={styles.dirAdd}>
        <input
          ref={inputRef}
          className="input"
          placeholder="/path/to/skills"
          value={path}
          onChange={(e) => setPath(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && add()}
          aria-label="目录路径"
        />
        <input
          className="input"
          placeholder="标签（可选）"
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && add()}
          aria-label="目录标签"
        />
        <button className="btn btn--ghost" onClick={add} disabled={busy}>
          {busy ? <span className="spinner" /> : '＋'} 添加自定义目录
        </button>
      </div>
    </div>
  );
}

/* ---------------------------------------------------------- skeleton */
function SkeletonGrid() {
  return (
    <div className={styles.group} style={{ border: '1px solid var(--line)', borderRadius: 'var(--r-lg)', overflow: 'hidden' }}>
      <div style={{ height: 4 }} className="skel" />
      <div className={styles.groupHead}>
        <span className="skel" style={{ width: 36, height: 36, borderRadius: 10, flexShrink: 0 }} />
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 6 }}>
          <span className="skel" style={{ width: 140, height: 18 }} />
          <span className="skel" style={{ width: 200, height: 13 }} />
        </div>
      </div>
      <div className={styles.cards}>
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} style={{ padding: 16, background: 'var(--surface-0)', display: 'flex', flexDirection: 'column', gap: 10 }}>
            <span className="skel" style={{ width: '60%', height: 15 }} />
            <span className="skel" style={{ width: '100%', height: 12 }} />
            <span className="skel" style={{ width: '80%', height: 12 }} />
            <span className="skel" style={{ width: 70, height: 18, borderRadius: 999, marginTop: 4 }} />
          </div>
        ))}
      </div>
    </div>
  );
}
