import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  KeyboardSensor,
  useSensor,
  useSensors,
  useDraggable,
  useDroppable,
  type DragStartEvent,
  type DragEndEvent,
} from '@dnd-kit/core';
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
  arrayMove,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import {
  ApiError,
  createWorkflow,
  deleteWorkflow,
  getWorkflows,
  updateWorkflow,
} from '../lib/api';
import { useSkills } from '../lib/useSkills';
import { cx, uid, vendorClass, vendorLabel } from '../lib/util';
import { useToast } from '../components/Toast';
import { Modal } from '../components/Modal';
import type { Skill, StepRole, Workflow, WorkflowStep } from '../types';
import styles from './WorkflowPage.module.css';

interface Props {
  draftSteps: WorkflowStep[];
  onDraftChange: (s: WorkflowStep[]) => void;
}

const PALETTE_PREFIX = 'palette:';
const STACK_DROP_ID = 'workflow-stack';

export function WorkflowPage({ draftSteps, onDraftChange }: Props) {
  const toast = useToast();
  const { sources, byId, loading, error, reload } = useSkills();

  const [name, setName] = useState('');
  const [workflows, setWorkflows] = useState<Workflow[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null); // currently editing saved wf
  const [dragSkill, setDragSkill] = useState<Skill | null>(null);
  const [dragStepId, setDragStepId] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<Workflow | null>(null);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const loadWorkflows = useCallback(async () => {
    try {
      setWorkflows(await getWorkflows());
    } catch {
      /* surfaced elsewhere; keep page usable */
    }
  }, []);

  useEffect(() => {
    loadWorkflows();
  }, [loadWorkflows]);

  const steps = draftSteps;
  const setSteps = onDraftChange;

  // ----- palette filtering (hide skills already in stack? no — allow dupes off) -----
  const filteredSources = useMemo(() => {
    const q = query.trim().toLowerCase();
    return sources
      .map((src) => ({
        ...src,
        skills: src.skills.filter(
          (s) => !q || s.name.toLowerCase().includes(q) || s.description.toLowerCase().includes(q),
        ),
      }))
      .filter((src) => src.skills.length > 0);
  }, [sources, query]);

  // ----- dnd handlers -----
  const onDragStart = useCallback(
    (e: DragStartEvent) => {
      const id = String(e.active.id);
      if (id.startsWith(PALETTE_PREFIX)) {
        const skillId = id.slice(PALETTE_PREFIX.length);
        setDragSkill(byId.get(skillId) ?? null);
        setDragStepId(null);
      } else {
        setDragStepId(id);
        setDragSkill(null);
      }
    },
    [byId],
  );

  const addStep = useCallback(
    (skillId: string, atIndex?: number) => {
      const role: StepRole = steps.length === 0 ? 'base' : 'skill';
      const next: WorkflowStep = { id: uid('step'), skillId, role, order: 0 };
      const arr = [...steps];
      arr.splice(atIndex ?? arr.length, 0, next);
      setSteps(arr.map((s, i) => ({ ...s, order: i })));
    },
    [steps, setSteps],
  );

  const onDragEnd = useCallback(
    (e: DragEndEvent) => {
      const activeIdStr = String(e.active.id);
      const overId = e.over ? String(e.over.id) : null;
      setDragSkill(null);
      setDragStepId(null);
      if (!overId) return;

      // from palette → stack
      if (activeIdStr.startsWith(PALETTE_PREFIX)) {
        const skillId = activeIdStr.slice(PALETTE_PREFIX.length);
        if (overId === STACK_DROP_ID) {
          addStep(skillId);
        } else {
          // dropped over an existing step → insert before it
          const idx = steps.findIndex((s) => s.id === overId);
          addStep(skillId, idx === -1 ? undefined : idx);
        }
        return;
      }

      // reorder within stack
      if (overId === STACK_DROP_ID) return;
      const from = steps.findIndex((s) => s.id === activeIdStr);
      const to = steps.findIndex((s) => s.id === overId);
      if (from === -1 || to === -1 || from === to) return;
      const moved = arrayMove(steps, from, to).map((s, i) => ({ ...s, order: i }));
      setSteps(moved);
    },
    [steps, setSteps, addStep],
  );

  // ----- step mutations -----
  const toggleRole = (id: string) =>
    setSteps(
      steps.map((s) => (s.id === id ? { ...s, role: s.role === 'base' ? 'skill' : 'base' } : s)),
    );
  const removeStep = (id: string) =>
    setSteps(steps.filter((s) => s.id !== id).map((s, i) => ({ ...s, order: i })));
  const move = (id: string, dir: -1 | 1) => {
    const i = steps.findIndex((s) => s.id === id);
    const j = i + dir;
    if (i === -1 || j < 0 || j >= steps.length) return;
    setSteps(arrayMove(steps, i, j).map((s, k) => ({ ...s, order: k })));
  };

  // ----- workflow persistence -----
  const resetEditor = () => {
    setName('');
    setSteps([]);
    setActiveId(null);
  };

  const loadIntoEditor = (wf: Workflow) => {
    setName(wf.name);
    setActiveId(wf.id);
    setSteps([...wf.steps].sort((a, b) => a.order - b.order).map((s) => ({ ...s })));
    toast.info('已载入工作流', wf.name);
  };

  const save = useCallback(async () => {
    const trimmed = name.trim();
    if (!trimmed) {
      toast.error('请先命名工作流');
      return;
    }
    if (steps.length === 0) {
      toast.error('工作流至少需要一个技能');
      return;
    }
    setSaving(true);
    const payloadSteps = steps.map((s, i) => ({ ...s, order: i }));
    try {
      if (activeId) {
        const wf = await updateWorkflow(activeId, { name: trimmed, steps: payloadSteps });
        toast.success('已更新工作流', wf.name);
      } else {
        const wf = await createWorkflow({ name: trimmed, steps: payloadSteps });
        setActiveId(wf.id);
        toast.success('已保存工作流', wf.name);
      }
      loadWorkflows();
    } catch (e) {
      toast.error('保存失败', e instanceof ApiError ? e.message : '请稍后再试');
    } finally {
      setSaving(false);
    }
  }, [name, steps, activeId, toast, loadWorkflows]);

  const doDelete = useCallback(
    async (wf: Workflow) => {
      try {
        await deleteWorkflow(wf.id);
        setWorkflows((cur) => cur.filter((w) => w.id !== wf.id));
        if (activeId === wf.id) resetEditor();
        toast.info('已删除工作流', wf.name);
      } catch (e) {
        toast.error('删除失败', e instanceof ApiError ? e.message : '请稍后再试');
      } finally {
        setConfirmDelete(null);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [activeId, toast],
  );

  return (
    <DndContext
      sensors={sensors}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      onDragCancel={() => {
        setDragSkill(null);
        setDragStepId(null);
      }}
    >
      <div className={styles.page}>
        {/* ============ PALETTE ============ */}
        <section className={styles.palette}>
          <div className={styles.colHead}>
            <span className="eyebrow">调色板</span>
            <h2 className={styles.colTitle}>可用技能</h2>
          </div>
          <input
            className={cx('input', styles.palSearch)}
            placeholder="搜索…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label="搜索技能"
          />
          <div className={styles.palScroll}>
            {loading && (
              <div className={styles.palSkel}>
                {Array.from({ length: 5 }).map((_, i) => (
                  <span key={i} className="skel" style={{ height: 52 }} />
                ))}
              </div>
            )}
            {!loading && error && (
              <div className="alert alert--err">
                <span>⚠</span>
                <div>
                  {error}
                  <div style={{ marginTop: 8 }}>
                    <button className="btn btn--sm btn--ghost" onClick={reload}>
                      ↻ 重试
                    </button>
                  </div>
                </div>
              </div>
            )}
            {!loading &&
              !error &&
              filteredSources.map((src) => (
                <div key={src.id} className={styles.palGroup}>
                  <div className={styles.palGroupHead}>
                    <span className={cx('badge', vendorClass(src.vendor))}>
                      {vendorLabel(src.vendor)}
                    </span>
                    <span className={styles.palGroupLabel}>{src.label}</span>
                  </div>
                  {src.skills.map((s) => (
                    <PaletteItem key={s.id} skill={s} />
                  ))}
                </div>
              ))}
            {!loading && !error && filteredSources.length === 0 && (
              <p className="muted" style={{ fontSize: 13, padding: '8px 2px' }}>
                没有匹配的技能。
              </p>
            )}
          </div>
        </section>

        {/* ============ STACK ============ */}
        <section className={styles.stackCol}>
          <div className={styles.stackTop}>
            <div className={styles.colHead}>
              <span className="eyebrow">编排</span>
              <h2 className={styles.colTitle}>工作流栈</h2>
            </div>
            <div className={styles.nameRow}>
              <input
                className={cx('input', styles.nameInput)}
                placeholder="为工作流命名…"
                value={name}
                onChange={(e) => setName(e.target.value)}
                aria-label="工作流名称"
              />
              {activeId && (
                <span className={cx('badge', 'badge--cyan')} title="正在编辑已保存的工作流">
                  编辑中
                </span>
              )}
            </div>
          </div>

          <p className={styles.hint}>
            从左侧拖入技能；顺序即<strong className={styles.hintEm}>注入顺序</strong>。
            首项默认为<span className={styles.tagBase}>基底</span>，
            点徽章可切换为<span className={styles.tagSkill}>叠加</span>。
          </p>

          <StackDropZone hasItems={steps.length > 0}>
            <SortableContext items={steps.map((s) => s.id)} strategy={verticalListSortingStrategy}>
              {steps.map((step, i) => (
                <StackItem
                  key={step.id}
                  step={step}
                  index={i}
                  skill={byId.get(step.skillId)}
                  isLast={i === steps.length - 1}
                  onToggleRole={() => toggleRole(step.id)}
                  onRemove={() => removeStep(step.id)}
                  onUp={() => move(step.id, -1)}
                  onDown={() => move(step.id, 1)}
                  dimmed={dragStepId === step.id}
                />
              ))}
            </SortableContext>
          </StackDropZone>

          <div className={styles.stackActions}>
            <button className="btn btn--ghost btn--sm" onClick={resetEditor} disabled={saving}>
              新建
            </button>
            <span className="mono muted" style={{ fontSize: 12 }}>
              {steps.length} 层 · {steps.filter((s) => s.role === 'base').length} 基底
            </span>
            <button className="btn btn--primary" onClick={save} disabled={saving}>
              {saving ? <span className="spinner" /> : '⤓'}
              {activeId ? ' 更新工作流' : ' 保存工作流'}
            </button>
          </div>
        </section>

        {/* ============ SAVED ============ */}
        <section className={styles.savedCol}>
          <div className={styles.colHead}>
            <span className="eyebrow">已存</span>
            <h2 className={styles.colTitle}>工作流库</h2>
          </div>
          <div className={styles.savedScroll}>
            {workflows.length === 0 && (
              <div className="empty" style={{ padding: '28px 16px' }}>
                <span className="glyph">⌬</span>
                <span style={{ fontSize: 13 }}>还没有保存的工作流</span>
              </div>
            )}
            {workflows.map((wf) => (
              <div
                key={wf.id}
                className={cx('card', styles.savedItem, activeId === wf.id && styles.savedActive)}
              >
                <button className={styles.savedMain} onClick={() => loadIntoEditor(wf)}>
                  <span className={styles.savedName}>{wf.name}</span>
                  <span className={styles.savedMeta}>
                    {wf.steps.length} 层 ·{' '}
                    {wf.steps.filter((s) => s.role === 'base').length} 基底
                  </span>
                  <div className={styles.savedChips}>
                    {[...wf.steps]
                      .sort((a, b) => a.order - b.order)
                      .slice(0, 4)
                      .map((s) => (
                        <span
                          key={s.id}
                          className={cx(
                            styles.savedChip,
                            s.role === 'base' && styles.savedChipBase,
                          )}
                          title={byId.get(s.skillId)?.name ?? s.skillId}
                        >
                          {byId.get(s.skillId)?.name ?? s.skillId}
                        </span>
                      ))}
                    {wf.steps.length > 4 && (
                      <span className={styles.savedChip}>+{wf.steps.length - 4}</span>
                    )}
                  </div>
                </button>
                <button
                  className={styles.savedDel}
                  onClick={() => setConfirmDelete(wf)}
                  aria-label={`删除工作流 ${wf.name}`}
                  title="删除"
                >
                  ✕
                </button>
              </div>
            ))}
          </div>
        </section>
      </div>

      {/* drag preview */}
      <DragOverlay dropAnimation={{ duration: 180, easing: 'cubic-bezier(.22,1,.36,1)' }}>
        {dragSkill && (
          <div className={cx('card', styles.overlayCard)}>
            <span className={styles.overlayGlyph}>⧉</span>
            <span className={styles.overlayName}>{dragSkill.name}</span>
          </div>
        )}
        {dragStepId &&
          (() => {
            const s = steps.find((x) => x.id === dragStepId);
            const skill = s && byId.get(s.skillId);
            return (
              <div className={cx('card', styles.overlayCard, styles.overlayStep)}>
                <span className={styles.overlayGlyph}>⠿</span>
                <span className={styles.overlayName}>{skill?.name ?? '步骤'}</span>
              </div>
            );
          })()}
      </DragOverlay>

      {/* delete confirm */}
      <Modal
        open={!!confirmDelete}
        onClose={() => setConfirmDelete(null)}
        size="sm"
        eyebrow="确认删除"
        title="删除工作流？"
        footer={
          <>
            <button className="btn btn--ghost" onClick={() => setConfirmDelete(null)}>
              取消
            </button>
            <button
              className="btn btn--danger"
              onClick={() => confirmDelete && doDelete(confirmDelete)}
            >
              删除
            </button>
          </>
        }
      >
        <p>
          将永久删除工作流「<strong>{confirmDelete?.name}</strong>」。此操作不可撤销。
        </p>
      </Modal>
    </DndContext>
  );
}

/* ---------------------------------------------------- PaletteItem */
function PaletteItem({ skill }: { skill: Skill }) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: PALETTE_PREFIX + skill.id,
  });
  return (
    <div
      ref={setNodeRef}
      className={cx(styles.palItem, isDragging && styles.palItemDragging)}
      {...listeners}
      {...attributes}
    >
      <span className={styles.palGrip} aria-hidden>
        ⠿
      </span>
      <div className={styles.palItemBody}>
        <span className={styles.palItemName}>{skill.name}</span>
        <span className={styles.palItemDesc}>{skill.description || '（无描述）'}</span>
      </div>
      <span className={styles.palAdd} aria-hidden>
        ＋
      </span>
    </div>
  );
}

/* ---------------------------------------------------- StackDropZone */
function StackDropZone({
  children,
  hasItems,
}: {
  children: React.ReactNode;
  hasItems: boolean;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: STACK_DROP_ID });
  return (
    <div
      ref={setNodeRef}
      className={cx(styles.stack, isOver && styles.stackOver, !hasItems && styles.stackEmpty)}
    >
      {!hasItems && (
        <div className={styles.stackPlaceholder}>
          <span className={styles.stackPhGlyph}>⌬</span>
          <strong>把技能拖到这里</strong>
          <span>示例：omc 基底 → superpowers 编码 → 设计技能</span>
        </div>
      )}
      {children}
    </div>
  );
}

/* ---------------------------------------------------- StackItem */
function StackItem({
  step,
  index,
  skill,
  isLast,
  onToggleRole,
  onRemove,
  onUp,
  onDown,
  dimmed,
}: {
  step: WorkflowStep;
  index: number;
  skill?: Skill;
  isLast: boolean;
  onToggleRole: () => void;
  onRemove: () => void;
  onUp: () => void;
  onDown: () => void;
  dimmed: boolean;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: step.id,
  });
  const style: React.CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: dimmed || isDragging ? 0.35 : 1,
  };
  const isBase = step.role === 'base';

  return (
    <div ref={setNodeRef} style={style} className={styles.stackItemWrap}>
      <div className={styles.stackRail}>
        <span className={cx(styles.stackNode, isBase && styles.stackNodeBase)} />
        {!isLast && <span className={styles.stackWire} />}
      </div>
      <div className={cx('card', styles.stackItem, isBase && styles.stackItemBase)}>
        <button
          className={styles.grip}
          {...listeners}
          {...attributes}
          aria-label="拖动排序"
          title="拖动排序"
        >
          ⠿
        </button>
        <div className={styles.stackItemBody}>
          <div className={styles.stackItemTop}>
            <span className={styles.stackIndex}>{String(index + 1).padStart(2, '0')}</span>
            <span className={styles.stackName}>{skill?.name ?? step.skillId}</span>
            {skill && (
              <span className={cx('badge', vendorClass(skill.vendor))}>
                {vendorLabel(skill.vendor)}
              </span>
            )}
            {!skill && <span className={cx('badge', styles.missing)}>已失效</span>}
          </div>
          {skill?.description && <p className={styles.stackDesc}>{skill.description}</p>}
        </div>
        <div className={styles.stackItemActions}>
          <button
            className={cx(styles.roleBtn, isBase ? styles.roleBase : styles.roleSkill)}
            onClick={onToggleRole}
            title="切换 基底 / 叠加"
          >
            {isBase ? '基底' : '叠加'}
          </button>
          <div className={styles.moveCol}>
            <button className={styles.moveBtn} onClick={onUp} disabled={index === 0} aria-label="上移">
              ▲
            </button>
            <button className={styles.moveBtn} onClick={onDown} disabled={isLast} aria-label="下移">
              ▼
            </button>
          </div>
          <button className={styles.removeBtn} onClick={onRemove} aria-label="移除步骤" title="移除">
            ✕
          </button>
        </div>
      </div>
    </div>
  );
}
