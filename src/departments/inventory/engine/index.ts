// The Inventory engine in the browser: loads the model and the team's documents, runs the artifact's engine on them,
// and saves the engine's writes through the API. Every Inventory screen reads from here.
import { markRaw, ref, shallowRef } from 'vue';
import { api } from '@/api';
import { startEngine, type Doc, type Engine } from './run';
import { XLSX } from './sheets';

export type { Engine };

/** The engine; screens read it inside computed() after reading `version`, so they update when it recomputes. */
export const engine = shallowRef<Engine | null>(null);
/** Goes up each time the engine recomputes (after load, Refresh or a save). */
export const version = ref(0);
export const loadError = ref<string | null>(null);
export const loadedAt = ref<Date | null>(null);
export const loading = ref(false);
/** Who the user acts as in the team's workflows (artifact roles): warehouse team or procurement. */
export const role = ref<'wh' | 'pr'>((localStorage.getItem('inv-role') as 'wh' | 'pr') || 'wh');

let DATA: unknown = null;
let pending: Promise<void> | null = null;

const store = {
  put: (col: string, id: string, data: unknown) => api<void>(`/inventory/docs/${col}/${encodeURIComponent(id)}`, { method: 'PUT', body: data }),
  del: (col: string, id: string) => api<void>(`/inventory/docs/${col}/${encodeURIComponent(id)}`, { method: 'DELETE' }),
};

async function load() {
  loading.value = true;
  loadError.value = null;
  try {
    const [data, { docs }] = await Promise.all([DATA ? Promise.resolve(DATA) : api<unknown>('/inventory/data'), api<{ docs: Doc[] }>('/inventory/docs')]);
    DATA = data;
    const { engine: E, ready } = startEngine({ DATA, docs, store, role: role.value, XLSX, onChange: () => version.value++ });
    await ready;
    // Keep the warehouse scope across Refresh.
    if (engine.value?.WHF) E.WHF = engine.value.WHF;
    engine.value = markRaw(E);
    loadedAt.value = new Date();
    version.value++;
  } catch (e) {
    loadError.value = (e as Error).message;
  } finally {
    loading.value = false;
    pending = null;
  }
}

/** Loads once; screens call it when they open. */
export function useEngine() {
  if (!engine.value && !pending) pending = load();
  return { engine, version, loadError, loadedAt, loading, refresh, role };
}

/** Loads the team's latest documents again (another user's upload or decision) and recomputes. */
export function refresh() {
  if (!pending) pending = load();
  return pending;
}

export function setRole(r: 'wh' | 'pr') {
  role.value = r;
  localStorage.setItem('inv-role', r);
  if (engine.value) engine.value.ROLE = r;
  version.value++;
}

/** Item card: any screen opens it with the item code; InventoryHome shows it. */
export const openItemCode = ref<string | null>(null);
export const openItem = (code: string) => (openItemCode.value = code);
