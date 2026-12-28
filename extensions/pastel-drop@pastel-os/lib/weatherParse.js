// Open-Meteo response → what the weather card and tab show. Codes and icons follow Caelestia's Icons.qml.
const ICONS = {0: 'clear_day', 1: 'clear_day', 2: 'partly_cloudy_day', 3: 'cloud', 45: 'foggy', 48: 'foggy',
    71: 'cloudy_snowing', 73: 'cloudy_snowing', 75: 'snowing_heavy', 77: 'cloudy_snowing', 85: 'cloudy_snowing', 86: 'snowing_heavy',
    95: 'thunderstorm', 96: 'thunderstorm', 99: 'thunderstorm'};
const TEXT = {0: 'Clear', 1: 'Mostly clear', 2: 'Partly cloudy', 3: 'Overcast', 45: 'Fog', 48: 'Fog', 51: 'Drizzle', 53: 'Drizzle', 55: 'Drizzle',
    56: 'Freezing drizzle', 57: 'Freezing drizzle', 61: 'Light rain', 63: 'Rain', 65: 'Heavy rain', 66: 'Freezing rain', 67: 'Freezing rain',
    71: 'Light snow', 73: 'Snow', 75: 'Heavy snow', 77: 'Snow grains', 80: 'Light showers', 81: 'Showers', 82: 'Heavy showers',
    85: 'Snow showers', 86: 'Snow showers', 95: 'Thunderstorm', 96: 'Thunderstorm with hail', 99: 'Thunderstorm with hail'};

export const weatherIcon = (code, day = true) => {
    const icon = ICONS[code] ?? (code >= 51 && code <= 82 ? 'rainy' : 'cloud');
    return !day && icon === 'clear_day' ? 'bedtime' : icon;
};

export function parseForecast(j) {
    const c = j?.current, d = j?.daily;
    if (!c || !Number.isFinite(c.temperature_2m)) return null;
    return {
        temp: c.temperature_2m, feels: c.apparent_temperature, humidity: c.relative_humidity_2m, wind: c.wind_speed_10m,
        icon: weatherIcon(c.weather_code, c.is_day !== 0), text: TEXT[c.weather_code] ?? 'Unknown',
        sunrise: d?.sunrise?.[0] ?? '', sunset: d?.sunset?.[0] ?? '',
        days: (d?.time ?? []).map((date, i) => ({date, icon: weatherIcon(d.weather_code?.[i]),
            max: d.temperature_2m_max?.[i], min: d.temperature_2m_min?.[i]})),
    };
}
