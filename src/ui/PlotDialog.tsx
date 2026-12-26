import { type FormEvent, useEffect, useRef, useState } from 'react';
import { applyPlot, loadTheSurroundings, setMode } from '../editor2d/plotActions';
import type { AddressResult } from '../io/online/addressSearch';
import { findParcels, loadPlotAt, loadPlotFor, type PlotResult } from '../io/online/alkis';
import { searchAddress } from '../io/online/addressSearch';
import { OnlineError } from '../io/online/onlineFetch';
import { type PlotAddressSearch, searchPlotByAddress } from '../io/online/plotSearch';
import { pickParcelFile } from '../io/parcelFile';
import { mainParcel, type ParcelData, foundParcelArea, parcelTitle, planToUtm } from '../model/parcels';
import type { Project } from '../model/types';
import { polygonCentroid } from '../utils/geometry';
import { HESSEN_VIEW, type MapView } from '../utils/mapView';
import { MapPicker } from './MapPicker';
import { formatSquareMeters } from '../utils/format';
import { latLonToUtm32, type Utm } from '../utils/utm';
import { useStore } from '../utils/store';
import { useServices } from './AppContext';
import { Icon } from './icons';
import { MODE_TEXTS, OnlineInfo, PlotSources } from './OnlineInfo';
import {
  AerialStep,
  HeightsStep,
  type LoadedPlot,
  nextPlotStep,
  parcelQueryText,
  type PlotStep,
  PlotDialogTitle,
  PlotSummary,
  previousPlotStep,
  StepIndicator,
} from './PlotWizardSteps';
import { autoFocusText } from './textFocus';

type Tab = 'address' | 'map' | 'parcel' | 'file';

const TABS: ReadonlyArray<{ id: Tab; label: string }> = [
  { id: 'address', label: 'Adresse' },
  { id: 'map', label: 'Karte' },
  { id: 'parcel', label: 'Flurstück' },
  { id: 'file', label: 'Datei' },
];

/** Area of a found parcel: official value or computed from the outline (m²). */
const areaOf = foundParcelArea;

/** Close enough to see the plots (meters per pixel). */
const PLOT_ZOOM = 0.35;
/** Zoom for a found street or place without a house number. */
const PLACE_ZOOM = 1.2;

/** First view of the map: the loaded plot, otherwise all of Hessen. */
function startView(project: Project): MapView {
  const main = mainParcel(project.site);
  const geo = project.site.geo;
  if (!main || !geo) return HESSEN_VIEW;
  return { center: planToUtm(geo, polygonCentroid(main.polygon)), metersPerPixel: PLOT_ZOOM };
}

/**
 * "Grundstück laden": find the real plot by address or by Gemarkung/Flur/Flurstück (online projects only), or
 * open a plot file (works offline too). Offline projects first explain the online mode and ask before
 * switching it on. After the plot is loaded the dialog guides on: the real ground heights, then (online) whether
 * the aerial photo is shown.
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
  const [addressSearch, setAddressSearch] = useState<PlotAddressSearch | null>(null);
  const [district, setDistrict] = useState('');
  const [flur, setFlur] = useState('');
  const [number, setNumber] = useState('');
  const [parcelResults, setParcelResults] = useState<readonly ParcelData[] | null>(null);
  const [fileParcels, setFileParcels] = useState<readonly ParcelData[] | null>(null);
  const [mapView, setMapView] = useState<MapView>(() => startView(services.project.project));
  const [mapQuery, setMapQuery] = useState('');
  const [picked, setPicked] = useState<PlotResult | null>(null);
  const [step, setStep] = useState<PlotStep>('find');
  // The plot loaded in this dialog, shown for confirmation on the following steps
  const [loaded, setLoaded] = useState<LoadedPlot | null>(null);
  // Phones: no keyboard before the form is seen (it would cover the rest of the dialog), see textFocus.ts
  const [focusText] = useState(() => autoFocusText());
  const abort = useRef<AbortController | null>(null);
  const body = useRef<HTMLDivElement>(null);

  // Every step starts at the top (with the confirmation), also when going back on a phone
  useEffect(() => {
    if (body.current) body.current.scrollTop = 0;
  }, [step]);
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

  /** What the user typed or did on the current tab, shown again on the following steps. */
  const searchedText = (): string => {
    if (tab === 'address') return address.trim();
    if (tab === 'parcel') return parcelQueryText(district, flur, number);
    if (tab === 'map') return 'Auf der Karte angetippt';
    return 'Aus einer Datei geöffnet';
  };

  const finish = (main: ParcelData, neighbours: readonly ParcelData[]) => {
    applyPlot(services, main, neighbours);
    setLoaded({ main, searched: searchedText() });
    services.editor.notify(`${main.label} geladen (${formatSquareMeters(areaOf(main))}) – Rückgängig entfernt es wieder.`);
    // Neighbouring houses and streets follow in the background (a separate undo step)
    void loadTheSurroundings(services);
    setError(null);
    next();
  };

  /** One step back; from the first step after the search the loaded plot stays until another one replaces it. */
  const back = () => {
    const previous = previousPlotStep(step, services.project.project.mode === 'online');
    if (previous) setStep(previous);
    setError(null);
  };

  /** On to the next step of the wizard, or closes it after the last one. */
  const next = () => {
    const following = nextPlotStep(step, services.project.project.mode === 'online');
    if (following) setStep(following);
    else onClose();
  };

  const submitAddress = async (event: FormEvent) => {
    event.preventDefault();
    setAddressSearch(null);
    const found = await run('Adresse wird gesucht …', (signal) =>
      searchPlotByAddress(mode, address, { signal, onRegistrySearch: () => setBusy('Flurstück wird im Kataster Hessen gesucht …') }),
    );
    if (!found) return;
    // Exactly one parcel with the address and no other place: load it right away
    if (found.places.length === 0 && found.parcels.length === 1) void chooseParcel(found.parcels[0]!);
    else setAddressSearch(found);
  };

  const chooseAddress = async (result: AddressResult) => {
    const plot = await run('Flurstück wird geladen …', (signal) => loadPlotAt(mode, latLonToUtm32(result), { signal }));
    if (plot) finish(plot.main, plot.neighbours);
  };

  const submitParcel = async (event: FormEvent) => {
    event.preventDefault();
    const results = await run('Flurstück wird gesucht … (kann eine halbe Minute dauern)', (signal) => findParcels(mode, { district, flur, number }, { signal }));
    if (!results) return;
    if (results.length === 1) void chooseParcel(results[0]!);
    else setParcelResults(results);
  };

  const chooseParcel = async (parcel: ParcelData) => {
    const plot = await run('Nachbarflurstücke werden geladen …', (signal) => loadPlotFor(mode, parcel, { signal }));
    if (plot) finish(plot.main, plot.neighbours);
  };

  /** Moves the map to a typed place (OpenStreetMap address search); nothing is loaded from the registry yet. */
  const submitMapQuery = async (event: FormEvent) => {
    event.preventDefault();
    const places = await run('Ort wird gesucht …', (signal) => searchAddress(mode, mapQuery, { signal }));
    if (!places) return;
    const place = places[0];
    if (!place) {
      setError('Diesen Ort gibt es in Hessen nicht. Prüfe die Schreibweise.');
      return;
    }
    setPicked(null);
    setMapView({ center: latLonToUtm32(place), metersPerPixel: place.houseNumber ? PLOT_ZOOM : PLACE_ZOOM });
  };

  /** A tap on the map: shows the plot there with its outline; loading it into the plan is the next button. */
  const pickOnMap = async (point: Utm) => {
    const plot = await run('Flurstück wird gesucht …', (signal) => loadPlotAt(mode, point, { signal }));
    if (plot) setPicked(plot);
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
          <PlotDialogTitle step={step} onBack={back} />
          <button className="icon-button" onClick={onClose} aria-label="Schließen" title="Schließen (Esc)">
            <Icon name="close" />
          </button>
        </div>

        <div className="export-body" ref={body}>
          <StepIndicator step={step} online={mode === 'online'} />
          {step !== 'find' && loaded && <PlotSummary plot={loaded} />}
          {step === 'heights' && <HeightsStep services={services} onNext={next} />}
          {step === 'aerial' && <AerialStep services={services} onDone={next} />}
          {step === 'find' && loaded && (
            <div className="plot-loaded">
              <PlotSummary plot={loaded} />
              <button className="primary" onClick={next}>
                Mit diesem Grundstück weiter
                <Icon name="chevronRight" size={18} />
              </button>
            </div>
          )}
          {step === 'find' && mode === 'online' && (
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

          {step === 'find' && mode === 'offline' && (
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

          {step === 'find' && mode === 'online' && tab === 'address' && (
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
                    autoFocus={focusText}
                  />
                </label>
                <button type="submit" className="primary" disabled={busy !== null || address.trim().length < 3}>
                  <Icon name="search" />
                  Suchen
                </button>
              </form>
              <p className="settings-note">Die Adresse geht an die Adresssuche von OpenStreetMap, danach lädt die App das Flurstück an dieser Stelle vom Land Hessen. Findet OpenStreetMap die Hausnummer nicht, sucht die App sie gleich im Kataster Hessen, notfalls rund um den Ort.</p>
              {addressSearch && <AddressResults search={addressSearch} onPlace={chooseAddress} onParcel={chooseParcel} />}
            </section>
          )}

          {step === 'find' && mode === 'online' && tab === 'map' && (
            <section className="export-section">
              <form className="plot-form" onSubmit={(event) => void submitMapQuery(event)}>
                <label className="claude-field">
                  <span>Ort oder Straße</span>
                  <input
                    value={mapQuery}
                    onChange={(event) => setMapQuery(event.target.value)}
                    placeholder="z. B. Gießen, Musterweg"
                    maxLength={200}
                    enterKeyHint="search"
                  />
                </label>
                <button type="submit" disabled={busy !== null || mapQuery.trim().length < 3}>
                  <Icon name="search" />
                  Hinfahren
                </button>
              </form>
              <MapPicker
                mode={mode}
                view={mapView}
                onViewChange={setMapView}
                onPick={(point) => void pickOnMap(point)}
                selection={picked?.main.ring ?? null}
                neighbours={picked?.neighbours.map((parcel) => parcel.ring)}
              />
              {picked && (
                <div className="map-choice">
                  <span>
                    <b>{parcelTitle(picked.main)}</b>
                    <em>{formatSquareMeters(areaOf(picked.main))}{picked.main.address ? ` · ${picked.main.address}` : ''}</em>
                  </span>
                  <button className="primary" onClick={() => finish(picked.main, picked.neighbours)}>
                    <Icon name="check" />
                    Dieses Grundstück laden
                  </button>
                </div>
              )}
              <p className="settings-note">
                Luftbild und Karte kommen vom Land Hessen. Gesendet wird nur der gezeigte Kartenausschnitt, die Ortssuche geht an
                OpenStreetMap.
              </p>
            </section>
          )}

          {step === 'find' && mode === 'online' && tab === 'parcel' && (
            <section className="export-section">
              <form className="plot-form grid" onSubmit={(event) => void submitParcel(event)}>
                <label className="claude-field">
                  <span>Gemarkung</span>
                  <input value={district} onChange={(event) => setDistrict(event.target.value)} placeholder="z. B. Wieseck" maxLength={80} autoFocus={focusText} />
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

          {step === 'find' && tab === 'file' && (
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

          {step === 'find' && mode === 'online' && (
            <details className="help plot-help">
              <summary>Was wird gesendet?</summary>
              <OnlineInfo />
            </details>
          )}
          {step === 'find' && <PlotSources />}
        </div>
      </div>
    </div>
  );
}

/** Hits of the address search: places from OpenStreetMap and parcels found by their address in the land registry. */
function AddressResults({
  search,
  onPlace,
  onParcel,
}: {
  search: PlotAddressSearch;
  onPlace: (place: AddressResult) => void;
  onParcel: (parcel: ParcelData) => void;
}) {
  const { places, parcels, missing, registryFailed, registryError } = search;
  const items = [
    ...parcels.map((parcel, index) => ({
      key: `parcel-${index}`,
      title: `${parcel.address ?? (missing ? `${missing.street} ${missing.number}` : parcel.label)} · ${parcelTitle(parcel)}`,
      detail: formatSquareMeters(areaOf(parcel)),
      onClick: () => onParcel(parcel),
    })),
    ...places.map((place) => ({ key: `${place.lat},${place.lon}`, title: place.label, onClick: () => onPlace(place) })),
  ];
  let empty = 'Keine Adresse in Hessen gefunden. Prüfe die Schreibweise oder suche über das Flurstück.';
  if (missing) {
    empty = registryFailed
      ? `Zu ${missing.street} ${missing.number} konnte kein Flurstück gesucht werden. ` +
        `${registryError ? `${registryError}. ` : ''}Versuch es gleich noch einmal.`
      : `${missing.street} ${missing.number} wurde nicht gefunden. Prüfe die Hausnummer oder suche über das Flurstück.`;
  }
  return (
    <>
      {parcels.length > 1 && <p className="settings-note">Mehrere Flurstücke passen (z. B. Haus und Garten). Welches ist dein Grundstück?</p>}
      <ResultList empty={empty} items={items} />
    </>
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
