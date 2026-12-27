import { type ReactNode, useEffect, useId, useState } from 'react';
import { Info } from './Info';
import { parseNumber } from '../utils/format';

interface NumberFieldProps {
  label: string;
  /** null = mixed values (several walls selected). */
  value: number | null;
  unit: string;
  min?: number;
  /** Explanation behind the (i) next to the label. */
  info?: ReactNode;
  onCommit: (value: number) => void;
}

/** Text field for numbers with German decimal comma. Commits on Enter or when it loses focus. */
export function NumberField({ label, value, unit, min = 0, info, onCommit }: NumberFieldProps) {
  const display = value === null ? '' : String(Math.round(value * 10) / 10).replace('.', ',');
  const id = useId();
  const [text, setText] = useState(display);
  useEffect(() => setText(display), [display]);

  const commit = () => {
    const parsed = parseNumber(text);
    if (parsed !== null && parsed >= min && parsed !== value) onCommit(parsed);
    else setText(display);
  };

  return (
    <div className="field">
      <span className="field-label">
        <label htmlFor={id}>{label}</label>
        {info && <Info label={label}>{info}</Info>}
      </span>
      <span className="field-input">
        <input
          id={id}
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
    </div>
  );
}
