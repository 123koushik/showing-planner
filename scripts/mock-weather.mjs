// Local stand-in for Open-Meteo, for demos and offline testing:
//   node scripts/mock-weather.mjs            -> serves on :4010
//   OPEN_METEO_URL=http://127.0.0.1:4010 npm run dev
// Day 2 is rainy, day 4 is windy, the rest are mild. Dates are generated from "today" in Toronto.
import http from 'node:http';

const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto' }).format(new Date());
const add = (d, n) => { const x = new Date(`${d}T12:00:00Z`); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };

function build() {
  const h = { time: [], temperature_2m: [], apparent_temperature: [], precipitation_probability: [], precipitation: [], weather_code: [], wind_speed_10m: [], wind_gusts_10m: [], cloud_cover: [], is_day: [] };
  for (let d = 0; d < 7; d++) for (let hr = 0; hr < 24; hr++) {
    const rainy = d === 2 && hr >= 9 && hr < 17, windy = d === 4;
    h.time.push(`${add(today, d)}T${String(hr).padStart(2, '0')}:00`);
    h.temperature_2m.push(6 + d); h.apparent_temperature.push(3 + d - (windy ? 4 : 0));
    h.precipitation_probability.push(rainy ? 85 : 5); h.precipitation.push(rainy ? 1.4 : 0);
    h.weather_code.push(rainy ? 63 : 2); h.wind_speed_10m.push(windy ? 35 : 10); h.wind_gusts_10m.push(windy ? 62 : 18);
    h.cloud_cover.push(rainy ? 100 : 40); h.is_day.push(hr >= 7 && hr < 17 ? 1 : 0);
  }
  return { latitude: 43.65, longitude: -79.38, timezone: 'America/Toronto', hourly: h };
}
http.createServer((req, res) => { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(build())); }).listen(4010, () => console.log('mock weather on :4010'));
