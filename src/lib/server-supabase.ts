// SERVER ONLY. Imported by API routes, never by components, so the service-role key can never reach the browser.
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { CacheStore, CachedForecast } from './forecast-service';
import { DuplicateShowingError, type ShowingRow, type ShowingsRepo } from './showings';
import type { Forecast } from './types';

let client: SupabaseClient | undefined;

export function db(): SupabaseClient {
  if (client) return client;
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error('SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set');
  client = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  return client;
}

export const supabaseCache: CacheStore = {
  async get(city) {
    const { data, error } = await db().from('weather_cache').select('fetched_at, payload').eq('city', city).maybeSingle();
    if (error) throw error;
    if (!data) return null;
    return { fetchedAt: data.fetched_at as string, forecast: data.payload as Forecast };
  },
  async set(city, value: CachedForecast) {
    const { error } = await db()
      .from('weather_cache')
      .upsert({ city, fetched_at: value.fetchedAt, payload: value.forecast }, { onConflict: 'city' });
    if (error) throw error;
  },
};

export const showingsRepo: ShowingsRepo = {
  async listFrom(date: string): Promise<ShowingRow[]> {
    const { data, error } = await db()
      .from('showings')
      .select('*')
      .gte('showing_date', date)
      .order('showing_date', { ascending: true })
      .order('slot_start', { ascending: true })
      .limit(200);
    if (error) throw error;
    return (data ?? []) as ShowingRow[];
  },

  async insert(row): Promise<ShowingRow> {
    const { data, error } = await db().from('showings').insert(row).select('*').single();
    if (error) {
      if (error.code === '23505') throw new DuplicateShowingError(); // unique_violation
      throw error;
    }
    return data as ShowingRow;
  },

  async remove(id: string): Promise<boolean> {
    const { data, error } = await db().from('showings').delete().eq('id', id).select('id');
    if (error) throw error;
    return (data ?? []).length > 0;
  },
};
