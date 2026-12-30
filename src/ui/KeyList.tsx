/** Keyboard shortcuts and gestures (settings › "Hilfe"). */
export function KeyList() {
  return (
    <ul className="key-list">
      <li>
        <b>V</b> Auswählen · <b>W</b> Wand · <b>T</b> Tür · <b>N</b> Fenster · <b>S</b> Treppe · <b>M</b> Einrichten · <b>G</b> Garten
      </li>
      <li>
        <b>R</b> Möbel um 90° drehen · <b>X</b> spiegeln · <b>Strg+D</b> duplizieren
      </li>
      <li>
        Beim Zeichnen Länge in cm tippen + <b>Enter</b>
      </li>
      <li>
        <b>Shift</b> halten: Magnet kurz aus
      </li>
      <li>
        <b>Entf</b> löschen · <b>Strg+Z</b> / <b>Strg+Y</b> rückgängig und wiederholen
      </li>
      <li>
        <b>Strg+S</b> speichern · <b>Strg+O</b> öffnen · <b>F</b> ganzen Plan zeigen
      </li>
      <li>
        Mausrad zoomt · rechte Maustaste oder <b>Leertaste</b> + ziehen verschiebt
      </li>
      <li>Touch: zwei Finger zoomen und verschieben · lange drücken beendet die Wand</li>
    </ul>
  );
}
