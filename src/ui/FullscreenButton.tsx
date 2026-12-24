import { useCallback, useSyncExternalStore } from 'react';
import { useServices } from './AppContext';
import { Icon } from './icons';
import { useMediaQuery } from './useMediaQuery';

function subscribe(onChange: () => void): () => void {
  document.addEventListener('fullscreenchange', onChange);
  return () => document.removeEventListener('fullscreenchange', onChange);
}

/** Top bar on PCs: hides the browser around the app. Phones have the installed app for that. */
export function FullscreenButton() {
  const { editor } = useServices();
  const mouse = useMediaQuery('(hover: hover) and (pointer: fine)');
  const full = useSyncExternalStore(subscribe, () => document.fullscreenElement !== null, () => false);
  const toggle = useCallback(() => {
    const done = document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen();
    done.catch(() => editor.notify('Der Browser erlaubt hier kein Vollbild. Versuche es mit F11.', 'error'));
  }, [editor]);
  if (!mouse || !document.fullscreenEnabled) return null;
  const label = full ? 'Vollbild verlassen' : 'Vollbild';
  return (
    <button className="icon-button hide-compact" onClick={toggle} title={full ? `${label} (Esc)` : label} aria-label={label} aria-pressed={full}>
      <Icon name={full ? 'fullscreenExit' : 'fullscreen'} />
    </button>
  );
}
