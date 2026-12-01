'use client';

import { useCallback, useEffect, useState } from 'react';
import { ClientError, api } from '@/lib/client-api';
import type { ShowingView } from '@/lib/types';
import { EmptyBox, ErrorBox, RatingChip, Skeleton } from './ui';

type State = { status: 'loading' } | { status: 'error'; message: string } | { status: 'ready'; items: ShowingView[] };

function ForecastLine({ s }: { s: ShowingView }) {
  const f = s.forecast;
  if (f.status === 'ok') {
    return (
      <p className="saved-forecast">
        <RatingChip rating={f.slot.rating} score={f.slot.score} /> <span>{f.slot.reason}</span>
        {f.stale && <span className="muted"> (older forecast: the weather service isn&apos;t responding)</span>}
      </p>
    );
  }
  if (f.status === 'out_of_range') {
    return <p className="muted">The forecast opens 7 days before the showing.</p>;
  }
  return <p className="muted">The forecast isn&apos;t available right now.</p>;
}

export function Saved({ refreshKey }: { refreshKey: number }) {
  const [state, setState] = useState<State>({ status: 'loading' });
  const [removeError, setRemoveError] = useState('');

  const load = useCallback(async (signal?: AbortSignal) => {
    setState((s) => (s.status === 'ready' ? s : { status: 'loading' })); // keep showing the old list while refreshing
    try {
      setState({ status: 'ready', items: await api.showings(signal) });
    } catch (err) {
      if (signal?.aborted) return;
      setState({ status: 'error', message: err instanceof ClientError ? err.message : 'Something went wrong. Please try again.' });
    }
  }, []);

  useEffect(() => {
    const ctrl = new AbortController();
    void load(ctrl.signal);
    return () => ctrl.abort();
  }, [load, refreshKey]);

  async function remove(s: ShowingView) {
    if (!window.confirm(`Remove the showing at ${s.address}?`)) return;
    setRemoveError('');
    try {
      await api.deleteShowing(s.id);
      setState((cur) => (cur.status === 'ready' ? { status: 'ready', items: cur.items.filter((x) => x.id !== s.id) } : cur));
    } catch (err) {
      setRemoveError(err instanceof ClientError ? err.message : 'Something went wrong. Please try again.');
    }
  }

  if (state.status === 'loading') return <Skeleton rows={3} />;
  if (state.status === 'error') {
    return <ErrorBox title="We couldn't load the saved showings" message={state.message} onRetry={() => void load()} />;
  }
  if (state.items.length === 0) {
    return (
      <EmptyBox title="No upcoming showings yet">
        Pick a time on the Plan tab and tap &ldquo;Book this time&rdquo;. The whole team will see it here.
      </EmptyBox>
    );
  }

  const flagged = state.items.filter((s) => s.flag).length;
  return (
    <section aria-labelledby="saved-h">
      <h2 id="saved-h">Upcoming showings</h2>
      {flagged > 0 && (
        <div className="notice notice-warn" role="status">
          <strong>
            {flagged} {flagged === 1 ? 'showing needs' : 'showings need'} a look:
          </strong>{' '}
          the weather has turned since {flagged === 1 ? 'it was' : 'they were'} booked.
        </div>
      )}
      {removeError && (
        <p className="notice notice-error" role="alert">
          {removeError}
        </p>
      )}
      <ul className="saved">
        {state.items.map((s) => (
          <li key={s.id} className={`saved-item${s.flag ? ` saved-${s.flag.level}` : ''}`}>
            {s.flag && (
              <p className="saved-flag" role="alert">
                <span aria-hidden="true">⚠ </span>
                {s.flag.message}
              </p>
            )}
            <h3>{s.address}</h3>
            <p className="saved-when">
              {s.dateLabel}, {s.slotLabel} · {s.cityName}
            </p>
            <ForecastLine s={s} />
            <p className="muted">
              Agent: {s.agentName}
              {s.scoreAtBooking !== null && ` · scored ${s.scoreAtBooking} when booked`}
            </p>
            <button className="btn btn-quiet" onClick={() => remove(s)}>
              Remove
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
