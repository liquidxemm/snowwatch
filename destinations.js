// Weekend destinations from Darmstadt and their DWD ICON forecast (icon_seamless via Open-Meteo).
// Shared by the weekend page (browser) and scripts/resorts.mjs (GitHub Action, which precomputes the forecast).
export const HOME = { name: "Darmstadt", lat: 49.87, lon: 8.65 };
// h: driving hours from Darmstadt without traffic (rough); elev: height the forecast is computed for;
// can: what the place offers (ski = lifts, nordic = cross-country trails, sled = sledging and winter hikes); snowmaking: lifts with snow cannons; popular: crowd magnets
export const DEST = [
  { id: "taunus", dwd: 10635, name: "Großer Feldberg", where: "Taunus", lat: 50.232, lon: 8.457, elev: 850, h: .75, can: ["sled", "nordic"] },
  { id: "vogelsberg", dwd: 10534, name: "Hoherodskopf", where: "Vogelsberg", lat: 50.508, lon: 9.226, elev: 750, h: 1.25, can: ["ski", "nordic", "sled"], small: true },
  { id: "rhoen", popular: true, dwd: 10544, name: "Wasserkuppe", where: "Rhön", lat: 50.498, lon: 9.938, elev: 900, h: 1.75, can: ["ski", "nordic", "sled"], small: true },
  { id: "nordschwarzwald", dwd: 10815, name: "Mehliskopf und Ruhestein", where: "Nordschwarzwald", lat: 48.6, lon: 8.21, elev: 1000, h: 2, can: ["ski", "nordic", "sled"], small: true, snowmaking: true },
  { id: "winterberg", popular: true, dwd: 10427, name: "Winterberg", where: "Sauerland", lat: 51.19, lon: 8.52, elev: 750, h: 2.75, can: ["ski", "nordic", "sled"], snowmaking: true },
  { id: "feldberg", popular: true, dwd: 10908, name: "Feldberg", where: "Hochschwarzwald", lat: 47.866, lon: 8.004, elev: 1300, h: 2.75, can: ["ski", "nordic", "sled"], snowmaking: true },
  { id: "oberhof", dwd: 10552, name: "Oberhof", where: "Thüringer Wald", lat: 50.705, lon: 10.73, elev: 820, h: 2.75, can: ["nordic", "sled"] },
  { id: "ochsenkopf", dwd: 10686, name: "Ochsenkopf", where: "Fichtelgebirge", lat: 50.031, lon: 11.808, elev: 950, h: 3, can: ["ski", "nordic", "sled"], small: true, snowmaking: true },
  { id: "oberjoch", dwd: 10948, name: "Oberjoch", where: "Allgäu", lat: 47.515, lon: 10.41, elev: 1300, h: 3.5, can: ["ski", "nordic", "sled"], snowmaking: true },
  { id: "balderschwang", dwd: 10948, name: "Balderschwang", where: "Allgäu", lat: 47.47, lon: 10.1, elev: 1300, h: 3.75, can: ["ski", "nordic", "sled"], snowmaking: true },
  { id: "wurmberg", dwd: 10453, name: "Wurmberg", where: "Harz", lat: 51.757, lon: 10.62, elev: 900, h: 3.5, can: ["ski", "nordic", "sled"], snowmaking: true },
  { id: "oberstdorf", popular: true, dwd: 10948, name: "Fellhorn, Kanzelwand, Nebelhorn", where: "Oberstdorf", lat: 47.37, lon: 10.27, elev: 1700, h: 3.75, can: ["ski", "nordic", "sled"], snowmaking: true },
  { id: "kleinwalsertal", dwd: 10948, name: "Ifen", where: "Kleinwalsertal", lat: 47.34, lon: 10.12, elev: 1700, h: 4, can: ["ski", "sled"], snowmaking: true },
  { id: "damuels", name: "Damüls-Mellau", where: "Bregenzerwald", lat: 47.29, lon: 9.89, elev: 1700, h: 4, can: ["ski", "sled"], snowmaking: true },
  { id: "garmisch", popular: true, dwd: 10963, name: "Garmisch-Classic", where: "Werdenfels", lat: 47.46, lon: 11.06, elev: 1500, h: 4, can: ["ski", "nordic", "sled"], snowmaking: true },
  { id: "zugspitze", name: "Zugspitzplatt", where: "Wetterstein", lat: 47.41, lon: 10.98, elev: 2400, h: 4.25, can: ["ski"] },
  { id: "arber", dwd: 10791, name: "Großer Arber", where: "Bayerischer Wald", lat: 49.113, lon: 13.135, elev: 1250, h: 4, can: ["ski", "nordic", "sled"], snowmaking: true },
];
export const DAILY = ["snowfall_sum", "rain_sum", "sunshine_duration", "temperature_2m_max", "temperature_2m_min", "wind_gusts_10m_max"];

export async function fetchWeekend(fetchImpl = fetch) {
  const pts = [HOME, ...DEST];
  const q = new URLSearchParams({
    latitude: pts.map(p => p.lat).join(","), longitude: pts.map(p => p.lon).join(","), elevation: pts.map(p => p.elev ?? "nan").join(","),
    daily: DAILY.join(","), hourly: "snow_depth", models: "icon_seamless", past_days: "3", forecast_days: "7", timezone: "Europe/Berlin",
  });
  const r = await fetchImpl("https://api.open-meteo.com/v1/forecast?" + q);
  if (!r.ok) throw new Error(r.status);
  const j = await r.json();
  return (Array.isArray(j) ? j : [j]).map(w => {
    const d = w.daily, h = w.hourly, get = (k, i) => d[k]?.[i] ?? d[k + "_icon_seamless"]?.[i] ?? null;
    const depth = h.snow_depth || h.snow_depth_icon_seamless || [];
    return {
      days: d.time,
      byDay: d.time.map((t, i) => {
        const noon = h.time.indexOf(t + "T12:00");
        return {
          d: t, snow: get("snowfall_sum", i) ?? 0, rain: get("rain_sum", i) ?? 0, sun: (get("sunshine_duration", i) ?? 0) / 3600,
          tmax: get("temperature_2m_max", i), tmin: get("temperature_2m_min", i), gust: get("wind_gusts_10m_max", i) ?? 0,
          depth: noon >= 0 && depth[noon] != null ? depth[noon] * 100 : null,
        };
      }),
    };
  });
}
