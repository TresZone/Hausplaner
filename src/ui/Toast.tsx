import { useEffect } from 'react';
import { useStore } from '../utils/store';
import { useServices } from './AppContext';

const DURATION_MS = 2600;
/** Longer messages stay until they can be read. */
const MS_PER_CHARACTER = 60;

/** Short confirmation at the bottom ("Gespeichert", errors …) that disappears by itself. */
export function Toast() {
  const { editor } = useServices();
  const toast = useStore(editor, (s) => s.toast);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => {
      if (editor.get().toast?.id === toast.id) editor.set({ toast: null });
    }, Math.max(DURATION_MS, toast.text.length * MS_PER_CHARACTER));
    return () => clearTimeout(timer);
  }, [toast, editor]);
  if (!toast) return null;
  return (
    <div key={toast.id} className={`toast ${toast.kind}`} role="status" aria-live="polite">
      {toast.text}
    </div>
  );
}
