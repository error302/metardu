'use client';

/**
 * QuickAddModal — Legacy quick-add for traverse observations (polar only).
 *
 * Now integrated with BeaconPhotoCapture for original field-photo
 * capture and descriptive, unverified device EXIF extraction.
 *
 * For multi-survey-type entry, use UniversalMobileObservationForm instead.
 *
 * Blank is unknown: an empty angle or height is passed as `undefined`, never
 * coerced to zero or a prefilled instrument height.
 */

import { useState, useEffect } from 'react';
import { X, Check } from 'lucide-react';
import { BeaconPhotoCapture, type CapturedBeaconPhoto, revokeCapturedPhotos } from './BeaconPhotoCapture';
import { VoiceDictationButton } from '@/components/shared/VoiceDictationButton';

export interface QuickAddObservation {
  station_from: string;
  station_to: string;
  horizontal_angle?: number;
  vertical_angle?: number;
  slope_distance: number;
  target_height?: number;
  instrument_height?: number;
  remarks: string;
}

interface QuickAddModalProps {
  onAdd: (obs: QuickAddObservation, photos: CapturedBeaconPhoto[]) => void;
  onClose: () => void;
}

/** Blank is unknown (undefined); a finite entered value is preserved exactly. */
function optionalNumber(value: string): number | undefined {
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function numericError(value: string): string | null {
  if (!value.trim()) return null;
  return Number.isFinite(Number(value)) ? null : 'Enter a finite number, or leave blank if unknown.';
}

export function QuickAddModal({ onAdd, onClose }: QuickAddModalProps) {
  const [form, setForm] = useState({
    station_from: '',
    station_to: '',
    horizontal_angle: '',
    vertical_angle: '',
    slope_distance: '',
    target_height: '',
    instrument_height: '',
    remarks: '',
  });

  const [saving, setSaving] = useState(false);
  const [photos, setPhotos] = useState<CapturedBeaconPhoto[]>([]);
  const [errors, setErrors] = useState<Record<string, string>>({});

  // Revoke object URLs on unmount
  useEffect(() => {
    return () => { revokeCapturedPhotos(photos); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** Build a remarks string that includes photo GPS evidence markers. */
  const buildRemarks = (): string => {
    let remarks = form.remarks;
    const gpsPhotos = photos.filter(p => p.exif);
    if (gpsPhotos.length > 0) {
      const markers = gpsPhotos.map((p, i) => {
        const caption = p.caption ? ` "${p.caption}"` : '';
        const datum = p.exif?.gpsDatum ? `; device datum label ${p.exif.gpsDatum}` : '; datum not recorded';
        return `[photo${i + 1}; unverified device EXIF GPS ${p.exif?.latitude.toFixed(6) ?? ''},${p.exif?.longitude.toFixed(6) ?? ''}${datum}; not survey control${caption}]`;
      });
      remarks = remarks ? `${remarks} ${markers.join(' ')}` : markers.join(' ');
    }
    return remarks;
  };

  const validate = (): Record<string, string> => {
    const next: Record<string, string> = {};
    if (!form.station_from.trim()) next.station_from = 'From station is required.';
    if (!form.station_to.trim()) next.station_to = 'To station is required.';
    if (!form.slope_distance.trim()) next.slope_distance = 'Slope distance is required.';
    for (const key of ['horizontal_angle', 'vertical_angle', 'slope_distance', 'target_height', 'instrument_height'] as const) {
      const message = numericError(form[key]);
      if (message) next[key] = message;
    }
    return next;
  };

  const handleChange = (key: keyof typeof form, value: string) => {
    setForm(prev => ({ ...prev, [key]: value }));
    setErrors(prev => {
      if (!(key in prev)) return prev;
      const rest = { ...prev };
      delete rest[key];
      return rest;
    });
  };

  const handleSubmit = async () => {
    const nextErrors = validate();
    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      return;
    }
    const slope = optionalNumber(form.slope_distance);
    if (slope === undefined) return;

    setSaving(true);

    try {
      await onAdd(
        {
          station_from: form.station_from.toUpperCase(),
          station_to: form.station_to.toUpperCase(),
          horizontal_angle: optionalNumber(form.horizontal_angle),
          vertical_angle: optionalNumber(form.vertical_angle),
          slope_distance: slope,
          target_height: optionalNumber(form.target_height),
          instrument_height: optionalNumber(form.instrument_height),
          remarks: buildRemarks(),
        },
        photos,
      );
    } finally {
      setSaving(false);
    }
  };

  const inputClass = 'w-full min-h-11 p-4 text-xl border rounded-lg touch-manipulation';
  const labelClass = 'block text-sm font-medium mb-1';
  const errorClass = 'mt-1 text-xs text-red-600';

  return (
    <div className="fixed inset-0 z-50 flex items-end bg-black/50" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label="New observation" onClick={event => event.stopPropagation()} className="flex max-h-[95dvh] w-full flex-col overflow-hidden rounded-t-2xl bg-white">
        <div className="sticky top-0 flex shrink-0 items-center justify-between border-b bg-white px-4 py-3">
          <h2 className="text-lg font-semibold">New Observation</h2>
          <button
            onClick={onClose}
            aria-label="Close new observation"
            className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg hover:bg-gray-100"
          >
            <X className="w-6 h-6" />
          </button>
        </div>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain p-4">
          <div>
            <label htmlFor="qa-from-station" className={labelClass}>From Station</label>
            <input
              id="qa-from-station"
              type="text"
              value={form.station_from}
              onChange={(e) => handleChange('station_from', e.target.value.toUpperCase())}
              className={inputClass}
              placeholder="A"
              // eslint-disable-next-line jsx-a11y/no-autofocus -- focus moves into the modal on open (WCAG 2.4.3)
              autoFocus
              autoComplete="off"
            />
            {errors.station_from && <p role="alert" className={errorClass}>{errors.station_from}</p>}
          </div>

          <div>
            <label htmlFor="qa-to-station" className={labelClass}>To Station</label>
            <input
              id="qa-to-station"
              type="text"
              value={form.station_to}
              onChange={(e) => handleChange('station_to', e.target.value.toUpperCase())}
              className={inputClass}
              placeholder="1"
              autoComplete="off"
            />
            {errors.station_to && <p role="alert" className={errorClass}>{errors.station_to}</p>}
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label htmlFor="qa-horiz-angle" className={labelClass}>Horiz. Angle (°)</label>
              <input
                id="qa-horiz-angle"
                type="text"
                inputMode="decimal"
                value={form.horizontal_angle}
                onChange={(e) => handleChange('horizontal_angle', e.target.value)}
                className={inputClass}
                placeholder="45.1234"
              />
              {errors.horizontal_angle && <p role="alert" className={errorClass}>{errors.horizontal_angle}</p>}
            </div>
            <div>
              <label htmlFor="qa-vert-angle" className={labelClass}>Vert. Angle (°)</label>
              <input
                id="qa-vert-angle"
                type="text"
                inputMode="decimal"
                value={form.vertical_angle}
                onChange={(e) => handleChange('vertical_angle', e.target.value)}
                className={inputClass}
                placeholder="90.0000"
              />
              {errors.vertical_angle && <p role="alert" className={errorClass}>{errors.vertical_angle}</p>}
            </div>
          </div>

          <div>
            <label htmlFor="qa-slope-distance" className={labelClass}>Slope Distance (m)</label>
            <input
              id="qa-slope-distance"
              type="text"
              inputMode="decimal"
              value={form.slope_distance}
              onChange={(e) => handleChange('slope_distance', e.target.value)}
              className={inputClass}
              placeholder="125.456"
            />
            {errors.slope_distance && <p role="alert" className={errorClass}>{errors.slope_distance}</p>}
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label htmlFor="qa-hi" className={labelClass}>HI (m)</label>
              <input id="qa-hi"
                type="text"
                inputMode="decimal"
                value={form.instrument_height}
                onChange={(e) => handleChange('instrument_height', e.target.value)}
                className={inputClass}
                placeholder="1.500"
              />
              {errors.instrument_height && <p role="alert" className={errorClass}>{errors.instrument_height}</p>}
            </div>
            <div>
              <label htmlFor="qa-ht" className={labelClass}>HT (m)</label>
              <input id="qa-ht"
                type="text"
                inputMode="decimal"
                value={form.target_height}
                onChange={(e) => handleChange('target_height', e.target.value)}
                className={inputClass}
                placeholder="1.500"
              />
              {errors.target_height && <p role="alert" className={errorClass}>{errors.target_height}</p>}
            </div>
          </div>

          <div>
            <label htmlFor="qa-remarks" className={labelClass}>Remarks</label>
            <div className="flex items-start gap-2">
              <input
                id="qa-remarks"
                type="text"
                value={form.remarks}
                onChange={(e) => handleChange('remarks', e.target.value)}
                className={inputClass + ' flex-1 min-w-0'}
                placeholder="Concrete beacon, flush"
              />
              <VoiceDictationButton
                value={form.remarks}
                onChange={(v) => handleChange('remarks', v)}
              />
            </div>
          </div>

          {/* ─── Beacon photo capture with EXIF GPS ─── */}
          <div className="pt-2 border-t">
            <div className={labelClass}>Beacon / Site Photos</div>
            <BeaconPhotoCapture photos={photos} onChange={setPhotos} maxPhotos={4} />
          </div>
        </div>

        <div className="shrink-0 border-t bg-white p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
          <button
            onClick={handleSubmit}
            disabled={saving}
            className={[
              'w-full min-h-14 py-4 rounded-lg font-semibold text-lg transition-colors',
              !saving
                ? 'bg-blue-600 text-white active:bg-blue-700'
                : 'bg-gray-200 text-gray-400 cursor-not-allowed',
            ].join(' ')}
          >
            {saving ? (
              'Saving...'
            ) : (
              <span className="flex items-center justify-center gap-2">
                <Check className="w-5 h-5" />
                Save Observation
              </span>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
