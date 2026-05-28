import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { uid } from '../lib/util';
import styles from './Toast.module.css';

type ToastKind = 'info' | 'success' | 'error';
interface ToastItem {
  id: string;
  kind: ToastKind;
  title: string;
  detail?: string;
}

interface ToastApi {
  push: (t: Omit<ToastItem, 'id'>) => void;
  success: (title: string, detail?: string) => void;
  error: (title: string, detail?: string) => void;
  info: (title: string, detail?: string) => void;
}

const Ctx = createContext<ToastApi | null>(null);

export function useToast(): ToastApi {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useToast must be used within <ToastProvider>');
  return ctx;
}

const ICON: Record<ToastKind, string> = { info: '◈', success: '✓', error: '✕' };

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const timers = useRef<Map<string, number>>(new Map());

  const remove = useCallback((id: string) => {
    setItems((cur) => cur.filter((t) => t.id !== id));
    const handle = timers.current.get(id);
    if (handle) {
      window.clearTimeout(handle);
      timers.current.delete(id);
    }
  }, []);

  const push = useCallback(
    (t: Omit<ToastItem, 'id'>) => {
      const id = uid('toast');
      setItems((cur) => [...cur, { ...t, id }]);
      const ttl = t.kind === 'error' ? 6500 : 4200;
      const handle = window.setTimeout(() => remove(id), ttl);
      timers.current.set(id, handle);
    },
    [remove],
  );

  const api = useMemo<ToastApi>(
    () => ({
      push,
      success: (title, detail) => push({ kind: 'success', title, detail }),
      error: (title, detail) => push({ kind: 'error', title, detail }),
      info: (title, detail) => push({ kind: 'info', title, detail }),
    }),
    [push],
  );

  return (
    <Ctx.Provider value={api}>
      {children}
      <div className={styles.stack} role="region" aria-live="polite" aria-label="通知">
        {items.map((t) => (
          <div key={t.id} className={`${styles.toast} ${styles[t.kind]}`} role="status">
            <span className={styles.icon} aria-hidden>
              {ICON[t.kind]}
            </span>
            <div className={styles.body}>
              <strong className={styles.title}>{t.title}</strong>
              {t.detail && <span className={styles.detail}>{t.detail}</span>}
            </div>
            <button
              className={styles.close}
              onClick={() => remove(t.id)}
              aria-label="关闭通知"
            >
              ✕
            </button>
            <span className={styles.bar} aria-hidden />
          </div>
        ))}
      </div>
    </Ctx.Provider>
  );
}
