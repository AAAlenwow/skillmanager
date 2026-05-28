import type { Vendor } from '../types';

export function cx(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(' ');
}

/** Map a vendor to its badge modifier class. */
export function vendorClass(vendor: Vendor): string {
  if (vendor === 'claude') return 'badge--claude';
  if (vendor === 'codex') return 'badge--codex';
  return 'badge--custom';
}

export function vendorLabel(vendor: Vendor): string {
  if (vendor === 'claude') return 'Claude';
  if (vendor === 'codex') return 'Codex';
  if (vendor === 'custom') return 'Custom';
  return String(vendor);
}

/** Collapse a long absolute path to a readable form (~ for home, … for middle). */
export function shortPath(p: string, max = 46): string {
  let s = p.replace(/^\/Users\/[^/]+/, '~').replace(/^\/home\/[^/]+/, '~');
  if (s.length <= max) return s;
  const head = s.slice(0, Math.floor(max * 0.4));
  const tail = s.slice(-Math.floor(max * 0.5));
  return `${head}…${tail}`;
}

export function formatDuration(ms: number): string {
  if (ms < 1000) return `${ms} ms`;
  const s = ms / 1000;
  if (s < 60) return `${s.toFixed(s < 10 ? 2 : 1)} s`;
  const m = Math.floor(s / 60);
  return `${m}m ${Math.round(s % 60)}s`;
}

let _idCounter = 0;
/** Stable-ish client id for ephemeral steps/toasts. */
export function uid(prefix = 'id'): string {
  _idCounter += 1;
  return `${prefix}_${Date.now().toString(36)}_${_idCounter}`;
}

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}
