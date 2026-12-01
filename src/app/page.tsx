'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { BookingSheet } from '@/components/BookingSheet';
import { Plan, type PlanState } from '@/components/Plan';
import { Saved } from '@/components/Saved';
import { CITIES } from '@/lib/cities';
import { ClientError, api } from '@/lib/client-api';
import { addDays, torontoNow } from '@/lib/time';
import type { ShowingView, SlotResult } from '@/lib/types';

const REFRESH_AFTER_MS = 10 * 60 * 1000; // coming back to the tab after 10+ minutes re-checks the forecast

export default function Home() {
  const [tab, setTab] = useState<'plan' | 'saved'>('plan');
  const [city, setCity] = useState('toronto');
  const [plan, setPlan] = useState<PlanState>({ status: 'loading' });
  const [sheet, setSheet] = useState<{ date: string; slotStart: number } | null>(null);
  const [savedKey, setSavedKey] = useState(0);
  const [toast, setToast] = useState<string>('');
  const loadedAt = useRef(0);

  useEffect(() => {
    try {
      const c = localStorage.getItem('city');
      if (c && CITIES.some((x) => x.slug === c)) setCity(c);
    } catch {
      /* storage blocked: fine */
    }
  }, []);

  const load = useCallback(async (slug: string, signal?: AbortSignal) => {
    setPlan({ status: 'loading' });
    try {
      const data = await api.forecast(slug, signal);
      loadedAt.current = Date.now();
      setPlan({ status: 'ready', data });
    } catch (err) {
      if (signal?.aborted) return; // user switched city; the newer request wins
      setPlan({ status: 'error', message: err instanceof ClientError ? err.message : 'Something went wrong. Please try again.' });
    }
  }, []);

  useEffect(() => {
    const ctrl = new AbortController();
    void load(city, ctrl.signal);
    return () => ctrl.abort();
  }, [city, load]);

  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible' && loadedAt.current && Date.now() - loadedAt.current > REFRESH_AFTER_MS) {
        void load(city);
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [city, load]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(''), 7000);
    return () => clearTimeout(t);
  }, [toast]);

  const cityName = CITIES.find((c) => c.slug === city)?.name ?? '';
  const forecast = plan.status === 'ready' ? plan.data : null;

  const openSheet = (slot?: SlotResult) =>
    setSheet(slot ? { date: slot.date, slotStart: slot.start } : { date: addDays(torontoNow().date, 1), slotStart: 10 });

  return (
    <>
      <header className="top">
        <div className="top-inner">
          <h1>Showing Day Planner</h1>
          <label className="city">
            <span>City</span>
            <select
              value={city}
              onChange={(e) => {
                setCity(e.target.value);
                try {
                  localStorage.setItem('city', e.target.value);
                } catch {
                  /* ignore */
                }
              }}
            >
              {CITIES.map((c) => (
                <option key={c.slug} value={c.slug}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
          <nav className="tabs" aria-label="Sections">
            <button aria-current={tab === 'plan' ? 'page' : undefined} onClick={() => setTab('plan')}>
              Plan
            </button>
            <button aria-current={tab === 'saved' ? 'page' : undefined} onClick={() => setTab('saved')}>
              Saved showings
            </button>
          </nav>
        </div>
      </header>

      <main className="wrap">
        {toast && (
          <div className="notice notice-ok" role="status">
            {toast}{' '}
            {tab === 'plan' && (
              <button className="btn btn-link" onClick={() => setTab('saved')}>
                View saved showings
              </button>
            )}
          </div>
        )}

        {tab === 'plan' ? (
          <>
            <Plan state={plan} onRetry={() => void load(city)} onBook={openSheet} />
            {plan.status !== 'loading' && (
              <button className="btn btn-primary btn-wide fab" onClick={() => openSheet()}>
                Save a showing
              </button>
            )}
          </>
        ) : (
          <Saved refreshKey={savedKey} />
        )}
      </main>

      {sheet && (
        <BookingSheet
          city={city}
          cityName={cityName}
          forecast={forecast}
          initial={sheet}
          onClose={() => setSheet(null)}
          onSaved={(s: ShowingView) => {
            setSheet(null);
            setSavedKey((k) => k + 1);
            setToast(`Saved: ${s.address}, ${s.dateLabel} ${s.slotLabel}.`);
          }}
        />
      )}
    </>
  );
}
