import { useEffect } from 'react';
import { useStore } from '../utils/store';
import { useServices } from './AppContext';

const DURATION_MS = 2600;

/** Short confirmation at the bottom ("Gespeichert", errors …) that disappears by itself. */
export function Toast() {
  const { editor } = useServices();
  const toast = useStore(editor, (s) => s.toast);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => {
      if (editor.get().toast?.id === toast.id) editor.set({ toast: null });
    }, DURATION_MS);
    return () => clearTimeout(timer);
  }, [toast, editor]);
  if (!toast) return null;
  return (
    <div key={toast.id} className={`toast ${toast.kind}`} role="status" aria-live="polite">
      {toast.text}
    </div>
  );
}
