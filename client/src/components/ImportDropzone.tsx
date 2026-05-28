import { useCallback, useRef, useState } from 'react';
import { importZip, ApiError } from '../lib/api';
import { cx } from '../lib/util';
import type { ManagedDir } from '../types';
import styles from './ImportDropzone.module.css';

interface Props {
  dirs: ManagedDir[];
  onImported: (res: { skillName: string; fileCount: number; installedPath: string }) => void;
  onError: (message: string) => void;
}

type Phase = 'idle' | 'over' | 'uploading' | 'success' | 'error';

export function ImportDropzone({ dirs, onImported, onError }: Props) {
  const [phase, setPhase] = useState<Phase>('idle');
  const [targetId, setTargetId] = useState<string>('');
  const [lastName, setLastName] = useState<string>('');
  const fileRef = useRef<HTMLInputElement>(null);

  const effectiveTarget = targetId || dirs[0]?.id || '';

  const doImport = useCallback(
    async (file: File) => {
      if (!file.name.toLowerCase().endsWith('.zip')) {
        setPhase('error');
        onError('仅支持 .zip 技能包');
        window.setTimeout(() => setPhase('idle'), 1800);
        return;
      }
      const target = effectiveTarget;
      if (!target) {
        setPhase('error');
        onError('请先选择目标受管目录');
        window.setTimeout(() => setPhase('idle'), 1800);
        return;
      }
      setPhase('uploading');
      try {
        const res = await importZip(file, target);
        setLastName(res.skillName);
        setPhase('success');
        onImported(res);
        window.setTimeout(() => setPhase('idle'), 2600);
      } catch (e) {
        setPhase('error');
        onError(e instanceof ApiError ? e.message : '上传失败，请重试');
        window.setTimeout(() => setPhase('idle'), 2400);
      }
    },
    [effectiveTarget, onImported, onError],
  );

  const onDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      setPhase('idle');
      const file = e.dataTransfer.files?.[0];
      if (file) doImport(file);
    },
    [doImport],
  );

  const busy = phase === 'uploading';

  return (
    <div className={cx('card', styles.wrap)}>
      <div className={styles.head}>
        <span className="eyebrow">导入技能包</span>
        <span className="mono faint">.zip</span>
      </div>

      <label className={styles.targetField}>
        <span className={styles.targetLabel}>目标目录</span>
        <select
          className="select"
          value={effectiveTarget}
          onChange={(e) => setTargetId(e.target.value)}
          disabled={busy || dirs.length === 0}
        >
          {dirs.length === 0 && <option value="">（无可用目录）</option>}
          {dirs.map((d) => (
            <option key={d.id} value={d.id}>
              {d.label}
            </option>
          ))}
        </select>
      </label>

      <button
        type="button"
        className={cx(
          styles.zone,
          phase === 'over' && styles.over,
          phase === 'uploading' && styles.uploading,
          phase === 'success' && styles.success,
          phase === 'error' && styles.error,
        )}
        onClick={() => !busy && fileRef.current?.click()}
        onDragOver={(e) => {
          e.preventDefault();
          if (!busy) setPhase('over');
        }}
        onDragLeave={(e) => {
          e.preventDefault();
          if (phase === 'over') setPhase('idle');
        }}
        onDrop={onDrop}
        disabled={busy}
        aria-label="拖放或点击选择 zip 技能包"
      >
        <span className={styles.zoneGlyph} aria-hidden>
          {phase === 'uploading' ? (
            <span className="spinner" />
          ) : phase === 'success' ? (
            '✓'
          ) : phase === 'error' ? (
            '✕'
          ) : (
            <ForgeArrow />
          )}
        </span>
        <span className={styles.zoneTitle}>
          {phase === 'uploading'
            ? '正在解压并安装…'
            : phase === 'success'
              ? `已导入 ${lastName}`
              : phase === 'error'
                ? '导入失败'
                : '拖放 .zip 到此处'}
        </span>
        {phase === 'idle' || phase === 'over' ? (
          <span className={styles.zoneHint}>或点击选择文件 · 最大 50MB</span>
        ) : null}
        <span className={styles.scan} aria-hidden />
      </button>

      <input
        ref={fileRef}
        type="file"
        accept=".zip,application/zip"
        className="sr-only"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) doImport(f);
          e.target.value = '';
        }}
      />
    </div>
  );
}

function ForgeArrow() {
  return (
    <svg width="26" height="26" viewBox="0 0 24 24" fill="none" aria-hidden>
      <path
        d="M12 3v11m0 0l-4-4m4 4l4-4"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path d="M5 18h14" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}
