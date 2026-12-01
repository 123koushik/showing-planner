'use client';

import { useState } from 'react';
import type { DayResult, ForecastResponse, SlotResult } from '@/lib/types';
import { ago } from '@/lib/time';
import { EmptyBox, ErrorBox, RatingChip, Skeleton, SlotStrip } from './ui';

export type PlanState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; data: ForecastResponse };

function SlotRow({ slot, dayText, onBook, lead }: { slot: SlotResult; dayText: string; onBook: (s: SlotResult) => void; lead?: boolean }) {
  return (
    <li className={`slot${lead ? ' slot-lead' : ''}`}>
      <div className="slot-main">
        <div className="slot-when">
          <span className="slot-time">{slot.label}</span>
          <span className="slot-day">{dayText}</span>
        </div>
        <RatingChip rating={slot.rating} score={slot.score} />
      </div>
      <p className="slot-reason">{slot.reason}</p>
      <button className="btn btn-quiet" onClick={() => onBook(slot)} aria-label={`Book ${dayText} ${slot.label}`}>
        Book this time
      </button>
    </li>
  );
}

function WeekDay({ day, onBook }: { day: DayResult; onBook: (s: SlotResult) => void }) {
  const [open, setOpen] = useState(false);
  const best = day.slots.find((s) => s.score === day.bestScore);
  const id = `day-${day.date}`;
  return (
    <li className="day">
      <button className="day-head" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>
        <span className="day-name">{day.label}</span>
        <span className="day-weather">
          <span aria-hidden="true">{day.condition?.emoji ?? '·'}</span> {day.condition?.label ?? 'No data'}
        </span>
        <SlotStrip day={day} />
        <span className="day-temps">
          {day.tempMax !== null ? `${day.tempMax}°` : '–'}
          <small> / {day.tempMin !== null ? `${day.tempMin}°` : '–'}</small>
        </span>
        <span className="day-rain">{day.popMax !== null ? `Rain ${day.popMax}%` : ''}</span>
        <span className="day-best">
          {best ? (
            <>
              Best {best.label} <RatingChip rating={best.rating} score={best.score} />
            </>
          ) : (
            <span className="muted">{day.note}</span>
          )}
        </span>
      </button>
      {open && (
        <div id={id} className="day-body">
          {day.rank !== null && <p className="muted">Day #{day.rank} of the week for showings.</p>}
          {day.slots.length === 0 ? (
            <p className="muted">{day.note}</p>
          ) : (
            <ul className="slots">
              {day.slots.map((s) => (
                <SlotRow key={s.start} slot={s} dayText={day.label} onBook={onBook} />
              ))}
            </ul>
          )}
        </div>
      )}
    </li>
  );
}

export function Plan({ state, onRetry, onBook }: { state: PlanState; onRetry: () => void; onBook: (s: SlotResult) => void }) {
  const [showAll, setShowAll] = useState(false);

  if (state.status === 'loading') return <Skeleton rows={5} />;
  if (state.status === 'error') {
    return <ErrorBox title="We couldn't load the forecast" message={state.message} onRetry={onRetry} />;
  }

  const { data } = state;
  const labelFor = (date: string) => data.days.find((d) => d.date === date)?.label ?? date;
  const goodPicks = data.ranking.filter((s) => s.rating !== 'poor').slice(0, 3);
  const picks = goodPicks.length > 0 ? goodPicks : data.ranking.slice(0, 3);

  return (
    <>
      {data.stale && (
        <div className="notice notice-warn" role="status">
          <strong>The weather service isn&apos;t responding.</strong> This forecast was saved {ago(data.fetchedAt)}, so it may be out of date.
          <button className="btn btn-quiet" onClick={onRetry}>
            Check again
          </button>
        </div>
      )}

      <section aria-labelledby="best-h">
        <h2 id="best-h">Best times to show in {data.cityName}</h2>
        {data.ranking.length === 0 ? (
          <EmptyBox title="No time slots to show right now">Try again in a few minutes, or pick another city.</EmptyBox>
        ) : (
          <>
            {goodPicks.length === 0 && (
              <p className="muted">No good times this week. These are the least bad options.</p>
            )}
            <ul className="slots">
              {picks.map((s, i) => (
                <SlotRow key={`${s.date}-${s.start}`} slot={s} dayText={labelFor(s.date)} onBook={onBook} lead={i === 0} />
              ))}
            </ul>
            <button className="btn btn-link" onClick={() => setShowAll(!showAll)} aria-expanded={showAll}>
              {showAll ? 'Hide full ranking' : `See all ${data.ranking.length} time slots, best to worst`}
            </button>
            {showAll && (
              <ol className="slots ranked">
                {data.ranking.map((s) => (
                  <SlotRow key={`${s.date}-${s.start}`} slot={s} dayText={labelFor(s.date)} onBook={onBook} />
                ))}
              </ol>
            )}
          </>
        )}
      </section>

      <section aria-labelledby="week-h">
        <h2 id="week-h">The week ahead</h2>
        <p className="muted legend">Each bar is a showing slot (10 AM to 6 PM). Taller and greener is better.</p>
        <ul className="days">
          {data.days.map((d) => (
            <WeekDay key={d.date} day={d} onBook={onBook} />
          ))}
        </ul>
        <p className="muted foot">Toronto time. Updated {ago(data.fetchedAt)}.</p>
      </section>
    </>
  );
}
