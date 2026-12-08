/**
 * Dimensional inspection (requirement 8).
 * Compare measured values with user-specified expected + tolerance.
 * HONEST: without a calibrated reference/known scale we cannot claim accurate
 * physical dimensions. Unmeasurable -> 'Measurement unavailable'; unreadable -> 'Unable to read'.
 */

export const UNABLE_TO_READ = 'Unable to read';
export const MEASUREMENT_UNAVAILABLE = 'Measurement unavailable';

export type DimensionKind = 'length' | 'width' | 'height' | 'diameter' | 'thickness' | 'position' | 'spacing' | 'other';
export type MeasurementAccuracy = 'calibrated' | 'approximate_relative' | 'Measurement unavailable' | 'Unable to read';

export interface DimensionCheck {
  id: string;
  kind: DimensionKind;
  label: string;
  expected?: number | null;            // user-specified expected value
  measured?: number | null;            // measured value (null if not measurable)
  unit?: string | null;                // e.g. "mm","cm","in"; null if unknown
  tolerance?: number | null;           // allowed +/- tolerance (same unit)
  tolerancePercent?: number | null;    // allowed +/- %
  accuracy: MeasurementAccuracy;
  inTolerance: boolean | null;         // null = cannot determine
  measurementStatus: string;           // 'OK' | 'OUT_OF_TOLERANCE' | 'Measurement unavailable' | 'Unable to read' | ...
  note: string;
}

export interface DimensionInput {
  kind: DimensionKind;
  label: string;
  expected?: number | null;
  measured?: number | null;
  unit?: string | null;
  tolerance?: number | null;
  tolerancePercent?: number | null;
  calibrated?: boolean;                // known reference scale / camera calibration provided
  readable?: boolean;                  // could the printed/measured value be read?
}

export function evaluateDimension(input: DimensionInput, id?: string): DimensionCheck {
  const kind = input.kind || 'other';
  const label = input.label || kind;
  const base = {
    id: id || `dim_${kind}_${Math.random().toString(16).slice(2, 8)}`,
    kind, label,
    expected: Number.isFinite(Number(input.expected)) ? Number(input.expected) : null,
    measured: Number.isFinite(Number(input.measured)) ? Number(input.measured) : null,
    unit: input.unit ?? null,
    tolerance: Number.isFinite(Number(input.tolerance)) ? Number(input.tolerance) : null,
    tolerancePercent: Number.isFinite(Number(input.tolerancePercent)) ? Number(input.tolerancePercent) : null,
  };

  // Unreadable value (e.g. printed dimension can't be read, or no measurement at all).
  if (input.readable === false) {
    return { ...base, measured: null, accuracy: 'Unable to read', inTolerance: null, measurementStatus: UNABLE_TO_READ, note: `${label}: ${UNABLE_TO_READ}.` };
  }
  if (base.measured === null) {
    return { ...base, accuracy: MEASUREMENT_UNAVAILABLE, inTolerance: null, measurementStatus: MEASUREMENT_UNAVAILABLE, note: `${label}: ${MEASUREMENT_UNAVAILABLE} (no measurable value). Not claiming physical accuracy.` };
  }

  const calibrated = Boolean(input.calibrated);
  const accuracy: MeasurementAccuracy = calibrated ? 'calibrated' : 'approximate_relative';

  // Can't determine tolerance without expected + some tolerance bound.
  if (base.expected === null) {
    return { ...base, accuracy, inTolerance: null, measurementStatus: 'No expected value provided', note: `${label}: measured ${base.measured}${base.unit ?? ''}; no expected value to compare.` };
  }

  let tol = base.tolerance;
  if (tol === null && base.tolerancePercent !== null) tol = Math.abs(base.expected) * (base.tolerancePercent / 100);
  if (tol === null) {
    return { ...base, accuracy, inTolerance: null, measurementStatus: 'No tolerance provided', note: `${label}: measured ${base.measured}${base.unit ?? ''} vs expected ${base.expected}${base.unit ?? ''}; no tolerance set.` };
  }

  const delta = Math.abs(base.measured - base.expected);
  const inTolerance = delta <= tol;
  const status = inTolerance ? 'OK' : 'OUT_OF_TOLERANCE';
  const accNote = calibrated ? '' : ` (approximate/relative; no calibrated scale — not accurate physical measurement)`;
  return {
    ...base, accuracy, inTolerance, measurementStatus: status,
    note: `${label}: measured ${base.measured}${base.unit ?? ''} vs expected ${base.expected}${base.unit ?? ''} ± ${tol}${base.unit ?? ''} → ${status}${accNote}.`,
  };
}

export function evaluateDimensions(inputs: DimensionInput[]): DimensionCheck[] {
  return (inputs || []).map((d, i) => evaluateDimension(d, `dim_${i}_${d.kind}`));
}
