import { describe, expect, it } from 'vitest';
import { findCity } from '@/lib/cities';
import { WeatherUnavailableError, buildUrl, fetchForecast, parseForecast } from '@/lib/openmeteo';
import { rawOpenMeteo } from './helpers/fixtures';

const toronto = findCity('toronto')!;

describe('buildUrl', () => {
  it('asks for Toronto time, 7 days, metric units and every variable the scoring needs', () => {
    const u = new URL(buildUrl(toronto));
    expect(u.origin + u.pathname).toBe('https://api.open-meteo.com/v1/forecast');
    expect(u.searchParams.get('timezone')).toBe('America/Toronto');
    expect(u.searchParams.get('forecast_days')).toBe('7');
    expect(u.searchParams.get('wind_speed_unit')).toBe('kmh');
    expect(u.searchParams.get('latitude')).toBe('43.6532');
    for (const v of ['temperature_2m', 'apparent_temperature', 'precipitation_probability', 'precipitation', 'weather_code', 'wind_gusts_10m', 'cloud_cover', 'is_day']) {
      expect(u.searchParams.get('hourly')).toContain(v);
    }
  });
  it('honours a base URL override (used to simulate an outage)', () => {
    expect(buildUrl(toronto, 'http://127.0.0.1:9')).toMatch(/^http:\/\/127\.0\.0\.1:9\?/);
  });
});

describe('parseForecast', () => {
  it('parses a well-formed response', () => {
    const f = parseForecast(rawOpenMeteo('2026-12-01', 2));
    expect(f.hours).toHaveLength(48);
    expect(f.hours[0]).toMatchObject({ time: '2026-12-01T00:00', temp: 18, isDay: false });
    expect(f.hours[12].isDay).toBe(true);
  });

  it('keeps nulls as null (never invents a 0)', () => {
    const raw = rawOpenMeteo('2026-12-01', 2);
    (raw.hourly.precipitation_probability as (number | null)[])[5] = null;
    expect(parseForecast(raw).hours[5].pop).toBeNull();
  });

  it.each([
    ['not an object', null],
    ['no hourly block', { timezone: 'America/Toronto' }],
    ['wrong timezone (times would be wrong for Toronto)', { ...rawOpenMeteo(), timezone: 'GMT' }],
  ])('rejects %s', (_l, raw) => {
    expect(() => parseForecast(raw)).toThrow(WeatherUnavailableError);
  });

  it('rejects a missing variable, mismatched lengths, and bad timestamps', () => {
    const missing = rawOpenMeteo();
    delete (missing.hourly as Record<string, unknown>).wind_gusts_10m;
    expect(() => parseForecast(missing)).toThrow(/wind_gusts_10m/);

    const short = rawOpenMeteo();
    (short.hourly.temperature_2m as unknown[]).pop();
    expect(() => parseForecast(short)).toThrow(WeatherUnavailableError);

    const badTime = rawOpenMeteo();
    (badTime.hourly.time as unknown[])[3] = 'yesterday';
    expect(() => parseForecast(badTime)).toThrow(WeatherUnavailableError);
  });
});

describe('fetchForecast', () => {
  const ok = (body: unknown) => (async () => new Response(JSON.stringify(body), { status: 200 })) as unknown as typeof fetch;

  it('returns a parsed forecast on success', async () => {
    const f = await fetchForecast(toronto, { fetchImpl: ok(rawOpenMeteo()) });
    expect(f.hours.length).toBeGreaterThan(24);
  });
  it('maps a network failure to WeatherUnavailableError', async () => {
    const fetchImpl = (async () => {
      throw new TypeError('fetch failed');
    }) as unknown as typeof fetch;
    await expect(fetchForecast(toronto, { fetchImpl })).rejects.toBeInstanceOf(WeatherUnavailableError);
  });
  it('maps a timeout to WeatherUnavailableError', async () => {
    const fetchImpl = ((_u: string, init?: RequestInit) =>
      new Promise((_res, rej) => init?.signal?.addEventListener('abort', () => rej(new DOMException('timed out', 'TimeoutError'))))) as unknown as typeof fetch;
    await expect(fetchForecast(toronto, { fetchImpl, timeoutMs: 20 })).rejects.toBeInstanceOf(WeatherUnavailableError);
  });
  it('maps HTTP 429/500 and unreadable bodies to WeatherUnavailableError', async () => {
    for (const status of [429, 500]) {
      const fetchImpl = (async () => new Response('nope', { status })) as unknown as typeof fetch;
      await expect(fetchForecast(toronto, { fetchImpl })).rejects.toBeInstanceOf(WeatherUnavailableError);
    }
    const html = (async () => new Response('<html>oops</html>', { status: 200 })) as unknown as typeof fetch;
    await expect(fetchForecast(toronto, { fetchImpl: html })).rejects.toBeInstanceOf(WeatherUnavailableError);
  });
});
