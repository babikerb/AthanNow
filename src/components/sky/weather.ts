// The weather outside, for the sky: how cloudy, whether it's raining or snowing or foggy, and the
// wind. From MET Norway's free forecast (api.met.no, CC BY 4.0: credited in Settings), the hour now,
// kept for half an hour. Where the phone is goes out rounded to about a kilometre, and nothing else.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useState } from 'react';
import { AppState } from 'react-native';

import { weatherFrom, type SkyWeather } from './weatherParse';

export { weatherFrom, type SkyWeather };

const KEY = 'skyWeather.v1';
const FRESH_MS = 30 * 60000;
// Coming back to the app, rain comes and goes quicker than that: ask again after ten minutes.
const RESUME_MS = 10 * 60000;
const URL = 'https://api.met.no/weatherapi/locationforecast/2.0/compact';
// MET Norway asks every app to name itself.
const AGENT = 'AthanNow/5.0 github.com/babikerb/AthanNow';

type Cached = { at: number; lat: number; lon: number; weather: SkyWeather };

const round = (v: number) => Math.round(v * 100) / 100;

async function fetchWeather(lat: number, lon: number): Promise<SkyWeather | null> {
  const res = await fetch(`${URL}?lat=${lat}&lon=${lon}`, { headers: { 'User-Agent': AGENT, Accept: 'application/json' } });
  if (!res.ok) return null;
  return weatherFrom(await res.json());
}

/**
 * The weather where the phone is, or null (turned off, offline, or not yet known). Asks again every
 * half hour while the app is open, and on coming back to it after ten minutes or more.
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
    const refresh = async (freshMs = FRESH_MS) => {
      try {
        const raw = await AsyncStorage.getItem(KEY);
        const cached: Cached | null = raw ? JSON.parse(raw) : null;
        const near = cached && Math.abs(cached.lat - lat) < 0.05 && Math.abs(cached.lon - lon) < 0.05;
        if (near && live) setWeather(cached.weather);
        if (near && Date.now() - cached.at < freshMs) return;
        const fresh = await fetchWeather(lat, lon);
        if (!fresh || !live) return;
        setWeather(fresh);
        await AsyncStorage.setItem(KEY, JSON.stringify({ at: Date.now(), lat, lon, weather: fresh } satisfies Cached));
      } catch {
        // Offline or the service is down: the sky goes on as it is.
      }
    };
    refresh();
    const timer = setInterval(() => refresh(), FRESH_MS);
    const sub = AppState.addEventListener('change', (s) => s === 'active' && refresh(RESUME_MS));
    return () => {
      live = false;
      clearInterval(timer);
      sub.remove();
    };
  }, [enabled, lat, lon]);
  return weather;
}
