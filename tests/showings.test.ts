import { describe, expect, it } from 'vitest';
import { checkShowingTime, evaluateFlag, isUpcoming, showingInputSchema, toView, type ShowingRow } from '@/lib/showings';
import { TUE_1330, TUE_2230_TORONTO, TUE_9AM, makeForecast } from './helpers/fixtures';

const good = { city: 'toronto', address: '12 King St W', agentName: 'Priya Shah', date: '2026-12-02', slotStart: 10 };

describe('showingInputSchema', () => {
  it('accepts a normal booking, trimming and collapsing whitespace', () => {
    const r = showingInputSchema.safeParse({ ...good, address: '  12   King St W ', slotStart: '10' });
    expect(r.success && r.data.address).toBe('12 King St W');
    expect(r.success && r.data.slotStart).toBe(10);
  });
  it.each([
    [{ ...good, city: 'ottawa' }, 'city'],
    [{ ...good, address: 'x' }, 'address'],
    [{ ...good, address: '   ' }, 'address'],
    [{ ...good, agentName: '' }, 'agentName'],
    [{ ...good, date: '2026-02-30' }, 'date'],
    [{ ...good, date: 'tomorrow' }, 'date'],
    [{ ...good, slotStart: 9 }, 'slotStart'],
    [{ ...good, slotStart: 'noon' }, 'slotStart'],
  ])('rejects %j on %s', (body, field) => {
    const r = showingInputSchema.safeParse(body);
    expect(r.success).toBe(false);
    if (!r.success) expect(r.error.issues.some((i) => i.path[0] === field)).toBe(true);
  });
});

describe('checkShowingTime (Toronto calendar)', () => {
  it('rejects past dates and slots that already started, accepts later slots today', () => {
    expect(checkShowingTime({ date: '2026-11-30', slotStart: 10 }, TUE_9AM)).toMatch(/passed/);
    expect(checkShowingTime({ date: '2026-12-01', slotStart: 10 }, TUE_1330)).toMatch(/started/);
    expect(checkShowingTime({ date: '2026-12-01', slotStart: 14 }, TUE_1330)).toBeNull();
  });
  it('late evening in Toronto is still "today" even though UTC says tomorrow', () => {
    expect(checkShowingTime({ date: '2026-12-01', slotStart: 16 }, TUE_2230_TORONTO)).toMatch(/started/); // today's slots are over
    expect(checkShowingTime({ date: '2026-12-02', slotStart: 10 }, TUE_2230_TORONTO)).toBeNull();
  });
  it('limits how far ahead you can book', () => {
    expect(checkShowingTime({ date: '2027-12-01', slotStart: 10 }, TUE_9AM)).toMatch(/within/);
  });
});

describe('isUpcoming', () => {
  it('keeps a showing that is in progress, drops one that has finished', () => {
    // 13:30 Toronto: the 12–2 PM slot is in progress, 10–12 is done
    expect(isUpcoming({ showing_date: '2026-12-01', slot_start: 12 }, TUE_1330)).toBe(true);
    expect(isUpcoming({ showing_date: '2026-12-01', slot_start: 10 }, TUE_1330)).toBe(false);
    expect(isUpcoming({ showing_date: '2026-12-02', slot_start: 10 }, TUE_1330)).toBe(true);
    expect(isUpcoming({ showing_date: '2026-11-30', slot_start: 16 }, TUE_1330)).toBe(false);
  });
});

describe('evaluateFlag', () => {
  const now = (score: number, rating: 'great' | 'good' | 'fair' | 'poor') => ({ score, rating, reason: 'Rain likely (80% chance), 6°C, breezy' });

  it('flags "bad" when a slot that was fine at booking is now poor', () => {
    const f = evaluateFlag(92, now(25, 'poor'));
    expect(f?.level).toBe('bad');
    expect(f?.message).toContain('turned bad');
    expect(f?.message).toContain('was 92, now 25');
  });
  it('flags "worse" for a big drop that is not yet poor', () => {
    expect(evaluateFlag(95, now(55, 'fair'))?.level).toBe('worse');
  });
  it('does not flag small changes, improvements, or a drop that stays good', () => {
    expect(evaluateFlag(90, now(85, 'great'))).toBeNull();
    expect(evaluateFlag(60, now(90, 'great'))).toBeNull();
    expect(evaluateFlag(100, now(78, 'good'))).toBeNull(); // -22 but still "good"
  });
  it('does not cry wolf about a slot that was already poor when booked', () => {
    expect(evaluateFlag(20, now(10, 'poor'))).toBeNull();
  });
  it('flags a poor forecast when there is no booking score to compare with', () => {
    expect(evaluateFlag(null, now(30, 'poor'))?.level).toBe('bad');
    expect(evaluateFlag(null, now(70, 'good'))).toBeNull();
  });
});

describe('toView', () => {
  const row: ShowingRow = {
    id: '3f2b8c1e-5d4a-4b6c-9e7f-1a2b3c4d5e6f',
    city: 'toronto',
    address: '12 King St W',
    agent_name: 'Priya Shah',
    showing_date: '2026-12-02',
    slot_start: 10,
    score_at_booking: 96,
    rating_at_booking: 'great',
    created_at: '2026-11-30T10:00:00Z',
  };

  it('attaches the current slot forecast and flags it when the weather turned', () => {
    const f = makeForecast('2026-12-01', (d, h) => (d === '2026-12-02' && h >= 10 && h < 12 ? { pop: 90, precip: 3, code: 63 } : undefined));
    const v = toView(row, { forecast: f, stale: false });
    expect(v.forecast.status).toBe('ok');
    expect(v.flag?.level).toBe('bad');
    expect(v.slotLabel).toBe('10 AM–12 PM');
    expect(v.dateLabel).toBe('Wed, Dec 2');
  });
  it('has no flag when the forecast is still good', () => {
    const v = toView(row, { forecast: makeForecast('2026-12-01'), stale: false });
    expect(v.flag).toBeNull();
  });
  it('says out_of_range when the showing is beyond the 7-day forecast', () => {
    const v = toView({ ...row, showing_date: '2026-12-20' }, { forecast: makeForecast('2026-12-01'), stale: false });
    expect(v.forecast.status).toBe('out_of_range');
    expect(v.flag).toBeNull();
  });
  it('says unavailable when there is no forecast at all', () => {
    expect(toView(row, null).forecast.status).toBe('unavailable');
  });
  it('still scores a slot that is in progress right now', () => {
    const v = toView({ ...row, showing_date: '2026-12-01', slot_start: 10 }, { forecast: makeForecast('2026-12-01'), stale: false });
    expect(v.forecast.status).toBe('ok');
  });
  it('passes the stale flag through so the UI can say the forecast is old', () => {
    const v = toView(row, { forecast: makeForecast('2026-12-01'), stale: true });
    expect(v.forecast.status === 'ok' && v.forecast.stale).toBe(true);
  });
});
