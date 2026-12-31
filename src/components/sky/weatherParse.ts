// Reading MET Norway's compact forecast (api.met.no) into the sky's weather: kept apart from the
// fetching and caching in weather.ts so it runs anywhere (the tests read sample forecasts with it).

export interface SkyWeather {
  /** 0 clear to 1 overcast. */
  cloud: number;
  /** Falling now: none, rain or snow, and how hard (0 to 1). */
  fall: 'none' | 'rain' | 'snow';
  fallLevel: number;
  /** 0 to 1. */
  fog: number;
  /** Metres a second, and the way it blows toward (east positive), -1 to 1. */
  wind: number;
  windEast: number;
}

/** What the forecast's own words for the hour say is falling, and how hard. */
function fallOf(symbol: string, mm: number, wetBefore: boolean, cloud: number): Pick<SkyWeather, 'fall' | 'fallLevel'> {
  const snow = /snow|sleet/.test(symbol);
  // Any rain the hour is forecast to bring, or its words for rain; or rain the hour before under a
  // sky still this overcast (the forecast is often an hour behind a shower that's still going).
  const rain = !snow && (mm > 0 || /rain|showers|drizzle/.test(symbol) || (wetBefore && cloud > 0.8));
  if (!snow && !rain) return { fall: 'none', fallLevel: 0 };
  const level = /heavy/.test(symbol) ? 1 : /light/.test(symbol) || mm < 0.5 ? 0.35 : Math.min(1, Math.max(0.5, mm / 4));
  return { fall: snow ? 'snow' : 'rain', fallLevel: level };
}

const wetOf = (e: any) => {
  const next = e?.data?.next_1_hours;
  return (next?.details?.precipitation_amount ?? 0) > 0 || /rain|showers|drizzle|sleet/.test(next?.summary?.symbol_code ?? '');
};

export function weatherFrom(json: any, now = Date.now()): SkyWeather | null {
  const series: any[] = json?.properties?.timeseries;
  if (!Array.isArray(series) || !series.length) return null;
  // The hour we're in: the last entry that has begun (and the one before it).
  let at = 0;
  series.forEach((e, i) => {
    if (Date.parse(e.time) <= now) at = i;
  });
  const entry = series[at];
  const d = entry?.data?.instant?.details ?? {};
  const next = entry?.data?.next_1_hours;
  const symbol: string = next?.summary?.symbol_code ?? '';
  const mm: number = next?.details?.precipitation_amount ?? 0;
  const cloud = Math.min(1, Math.max(0, (d.cloud_area_fraction ?? 0) / 100));
  const towards = (((d.wind_from_direction ?? 270) + 180) % 360) * (Math.PI / 180);
  return {
    cloud,
    ...fallOf(symbol, mm, at > 0 && wetOf(series[at - 1]), cloud),
    fog: symbol.startsWith('fog') ? 1 : 0,
    wind: d.wind_speed ?? 0,
    windEast: Math.sin(towards),
  };
}
