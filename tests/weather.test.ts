import assert from 'node:assert/strict';
import { test } from 'node:test';

import { weatherFrom } from '../src/components/sky/weatherParse.ts';

// A slice of MET Norway's compact forecast, as it comes back.
const hour = (time: string, cloud: number, symbol: string, mm: number) => ({
  time,
  data: {
    instant: { details: { cloud_area_fraction: cloud, wind_speed: 3, wind_from_direction: 270 } },
    next_1_hours: { summary: { symbol_code: symbol }, details: { precipitation_amount: mm } },
  },
});
const forecast = (...series: ReturnType<typeof hour>[]) => ({ properties: { timeseries: series } });
const at = Date.parse('2026-12-31T10:20:00Z');

test('a little rain in the hour counts as light rain, whatever the symbol says', () => {
  const w = weatherFrom(forecast(hour('2026-12-31T10:00:00Z', 95, 'cloudy', 0.05)), at)!;
  assert.equal(w.fall, 'rain');
  assert.equal(w.fallLevel, 0.35);
  assert.equal(w.cloud, 0.95);
});

test('the symbol alone is enough, and heavy rain is heavy', () => {
  assert.equal(weatherFrom(forecast(hour('2026-12-31T10:00:00Z', 80, 'lightrainshowers_night', 0)), at)!.fall, 'rain');
  const heavy = weatherFrom(forecast(hour('2026-12-31T10:00:00Z', 100, 'heavyrain', 6)), at)!;
  assert.deepEqual([heavy.fall, heavy.fallLevel], ['rain', 1]);
});

test('rain the hour before under a still overcast sky keeps falling', () => {
  const series = forecast(hour('2026-12-31T09:00:00Z', 100, 'rain', 1.2), hour('2026-12-31T10:00:00Z', 90, 'cloudy', 0), hour('2026-12-31T11:00:00Z', 40, 'partlycloudy_day', 0));
  assert.equal(weatherFrom(series, at)!.fall, 'rain');
  // Once the sky opens up, it has stopped.
  const opened = forecast(hour('2026-12-31T09:00:00Z', 100, 'rain', 1.2), hour('2026-12-31T10:00:00Z', 60, 'partlycloudy_day', 0));
  assert.equal(weatherFrom(opened, at)!.fall, 'none');
});

test('a dry clear hour, snow, and nothing to read', () => {
  assert.equal(weatherFrom(forecast(hour('2026-12-31T10:00:00Z', 5, 'clearsky_night', 0)), at)!.fall, 'none');
  assert.equal(weatherFrom(forecast(hour('2026-12-31T10:00:00Z', 100, 'lightsnow', 0.3)), at)!.fall, 'snow');
  assert.equal(weatherFrom({}, at), null);
});
