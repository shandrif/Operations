import { onBeforeUnmount } from 'vue';
import { useRouter } from 'vue-router';

/** Asks before typed notes are lost: on a move to another tab or page, a reload, or when the returned function is called. */
export function useLeaveGuard(dirty: () => boolean) {
  const ok = () => !dirty() || confirm('Leave without saving the meeting notes?');
  const stop = useRouter().beforeEach(() => (ok() ? undefined : false));
  const unload = (e: BeforeUnloadEvent) => dirty() && e.preventDefault();
  window.addEventListener('beforeunload', unload);
  onBeforeUnmount(() => {
    stop();
    window.removeEventListener('beforeunload', unload);
  });
  return ok;
}
