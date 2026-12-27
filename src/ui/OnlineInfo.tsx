import { ONLINE_SERVERS } from '../io/online/onlineFetch';
import { Icon, type IconName } from './icons';
import { Info } from './Info';

/** One line per mode for the choice at "Neue Zeichnung". */
export const MODE_TEXTS = {
  offline: { title: 'Ohne Grundstück', text: 'Leerer Plan, ganz ohne Internet.' },
  online: { title: 'Mit echtem Grundstück', text: 'Per Adresse geladen, zurzeit nur in Hessen.' },
} as const;

/** The promise of the online mode in one line; it stands wherever the mode is switched on. */
export const ONLINE_PROMISE = 'Gesendet wird nur, was Suche, Karte und Luftbild brauchen. Dein Plan bleibt auf deinem Gerät.';

const FACTS: ReadonlyArray<{ icon: IconName; text: string }> = [
  { icon: 'search', text: 'Verbindungen gibt es nur, wenn du suchst, die Karte bewegst, die Umgebung lädst oder das Luftbild an ist.' },
  { icon: 'shield', text: 'Grundriss, Möbel und Dateien verlassen dein Gerät nie.' },
  { icon: 'globe', text: 'Erlaubt sind nur amtliche und gemeinnützige Server: verschlüsselt, ohne Anmeldung, Cookies oder Tracking. Alles andere sperrt der Browser.' },
  { icon: 'info', text: 'Wie bei jeder Webseite sehen diese Server die IP-Adresse deines Geräts.' },
];

/** "Was wird gesendet?": the rules of the online mode in four lines, each server one level deeper. */
export function OnlineInfo() {
  return (
    <details className="help online-info">
      <summary>Was wird gesendet?</summary>
      <ul className="online-facts">
        {FACTS.map((fact) => (
          <li key={fact.icon}>
            <Icon name={fact.icon} size={18} />
            <span>{fact.text}</span>
          </li>
        ))}
      </ul>
      <details className="help">
        <summary>Alle {ONLINE_SERVERS.length} Server ansehen</summary>
        <ul className="online-servers">
          {ONLINE_SERVERS.map((server) => (
            <li key={server.origin}>
              <b>{server.owner}</b> ({server.origin.replace('https://', '')})
              <br />
              Wofür: {server.purpose}.
              <br />
              Gesendet wird {server.sends}.
            </li>
          ))}
        </ul>
      </details>
    </details>
  );
}

/** Sources and licences of the loaded data: the credit in one line, the full text behind the (i). */
export function PlotSources() {
  return (
    <div className="plot-sources">
      <span>© OpenStreetMap-Mitwirkende · HVBG</span>
      <Info label="Quellen und Lizenzen">
        <p>
          Flurstücke (auch über das Geoportal Hessen), Hausadressen, Gebäude (auch das 3D-Gebäudemodell LoD2), Straßen, Luftbilder und Karten:
          Hessische Verwaltung für Bodenmanagement und Geoinformation (HVBG), Datenlizenz Deutschland – Zero – 2.0.
        </p>
        <p>Adresssuche: © OpenStreetMap-Mitwirkende (ODbL).</p>
      </Info>
    </div>
  );
}
