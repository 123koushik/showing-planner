// SERVER ONLY: wires the real Open-Meteo + Supabase into the handlers.
import { getForecast } from './forecast-service';
import type { Deps } from './handlers';
import { fetchForecast } from './openmeteo';
import { showingsRepo, supabaseCache } from './server-supabase';

export function realDeps(): Deps {
  return {
    forecast: (city) =>
      getForecast(city, {
        cache: supabaseCache,
        fetchLive: (c) => fetchForecast(c, { baseUrl: process.env.OPEN_METEO_URL || undefined }),
      }),
    showings: showingsRepo,
  };
}
