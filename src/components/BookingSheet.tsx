'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { ClientError, api } from '@/lib/client-api';
import { MAX_DAYS_AHEAD, addDays, slotLabel, torontoNow } from '@/lib/time';
import type { ForecastResponse, ShowingView } from '@/lib/types';
import { RatingChip } from './ui';

const SLOTS = [10, 12, 14, 16];

export function BookingSheet({
  city,
  cityName,
  forecast,
  initial,
  onClose,
  onSaved,
}: {
  city: string;
  cityName: string;
  forecast: ForecastResponse | null;
  initial: { date: string; slotStart: number };
  onClose: () => void;
  onSaved: (s: ShowingView) => void;
}) {
  const [address, setAddress] = useState('');
  const [agentName, setAgentName] = useState('');
  const [date, setDate] = useState(initial.date);
  const [slotStart, setSlotStart] = useState(initial.slotStart);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);
  const firstField = useRef<HTMLInputElement>(null);

  const now = useMemo(() => torontoNow(), []);
  const minDate = now.date;
  const maxDate = addDays(now.date, MAX_DAYS_AHEAD);

  useEffect(() => {
    try {
      const saved = localStorage.getItem('agentName'); // convenience only; nothing depends on it
      if (saved) setAgentName(saved);
    } catch {
      /* storage blocked: fine */
    }
    firstField.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const slotPast = (s: number) => date === now.date && s <= now.hour;
  const preview = forecast?.days.find((d) => d.date === date)?.slots.find((s) => s.start === slotStart);
  const inForecast = forecast?.days.some((d) => d.date === date) ?? false;

  async function submit(e: React.SyntheticEvent) {
    e.preventDefault();
    setSaving(true);
    setErrors({});
    setFormError('');
    try {
      const saved = await api.createShowing({ city, address, agentName, date, slotStart });
      try {
        localStorage.setItem('agentName', agentName.trim());
      } catch {
        /* ignore */
      }
      onSaved(saved);
    } catch (err) {
      if (err instanceof ClientError && err.fields) setErrors(err.fields);
      setFormError(err instanceof ClientError ? err.message : 'Something went wrong. Please try again.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="sheet" role="dialog" aria-modal="true" aria-labelledby="sheet-h">
        <div className="sheet-head">
          <h2 id="sheet-h">Save a showing in {cityName}</h2>
          <button className="btn btn-quiet" onClick={onClose} aria-label="Close">
            Cancel
          </button>
        </div>
        <form onSubmit={submit} noValidate>
          <label>
            Property address
            <input ref={firstField} value={address} onChange={(e) => setAddress(e.target.value)} autoComplete="street-address" placeholder="12 King St W" maxLength={200} aria-invalid={!!errors.address} />
            {errors.address && <span className="field-error">{errors.address}</span>}
          </label>
          <label>
            Agent name
            <input value={agentName} onChange={(e) => setAgentName(e.target.value)} autoComplete="name" placeholder="Your name" maxLength={80} aria-invalid={!!errors.agentName} />
            {errors.agentName && <span className="field-error">{errors.agentName}</span>}
          </label>
          <div className="row2">
            <label>
              Date
              <input type="date" value={date} min={minDate} max={maxDate} onChange={(e) => setDate(e.target.value)} aria-invalid={!!errors.date} />
              {errors.date && <span className="field-error">{errors.date}</span>}
            </label>
            <label>
              Time
              <select value={slotStart} onChange={(e) => setSlotStart(Number(e.target.value))} aria-invalid={!!errors.slotStart}>
                {SLOTS.map((s) => (
                  <option key={s} value={s} disabled={slotPast(s)}>
                    {slotLabel(s)}
                    {slotPast(s) ? ' (passed)' : ''}
                  </option>
                ))}
              </select>
              {errors.slotStart && <span className="field-error">{errors.slotStart}</span>}
            </label>
          </div>

          <div className="preview" aria-live="polite">
            {preview ? (
              <>
                <RatingChip rating={preview.rating} score={preview.score} /> <span>{preview.reason}</span>
              </>
            ) : inForecast ? (
              <span className="muted">No forecast for this slot.</span>
            ) : (
              <span className="muted">The forecast opens 7 days before the showing. We&apos;ll check it for you once it does.</span>
            )}
          </div>

          {formError && (
            <p className="notice notice-error" role="alert">
              {formError}
            </p>
          )}
          <button className="btn btn-primary btn-wide" type="submit" disabled={saving}>
            {saving ? 'Saving…' : 'Save showing'}
          </button>
        </form>
      </div>
    </div>
  );
}
