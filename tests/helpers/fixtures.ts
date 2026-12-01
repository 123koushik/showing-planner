import { addDays } from '@/lib/time';
import type { Forecast, HourPoint } from '@/lib/types';

type Override = (date: string, hour: number) => Partial<HourPoint> | undefined;

/** A calm, mild week: 18°C, dry, light wind, daylight 7–19h. Tests override only what they care about. */
export function makeForecast(startDate: string, override: Override = () => undefined, days = 7): Forecast {
  const hours: HourPoint[] = [];
  for (let d = 0; d < days; d++) {
    const date = addDays(startDate, d);
    for (let h = 0; h < 24; h++) {
      hours.push({
        time: `${date}T${String(h).padStart(2, '0')}:00`,
        temp: 18,
        feels: 18,
        pop: 0,
        precip: 0,
        code: 1,
        wind: 8,
        gust: 15,
        cloud: 20,
        isDay: h >= 7 && h < 19,
        ...override(date, h),
      });
    }
  }
  return { timezone: 'America/Toronto', hours };
}

/** Shaped like a real Open-Meteo response (hourly arrays, numeric is_day, nulls where data is missing). */
export function rawOpenMeteo(startDate = '2026-12-01', days = 2) {
  const f = makeForecast(startDate, () => undefined, days);
  const col = (k: keyof HourPoint) => f.hours.map((h) => (k === 'isDay' ? (h.isDay ? 1 : 0) : h[k]));
  return {
    latitude: 43.65,
    longitude: -79.38,
    timezone: 'America/Toronto',
    utc_offset_seconds: -18000,
    hourly: {
      time: col('time'),
      temperature_2m: col('temp'),
      apparent_temperature: col('feels'),
      precipitation_probability: col('pop'),
      precipitation: col('precip'),
      weather_code: col('code'),
      wind_speed_10m: col('wind'),
      wind_gusts_10m: col('gust'),
      cloud_cover: col('cloud'),
      is_day: col('isDay'),
    },
  };
}

// 2026-12-01 is a Tuesday. EST is UTC-5 in December.
export const TUE_9AM = new Date('2026-12-01T14:00:00Z'); // 09:00 Toronto
export const TUE_1330 = new Date('2026-12-01T18:30:00Z'); // 13:30 Toronto
export const TUE_2230_TORONTO = new Date('2026-12-02T03:30:00Z'); // still Dec 1 in Toronto, already Dec 2 in UTC
