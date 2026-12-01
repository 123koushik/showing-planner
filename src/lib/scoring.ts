import type { DayResult, Forecast, HourPoint, Rating, SlotMetrics, SlotResult } from './types';
import { dayLabel, slotLabel, torontoNow } from './time';

/**
 * WHAT MAKES A SLOT GOOD OR BAD FOR A SHOWING
 * Every 2-hour slot starts at 100 points and loses points for things that hurt a
 * showing. All the numbers live here so the README, the tests and the code agree.
 */
export const RULES = {
  slotStarts: [10, 12, 14, 16] as const, // 10 AM–6 PM in four 2-hour slots
  slotLength: 2,
  rain: { perPopPoint: 0.45, perMm: 8, maxFromAmount: 25 }, // chance of rain is the biggest factor
  hazard: { thunder: 30, freezing: 30, snow: 10, fog: 12 }, // extra, on top of the rain penalty
  temp: { idealMin: 15, idealMax: 25, perDegreeCold: 1.2, perDegreeHot: 2.5, cap: 35 }, // uses "feels like"
  wind: { calmGust: 30, softCap: 60, perKmhSoft: 0.5, perKmhHard: 1.2, hardCap: 40 }, // uses the strongest gust
  dark: { all: 30, some: 12 }, // photos and viewings need daylight (matters a lot in winter)
  overcast: { cloudPct: 85, points: 4 }, // flat grey light makes photos worse (only when it is not raining)
  wetGround: { hoursBefore: 4, dampMm: 0.2, wetMm: 1.0, damp: 6, wet: 12 }, // muddy entryways, wet shoes
  ratings: { great: 80, good: 60, fair: 40 }, // >=80 great, >=60 good, >=40 fair, else poor
} as const;

const THUNDER = new Set([95, 96, 99]);
const FREEZING = new Set([56, 57, 66, 67]);
const SNOW = new Set([71, 73, 75, 77, 85, 86]);
const FOG = new Set([45, 48]);

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
const round = (n: number) => Math.round(n);

export function ratingFor(score: number): Rating {
  if (score >= RULES.ratings.great) return 'great';
  if (score >= RULES.ratings.good) return 'good';
  if (score >= RULES.ratings.fair) return 'fair';
  return 'poor';
}

function hoursFor(f: Forecast, date: string, from: number, to: number): HourPoint[] {
  return f.hours.filter((h) => {
    if (!h.time.startsWith(date)) return false;
    const hr = Number(h.time.slice(11, 13));
    return hr >= from && hr < to;
  });
}

const max = (xs: number[]) => (xs.length ? Math.max(...xs) : 0);
const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const nums = (xs: (number | null)[]) => xs.filter((x): x is number => x !== null);

/** Scores one slot, or returns null when the forecast does not have the data to judge it honestly. */
export function scoreSlot(forecast: Forecast, date: string, start: number): SlotResult | null {
  const end = start + RULES.slotLength;
  const hrs = hoursFor(forecast, date, start, end);
  if (hrs.length < RULES.slotLength) return null;
  // Missing temperature or rain chance means we cannot say "dry" — better to show "no data".
  if (hrs.some((h) => h.temp === null || h.feels === null || h.pop === null)) return null;

  const temp = avg(nums(hrs.map((h) => h.temp)));
  const feels = avg(nums(hrs.map((h) => h.feels)));
  const pop = max(nums(hrs.map((h) => h.pop)));
  const precipMm = nums(hrs.map((h) => h.precip)).reduce((a, b) => a + b, 0);
  const gust = max(nums(hrs.map((h) => h.gust ?? h.wind)));
  const cloud = avg(nums(hrs.map((h) => h.cloud)));
  const codes = nums(hrs.map((h) => h.code));
  const darkHours = hrs.filter((h) => h.isDay === false).length;
  const dark: SlotMetrics['dark'] = darkHours === 0 ? 'none' : darkHours === hrs.length ? 'all' : 'some';

  const before = hoursFor(forecast, date, Math.max(0, start - RULES.wetGround.hoursBefore), start);
  const mmBefore = nums(before.map((h) => h.precip)).reduce((a, b) => a + b, 0);
  const wetBefore: SlotMetrics['wetBefore'] =
    precipMm >= RULES.wetGround.dampMm
      ? 'none' // it is raining during the slot: already penalised, don't double count
      : mmBefore >= RULES.wetGround.wetMm
        ? 'wet'
        : mmBefore >= RULES.wetGround.dampMm
          ? 'damp'
          : 'none';

  const thunder = codes.some((c) => THUNDER.has(c));
  const freezing = codes.some((c) => FREEZING.has(c));
  const snow = codes.some((c) => SNOW.has(c));
  const fog = codes.some((c) => FOG.has(c));

  // ---- penalties -----------------------------------------------------------
  let penalty = 0;
  penalty += pop * RULES.rain.perPopPoint;
  penalty += Math.min(RULES.rain.maxFromAmount, precipMm * RULES.rain.perMm);
  if (thunder) penalty += RULES.hazard.thunder;
  if (freezing) penalty += RULES.hazard.freezing;
  if (snow) penalty += RULES.hazard.snow;
  if (fog) penalty += RULES.hazard.fog;

  const t = RULES.temp;
  if (feels < t.idealMin) penalty += Math.min(t.cap, (t.idealMin - feels) * t.perDegreeCold);
  else if (feels > t.idealMax) penalty += Math.min(t.cap, (feels - t.idealMax) * t.perDegreeHot);

  const w = RULES.wind;
  if (gust > w.calmGust) {
    penalty +=
      gust <= w.softCap
        ? (gust - w.calmGust) * w.perKmhSoft
        : Math.min(w.hardCap, (w.softCap - w.calmGust) * w.perKmhSoft + (gust - w.softCap) * w.perKmhHard);
  }

  if (dark === 'all') penalty += RULES.dark.all;
  else if (dark === 'some') penalty += RULES.dark.some;
  if (cloud >= RULES.overcast.cloudPct && pop < 20) penalty += RULES.overcast.points;
  if (wetBefore === 'wet') penalty += RULES.wetGround.wet;
  else if (wetBefore === 'damp') penalty += RULES.wetGround.damp;

  const score = Math.round(clamp(100 - penalty, 0, 100));
  const metrics: SlotMetrics = { temp, feels, pop, precipMm, gust, cloud, dark, wetBefore };

  return {
    date,
    start,
    end,
    label: slotLabel(start, end),
    score,
    rating: ratingFor(score),
    reason: explain(metrics, { thunder, freezing, snow, fog }),
    metrics,
  };
}

/** Plain-English reason, e.g. "Dry, 12°C, light wind" or "Rain likely (80% chance), 8°C, breezy". */
export function explain(
  m: SlotMetrics,
  h: { thunder: boolean; freezing: boolean; snow: boolean; fog: boolean },
): string {
  const parts: string[] = [];
  const pop = round(m.pop);

  if (h.thunder) parts.push(`Thunderstorms (${pop}% chance of rain)`);
  else if (h.freezing) parts.push('Freezing rain, icy walkways');
  else if (h.snow && (m.pop >= 50 || m.precipMm >= 0.2)) parts.push(`Snow likely (${pop}% chance)`);
  else if (h.snow && m.pop >= 20) parts.push(`Chance of snow (${pop}%)`);
  else if (m.pop >= 50 || m.precipMm >= 0.5) parts.push(`Rain likely (${pop}% chance)`);
  else if (m.pop >= 20) parts.push(`Small chance of rain (${pop}%)`);
  else parts.push('Dry');

  const tempText = `${round(m.temp)}°C`;
  parts.push(Math.abs(m.feels - m.temp) >= 3 ? `${tempText}, feels like ${round(m.feels)}°C` : tempText);

  if (m.gust <= RULES.wind.calmGust) parts.push('light wind');
  else if (m.gust <= 45) parts.push('breezy');
  else parts.push(`strong gusts (${round(m.gust)} km/h)`);

  if (m.dark === 'all') parts.push('after dark');
  else if (m.dark === 'some') parts.push('getting dark by the end');
  if (h.fog) parts.push('foggy');
  if (m.wetBefore === 'wet') parts.push('ground still wet from earlier rain');
  else if (m.wetBefore === 'damp') parts.push('ground may be damp');
  if (m.cloud >= RULES.overcast.cloudPct && m.pop < 20 && m.dark === 'none' && !h.fog) parts.push('grey skies');

  return parts.join(', ');
}

// ---- weather codes -----------------------------------------------------------
export function describeCode(code: number): { emoji: string; label: string } {
  if (code === 0) return { emoji: '☀️', label: 'Clear' };
  if (code === 1) return { emoji: '🌤️', label: 'Mostly clear' };
  if (code === 2) return { emoji: '⛅', label: 'Partly cloudy' };
  if (code === 3) return { emoji: '☁️', label: 'Overcast' };
  if (FOG.has(code)) return { emoji: '🌫️', label: 'Fog' };
  if (THUNDER.has(code)) return { emoji: '⛈️', label: 'Thunderstorms' };
  if (code === 56 || code === 57) return { emoji: '🧊', label: 'Freezing drizzle' };
  if (code === 66 || code === 67) return { emoji: '🧊', label: 'Freezing rain' };
  if (code >= 51 && code <= 55) return { emoji: '🌦️', label: 'Drizzle' };
  if ((code >= 61 && code <= 65) || (code >= 80 && code <= 82)) return { emoji: '🌧️', label: 'Rain' };
  if (SNOW.has(code)) return { emoji: '🌨️', label: 'Snow' };
  return { emoji: '☁️', label: 'Cloudy' };
}

function severity(code: number): number {
  if (THUNDER.has(code)) return 100;
  if (FREEZING.has(code)) return 90;
  if ([75, 86, 65, 82].includes(code)) return 80;
  if (SNOW.has(code) || [63, 81].includes(code)) return 70;
  if (code === 61 || code === 80 || (code >= 51 && code <= 55)) return 60;
  if (FOG.has(code)) return 50;
  return code === 3 ? 30 : code === 2 ? 20 : code === 1 ? 10 : 0;
}

// ---- week view -----------------------------------------------------------------
export function buildWeek(forecast: Forecast, now: Date = new Date()): DayResult[] {
  const t = torontoNow(now);
  const dates = [...new Set(forecast.hours.map((h) => h.time.slice(0, 10)))].filter((d) => d >= t.date).sort().slice(0, 7);

  const days: DayResult[] = dates.map((date) => {
    // Today's slots that already started are not useful recommendations.
    const slots = RULES.slotStarts
      .filter((s) => date > t.date || s > t.hour)
      .map((s) => scoreSlot(forecast, date, s))
      .filter((s): s is SlotResult => s !== null);

    const dayHours = hoursFor(forecast, date, RULES.slotStarts[0], RULES.slotStarts[RULES.slotStarts.length - 1] + RULES.slotLength);
    const temps = nums(dayHours.map((h) => h.temp));
    const codes = nums(dayHours.map((h) => h.code));
    const worst = codes.length ? codes.reduce((a, b) => (severity(b) > severity(a) ? b : a)) : null;

    let note: string | undefined;
    if (slots.length === 0) {
      note = date === t.date ? 'No showing slots left today.' : 'No weather data for this day yet.';
    }
    return {
      date,
      label: dayLabel(date, t.date),
      tempMin: temps.length ? round(Math.min(...temps)) : null,
      tempMax: temps.length ? round(Math.max(...temps)) : null,
      popMax: dayHours.length ? round(max(nums(dayHours.map((h) => h.pop)))) : null,
      gustMax: dayHours.length ? round(max(nums(dayHours.map((h) => h.gust ?? h.wind)))) : null,
      condition: worst === null ? null : describeCode(worst),
      slots,
      bestScore: slots.length ? Math.max(...slots.map((s) => s.score)) : null,
      rank: null,
      note,
    };
  });

  // Rank the days: best single slot wins, the day's average breaks ties, then the earlier date.
  const rankable = days
    .filter((d) => d.bestScore !== null)
    .sort(
      (a, b) =>
        b.bestScore! - a.bestScore! ||
        avg(b.slots.map((s) => s.score)) - avg(a.slots.map((s) => s.score)) ||
        a.date.localeCompare(b.date),
    );
  rankable.forEach((d, i) => (d.rank = i + 1));
  return days;
}

/** Every available slot, best to worst; ties go to the sooner slot so agents can act on it. */
export function rankSlots(days: DayResult[]): SlotResult[] {
  return days
    .flatMap((d) => d.slots)
    .sort((a, b) => b.score - a.score || a.date.localeCompare(b.date) || a.start - b.start);
}
