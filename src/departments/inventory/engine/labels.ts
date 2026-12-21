// Small helpers for showing engine values in the app's style. The engine's labels are [Arabic, English] pairs.
import type { Engine } from './run';

/** The English half of an engine label pair; other values as they are. */
export const en = (v: unknown): string => (Array.isArray(v) ? String(v[1] ?? v[0] ?? '') : String(v ?? ''));

/** An item's name in English (Oracle names can be "English / Arabic"). */
export function itemName(E: Engine, n: string) {
  const p = E.nmParts(n);
  return p.en || p.ar || n;
}

export type Tone = 'bad' | 'tan' | 'good' | 'quiet';
/** Item status (artifact stOf): near stockout, overstock, approaching, slow, healthy. */
export const STATUS_TONE: Record<string, Tone> = { so: 'bad', ov: 'tan', near: 'tan', a: 'quiet', ok: 'good', hold: 'quiet', disc: 'bad' };
export const toneClass = (t: Tone) => (t === 'bad' ? 'badge-bad' : t === 'tan' ? 'badge-tan' : t === 'good' ? 'badge-good' : '');

/** Cover in days as the artifact shows it: ∞ for stock with no use, — when unknown. */
export const coverText = (c: number | null | undefined) => (c === Infinity ? '∞' : c == null || Number.isNaN(c) ? '—' : Math.round(c * 10) / 10 + '');
