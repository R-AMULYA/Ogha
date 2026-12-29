import { defineTool } from '@flue/runtime';
import * as v from 'valibot';
import { fail, ok, type ToolFailure } from './result.ts';

const GEOCODE_URL = 'https://geocoding-api.open-meteo.com/v1/search';
const FORECAST_URL = 'https://api.open-meteo.com/v1/forecast';
const TIMEOUT_MS = 8000;
const MAX_PLACES = 10;
const MAX_CANDIDATES = 5;

const WEATHER_CODES: Record<number, string> = {
    0: 'clear sky',
    1: 'mainly clear',
    2: 'partly cloudy',
    3: 'overcast',
    45: 'fog',
    48: 'depositing rime fog',
    51: 'light drizzle',
    53: 'moderate drizzle',
    55: 'dense drizzle',
    61: 'slight rain',
    63: 'moderate rain',
    65: 'heavy rain',
    71: 'slight snow',
    73: 'moderate snow',
    75: 'heavy snow',
    80: 'slight rain showers',
    81: 'moderate rain showers',
    82: 'violent rain showers',
    95: 'thunderstorm',
    96: 'thunderstorm with slight hail',
    99: 'thunderstorm with heavy hail',
};

type Json = Record<string, any>;
type Fetched = { data: Json } | { failure: ToolFailure };

function describeCode(code: unknown): string {
    if (typeof code === 'number' && code in WEATHER_CODES) return WEATHER_CODES[code];
    return `weather code ${code}`;
}

function clampDays(value: unknown): number {
    const n = Number(value ?? 0);
    if (!Number.isFinite(n)) return 0;
    return Math.max(0, Math.min(Math.trunc(n), 2));
}

function parseLocation(location: string): { city: string; hints: string[] } {
    const [city = '', ...hints] = location
        .split(',')
        .map((part) => part.trim())
        .filter(Boolean);
    return { city, hints };
}

function matchesHints(place: Json, hints: string[]): boolean {
    const fields = [place.admin1, place.admin2, place.country, place.country_code]
        .filter((field): field is string => typeof field === 'string')
        .map((field) => field.toLowerCase());
    return hints.every((hint) => fields.includes(hint.toLowerCase()));
}

function describePlace(place: Json): string {
    return [place.name, place.admin1, place.country].filter(Boolean).join(', ');
}

async function fetchJson(
    url: string,
    params: Record<string, string | number>,
    what: string,
    abortSignal?: AbortSignal,
): Promise<Fetched> {
    const target = new URL(url);
    for (const [key, value] of Object.entries(params)) {
        target.searchParams.set(key, String(value));
    }

    const timeout = AbortSignal.timeout(TIMEOUT_MS);
    const signal = abortSignal ? AbortSignal.any([abortSignal, timeout]) : timeout;

    let res: Response;
    try {
        res = await fetch(target, { signal });
    } catch (e) {
        if (timeout.aborted) {
            return { failure: { error: 'timeout', message: `The weather service timed out while ${what}.` } };
        }
        return {
            failure: {
                error: 'upstream_error',
                message: `Weather service failed while ${what}: ${(e as Error).message}`,
            },
        };
    }

    if (!res.ok) {
        return {
            failure: {
                error: 'upstream_error',
                message: `Weather service returned status ${res.status} while ${what}.`,
            },
        };
    }

    let data: unknown;
    try {
        data = await res.json();
    } catch {
        return {
            failure: {
                error: 'bad_response',
                message: `Weather service returned an unreadable response while ${what}.`,
            },
        };
    }

    if (typeof data !== 'object' || data === null || Array.isArray(data)) {
        return {
            failure: {
                error: 'bad_response',
                message: `Weather service returned an unexpected response while ${what}.`,
            },
        };
    }

    return { data: data as Json };
}

export const getWeather = defineTool({
    name: 'get_weather',
    description:
        'Get current conditions or a short-term (0-2 day) forecast for a specific place. ' +
        'Use this whenever the user asks about temperature, rain, forecast, or general weather ' +
        'conditions for a named location. Do not use this for historical weather or long-range forecasts.',
    input: v.object({
        location: v.pipe(
            v.string(),
            v.description(
                "A city name, followed by state and/or country separated by commas, e.g. 'Panji, Goa' or " +
                "'Hyderabad, India'. Include the state or country whenever you know it. Use full names, not abbreviations.",
            ),
        ),
        days_ahead: v.optional(
            v.pipe(
                v.number(),
                v.description('0 for current conditions/today, 1 for tomorrow, 2 for the day after. Defaults to 0.'),
            ),
        ),
    }),
    async run({ data, context }) {
        const location = data.location.trim();
        const { city, hints } = parseLocation(location);
        if (!city) {
            return fail({
                error: 'bad_arguments',
                message: 'No location was given. Ask the user which place they mean.',
            });
        }

        const daysAhead = clampDays(data.days_ahead);

        const geo = await fetchJson(
            GEOCODE_URL,
            { name: city, count: MAX_PLACES, language: 'en' },
            'looking up the location',
            context.abortSignal,
        );
        if ('failure' in geo) return fail(geo.failure);

        const results = geo.data.results;
        if (!Array.isArray(results) || results.length === 0) {
            return fail({
                error: 'city_not_found',
                query: location,
                message:
                    `No location found matching '${location}'. Ask the user to confirm the spelling ` +
                    'or be more specific (e.g. include the country or state).',
            });
        }

        const places = results as Json[];
        const place = places.find((candidate) => matchesHints(candidate, hints));
        if (!place) {
            return fail({
                error: 'city_not_found',
                query: location,
                candidates: places.slice(0, MAX_CANDIDATES).map(describePlace),
                message:
                    `No match for '${location}' in that region. Retry with one of the candidates ` +
                    'if it is clearly the intended place, otherwise ask the user.',
            });
        }

        const latitude = place.latitude;
        const longitude = place.longitude;
        if (latitude == null || longitude == null) {
            return fail({
                error: 'bad_response',
                message: 'Weather service returned a location without coordinates.',
            });
        }

        const resolvedName = describePlace(place);

        const forecast = await fetchJson(
            FORECAST_URL,
            {
                latitude,
                longitude,
                current: 'temperature_2m,precipitation,weather_code,wind_speed_10m',
                daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max',
                forecast_days: 3,
                timezone: 'auto',
            },
            'fetching the forecast',
            context.abortSignal,
        );
        if ('failure' in forecast) return fail(forecast.failure);

        if (daysAhead === 0) {
            const current = (forecast.data.current ?? {}) as Json;
            if (Object.keys(current).length === 0) {
                return fail({ error: 'empty_result', message: 'Weather service returned no current conditions.' });
            }
            return ok({
                location: resolvedName,
                when: 'now',
                temperature_c: current.temperature_2m,
                condition: describeCode(current.weather_code),
                precipitation_mm: current.precipitation,
                wind_speed_kmh: current.wind_speed_10m,
            });
        }

        const daily = (forecast.data.daily ?? {}) as Json;
        const pick = (key: string): unknown => (Array.isArray(daily[key]) ? daily[key][daysAhead] : undefined);

        const when = pick('time');
        const tempMax = pick('temperature_2m_max');
        const tempMin = pick('temperature_2m_min');
        const code = pick('weather_code');
        const chance = pick('precipitation_probability_max');

        if ([when, tempMax, tempMin, code, chance].some((value) => value === undefined)) {
            return fail({ error: 'empty_result', message: 'Weather service returned no forecast for that day.' });
        }

        return ok({
            location: resolvedName,
            when,
            temp_max_c: tempMax,
            temp_min_c: tempMin,
            condition: describeCode(code),
            precipitation_chance_pct: chance,
        });
    },
});