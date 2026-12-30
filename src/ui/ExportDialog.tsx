import { useEffect, useMemo, useState } from 'react';
import { activeFloor } from '../editor2d/actions';
import { aerialPlanImage } from '../editor2d/aerialLoader';
import { projectFileV17 } from '../io/projectFile';
import { exportModelGlb } from '../io/modelExport';
import { exportPlanPdf, exportPlanPng, pdfFloors, pdfLayout, type PlanContent } from '../io/planExport';
import { type PaperSize, type ScaleChoice, SELECTABLE_SCALES } from '../io/sheetLayout';
import { useStore } from '../utils/store';
import { useServices } from './AppContext';
import { deliverFile } from './deliverFile';
import { Icon, type IconName } from './icons';
import { Info, More } from './Info';
import { COMPACT_QUERY } from './preferences';

type Job = 'png' | 'pdf' | 'glb';

const megabytes = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 1 });

/** "Exportieren": plan as PNG or PDF, the house as a 3D model (glTF) and a photo of the 3D view (Phase 8). */
export function ExportDialog({ onClose }: { onClose: () => void }) {
  const services = useServices();
  const { editor, project: store } = services;
  const project = useStore(store, (s) => s.project);
  useStore(editor, (s) => s.activeFloorId);
  const floor = activeFloor(services);
  const [content, setContent] = useState<PlanContent>({ furniture: true, dimensions: true, garden: true });
  const [paper, setPaper] = useState<PaperSize>('A4');
  const [scale, setScale] = useState<ScaleChoice>('auto');
  const [allFloors, setAllFloors] = useState(true);
  const [textures, setTextures] = useState(true);
  const [roof, setRoof] = useState(true);
  const [busy, setBusy] = useState<Job | null>(null);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const floors = useMemo(() => pdfFloors(project, allFloors ? undefined : floor), [project, allFloors, floor]);
  const pdf = useMemo(() => pdfLayout(project, { paper, scale, floors, content }), [project, paper, scale, floors, content]);
  const multiFloor = project.floors.length > 1;
  const empty = project.floors.every((candidate) => candidate.walls.length === 0 && candidate.objects.length === 0);

  /** `action` returns the toast text, or null when the "Datei ist fertig" sheet shows the result. */
  const run = async (job: Job, action: () => Promise<string | null>) => {
    if (busy) return;
    setBusy(job);
    try {
      // The button shows "wird erstellt" and the busy line runs before the (blocking) drawing starts
      const message = await editor.busy.run(action);
      if (message) editor.notify(message);
    } catch (error) {
      editor.notify(`Export fehlgeschlagen. ${error instanceof Error ? error.message : ''}`, 'error');
    } finally {
      setBusy(null);
    }
  };

  const toggle = (key: 'furniture' | 'dimensions' | 'garden') => setContent((current) => ({ ...current, [key]: !current[key] }));
  // The aerial photo goes on the sheet when it is shown in the plan and chosen here
  const aerial = useStore(editor, (s) => s.aerial);
  const [withAerial, setWithAerial] = useState(true);
  const aerialImage = useMemo(() => aerialPlanImage(project, aerial), [project, aerial]);
  const planContent: PlanContent = useMemo(
    () => ({ ...content, aerial: withAerial ? aerialImage : null }),
    [content, withAerial, aerialImage],
  );

  const pdfSummary = pdf
    ? `Maßstab 1:${pdf.layout.scale} · ${paper} ${pdf.layout.portrait ? 'hoch' : 'quer'} · ${floors.length} ${floors.length === 1 ? 'Seite' : 'Seiten'}`
    : 'Noch nichts zu drucken';

  const openPhoto = () => {
    const { viewMode } = editor.get();
    const compact = window.matchMedia(COMPACT_QUERY).matches;
    editor.set({ photoPending: true, ...(viewMode === '2d' ? { viewMode: compact ? '3d' : 'split' } : {}) });
    onClose();
  };

  return (
    <div className="dialog-backdrop" onPointerDown={(event) => event.target === event.currentTarget && onClose()}>
      <div className="export-dialog" role="dialog" aria-modal="true" aria-labelledby="export-title">
        <div className="export-header">
          <h2 id="export-title">
            <Icon name="export" size={20} /> Exportieren
          </h2>
          <button className="icon-button" onClick={onClose} aria-label="Schließen" title="Schließen (Esc)">
            <Icon name="close" />
          </button>
        </div>

        <div className="export-body">
          <section className="export-section">
            <h3>Grundriss</h3>
            <div className="chip-row" role="group" aria-label="Inhalt des Grundrisses">
              <Check label="Möbel" checked={content.furniture} onChange={() => toggle('furniture')} />
              <Check label="Maße" checked={content.dimensions} onChange={() => toggle('dimensions')} />
              <Check label="Garten" checked={content.garden} onChange={() => toggle('garden')} />
              {aerialImage && <Check label="Luftbild" checked={withAerial} onChange={() => setWithAerial(!withAerial)} />}
            </div>

            <ExportCard
              icon="image"
              title="Bild (PNG)"
              text={`Zum Verschicken: ${floor.name}`}
              info="Das aktuelle Geschoss im Maßstab 1:50, mit Maßstabsleiste."
              action="Speichern"
              busy={busy === 'png'}
              disabled={empty || busy !== null}
              onRun={() =>
                run('png', async () => {
                  const downloaded = deliverFile(services, await exportPlanPng(project, floor, planContent));
                  return downloaded ? 'Grundriss als Bild gespeichert' : null;
                })
              }
            />

            <ExportCard
              icon="pdf"
              title="PDF"
              text={pdfSummary}
              info="Maßstabsgetreu: Beim Druck in Originalgröße (100 %) stimmen alle Maße auf dem Papier."
              action="Speichern"
              busy={busy === 'pdf'}
              disabled={empty || !pdf || busy !== null}
              onRun={() =>
                run('pdf', async () => {
                  const downloaded = deliverFile(services, await exportPlanPdf(project, { paper, scale, floors, content: planContent }));
                  if (!downloaded) return null;
                  return floors.length === 1 ? 'PDF gespeichert' : `PDF mit ${floors.length} Seiten gespeichert`;
                })
              }
            >
              {pdf && !pdf.layout.fits && (
                <p className="export-summary warning" role="status">
                  {`Passt bei 1:${pdf.layout.scale} nicht auf ${paper}. Wähle „Automatisch“ oder einen kleineren Maßstab${paper === 'A4' ? ' oder A3' : ''}.`}
                </p>
              )}
              <More label="Papier und Maßstab">
                <div className="export-options">
                  <div className="segmented small" role="radiogroup" aria-label="Papier">
                    {(['A4', 'A3'] as const).map((size) => (
                      <button key={size} role="radio" aria-checked={paper === size} className={paper === size ? 'active' : undefined} onClick={() => setPaper(size)}>
                        {size}
                      </button>
                    ))}
                  </div>
                  <label className="export-select">
                    <span>Maßstab</span>
                    <select
                      value={String(scale)}
                      onChange={(event) => setScale(event.target.value === 'auto' ? 'auto' : Number(event.target.value))}
                    >
                      <option value="auto">Automatisch</option>
                      {SELECTABLE_SCALES.map((value) => (
                        <option key={value} value={value}>
                          1:{value}
                        </option>
                      ))}
                    </select>
                  </label>
                  {multiFloor && (
                    <div className="segmented small" role="radiogroup" aria-label="Geschosse">
                      <button role="radio" aria-checked={allFloors} className={allFloors ? 'active' : undefined} onClick={() => setAllFloors(true)}>
                        Alle Geschosse
                      </button>
                      <button role="radio" aria-checked={!allFloors} className={!allFloors ? 'active' : undefined} onClick={() => setAllFloors(false)}>
                        Nur {floor.name}
                      </button>
                    </div>
                  )}
                </div>
              </More>
            </ExportCard>
          </section>

          <section className="export-section">
            <h3>3D</h3>
            <ExportCard
              icon="cube"
              title="3D-Modell"
              text="Das ganze Haus"
              info="Eine .glb-Datei, z. B. für Blender, den 3D-Viewer von Windows oder Online-Viewer."
              action="Speichern"
              busy={busy === 'glb'}
              disabled={empty || busy !== null}
              onRun={() =>
                run('glb', async () => {
                  const file = await exportModelGlb(project, { textures, roof, garden: content.garden });
                  if (!deliverFile(services, file)) return null;
                  return `3D-Modell gespeichert (${megabytes.format(file.blob.size / 1_048_576)} MB)`;
                })
              }
            >
              <More label="Inhalt wählen">
                <div className="chip-row" role="group" aria-label="Inhalt des 3D-Modells">
                  <Check label="Texturen" checked={textures} onChange={() => setTextures(!textures)} />
                  <Check label="Dach" checked={roof} onChange={() => setRoof(!roof)} />
                  <Check label="Garten" checked={content.garden} onChange={() => toggle('garden')} />
                </div>
              </More>
            </ExportCard>
            <ExportCard
              icon="photo"
              title="Foto der 3D-Ansicht"
              text="Dein aktueller Blickwinkel"
              action="Öffnen"
              actionIcon="photo"
              disabled={empty || busy !== null}
              onRun={openPhoto}
            />
          </section>

          <More hint="Kopie für die Hauptversion">
            <ExportCard
              icon="file"
              title="Kopie für die Hauptversion"
              text="Ohne die Neuheiten der Beta"
              info="Eine eigene Datei im Format 17 ohne Möbeldesigns, indirektes Licht, Dachschrägen, Dachfenster, Gauben, Wandfelder, Rollläden, Dachrinnen und Luftraum. Ein Walmdach wird zum Satteldach, ein offener Durchgang zur Tür. Deine Beta-Datei bleibt erhalten. Objekte, die es nur in der Beta gibt, können in der Hauptversion fehlen."
              action="Speichern"
              disabled={busy !== null}
              onRun={() => { if (deliverFile(services, projectFileV17(project))) editor.notify('Kopie im Format 17 gespeichert.'); }}
            />
          </More>
        </div>
      </div>
    </div>
  );
}

function Check({ label, checked, onChange }: { label: string; checked: boolean; onChange: () => void }) {
  return (
    <button role="checkbox" aria-checked={checked} className={`check-chip${checked ? ' on' : ''}`} onClick={onChange}>
      <span className="check-box" aria-hidden="true">
        {checked && <Icon name="check" size={14} />}
      </span>
      {label}
    </button>
  );
}

function ExportCard({
  icon,
  title,
  text,
  info,
  action,
  actionIcon = 'download',
  busy = false,
  disabled,
  onRun,
  children,
}: {
  icon: IconName;
  title: string;
  text: string;
  /** Explanation behind the (i). */
  info?: string;
  action: string;
  actionIcon?: IconName;
  busy?: boolean;
  disabled: boolean;
  onRun: () => void;
  children?: React.ReactNode;
}) {
  return (
    <div className="export-card">
      <div className="export-card-head">
        <span className="export-icon" aria-hidden="true">
          <Icon name={icon} />
        </span>
        <div>
          <strong>
            {title}
            {info && <Info label={title}>{info}</Info>}
          </strong>
          <p>{text}</p>
        </div>
        <button className="primary export-run" onClick={onRun} disabled={disabled} aria-busy={busy} aria-label={`${title}: ${action}`}>
          <Icon name={busy ? 'sparkle' : actionIcon} />
          {busy ? 'Moment …' : action}
        </button>
      </div>
      {children}
    </div>
  );
}
