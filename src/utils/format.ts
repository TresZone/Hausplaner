const meterFormat = new Intl.NumberFormat('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const plainFormat = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 1 });

/** 425 -> "4,25 m" */
export const formatMeters = (cm: number): string => `${meterFormat.format(cm / 100)} m`;

/** 425 -> "4,3 m", 400 -> "4 m": for rough values such as estimates and radii */
export const formatMetersRough = (cm: number): string => `${plainFormat.format(cm / 100)} m`;

/** 24 -> "24 cm", 11.5 -> "11,5 cm" */
export const formatCm = (cm: number): string => `${plainFormat.format(cm)} cm`;

/** 45 -> "45°" */
export const formatDegrees = (deg: number): string => `${plainFormat.format(deg)}°`;

/** Parses user input like "4,25" or "425.5"; returns null for invalid input. */
export function parseNumber(input: string): number | null {
  const normalized = input.trim().replace(',', '.');
  if (normalized === '' || !/^-?\d*\.?\d*$/.test(normalized)) return null;
  const value = Number(normalized);
  return Number.isFinite(value) ? value : null;
}

/** 12.345 -> "12,35 m²" */
export const formatSquareMeters = (m2: number): string => `${meterFormat.format(m2)} m²`;
