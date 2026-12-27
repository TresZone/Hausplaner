import { useEffect, useRef, useState } from 'react';
import { replaceProjectUndoable } from '../editor2d/actions';
import { buildClaudePrompt, parsePastedProject } from '../io/claudeExchange';
import { useServices } from './AppContext';
import { Icon } from './icons';
import { Info } from './Info';

/**
 * "Mit Claude bearbeiten": copy a prompt (format rules + current plan) for the user's own Claude chat,
 * then paste the answer back. The app sends nothing anywhere: only the clipboard is used.
 * One step is on screen at a time; the tabs switch between them.
 */
export function ClaudeDialog({ onClose, start = 'ask' }: { onClose: () => void; start?: 'ask' | 'paste' }) {
  const services = useServices();
  const { editor, project } = services;
  const hasPlan = project.project.floors.some((floor) => floor.walls.length > 0 || floor.objects.length > 0);
  const [step, setStep] = useState<'ask' | 'paste'>(start);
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
      editor.notify(`Plan „${next.name}“ übernommen.${note}`);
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
            <Icon name="chat" size={20} /> Mit Claude bearbeiten
          </h2>
          <button className="icon-button" onClick={onClose} aria-label="Schließen" title="Schließen (Esc)">
            <Icon name="close" />
          </button>
        </div>

        <div className="export-body">
          <div className="segmented plot-tabs" role="tablist" aria-label="Schritt">
            <button role="tab" aria-selected={step === 'ask'} className={step === 'ask' ? 'active' : undefined} onClick={() => setStep('ask')}>
              1. Auftrag
            </button>
            <button role="tab" aria-selected={step === 'paste'} className={step === 'paste' ? 'active' : undefined} onClick={() => setStep('paste')}>
              2. Antwort
            </button>
          </div>
          {step === 'ask' && (
            <section className="export-section">
              <div className="heading-row">
                <p className="settings-note">Auftrag kopieren und in deinen Chat mit Claude einfügen.</p>
                <Info label="So funktioniert es">
                  Die App schickt nichts ins Internet. Du fügst den fertigen Auftrag selbst in deinen Chat ein (App oder claude.ai) und kannst dort
                  auch ein Grundriss-Bild anhängen. Ohne den aktuellen Plan erstellt Claude einen neuen.
                </Info>
              </div>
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
                <span>Aktuellen Plan mitgeben</span>
              </label>
              <div className="settings-actions">
                <button className="primary" onClick={() => void copyPrompt()}>
                  <Icon name={copied ? 'check' : 'duplicate'} />
                  {copied ? 'Kopiert' : 'Auftrag kopieren'}
                </button>
                {copied && (
                  <button onClick={() => setStep('paste')}>
                    Weiter zur Antwort
                    <Icon name="chevronRight" size={18} />
                  </button>
                )}
              </div>
              {manualPrompt !== null && (
                <label className="claude-field">
                  <span>Bitte den Text selbst markieren und kopieren:</span>
                  <textarea rows={5} readOnly value={manualPrompt} onFocus={(event) => event.currentTarget.select()} />
                </label>
              )}
            </section>
          )}

          {step === 'paste' && (
          <section className="export-section">
            <p className="settings-note">Claudes ganze Antwort kopieren und hier einfügen.</p>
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
          )}
        </div>
      </div>
    </div>
  );
}
