import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { ForecastResult } from '@/lib/forecast-service';
import {
  createShowingHandler,
  deleteShowingHandler,
  forecastHandler,
  listShowingsHandler,
  type Deps,
} from '@/lib/handlers';
import { WeatherUnavailableError } from '@/lib/openmeteo';
import { DuplicateShowingError, type ShowingRow, type ShowingsRepo } from '@/lib/showings';
import type { Forecast } from '@/lib/types';
import { TUE_9AM, makeForecast } from './helpers/fixtures';

class FakeRepo implements ShowingsRepo {
  rows: ShowingRow[] = [];
  down = false;
  async listFrom(date: string) {
    if (this.down) throw new Error('db down');
    return this.rows.filter((r) => r.showing_date >= date);
  }
  async insert(row: Omit<ShowingRow, 'id' | 'created_at'>) {
    if (this.down) throw new Error('db down');
    if (this.rows.some((r) => r.address.toLowerCase() === row.address.toLowerCase() && r.showing_date === row.showing_date && r.slot_start === row.slot_start)) {
      throw new DuplicateShowingError();
    }
    const saved = { ...row, id: randomUUID(), created_at: TUE_9AM.toISOString() };
    this.rows.push(saved);
    return saved;
  }
  async remove(id: string) {
    const n = this.rows.length;
    this.rows = this.rows.filter((r) => r.id !== id);
    return this.rows.length < n;
  }
}

function setup(forecast: Forecast | 'down' = makeForecast('2026-12-01')) {
  const repo = new FakeRepo();
  let current: Forecast | 'down' = forecast;
  const deps: Deps = {
    now: () => TUE_9AM,
    showings: repo,
    forecast: async (): Promise<ForecastResult> => {
      if (current === 'down') throw new WeatherUnavailableError('down');
      return { forecast: current, fetchedAt: TUE_9AM.toISOString(), stale: false };
    },
  };
  const post = (body: unknown) =>
    createShowingHandler(new Request('http://x/api/showings', { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body) }), deps);
  return { repo, deps, post, setForecast: (f: Forecast | 'down') => (current = f) };
}

const booking = { city: 'toronto', address: '12 King St W', agentName: 'Priya Shah', date: '2026-12-02', slotStart: 10 };

describe('GET /api/forecast', () => {
  const get = (deps: Deps, qs: string) => forecastHandler(new Request(`http://x/api/forecast${qs}`), deps);

  it('returns 7 days, a ranking of every slot, and when the data was fetched', async () => {
    const { deps } = setup();
    const res = await get(deps, '?city=brampton');
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toMatchObject({ city: 'brampton', cityName: 'Brampton', today: '2026-12-01', stale: false });
    expect(body.days).toHaveLength(7);
    expect(body.ranking).toHaveLength(28);
    expect(body.ranking[0].score).toBeGreaterThanOrEqual(body.ranking[27].score);
  });
  it('400 with a friendly message for a missing or unknown city', async () => {
    const { deps } = setup();
    for (const qs of ['', '?city=ottawa']) {
      const res = await get(deps, qs);
      expect(res.status).toBe(400);
      expect((await res.json()).error.message).toContain('Brampton');
    }
  });
  it('503 with a plain-language message (no stack trace, no blank page) when the weather is unavailable', async () => {
    const { deps } = setup('down');
    const res = await get(deps, '?city=toronto');
    expect(res.status).toBe(503);
    const text = await res.text();
    expect(JSON.parse(text).error.code).toBe('weather_unavailable');
    expect(text).not.toMatch(/WeatherUnavailableError|stack|at /);
  });
});

describe('POST /api/showings', () => {
  it('saves a showing and remembers the forecast score at booking time', async () => {
    const { post, repo } = setup();
    const res = await post(booking);
    expect(res.status).toBe(201);
    expect(repo.rows).toHaveLength(1);
    expect(repo.rows[0]).toMatchObject({ score_at_booking: 100, rating_at_booking: 'great', slot_start: 10, showing_date: '2026-12-02' });
    const body = await res.json();
    expect(body.data.forecast.status).toBe('ok');
    expect(body.data.flag).toBeNull();
  });

  it('still saves when the weather service is down (the agent must not be blocked); score is simply unknown', async () => {
    const { post, repo } = setup('down');
    const res = await post(booking);
    expect(res.status).toBe(201);
    expect(repo.rows[0].score_at_booking).toBeNull();
    expect((await res.json()).data.forecast.status).toBe('unavailable');
  });

  it('saves a showing beyond the 7-day forecast with no score', async () => {
    const { post, repo } = setup();
    const res = await post({ ...booking, date: '2026-12-20' });
    expect(res.status).toBe(201);
    expect(repo.rows[0].score_at_booking).toBeNull();
    expect((await res.json()).data.forecast.status).toBe('out_of_range');
  });

  it('returns field-level messages a non-technical person can act on', async () => {
    const { post, repo } = setup();
    const res = await post({ city: 'toronto', address: '', agentName: '', date: 'nope', slotStart: 3 });
    expect(res.status).toBe(422);
    const { error } = await res.json();
    expect(Object.keys(error.fields).sort()).toEqual(['address', 'agentName', 'date', 'slotStart']);
    expect(repo.rows).toHaveLength(0);
  });

  it('rejects dates in the past (judged on the Toronto calendar)', async () => {
    const { post } = setup();
    const res = await post({ ...booking, date: '2026-11-30' });
    expect(res.status).toBe(422);
    expect((await res.json()).error.fields.date).toMatch(/passed/);
  });

  it('409 when the same property is booked twice for the same slot, even with different capitalisation', async () => {
    const { post, repo } = setup();
    await post(booking);
    const res = await post({ ...booking, address: '12 KING ST W', agentName: 'Someone Else' });
    expect(res.status).toBe(409);
    expect((await res.json()).error.code).toBe('already_booked');
    expect(repo.rows).toHaveLength(1);
  });

  it('400 for a body that is not JSON; 503 with a friendly message when the database is down', async () => {
    const { post, repo } = setup();
    expect((await post('{nope')).status).toBe(400);
    repo.down = true;
    const res = await post(booking);
    expect(res.status).toBe(503);
    expect((await res.json()).error.message).toContain("couldn't save");
  });
});

describe('GET /api/showings', () => {
  const list = (deps: Deps) => listShowingsHandler(new Request('http://x/api/showings'), deps);

  it('lists upcoming showings with the current forecast for each slot', async () => {
    const t = setup();
    await t.post(booking);
    const { data } = await (await list(t.deps)).json();
    expect(data).toHaveLength(1);
    expect(data[0]).toMatchObject({ address: '12 King St W', cityName: 'Toronto', slotLabel: '10 AM–12 PM', dateLabel: 'Wed, Dec 2' });
    expect(data[0].forecast.status).toBe('ok');
  });

  it('FLAGS a showing whose forecast has turned bad since it was booked', async () => {
    const t = setup(); // booked while the forecast was perfect
    await t.post(booking);
    // The next forecast update predicts a downpour for exactly that slot.
    t.setForecast(makeForecast('2026-12-01', (d, h) => (d === '2026-12-02' && h >= 10 && h < 12 ? { pop: 90, precip: 3, code: 63 } : undefined)));
    const { data } = await (await list(t.deps)).json();
    expect(data[0].scoreAtBooking).toBe(100);
    expect(data[0].forecast.slot.rating).toBe('poor');
    expect(data[0].flag.level).toBe('bad');
    expect(data[0].flag.message).toContain('turned bad');
  });

  it('does not list showings that are already over, and orders by date and time (as stored)', async () => {
    const t = setup();
    t.repo.rows.push({ ...booking_row('2026-11-30', 10), id: randomUUID() }, { ...booking_row('2026-12-01', 10), id: randomUUID() }); // both over at 9:00? 10-12 today is still upcoming
    const { data } = await (await list(t.deps)).json();
    expect(data.map((d: { date: string }) => d.date)).toEqual(['2026-12-01']);
  });

  it('shows the saved showings even when the weather is down, marked as having no forecast', async () => {
    const t = setup();
    await t.post(booking);
    t.setForecast('down');
    const res = await list(t.deps);
    expect(res.status).toBe(200);
    const { data } = await res.json();
    expect(data[0].forecast.status).toBe('unavailable');
    expect(data[0].flag).toBeNull();
  });

  it('503 with a friendly message when the database is down', async () => {
    const t = setup();
    t.repo.down = true;
    const res = await list(t.deps);
    expect(res.status).toBe(503);
    expect((await res.json()).error.code).toBe('storage_unavailable');
  });
});

describe('DELETE /api/showings/:id', () => {
  it('removes a showing; 404 if already gone; 400 for a malformed id', async () => {
    const t = setup();
    await t.post(booking);
    const id = t.repo.rows[0].id;
    expect((await deleteShowingHandler(id, t.deps)).status).toBe(200);
    expect(t.repo.rows).toHaveLength(0);
    expect((await deleteShowingHandler(id, t.deps)).status).toBe(404);
    expect((await deleteShowingHandler('abc', t.deps)).status).toBe(400);
  });
});

function booking_row(date: string, slot: number): ShowingRow {
  return {
    id: 'x',
    city: 'toronto',
    address: `${date} Test St`,
    agent_name: 'Agent',
    showing_date: date,
    slot_start: slot,
    score_at_booking: 90,
    rating_at_booking: 'great',
    created_at: TUE_9AM.toISOString(),
  };
}
