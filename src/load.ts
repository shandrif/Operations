import { onBeforeUnmount, ref, watch, type WatchSource } from 'vue';

/** Load data from the API with loading and error state; reloads when a source changes. */
export function useLoad<T>(load: () => Promise<T>, sources: WatchSource[] = []) {
  const data = ref<T | null>(null);
  const error = ref<string | null>(null);
  let run = 0;
  const reload = async () => {
    const mine = ++run;
    error.value = null;
    try {
      const d = await load();
      if (mine === run) data.value = d;
    } catch (e) {
      if (mine === run) error.value = (e as Error).message;
    }
  };
  watch(sources, reload, { immediate: true });
  return { data, error, reload };
}

/** Re-run a load every few seconds while the page is open and visible, so screens follow live entries. */
export function usePoll(reload: () => unknown, ms = 15000) {
  const timer = setInterval(() => {
    if (document.visibilityState === 'visible') reload();
  }, ms);
  const onShow = () => document.visibilityState === 'visible' && reload();
  document.addEventListener('visibilitychange', onShow);
  onBeforeUnmount(() => {
    clearInterval(timer);
    document.removeEventListener('visibilitychange', onShow);
  });
}
