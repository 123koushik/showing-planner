import { describe, expect, it } from 'vitest';
import { RULES, buildWeek, explain, rankSlots, ratingFor, scoreSlot } from '@/lib/scoring';
import { slotLabel } from '@/lib/time';
import { TUE_1330, TUE_2230_TORONTO, TUE_9AM, makeForecast } from './helpers/fixtures';

const D1 = '2026-12-01';
const slotAt = (f: ReturnType<typeof makeForecast>, start = 12, date = D1) => scoreSlot(f, date, start)!;

describe('scoreSlot: good conditions', () => {
  it('rates a calm, dry, mild slot great, with the plain-English reason from the brief', () => {
    const s = slotAt(makeForecast(D1, (_d, h) => (h >= 12 && h < 14 ? { temp: 12, feels: 12 } : undefined)));
    expect(s.score).toBe(96); // 12°C is 3° under the 15°C ideal band: 3 x 1.2 = 3.6 points
    expect(s.rating).toBe('great');
    expect(s.reason).toBe('Dry, 12°C, light wind');
    expect(s.label).toBe('12 PM–2 PM');
    expect(slotAt(makeForecast(D1)).score).toBe(100); // 18°C, calm, dry, daylight: nothing to deduct
  });
});

describe('scoreSlot: rain and hazards', () => {
  const wet = (o: object) => makeForecast(D1, (_d, h) => (h >= 12 && h < 14 ? o : undefined));

  it('treats likely rain as poor and says so', () => {
    const s = slotAt(wet({ pop: 80, precip: 2, code: 63 }));
    expect(s.rating).toBe('poor');
    expect(s.reason).toContain('Rain likely (80% chance)');
  });

  it('a small chance of rain costs a few points, not the whole slot', () => {
    const s = slotAt(wet({ pop: 20 }));
    expect(s.score).toBeGreaterThanOrEqual(85);
    expect(s.reason).toContain('Small chance of rain (20%)');
  });

  it('takes the worst hour in the slot, not the average', () => {
    const f = makeForecast(D1, (_d, h) => (h === 13 ? { pop: 90, precip: 1.5, code: 63 } : undefined));
    expect(slotAt(f).rating).not.toBe('great');
  });

  it('thunderstorms are poor', () => {
    const s = slotAt(wet({ pop: 60, precip: 3, code: 95 }));
    expect(s.score).toBeLessThan(RULES.ratings.fair);
    expect(s.reason).toContain('Thunderstorms');
  });

  it('freezing rain is poor and mentions ice', () => {
    const s = slotAt(wet({ pop: 40, precip: 0.5, code: 66, temp: -2, feels: -4 }));
    expect(s.rating).toBe('poor');
    expect(s.reason).toContain('icy');
  });

  it('snow counts against a showing and is called snow, not rain', () => {
    const s = slotAt(wet({ pop: 70, precip: 1, code: 73, temp: -3, feels: -7 }));
    expect(s.reason).toContain('Snow likely');
    expect(s.reason).not.toContain('Rain');
    expect(s.score).toBeLessThan(60);
  });

  it('fog hurts photos', () => {
    const s = slotAt(wet({ code: 45 }));
    expect(s.score).toBeLessThan(100);
    expect(s.reason).toContain('foggy');
  });
});

describe('scoreSlot: temperature, wind, daylight, ground', () => {
  const with_ = (o: object, hourFrom = 12, hourTo = 14) =>
    makeForecast(D1, (_d, h) => (h >= hourFrom && h < hourTo ? o : undefined));

  it('uses feels-like temperature and mentions it when it differs', () => {
    const s = slotAt(with_({ temp: -2, feels: -9 }));
    expect(s.reason).toContain('-2°C, feels like -9°C');
  });

  it('colder is worse, hotter is worse, and ideal range is free', () => {
    const score = (feels: number) => slotAt(with_({ temp: feels, feels })).score;
    expect(score(20)).toBe(100);
    expect(score(15)).toBe(100);
    expect(score(25)).toBe(100);
    expect(score(0)).toBeLessThan(score(10));
    expect(score(-15)).toBeLessThan(score(0));
    expect(score(32)).toBeLessThan(score(28));
  });

  it('a dry, sunny -5°C day is still a workable showing day (cold is capped)', () => {
    expect(slotAt(with_({ temp: -5, feels: -5 })).rating).toBe('good');
  });

  it('strong gusts are penalised, and mentioned', () => {
    const calm = slotAt(with_({ gust: 20 })).score;
    const breezy = slotAt(with_({ gust: 40 }));
    const storm = slotAt(with_({ gust: 75 }));
    expect(breezy.score).toBeLessThan(calm);
    expect(breezy.reason).toContain('breezy');
    expect(storm.score).toBeLessThan(breezy.score);
    expect(storm.reason).toContain('strong gusts (75 km/h)');
    expect(storm.rating).not.toBe('great');
  });

  it('dark slots lose points: some of the hours dark, or all of them', () => {
    // A December evening: sunset around 16:45, so the 4–6 PM slot ends in the dark.
    const dusk = makeForecast(D1, (_d, h) => ({ isDay: h < 17 }));
    const evening = scoreSlot(dusk, D1, 16)!;
    expect(evening.metrics.dark).toBe('some');
    expect(evening.reason).toContain('getting dark');
    const night = makeForecast(D1, () => ({ isDay: false }));
    const dark = scoreSlot(night, D1, 14)!;
    expect(dark.metrics.dark).toBe('all');
    expect(dark.score).toBeLessThanOrEqual(70);
    expect(dark.score).toBeLessThan(evening.score);
  });

  it('wet ground after earlier rain costs points when the slot itself is dry', () => {
    const f = makeForecast(D1, (_d, h) => (h >= 7 && h < 10 ? { precip: 1.2, pop: 70, code: 61 } : undefined));
    const s = scoreSlot(f, D1, 10)!; // 10–12 is dry, but it poured 7–10
    expect(s.metrics.wetBefore).toBe('wet');
    expect(s.reason).toContain('ground still wet');
    expect(s.score).toBeLessThan(100);
  });

  it('does not double-count: rain during the slot already covers it', () => {
    const f = makeForecast(D1, (_d, h) => (h >= 8 && h < 12 ? { precip: 1, pop: 80, code: 61 } : undefined));
    expect(scoreSlot(f, D1, 10)!.metrics.wetBefore).toBe('none');
  });

  it('grey skies are a small penalty only when dry', () => {
    const grey = slotAt(with_({ cloud: 100, code: 3 }));
    expect(grey.score).toBe(96);
    expect(grey.reason).toContain('grey skies');
  });

  it('never goes outside 0–100', () => {
    const awful = slotAt(with_({ pop: 100, precip: 9, code: 95, temp: -30, feels: -40, gust: 120, cloud: 100, isDay: false }));
    expect(awful.score).toBe(0);
    expect(slotAt(makeForecast(D1)).score).toBe(100);
  });
});

describe('scoreSlot: missing data', () => {
  it('returns null instead of guessing when temperature or rain chance is missing', () => {
    const noTemp = makeForecast(D1, (_d, h) => (h === 12 ? { temp: null } : undefined));
    expect(scoreSlot(noTemp, D1, 12)).toBeNull();
    const noPop = makeForecast(D1, (_d, h) => (h === 13 ? { pop: null } : undefined));
    expect(scoreSlot(noPop, D1, 12)).toBeNull();
  });
  it('returns null for a date the forecast does not cover', () => {
    expect(scoreSlot(makeForecast(D1), '2026-12-25', 12)).toBeNull();
  });
});

describe('ratings', () => {
  it.each([
    [100, 'great'], [80, 'great'], [79, 'good'], [60, 'good'], [59, 'fair'], [40, 'fair'], [39, 'poor'], [0, 'poor'],
  ])('%i -> %s', (score, rating) => expect(ratingFor(score)).toBe(rating));
});

describe('explain', () => {
  const m = { temp: 8, feels: 8, pop: 10, precipMm: 0, gust: 20, cloud: 10, dark: 'none', wetBefore: 'none' } as const;
  const none = { thunder: false, freezing: false, snow: false, fog: false };
  it('reads like a sentence a realtor would say', () => {
    expect(explain(m, none)).toBe('Dry, 8°C, light wind');
    expect(explain({ ...m, pop: 85, precipMm: 3, gust: 50 }, none)).toBe('Rain likely (85% chance), 8°C, strong gusts (50 km/h)');
  });
});

describe('buildWeek', () => {
  it('returns 7 days with four daytime slots each, in order', () => {
    const days = buildWeek(makeForecast(D1), TUE_9AM);
    expect(days).toHaveLength(7);
    expect(days.map((d) => d.label).slice(0, 3)).toEqual(['Today', 'Tomorrow', 'Thu, Dec 3']);
    expect(days.every((d) => d.slots.length === 4)).toBe(true);
    expect(days[0].slots.map((s) => s.label)).toEqual(['10 AM–12 PM', '12 PM–2 PM', '2 PM–4 PM', '4 PM–6 PM']);
  });

  it("drops today's slots that have already started", () => {
    const days = buildWeek(makeForecast(D1), TUE_1330); // 1:30 PM in Toronto
    expect(days[0].slots.map((s) => s.start)).toEqual([14, 16]);
    expect(days[1].slots).toHaveLength(4);
  });

  it('uses Toronto time, not UTC, to decide what "today" is', () => {
    // 10:30 PM on Dec 1 in Toronto is already Dec 2 in UTC. "Today" must still be Dec 1, with nothing left.
    const days = buildWeek(makeForecast(D1), TUE_2230_TORONTO);
    expect(days[0].date).toBe(D1);
    expect(days[0].label).toBe('Today');
    expect(days[0].slots).toEqual([]);
    expect(days[0].note).toBe('No showing slots left today.');
  });

  it('ignores days in a stale cache that are already in the past', () => {
    const old = makeForecast('2026-11-28'); // Nov 28 → Dec 4
    const days = buildWeek(old, TUE_9AM);
    expect(days[0].date).toBe(D1);
    expect(days.at(-1)!.date).toBe('2026-12-04');
  });

  it('summarises each day from the daytime hours and picks the worst weather as the headline', () => {
    const f = makeForecast(D1, (d, h) => (d === D1 && h === 15 ? { code: 95, pop: 70, temp: 22, feels: 22 } : undefined));
    const day = buildWeek(f, TUE_9AM)[0];
    expect(day.condition?.label).toBe('Thunderstorms');
    expect(day.tempMax).toBe(22);
    expect(day.tempMin).toBe(18);
    expect(day.popMax).toBe(70);
  });

  it('ranks the days: best slot first, then the average, then the earlier date', () => {
    const f = makeForecast(D1, (d, h) => {
      if (d === '2026-12-02' && h >= 10 && h < 18) return { pop: 90, precip: 2, code: 63 }; // rainy
      if (d === '2026-12-03' && h >= 14 && h < 18) return { pop: 50, precip: 0.6 }; // half decent
      return undefined;
    });
    const days = buildWeek(f, TUE_9AM);
    const rank = (date: string) => days.find((d) => d.date === date)!.rank;
    // Dec 1, 4, 5, 6, 7 have a perfect best slot and a perfect average: tie, so earlier date first.
    // Dec 3 also has a perfect morning slot but a worse average. Dec 2 is rain all day.
    expect(['2026-12-01', '2026-12-04', '2026-12-05', '2026-12-06', '2026-12-07', '2026-12-03', '2026-12-02'].map(rank)).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });
});

describe('rankSlots', () => {
  it('orders every slot best to worst, breaking ties with the sooner slot', () => {
    const f = makeForecast(D1, (d, h) => (d === D1 && h >= 12 && h < 14 ? { pop: 60, precip: 1, code: 61 } : undefined));
    const ranking = rankSlots(buildWeek(f, TUE_9AM));
    expect(ranking).toHaveLength(28);
    for (let i = 1; i < ranking.length; i++) expect(ranking[i - 1].score).toBeGreaterThanOrEqual(ranking[i].score);
    expect(ranking[0]).toMatchObject({ date: D1, start: 10, score: 100 }); // ties: earliest first
    const worst = ranking.at(-1)!;
    expect(worst).toMatchObject({ date: D1, start: 12 });
  });
});

describe('slotLabel', () => {
  it('formats noon and midday correctly', () => {
    expect(slotLabel(10)).toBe('10 AM–12 PM');
    expect(slotLabel(12)).toBe('12 PM–2 PM');
    expect(slotLabel(16)).toBe('4 PM–6 PM');
  });
});
