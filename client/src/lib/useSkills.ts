import { useCallback, useEffect, useMemo, useState } from 'react';
import { getSkills, ApiError } from './api';
import type { Skill, SkillSource } from '../types';

export interface UseSkillsResult {
  sources: SkillSource[];
  byId: Map<string, Skill>;
  loading: boolean;
  error: string | null;
  reload: () => void;
}

/** Loads the grouped skill index and exposes a flat id→skill lookup. */
export function useSkills(): UseSkillsResult {
  const [sources, setSources] = useState<SkillSource[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setSources(await getSkills());
    } catch (e) {
      setError(e instanceof ApiError ? e.message : '无法连接后端');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    reload();
  }, [reload]);

  const byId = useMemo(() => {
    const m = new Map<string, Skill>();
    for (const src of sources) for (const s of src.skills) m.set(s.id, s);
    return m;
  }, [sources]);

  return { sources, byId, loading, error, reload };
}
