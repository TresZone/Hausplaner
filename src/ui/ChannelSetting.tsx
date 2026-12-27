import { useState } from 'react';
import { Row } from './Info';
import { type Channel, channelsAvailable, chooseChannel, CURRENT_CHANNEL } from '../pwa/channel';

const CHANNELS: ReadonlyArray<{ value: Channel; label: string }> = [
  { value: 'stable', label: 'Hauptversion' },
  { value: 'beta', label: 'Beta' },
];

const TEXT: Record<Channel, string> = {
  stable:
    'Die Beta zeigt neue Funktionen zuerst, kann aber noch Fehler haben. Sie hat ihren eigenen Speicher: Dein Haus hier bleibt unverändert. Zum Mitnehmen speichere es als Datei und öffne sie in der Beta.',
  beta:
    'Beide Versionen haben ihren eigenen Speicher: Dein Haus aus der Beta bleibt hier und ist beim nächsten Wechsel wieder da. Dateien aus der Beta kann die Hauptversion manchmal noch nicht öffnen.',
};

/** Settings: switch between the stable version and the beta. */
export function ChannelSetting({ current = CURRENT_CHANNEL, available = channelsAvailable() }: { current?: Channel; available?: boolean }) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  if (!available) return null;
  const change = async (target: Channel) => {
    if (target === current) return;
    setBusy(true);
    setFailed(false);
    const address = await chooseChannel(target);
    // The plan is saved automatically when the page is left
    if (address) window.location.assign(address);
    else {
      setBusy(false);
      setFailed(true);
    }
  };
  return (
    <>
      <Row title="Kanal" info={TEXT[current]}>
        <div className="segmented settings-choice" role="radiogroup" aria-label="Kanal">
          {CHANNELS.map(({ value, label }) => (
            <button
              key={value}
              role="radio"
              aria-checked={value === current}
              className={value === current ? 'active' : undefined}
              disabled={busy}
              onClick={() => void change(value)}
            >
              {label}
            </button>
          ))}
        </div>
      </Row>
      {failed && (
        <p className="settings-note" role="status">
          Die andere Version ist gerade nicht erreichbar. Prüfe die Internetverbindung.
        </p>
      )}
    </>
  );
}
