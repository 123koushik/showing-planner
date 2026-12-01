export interface City {
  slug: string;
  name: string;
  lat: number;
  lon: number;
}

// Hard-coded centre-of-city coordinates (allowed by the brief) — no geocoding call needed.
export const CITIES: readonly City[] = [
  { slug: 'brampton', name: 'Brampton', lat: 43.7315, lon: -79.7624 },
  { slug: 'mississauga', name: 'Mississauga', lat: 43.589, lon: -79.6441 },
  { slug: 'toronto', name: 'Toronto', lat: 43.6532, lon: -79.3832 },
  { slug: 'vaughan', name: 'Vaughan', lat: 43.8361, lon: -79.4983 },
  { slug: 'oakville', name: 'Oakville', lat: 43.4675, lon: -79.6877 },
  { slug: 'milton', name: 'Milton', lat: 43.5183, lon: -79.8774 },
];

export const CITY_SLUGS = CITIES.map((c) => c.slug) as [string, ...string[]];

export function findCity(slug: string | null | undefined): City | undefined {
  return CITIES.find((c) => c.slug === slug);
}
