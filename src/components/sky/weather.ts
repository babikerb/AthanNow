// The weather outside, for the sky: how cloudy, whether it's raining or snowing or foggy, and the
// wind. From MET Norway's free forecast (api.met.no, CC BY 4.0: credited in Settings), the hour now,
// kept for half an hour. Where the phone is goes out rounded to about a kilometre, and nothing else.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useState } from 'react';
import { AppState } from 'react-native';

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

const KEY = 'skyWeather.v1';
const FRESH_MS = 30 * 60000;
const URL = 'https://api.met.no/weatherapi/locationforecast/2.0/compact';
// MET Norway asks every app to name itself.
const AGENT = 'AthanNow/5.0 github.com/babikerb/AthanNow';

type Cached = { at: number; lat: number; lon: number; weather: SkyWeather };

const round = (v: number) => Math.round(v * 100) / 100;

/** What the forecast's own words for the hour say is falling, and how hard. */
function fallOf(symbol: string, mm: number): Pick<SkyWeather, 'fall' | 'fallLevel'> {
  const snow = /snow|sleet/.test(symbol);
  const rain = /rain|showers|drizzle/.test(symbol) || (!snow && mm > 0.1);
  if (!snow && !rain) return { fall: 'none', fallLevel: 0 };
  const level = /heavy/.test(symbol) ? 1 : /light/.test(symbol) ? 0.35 : Math.min(1, Math.max(0.5, mm / 4));
  return { fall: snow ? 'snow' : 'rain', fallLevel: level };
}

export function weatherFrom(json: any, now = Date.now()): SkyWeather | null {
  const series: any[] = json?.properties?.timeseries;
  if (!Array.isArray(series) || !series.length) return null;
  // The hour we're in: the last entry that has begun.
  let entry = series[0];
  for (const e of series) {
    if (Date.parse(e.time) <= now) entry = e;
    else break;
  }
  const d = entry?.data?.instant?.details ?? {};
  const next = entry?.data?.next_1_hours;
  const symbol: string = next?.summary?.symbol_code ?? '';
  const mm: number = next?.details?.precipitation_amount ?? 0;
  const towards = (((d.wind_from_direction ?? 270) + 180) % 360) * (Math.PI / 180);
  return {
    cloud: Math.min(1, Math.max(0, (d.cloud_area_fraction ?? 0) / 100)),
    ...fallOf(symbol, mm),
    fog: symbol.startsWith('fog') ? 1 : 0,
    wind: d.wind_speed ?? 0,
    windEast: Math.sin(towards),
  };
}

async function fetchWeather(lat: number, lon: number): Promise<SkyWeather | null> {
  const res = await fetch(`${URL}?lat=${lat}&lon=${lon}`, { headers: { 'User-Agent': AGENT, Accept: 'application/json' } });
  if (!res.ok) return null;
  return weatherFrom(await res.json());
}

/**
 * The weather where the phone is, or null (turned off, offline, or not yet known). Asks again every
 * half hour while the app is open, and on coming back to it.
 */
export function useSkyWeather(latitude: number | undefined, longitude: number | undefined, enabled: boolean): SkyWeather | null {
  const [weather, setWeather] = useState<SkyWeather | null>(null);
  const lat = latitude == null ? null : round(latitude);
  const lon = longitude == null ? null : round(longitude);
  useEffect(() => {
    if (!enabled || lat == null || lon == null) {
      setWeather(null);
      return;
    }
    let live = true;
    const refresh = async () => {
      try {
        const raw = await AsyncStorage.getItem(KEY);
        const cached: Cached | null = raw ? JSON.parse(raw) : null;
        const near = cached && Math.abs(cached.lat - lat) < 0.05 && Math.abs(cached.lon - lon) < 0.05;
        if (near && live) setWeather(cached.weather);
        if (near && Date.now() - cached.at < FRESH_MS) return;
        const fresh = await fetchWeather(lat, lon);
        if (!fresh || !live) return;
        setWeather(fresh);
        await AsyncStorage.setItem(KEY, JSON.stringify({ at: Date.now(), lat, lon, weather: fresh } satisfies Cached));
      } catch {
        // Offline or the service is down: the sky goes on as it is.
      }
    };
    refresh();
    const timer = setInterval(refresh, FRESH_MS);
    const sub = AppState.addEventListener('change', (s) => s === 'active' && refresh());
    return () => {
      live = false;
      clearInterval(timer);
      sub.remove();
    };
  }, [enabled, lat, lon]);
  return weather;
}
