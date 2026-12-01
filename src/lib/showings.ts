import { z } from 'zod';
import { CITY_SLUGS, findCity } from './cities';
import { RULES, ratingFor, scoreSlot } from './scoring';
import { MAX_DAYS_AHEAD, addDays, isRealDate, longDayLabel, slotLabel, torontoNow } from './time';
import type { Forecast, Rating, ShowingView, SlotResult } from './types';

export interface ShowingRow {
  id: string;
  city: string;
  address: string;
  agent_name: string;
  showing_date: string;
  slot_start: number;
  score_at_booking: number | null;
  rating_at_booking: Rating | null;
  created_at: string;
}


const clean = (v: unknown) => (typeof v === 'string' ? v.trim().replace(/\s+/g, ' ') : v);

export const showingInputSchema = z.object({
  city: z.preprocess(clean, z.enum(CITY_SLUGS, { error: 'Pick a city.' })),
  address: z.preprocess(
    clean,
    z.string({ error: 'Enter the property address.' }).min(5, 'Enter the full property address.').max(200, 'That address is too long.'),
  ),
  agentName: z.preprocess(
    clean,
    z.string({ error: 'Enter the agent name.' }).min(2, 'Enter the agent name.').max(80, 'That name is too long.'),
  ),
  date: z.preprocess(clean, z.string({ error: 'Pick a date.' }).refine(isRealDate, 'Pick a valid date.')),
  slotStart: z.coerce
    .number({ error: 'Pick a time slot.' })
    .refine((n) => (RULES.slotStarts as readonly number[]).includes(n), 'Pick one of the time slots.'),
});

export type ShowingInput = z.infer<typeof showingInputSchema>;

/** Date rules are checked against Toronto's calendar, not the server's or the browser's. */
export function checkShowingTime(input: { date: string; slotStart: number }, now: Date): string | null {
  const t = torontoNow(now);
  if (input.date < t.date) return 'That date has already passed.';
  if (input.date === t.date && input.slotStart <= t.hour) return 'That time slot has already started.';
  if (input.date > addDays(t.date, MAX_DAYS_AHEAD)) return `Pick a date within the next ${MAX_DAYS_AHEAD} days.`;
  return null;
}

export function isUpcoming(row: Pick<ShowingRow, 'showing_date' | 'slot_start'>, now: Date): boolean {
  const t = torontoNow(now);
  return row.showing_date > t.date || (row.showing_date === t.date && row.slot_start + RULES.slotLength > t.hour);
}

/**
 * Has the forecast turned bad since booking?
 *  - "bad":   the slot is now rated poor, and it was not poor when booked (or we have no booking score)
 *  - "worse": it lost 20+ points and is no longer rated good or great
 * A slot that was already poor at booking is shown with its rating but not flagged as a surprise.
 */
export function evaluateFlag(
  scoreAtBooking: number | null,
  current: Pick<SlotResult, 'score' | 'rating' | 'reason'>,
): ShowingView['flag'] {
  const wasPoor = scoreAtBooking !== null && ratingFor(scoreAtBooking) === 'poor';
  if (current.rating === 'poor' && !wasPoor) {
    return {
      level: 'bad',
      message:
        scoreAtBooking === null
          ? `Forecast is poor for this slot: ${current.reason}.`
          : `Forecast has turned bad since booking (was ${scoreAtBooking}, now ${current.score}): ${current.reason}.`,
    };
  }
  if (scoreAtBooking !== null && scoreAtBooking - current.score >= 20 && current.rating !== 'good' && current.rating !== 'great') {
    return {
      level: 'worse',
      message: `Forecast has got worse since booking (was ${scoreAtBooking}, now ${current.score}): ${current.reason}.`,
    };
  }
  return null;
}

/** Joins a saved showing with the current forecast for its city. Scores the exact slot, even one already in progress today. */
export function toView(row: ShowingRow, source: { forecast: Forecast; stale: boolean } | null): ShowingView {
  const city = findCity(row.city);
  let forecast: ShowingView['forecast'] = { status: 'unavailable' };
  let flag: ShowingView['flag'] = null;

  if (source) {
    const covered = source.forecast.hours.some((h) => h.time.startsWith(row.showing_date));
    if (!covered) {
      forecast = { status: 'out_of_range' }; // more than a week away: no forecast exists yet
    } else {
      const slot = scoreSlot(source.forecast, row.showing_date, row.slot_start);
      if (slot) {
        forecast = { status: 'ok', slot, stale: source.stale };
        flag = evaluateFlag(row.score_at_booking, slot);
      }
    }
  }

  return {
    id: row.id,
    city: row.city,
    cityName: city?.name ?? row.city,
    address: row.address,
    agentName: row.agent_name,
    date: row.showing_date,
    dateLabel: longDayLabel(row.showing_date),
    slotStart: row.slot_start,
    slotLabel: slotLabel(row.slot_start),
    scoreAtBooking: row.score_at_booking,
    ratingAtBooking: row.rating_at_booking,
    forecast,
    flag,
  };
}

export class DuplicateShowingError extends Error {}

export interface ShowingsRepo {
  listFrom(date: string): Promise<ShowingRow[]>;
  insert(row: {
    city: string;
    address: string;
    agent_name: string;
    showing_date: string;
    slot_start: number;
    score_at_booking: number | null;
    rating_at_booking: Rating | null;
  }): Promise<ShowingRow>;
  remove(id: string): Promise<boolean>;
}
