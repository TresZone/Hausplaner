import { type FormEvent, useEffect, useRef, useState } from 'react';
import { applyPlot, setMode } from '../editor2d/plotActions';
import { type AddressResult, searchAddress } from '../io/online/addressSearch';
import { findParcels, findParcelsByAddress, loadPlotAt, loadPlotFor } from '../io/online/alkis';
import { OnlineError } from '../io/online/onlineFetch';
import { pickParcelFile } from '../io/parcelFile';
import { type ParcelData, parcelTitle } from '../model/parcels';
import { formatSquareMeters } from '../utils/format';
import { polygonArea } from '../utils/geometry';
import { isInHessen, latLonToUtm32 } from '../utils/utm';
import { useStore } from '../utils/store';
import { useServices } from './AppContext';
import { Icon } from './icons';
import { MODE_TEXTS, OnlineInfo, PlotSources } from './OnlineInfo';

type Tab = 'address' | 'parcel' | 'file';

const TABS: ReadonlyArray<{ id: Tab; label: string }> = [
  { id: 'address', label: 'Adresse' },
  { id: 'parcel', label: 'Flurstück' },
  { id: 'file', label: 'Datei' },
];

/** Area of a found parcel: official value or computed from the outline (m²). */
const areaOf = (parcel: ParcelData) =>
  parcel.officialArea ?? polygonArea(parcel.ring.map((p) => ({ x: p.easting, y: p.northing })));

/**
 * "Grundstück laden": find the real plot by address or by Gemarkung/Flur/Flurstück (online projects only), or
 * open a plot file (works offline too). Offline projects first explain the online mode and ask before
 * switching it on.
 */
export function PlotDialog({ onClose }: { onClose: () => void }) {
  const services = useServices();
  const mode = useStore(services.project, (s) => s.project.mode);
  const [selectedTab, setTab] = useState<Tab>('address');
  // Offline projects can only open a file; searching needs the online mode
  const tab: Tab = mode === 'online' ? selectedTab : 'file';
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [address, setAddress] = useState('');
  const [addressResults, setAddressResults] = useState<readonly AddressResult[] | null>(null);
  /** Several parcels share the address that was found in the land registry (e.g. house and garden). */
  const [addressParcels, setAddressParcels] = useState<readonly ParcelData[] | null>(null);
  const [district, setDistrict] = useState('');
  const [flur, setFlur] = useState('');
  const [number, setNumber] = useState('');
  const [parcelResults, setParcelResults] = useState<readonly ParcelData[] | null>(null);
  const [fileParcels, setFileParcels] = useState<readonly ParcelData[] | null>(null);
  const abort = useRef<AbortController | null>(null);

  // Closing the dialog cancels a running request
  useEffect(() => () => abort.current?.abort(), []);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  /** Runs a search step with busy text and error message; the result is used only if not cancelled. */
  const run = async <T,>(label: string, job: (signal: AbortSignal) => Promise<T>): Promise<T | null> => {
    abort.current?.abort();
    const controller = new AbortController();
    abort.current = controller;
    setBusy(label);
    setError(null);
    try {
      return await job(controller.signal);
    } catch (failure) {
      if (failure instanceof OnlineError && failure.kind === 'aborted') return null;
      setError(failure instanceof Error ? failure.message : 'Unbekannter Fehler.');
      return null;
    } finally {
      if (abort.current === controller) {
        abort.current = null;
        setBusy(null);
      }
    }
  };

  const finish = (main: ParcelData, neighbours: readonly ParcelData[]) => {
    applyPlot(services, main, neighbours);
    services.editor.notify(`${main.label} geladen (${formatSquareMeters(areaOf(main))}) – Rückgängig entfernt es wieder.`);
    onClose();
  };

  const submitAddress = async (event: FormEvent) => {
    event.preventDefault();
    const results = await run('Adresse wird gesucht …', (signal) => searchAddress(mode, address, { signal }));
    setAddressParcels(null);
    if (results) setAddressResults(results.filter(isInHessen));
  };

  const chooseAddress = async (result: AddressResult) => {
    setAddressParcels(null);
    if (result.missingNumber && result.street) {
      // OpenStreetMap only knows the street: look the house number up in the official addresses of the parcels
      const { street, missingNumber } = result;
      const found = await run(`Hausnummer ${missingNumber} wird im Kataster gesucht …`, (signal) =>
        findParcelsByAddress(mode, latLonToUtm32(result), street, missingNumber, { signal }),
      );
      if (!found) return;
      if (found.length === 0) {
        setError(
          `${street} ${missingNumber} gibt es weder bei OpenStreetMap noch im Kataster in der Nähe. ` +
            'Prüfe die Hausnummer oder suche über Gemarkung und Flurstück.',
        );
        return;
      }
      if (found.length === 1) void chooseParcel(found[0]!);
      else setAddressParcels(found);
      return;
    }
    const plot = await run('Flurstück wird geladen …', (signal) => loadPlotAt(mode, latLonToUtm32(result), { signal }));
    if (plot) finish(plot.main, plot.neighbours);
  };

  const submitParcel = async (event: FormEvent) => {
    event.preventDefault();
    const results = await run('Flurstück wird gesucht …', (signal) => findParcels(mode, { district, flur, number }, { signal }));
    if (!results) return;
    if (results.length === 1) void chooseParcel(results[0]!);
    else setParcelResults(results);
  };

  const chooseParcel = async (parcel: ParcelData) => {
    const plot = await run('Nachbarflurstücke werden geladen …', (signal) => loadPlotFor(mode, parcel, { signal }));
    if (plot) finish(plot.main, plot.neighbours);
  };

  const openFile = async () => {
    const parcels = await run('Datei wird gelesen …', () => pickParcelFile());
    if (!parcels) return;
    if (parcels.length === 1) finish(parcels[0]!, []);
    else setFileParcels(parcels);
  };

  const switchOn = () => {
    setMode(services, 'online');
    setConsent(false);
    setTab('address');
  };

  return (
    <div className="dialog-backdrop" onPointerDown={(event) => event.target === event.currentTarget && onClose()}>
      <div className="export-dialog plot-dialog" role="dialog" aria-modal="true" aria-labelledby="plot-title">
        <div className="export-header">
          <h2 id="plot-title">
            <Icon name="plot" size={20} /> Grundstück laden
          </h2>
          <button className="icon-button" onClick={onClose} aria-label="Schließen" title="Schließen (Esc)">
            <Icon name="close" />
          </button>
        </div>

        <div className="export-body">
          {mode === 'online' && (
            <div className="segmented plot-tabs" role="tablist" aria-label="Suchen nach">
              {TABS.map((entry) => (
                <button
                  key={entry.id}
                  role="tab"
                  aria-selected={tab === entry.id}
                  className={tab === entry.id ? 'active' : undefined}
                  onClick={() => {
                    setTab(entry.id);
                    setError(null);
                  }}
                >
                  {entry.label}
                </button>
              ))}
            </div>
          )}

          {mode === 'offline' && (
            <section className="export-section plot-offline">
              <h3>
                <Icon name="shield" size={18} /> Dieses Projekt ist offline
              </h3>
              <p className="settings-note">
                Im Offline-Modus baut der Hausplaner keine Verbindung auf. Eine Grundstücksdatei kannst du trotzdem öffnen (unten).
                Für die Suche nach Adresse oder Flurstück schalte den Online-Modus ein – er funktioniert zurzeit nur in Hessen.
              </p>
              {consent ? (
                <>
                  <OnlineInfo />
                  <div className="settings-actions end">
                    <button onClick={() => setConsent(false)}>Abbrechen</button>
                    <button className="primary" onClick={switchOn}>
                      <Icon name="globe" />
                      Online-Modus einschalten
                    </button>
                  </div>
                </>
              ) : (
                <div className="settings-actions">
                  <button onClick={() => setConsent(true)}>
                    <Icon name="globe" />
                    {MODE_TEXTS.online.title} …
                  </button>
                </div>
              )}
            </section>
          )}

          {mode === 'online' && tab === 'address' && (
            <section className="export-section">
              <form className="plot-form" onSubmit={(event) => void submitAddress(event)}>
                <label className="claude-field">
                  <span>Adresse des Grundstücks</span>
                  <input
                    value={address}
                    onChange={(event) => setAddress(event.target.value)}
                    placeholder="z. B. Musterweg 3, Gießen"
                    maxLength={200}
                    autoComplete="street-address"
                    enterKeyHint="search"
                    autoFocus
                  />
                </label>
                <button type="submit" className="primary" disabled={busy !== null || address.trim().length < 3}>
                  <Icon name="search" />
                  Suchen
                </button>
              </form>
              <p className="settings-note">Die Adresse geht an die Adresssuche von OpenStreetMap, danach lädt die App das Flurstück an dieser Stelle vom Land Hessen.</p>
              {addressResults && (
                <ResultList
                  empty="Keine Adresse in Hessen gefunden. Prüfe die Schreibweise oder suche über das Flurstück."
                  items={addressResults.map((result) => ({
                    key: `${result.lat},${result.lon}`,
                    title: result.label,
                    ...(result.missingNumber ? { detail: `ohne Nr. ${result.missingNumber}` } : {}),
                    onClick: () => void chooseAddress(result),
                  }))}
                />
              )}
              {addressResults?.some((result) => result.missingNumber) && !addressParcels && (
                <p className="settings-note">
                  „Ohne Nr.“: OpenStreetMap kennt nur die Straße, nicht die Hausnummer. Dann sucht die App die Hausnummer in den amtlichen
                  Adressen der Flurstücke (Kataster Hessen).
                </p>
              )}
              {addressParcels && (
                <>
                  <p className="settings-note">Mehrere Flurstücke haben diese Adresse (z. B. Haus und Garten). Welches ist dein Grundstück?</p>
                  <ResultList
                    empty=""
                    items={addressParcels.map((parcel, index) => ({
                      key: String(index),
                      title: parcel.address ? `${parcelTitle(parcel)} · ${parcel.address}` : parcelTitle(parcel),
                      detail: formatSquareMeters(areaOf(parcel)),
                      onClick: () => void chooseParcel(parcel),
                    }))}
                  />
                </>
              )}
            </section>
          )}

          {mode === 'online' && tab === 'parcel' && (
            <section className="export-section">
              <form className="plot-form grid" onSubmit={(event) => void submitParcel(event)}>
                <label className="claude-field">
                  <span>Gemarkung</span>
                  <input value={district} onChange={(event) => setDistrict(event.target.value)} placeholder="z. B. Wieseck" maxLength={80} autoFocus />
                </label>
                <label className="claude-field">
                  <span>Flur (optional)</span>
                  <input value={flur} onChange={(event) => setFlur(event.target.value)} inputMode="numeric" placeholder="z. B. 3" maxLength={6} />
                </label>
                <label className="claude-field">
                  <span>Flurstück</span>
                  <input value={number} onChange={(event) => setNumber(event.target.value)} placeholder="z. B. 123/4" maxLength={12} enterKeyHint="search" />
                </label>
                <button type="submit" className="primary" disabled={busy !== null || district.trim().length < 2 || number.trim().length === 0}>
                  <Icon name="search" />
                  Suchen
                </button>
              </form>
              <p className="settings-note">Die Angaben stehen im Grundbuch, im Kaufvertrag oder auf dem Grundsteuerbescheid.</p>
              {parcelResults && (
                <ResultList
                  empty="Kein passendes Flurstück gefunden. Stimmen Gemarkung und Nummer?"
                  items={parcelResults.map((parcel, index) => ({
                    key: String(index),
                    title: parcelTitle(parcel),
                    detail: formatSquareMeters(areaOf(parcel)),
                    onClick: () => void chooseParcel(parcel),
                  }))}
                />
              )}
            </section>
          )}

          {tab === 'file' && (
            <section className="export-section">
              <h3>Grundstücksdatei öffnen</h3>
              <p className="settings-note">
                Funktioniert ohne Internet: Flurstücke als GeoJSON- oder GML-Datei, z. B. aus dem Geoportal Hessen oder einem GIS-Programm
                (Koordinaten in UTM 32 oder WGS84).
              </p>
              <div className="settings-actions">
                <button onClick={() => void openFile()} disabled={busy !== null}>
                  <Icon name="open" />
                  Datei wählen …
                </button>
              </div>
              {fileParcels && (
                <>
                  <p className="settings-note">Die Datei enthält mehrere Flurstücke. Welches ist dein Grundstück? Die anderen werden als Nachbarn gezeigt.</p>
                  <ResultList
                    empty=""
                    items={fileParcels.map((parcel, index) => ({
                      key: String(index),
                      title: parcelTitle(parcel),
                      detail: formatSquareMeters(areaOf(parcel)),
                      onClick: () => finish(parcel, fileParcels.filter((other) => other !== parcel)),
                    }))}
                  />
                </>
              )}
            </section>
          )}

          {busy && (
            <p className="plot-busy" role="status">
              <span className="spinner" aria-hidden="true" /> {busy}
            </p>
          )}
          {error && (
            <p className="file-ready-hint warning" role="alert">
              {error}
            </p>
          )}

          {mode === 'online' && (
            <details className="help plot-help">
              <summary>Was wird gesendet?</summary>
              <OnlineInfo />
            </details>
          )}
          <PlotSources />
        </div>
      </div>
    </div>
  );
}

function ResultList({
  items,
  empty,
}: {
  items: ReadonlyArray<{ key: string; title: string; detail?: string; onClick: () => void }>;
  empty: string;
}) {
  if (items.length === 0) return empty ? <p className="settings-note">{empty}</p> : null;
  return (
    <ul className="plot-results">
      {items.map((item) => (
        <li key={item.key}>
          <button onClick={item.onClick}>
            <Icon name="plot" size={18} />
            <span>{item.title}</span>
            {item.detail && <em>{item.detail}</em>}
            <Icon name="chevronRight" size={18} />
          </button>
        </li>
      ))}
    </ul>
  );
}
