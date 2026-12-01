import type { DayResult, Rating } from '@/lib/types';
import { RATING_LABEL } from '@/lib/client-api';

export function RatingChip({ rating, score }: { rating: Rating; score: number }) {
  return (
    <span className={`chip chip-${rating}`} aria-label={`Rated ${rating}, ${score} out of 100`}>
      {RATING_LABEL[rating]} <b>{score}</b>
    </span>
  );
}

/** Four bars = the four showing slots of the day. Height = score, colour + label = rating. */
export function SlotStrip({ day }: { day: DayResult }) {
  const starts = [10, 12, 14, 16];
  return (
    <span className="strip" role="img" aria-label={day.bestScore === null ? 'No slots' : `Best slot scores ${day.bestScore} out of 100`}>
      {starts.map((s) => {
        const slot = day.slots.find((x) => x.start === s);
        return slot ? (
          <i key={s} className={`bar bar-${slot.rating}`} style={{ height: `${10 + slot.score * 0.26}px` }} />
        ) : (
          <i key={s} className="bar bar-none" />
        );
      })}
    </span>
  );
}

export function Skeleton({ rows = 4 }: { rows?: number }) {
  return (
    <div className="skeleton" aria-busy="true" aria-live="polite">
      <p className="sr-only">Loading the forecast…</p>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="skel-row">
          <span className="skel skel-a" />
          <span className="skel skel-b" />
        </div>
      ))}
    </div>
  );
}

export function ErrorBox({ title, message, onRetry }: { title: string; message: string; onRetry?: () => void }) {
  return (
    <div className="notice notice-error" role="alert">
      <strong>{title}</strong>
      <p>{message}</p>
      {onRetry && (
        <button className="btn btn-primary" onClick={onRetry}>
          Try again
        </button>
      )}
    </div>
  );
}

export function EmptyBox({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <div className="empty">
      <strong>{title}</strong>
      {children && <p>{children}</p>}
    </div>
  );
}
