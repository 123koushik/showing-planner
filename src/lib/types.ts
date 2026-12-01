export interface HourPoint {
  time: string; // "2026-12-01T14:00" — local Toronto time, no offset
  temp: number | null; // °C
  feels: number | null; // °C, apparent temperature
  pop: number | null; // precipitation probability, %
  precip: number | null; // mm in that hour
  code: number | null; // WMO weather code
  wind: number | null; // km/h
  gust: number | null; // km/h
  cloud: number | null; // %
  isDay: boolean | null;
}

export interface Forecast {
  timezone: string;
  hours: HourPoint[];
}

export type Rating = 'great' | 'good' | 'fair' | 'poor';

export interface SlotMetrics {
  temp: number;
  feels: number;
  pop: number;
  precipMm: number;
  gust: number;
  cloud: number;
  dark: 'none' | 'some' | 'all';
  wetBefore: 'none' | 'damp' | 'wet';
}

export interface SlotResult {
  date: string; // YYYY-MM-DD
  start: number; // 24h hour
  end: number;
  label: string; // "10 AM–12 PM"
  score: number; // 0–100
  rating: Rating;
  reason: string;
  metrics: SlotMetrics;
}

export interface DayResult {
  date: string;
  label: string; // "Today", "Tomorrow", "Thu, Dec 3"
  tempMin: number | null;
  tempMax: number | null;
  popMax: number | null;
  gustMax: number | null;
  condition: { emoji: string; label: string } | null;
  slots: SlotResult[]; // chronological; may be empty (e.g. today after 4 PM)
  bestScore: number | null;
  rank: number | null; // 1 = best day this week
  note?: string;
}

export interface ForecastResponse {
  city: string;
  cityName: string;
  today: string;
  fetchedAt: string; // ISO instant
  stale: boolean;
  days: DayResult[];
  ranking: SlotResult[]; // every available slot, best to worst
}

export interface ShowingView {
  id: string;
  city: string;
  cityName: string;
  address: string;
  agentName: string;
  date: string;
  dateLabel: string;
  slotStart: number;
  slotLabel: string;
  scoreAtBooking: number | null;
  ratingAtBooking: Rating | null;
  forecast:
    | { status: 'ok'; slot: SlotResult; stale: boolean }
    | { status: 'out_of_range' }
    | { status: 'unavailable' };
  flag: { level: 'bad' | 'worse'; message: string } | null;
}

export interface ApiErrorBody {
  error: { code: string; message: string; fields?: Record<string, string> };
}
