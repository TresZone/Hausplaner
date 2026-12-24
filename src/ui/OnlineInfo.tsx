import { ONLINE_SERVERS } from '../io/online/onlineFetch';

/** Short texts about the two modes (welcome screen, plot dialog, tour). */
export const MODE_TEXTS = {
  offline: {
    title: 'Offline',
    text: 'Wie bisher: Alles bleibt auf deinem Gerät, die App baut keine Verbindung ins Internet auf.',
  },
  online: {
    title: 'Online mit Grundstückssuche',
    text: 'Lädt auf Knopfdruck dein echtes Grundstück von amtlichen Servern. Zurzeit nur in Hessen.',
  },
} as const;

/** What the online mode sends to whom, and the rules that keep it safe. */
export function OnlineInfo() {
  return (
    <div className="online-info">
      <p>
        Der Online-Modus fragt nur dann einen Server, wenn du suchst, die Karte bewegst, die Umgebung lädst oder das Luftbild
        eingeschaltet ist. Erlaubt sind ausschließlich diese
        amtlichen bzw. gemeinnützigen Server, immer verschlüsselt (HTTPS), ohne Anmeldung, Cookies oder Tracking:
      </p>
      <ul>
        {ONLINE_SERVERS.map((server) => (
          <li key={server.origin}>
            <b>{server.owner}</b> ({server.origin.replace('https://', '')}): {server.purpose}. Gesendet wird {server.sends}.
          </li>
        ))}
      </ul>
      <p>
        Wie bei jeder Webseite sieht der Server dabei die IP-Adresse deines Geräts. Dein Grundriss, deine Möbel und deine Dateien
        verlassen das Gerät nie. Alle anderen Adressen – auch Geräte in deinem Heimnetz – sperrt der Browser für die App.
      </p>
    </div>
  );
}

/** Sources and licences of the loaded data (shown under the plot). */
export function PlotSources() {
  return (
    <p className="note plot-sources">
      Flurstücke (auch über das Geoportal Hessen), Hausadressen, Gebäude (auch das 3D-Gebäudemodell LoD2), Straßen, Luftbilder und Karten: Hessische Verwaltung für Bodenmanagement und Geoinformation (HVBG), Datenlizenz Deutschland – Zero – 2.0.
      Adresssuche: © OpenStreetMap-Mitwirkende (ODbL).
    </p>
  );
}
