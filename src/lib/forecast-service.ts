import type { City } from './cities';
import { WeatherUnavailableError } from './openmeteo';
import type { Forecast } from './types';

/** How long a cached forecast is trusted. Open-Meteo refreshes its models roughly hourly, so asking more often gets nothing new. */
export const CACHE_TTL_MS = 60 * 60 * 1000;

export interface CachedForecast {
  forecast: Forecast;
  fetchedAt: string; // ISO instant
}

export interface CacheStore {
  get(city: string): Promise<CachedForecast | null>;
  set(city: string, value: CachedForecast): Promise<void>;
}

export interface ForecastDeps {
  cache: CacheStore;
  fetchLive: (city: City) => Promise<Forecast>;
  now?: () => Date;
  ttlMs?: number;
}

export interface ForecastResult extends CachedForecast {
  /** true when the live API failed and we are showing the last good copy */
  stale: boolean;
}

/**
 * Cache-first read:
 *   fresh cache  -> return it, no call to Open-Meteo
 *   old / empty  -> call Open-Meteo, save, return
 *   API failed   -> return the old copy marked stale (better than a blank screen)
 *   nothing at all -> throw WeatherUnavailableError (the route turns it into a friendly 503)
 * A broken cache (Supabase down) never blocks the live call.
 */
export async function getForecast(city: City, deps: ForecastDeps): Promise<ForecastResult> {
  const now = (deps.now ?? (() => new Date()))();
  const ttl = deps.ttlMs ?? CACHE_TTL_MS;

  let cached: CachedForecast | null = null;
  try {
    cached = await deps.cache.get(city.slug);
  } catch (err) {
    console.error('weather cache read failed', err);
  }

  if (cached && now.getTime() - new Date(cached.fetchedAt).getTime() < ttl) {
    return { ...cached, stale: false };
  }

  try {
    const forecast = await deps.fetchLive(city);
    const fresh: CachedForecast = { forecast, fetchedAt: now.toISOString() };
    try {
      await deps.cache.set(city.slug, fresh);
    } catch (err) {
      console.error('weather cache write failed', err); // still serve the live data
    }
    return { ...fresh, stale: false };
  } catch (err) {
    console.error('live weather fetch failed', err);
    if (cached) return { ...cached, stale: true };
    throw err instanceof WeatherUnavailableError ? err : new WeatherUnavailableError('Weather unavailable', err);
  }
}
