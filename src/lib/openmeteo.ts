import type { City } from './cities';
import type { Forecast, HourPoint } from './types';
import { TZ } from './time';

export const DEFAULT_BASE_URL = 'https://api.open-meteo.com/v1/forecast';

const HOURLY_VARS = [
  'temperature_2m',
  'apparent_temperature',
  'precipitation_probability',
  'precipitation',
  'weather_code',
  'wind_speed_10m',
  'wind_gusts_10m',
  'cloud_cover',
  'is_day',
] as const;

export class WeatherUnavailableError extends Error {
  constructor(message: string, readonly cause?: unknown) {
    super(message);
  }
}

export function buildUrl(city: City, base: string = DEFAULT_BASE_URL): string {
  const q = new URLSearchParams({
    latitude: String(city.lat),
    longitude: String(city.lon),
    hourly: HOURLY_VARS.join(','),
    timezone: TZ, // hourly times come back as Toronto wall-clock time
    forecast_days: '7',
    temperature_unit: 'celsius',
    wind_speed_unit: 'kmh',
    precipitation_unit: 'mm',
  });
  return `${base}?${q.toString()}`;
}

const TIME_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;

/** Open-Meteo returns null for values it does not have; keep that honest instead of inventing 0. */
function numOrNull(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

/** Validates the response shape so a changed or broken API can never crash the app downstream. */
export function parseForecast(raw: unknown): Forecast {
  const r = raw as { timezone?: unknown; hourly?: Record<string, unknown> } | null;
  if (!r || typeof r !== 'object' || !r.hourly || typeof r.hourly !== 'object') {
    throw new WeatherUnavailableError('Weather response had no hourly data');
  }
  if (r.timezone !== TZ) {
    throw new WeatherUnavailableError(`Weather response was not in ${TZ} time`);
  }
  const times = r.hourly.time;
  if (!Array.isArray(times) || times.length < 24 || !times.every((t) => typeof t === 'string' && TIME_RE.test(t))) {
    throw new WeatherUnavailableError('Weather response had invalid timestamps');
  }
  const col = (name: string): unknown[] => {
    const v = r.hourly![name];
    if (!Array.isArray(v) || v.length !== times.length) {
      throw new WeatherUnavailableError(`Weather response is missing "${name}"`);
    }
    return v;
  };
  const temp = col('temperature_2m');
  const feels = col('apparent_temperature');
  const pop = col('precipitation_probability');
  const precip = col('precipitation');
  const code = col('weather_code');
  const wind = col('wind_speed_10m');
  const gust = col('wind_gusts_10m');
  const cloud = col('cloud_cover');
  const isDay = col('is_day');

  const hours: HourPoint[] = (times as string[]).map((time, i) => ({
    time,
    temp: numOrNull(temp[i]),
    feels: numOrNull(feels[i]),
    pop: numOrNull(pop[i]),
    precip: numOrNull(precip[i]),
    code: numOrNull(code[i]),
    wind: numOrNull(wind[i]),
    gust: numOrNull(gust[i]),
    cloud: numOrNull(cloud[i]),
    isDay: isDay[i] === 1 ? true : isDay[i] === 0 ? false : null,
  }));
  return { timezone: TZ, hours };
}

export async function fetchForecast(
  city: City,
  opts: { baseUrl?: string; timeoutMs?: number; fetchImpl?: typeof fetch } = {},
): Promise<Forecast> {
  const { baseUrl = DEFAULT_BASE_URL, timeoutMs = 8000, fetchImpl = fetch } = opts;
  let res: Response;
  try {
    // A slow API must not hang the page: give up after a few seconds.
    res = await fetchImpl(buildUrl(city, baseUrl), { signal: AbortSignal.timeout(timeoutMs), cache: 'no-store' });
  } catch (err) {
    throw new WeatherUnavailableError('Could not reach the weather service', err);
  }
  if (!res.ok) throw new WeatherUnavailableError(`Weather service returned ${res.status}`);
  let body: unknown;
  try {
    body = await res.json();
  } catch (err) {
    throw new WeatherUnavailableError('Weather service returned unreadable data', err);
  }
  return parseForecast(body);
}
