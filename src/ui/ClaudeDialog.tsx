import { useEffect, useRef, useState } from 'react';
import { replaceProjectUndoable } from '../editor2d/actions';
import { buildClaudePrompt, parsePastedProject } from '../io/claudeExchange';
import { useServices } from './AppContext';
import { Icon } from './icons';

/**
 * "Mit Claude bearbeiten": copy a prompt (format rules + current plan) for the user's own Claude chat,
 * then paste the answer back. The app sends nothing anywhere: only the clipboard is used.
 * mode "paste" shows only the second step ("Aus Zwischenablage laden").
 */
export function ClaudeDialog({ mode, onClose }: { mode: 'edit' | 'paste'; onClose: () => void }) {
  const services = useServices();
  const { editor, project } = services;
  const hasPlan = project.project.floors.some((floor) => floor.walls.length > 0 || floor.objects.length > 0);
  const [request, setRequest] = useState('');
  const [includePlan, setIncludePlan] = useState(hasPlan);
  const [copied, setCopied] = useState(false);
  const [manualPrompt, setManualPrompt] = useState<string | null>(null);
  const [answer, setAnswer] = useState('');
  const [error, setError] = useState<string | null>(null);
  const answerRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const copyPrompt = async () => {
    const prompt = buildClaudePrompt(includePlan ? project.project : null, request);
    try {
      await navigator.clipboard.writeText(prompt);
      setCopied(true);
      setManualPrompt(null);
    } catch {
      // No clipboard access (old browser, not allowed): show the text to copy by hand
      setManualPrompt(prompt);
    }
  };

  const pasteFromClipboard = async () => {
    setError(null);
    try {
      const text = await navigator.clipboard.readText();
      setAnswer(text);
    } catch {
      setError('Die Zwischenablage konnte nicht gelesen werden. Drücke lange in das Feld unten und wähle „Einfügen“.');
      answerRef.current?.focus();
    }
  };

  const apply = () => {
    try {
      const { project: next, warnings } = parsePastedProject(answer);
      replaceProjectUndoable(services, next);
      const note = warnings.length > 0 ? ` Hinweis: ${warnings.join(' ')}` : '';
      editor.notify(`Plan „${next.name}“ übernommen – Rückgängig holt den alten Plan zurück.${note}`);
      onClose();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Der Plan konnte nicht gelesen werden.');
    }
  };

  return (
    <div className="dialog-backdrop" onPointerDown={(event) => event.target === event.currentTarget && onClose()}>
      <div className="export-dialog claude-dialog" role="dialog" aria-modal="true" aria-labelledby="claude-title">
        <div className="export-header">
          <h2 id="claude-title">
            <Icon name={mode === 'edit' ? 'chat' : 'paste'} size={20} /> {mode === 'edit' ? 'Mit Claude bearbeiten' : 'Aus Zwischenablage laden'}
          </h2>
          <button className="icon-button" onClick={onClose} aria-label="Schließen" title="Schließen (Esc)">
            <Icon name="close" />
          </button>
        </div>

        <div className="export-body">
          {mode === 'edit' && (
            <section className="export-section">
              <h3>1. Auftrag für Claude kopieren</h3>
              <p className="settings-note">
                Die App schickt nichts ins Internet. Du kopierst einen fertigen Auftrag und fügst ihn in deinen eigenen Chat mit Claude ein
                (App oder claude.ai). Ein Grundriss-Bild kannst du dort gleich mit anhängen.
              </p>
              <label className="claude-field">
                <span>Was soll Claude tun? (optional)</span>
                <textarea
                  rows={3}
                  value={request}
                  onChange={(event) => setRequest(event.target.value)}
                  placeholder="z. B. „Füge im Erdgeschoss ein Gäste-WC hinzu“ oder „Übertrage den Grundriss aus dem Bild“"
                />
              </label>
              <label className="claude-check">
                <input type="checkbox" checked={includePlan} onChange={(event) => setIncludePlan(event.target.checked)} />
                <span>Aktuellen Plan mitschicken (sonst erstellt Claude einen neuen)</span>
              </label>
              <div className="settings-actions">
                <button className="primary" onClick={() => void copyPrompt()}>
                  <Icon name={copied ? 'check' : 'duplicate'} />
                  {copied ? 'Kopiert – jetzt bei Claude einfügen' : 'Auftrag kopieren'}
                </button>
              </div>
              {manualPrompt !== null && (
                <label className="claude-field">
                  <span>Kopieren war nicht möglich – bitte den Text markieren und selbst kopieren:</span>
                  <textarea rows={5} readOnly value={manualPrompt} onFocus={(event) => event.currentTarget.select()} />
                </label>
              )}
            </section>
          )}

          <section className="export-section">
            <h3>{mode === 'edit' ? '2. Antwort von Claude einfügen' : 'Plan einfügen'}</h3>
            <p className="settings-note">
              Kopiere Claudes ganze Antwort (oder nur den JSON-Codeblock) und füge sie hier ein. Der bisherige Plan lässt sich danach mit
              „Rückgängig“ zurückholen.
            </p>
            <div className="settings-actions">
              <button onClick={() => void pasteFromClipboard()}>
                <Icon name="paste" />
                Aus Zwischenablage einfügen
              </button>
            </div>
            <label className="claude-field">
              <span>Antwort / Plan</span>
              <textarea
                ref={answerRef}
                rows={5}
                value={answer}
                onChange={(event) => {
                  setAnswer(event.target.value);
                  setError(null);
                }}
                placeholder="Hier einfügen …"
                spellCheck={false}
              />
            </label>
            {error && (
              <p className="file-ready-hint warning" role="alert">
                {error}
              </p>
            )}
            <div className="settings-actions end">
              <button onClick={onClose}>Abbrechen</button>
              <button className="primary" disabled={answer.trim().length === 0} onClick={apply}>
                <Icon name="check" />
                Plan übernehmen
              </button>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
