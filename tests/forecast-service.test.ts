import { describe, expect, it, vi } from 'vitest';
import { CACHE_TTL_MS, getForecast, type CacheStore, type CachedForecast } from '@/lib/forecast-service';
import { findCity } from '@/lib/cities';
import { WeatherUnavailableError } from '@/lib/openmeteo';
import { makeForecast } from './helpers/fixtures';

const toronto = findCity('toronto')!;
const NOW = new Date('2026-12-01T15:00:00Z');
const minsAgo = (m: number) => new Date(NOW.getTime() - m * 60000).toISOString();

function setup(initial: CachedForecast | null, live: () => Promise<ReturnType<typeof makeForecast>>) {
  let stored = initial;
  const cache: CacheStore = {
    get: vi.fn(async () => stored),
    set: vi.fn(async (_c, v) => {
      stored = v;
    }),
  };
  const fetchLive = vi.fn(live);
  const run = () => getForecast(toronto, { cache, fetchLive, now: () => NOW });
  return { cache, fetchLive, run, stored: () => stored };
}

const good = makeForecast('2026-12-01');
const old = makeForecast('2026-11-30');

describe('getForecast caching', () => {
  it('serves a fresh cache without calling Open-Meteo at all', async () => {
    const t = setup({ forecast: good, fetchedAt: minsAgo(10) }, async () => good);
    const r = await t.run();
    expect(r.stale).toBe(false);
    expect(t.fetchLive).not.toHaveBeenCalled();
  });

  it('refreshes once the cache is older than the TTL, and saves the new copy', async () => {
    const t = setup({ forecast: old, fetchedAt: minsAgo(CACHE_TTL_MS / 60000 + 1) }, async () => good);
    const r = await t.run();
    expect(t.fetchLive).toHaveBeenCalledTimes(1);
    expect(r.forecast).toBe(good);
    expect(r.fetchedAt).toBe(NOW.toISOString());
    expect(t.stored()?.fetchedAt).toBe(NOW.toISOString());
  });

  it('fetches and stores when the cache is empty', async () => {
    const t = setup(null, async () => good);
    await t.run();
    expect(t.fetchLive).toHaveBeenCalledTimes(1);
    expect(t.cache.set).toHaveBeenCalledTimes(1);
  });

  it('boundary: 59 minutes is still fresh, 60 is not', async () => {
    const fresh = setup({ forecast: good, fetchedAt: minsAgo(59) }, async () => good);
    await fresh.run();
    expect(fresh.fetchLive).not.toHaveBeenCalled();
    const expired = setup({ forecast: good, fetchedAt: minsAgo(60) }, async () => good);
    await expired.run();
    expect(expired.fetchLive).toHaveBeenCalledTimes(1);
  });
});

describe('getForecast failure handling', () => {
  it('serves the old copy, marked stale, when Open-Meteo is down', async () => {
    const t = setup({ forecast: old, fetchedAt: minsAgo(180) }, async () => {
      throw new WeatherUnavailableError('down');
    });
    const r = await t.run();
    expect(r.stale).toBe(true);
    expect(r.forecast).toBe(old);
    expect(r.fetchedAt).toBe(minsAgo(180)); // honest "last updated" time
  });

  it('throws a WeatherUnavailableError when there is no cache and the API is down', async () => {
    const t = setup(null, async () => {
      throw new Error('boom');
    });
    await expect(t.run()).rejects.toBeInstanceOf(WeatherUnavailableError);
  });

  it('still serves live data when the cache read is broken (Supabase down)', async () => {
    const cache: CacheStore = {
      get: async () => {
        throw new Error('supabase down');
      },
      set: async () => {
        throw new Error('supabase down');
      },
    };
    const r = await getForecast(toronto, { cache, fetchLive: async () => good, now: () => NOW });
    expect(r.forecast).toBe(good);
    expect(r.stale).toBe(false);
  });
});
