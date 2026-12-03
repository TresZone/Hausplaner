import { useEffect, useState } from 'react';
import { parseNumber } from '../utils/format';

interface NumberFieldProps {
  label: string;
  /** null = mixed values (several walls selected). */
  value: number | null;
  unit: string;
  min?: number;
  onCommit: (value: number) => void;
}

/** Text field for numbers with German decimal comma. Commits on Enter or when it loses focus. */
export function NumberField({ label, value, unit, min = 0, onCommit }: NumberFieldProps) {
  const display = value === null ? '' : String(Math.round(value * 10) / 10).replace('.', ',');
  const [text, setText] = useState(display);
  useEffect(() => setText(display), [display]);

  const commit = () => {
    const parsed = parseNumber(text);
    if (parsed !== null && parsed >= min && parsed !== value) onCommit(parsed);
    else setText(display);
  };

  return (
    <label className="field">
      <span>{label}</span>
      <span className="field-input">
        <input
          value={text}
          placeholder={value === null ? 'gemischt' : undefined}
          inputMode="decimal"
          onChange={(e) => setText(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
            if (e.key === 'Escape') {
              setText(display);
              (e.target as HTMLInputElement).blur();
            }
          }}
        />
        <em>{unit}</em>
      </span>
    </label>
  );
}
