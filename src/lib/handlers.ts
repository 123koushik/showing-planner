import { CITIES, findCity, type City } from './cities';
import type { ForecastResult } from './forecast-service';
import { buildWeek, rankSlots, scoreSlot } from './scoring';
import {
  DuplicateShowingError,
  checkShowingTime,
  isUpcoming,
  showingInputSchema,
  toView,
  type ShowingsRepo,
} from './showings';
import { torontoNow } from './time';
import type { ApiErrorBody, ForecastResponse } from './types';

export interface Deps {
  forecast: (city: City) => Promise<ForecastResult>;
  showings: ShowingsRepo;
  now?: () => Date;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function respond(body: unknown, status = 200): Response {
  return Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
}

function fail(status: number, code: string, message: string, fields?: Record<string, string>): Response {
  const body: ApiErrorBody = { error: { code, message, ...(fields ? { fields } : {}) } };
  return respond(body, status);
}

// GET /api/forecast?city=toronto ------------------------------------------------
export async function forecastHandler(req: Request, deps: Deps): Promise<Response> {
  const slug = new URL(req.url).searchParams.get('city');
  const city = findCity(slug);
  if (!city) return fail(400, 'invalid_city', `Pick one of: ${CITIES.map((c) => c.name).join(', ')}.`);

  const now = (deps.now ?? (() => new Date()))();
  try {
    const result = await deps.forecast(city);
    const days = buildWeek(result.forecast, now);
    const body: ForecastResponse = {
      city: city.slug,
      cityName: city.name,
      today: torontoNow(now).date,
      fetchedAt: result.fetchedAt,
      stale: result.stale,
      days,
      ranking: rankSlots(days),
    };
    return respond(body);
  } catch (err) {
    console.error('forecast failed', err);
    return fail(503, 'weather_unavailable', "We couldn't load the weather right now. Please try again in a minute.");
  }
}

// GET /api/showings ---------------------------------------------------------------
export async function listShowingsHandler(_req: Request, deps: Deps): Promise<Response> {
  const now = (deps.now ?? (() => new Date()))();
  let rows;
  try {
    rows = (await deps.showings.listFrom(torontoNow(now).date)).filter((r) => isUpcoming(r, now));
  } catch (err) {
    console.error('list showings failed', err);
    return fail(503, 'storage_unavailable', "We couldn't load the saved showings right now. Please try again.");
  }

  // One forecast lookup per city (served from the cache), and one city failing must not hide the rest.
  const slugs = [...new Set(rows.map((r) => r.city))];
  const settled = await Promise.allSettled(slugs.map((s) => deps.forecast(findCity(s) ?? CITIES[0])));
  const byCity = new Map<string, { forecast: ForecastResult['forecast']; stale: boolean }>();
  settled.forEach((r, i) => {
    if (r.status === 'fulfilled') byCity.set(slugs[i], { forecast: r.value.forecast, stale: r.value.stale });
  });

  return respond({ data: rows.map((r) => toView(r, byCity.get(r.city) ?? null)) });
}

// POST /api/showings ----------------------------------------------------------------
export async function createShowingHandler(req: Request, deps: Deps): Promise<Response> {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return fail(400, 'invalid_json', 'Something went wrong sending the form. Please try again.');
  }
  const parsed = showingInputSchema.safeParse(body);
  if (!parsed.success) {
    const fields: Record<string, string> = {};
    for (const issue of parsed.error.issues) fields[String(issue.path[0] ?? 'form')] ??= issue.message;
    return fail(422, 'validation_error', 'Please check the highlighted fields.', fields);
  }
  const input = parsed.data;
  const now = (deps.now ?? (() => new Date()))();

  const timeProblem = checkShowingTime(input, now);
  if (timeProblem) return fail(422, 'validation_error', timeProblem, { date: timeProblem });

  // Remember how the forecast looked at booking so we can flag it later. If the weather
  // service is down or the date is beyond the forecast, still let the agent save.
  let source: { forecast: ForecastResult['forecast']; stale: boolean } | null = null;
  let booked: ReturnType<typeof scoreSlot> = null;
  try {
    const city = findCity(input.city)!;
    const result = await deps.forecast(city);
    source = { forecast: result.forecast, stale: result.stale };
    booked = scoreSlot(result.forecast, input.date, input.slotStart);
  } catch {
    /* saved without a booking score */
  }

  try {
    const row = await deps.showings.insert({
      city: input.city,
      address: input.address,
      agent_name: input.agentName,
      showing_date: input.date,
      slot_start: input.slotStart,
      score_at_booking: booked?.score ?? null,
      rating_at_booking: booked?.rating ?? null,
    });
    return respond({ data: toView(row, source) }, 201);
  } catch (err) {
    if (err instanceof DuplicateShowingError) {
      return fail(409, 'already_booked', 'This property already has a showing booked for that date and time.', {
        address: 'Already booked for this slot.',
      });
    }
    console.error('save showing failed', err);
    return fail(503, 'storage_unavailable', "We couldn't save that showing. Please try again.");
  }
}

// DELETE /api/showings/:id ----------------------------------------------------------
export async function deleteShowingHandler(id: string, deps: Deps): Promise<Response> {
  if (!UUID.test(id)) return fail(400, 'invalid_id', 'That showing could not be found.');
  try {
    const removed = await deps.showings.remove(id);
    return removed ? respond({ ok: true }) : fail(404, 'not_found', 'That showing was already removed.');
  } catch (err) {
    console.error('delete showing failed', err);
    return fail(503, 'storage_unavailable', "We couldn't remove that showing. Please try again.");
  }
}
