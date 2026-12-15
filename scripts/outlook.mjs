// Long-range outlook: teleconnections (ENSO, polar vortex, AO, NAO), 5-week ensemble, seasonal forecast and
// 30-year climatology per region of the watchlist. Published as outlook.json on the data branch.
// Climatology is expensive and does not change, so it is kept from the previous file once computed.
// Usage: node scripts/outlook.mjs <previous outlook.json> <output outlook.json> [<previous climate.json> <output climate.json>]
// climate.json holds the daily weather of 29 winters (Oct–May, 1991/92–2019/20) per region for the snowpack scenarios.
import { readFile, writeFile } from "node:fs/promises";

const [prevPath = "prev-outlook.json", outPath = "outlook.json", prevClimatePath = "prev-climate.json", climatePath = "climate.json"] = process.argv.slice(2);
const root = new URL("../", import.meta.url);
const readJson = async (p, d) => { try { return JSON.parse(await readFile(p, "utf8")); } catch { return d; } };
const UA = { headers: { "User-Agent": "snowwatch (github.com/liquidxemm/snowwatch)" } };
const get = async (url, as = "json") => {
  for (let k = 1; ; k++) {
    try { const r = await fetch(url, UA); if (!r.ok) throw new Error(`${r.status} ${url.slice(0, 90)}`); return as === "json" ? r.json() : r.text(); }
    catch (e) { if (k >= 3) throw e; await new Promise(res => setTimeout(res, 4000 * k)); }
  }
};
const round = (v, d = 1) => (v == null || Number.isNaN(v) ? null : Math.round(v * 10 ** d) / 10 ** d);
const mean = a => { a = a.filter(v => v != null); return a.length ? a.reduce((s, v) => s + v, 0) / a.length : null; };
const quant = (a, q) => { a = a.filter(v => v != null).sort((x, y) => x - y); return a.length ? a[Math.min(a.length - 1, Math.floor(q * a.length))] : null; };

const prev = await readJson(prevPath, {});
const prevWinters = (await readJson(prevClimatePath, {})).regions || {};
// Everything here changes slowly: rebuild at most every 6 hours (or when regions are still missing their climatology)
const complete = prev.climatology && prev.cams && prev.seasonalHigh && prev.regions && prev.regions.every(r => prev.climatology[r.id] && prevWinters[r.id]);
if (prev.updated && Date.now() - prev.updated < 6 * 3600e3 && complete && !process.env.FORCE) {
  await writeFile(outPath, JSON.stringify(prev) + "\n");
  await writeFile(climatePath, JSON.stringify({ regions: prevWinters }) + "\n");
  console.log("outlook.json is recent, kept");
  process.exit(0);
}
const { cams: catalog } = await readJson(new URL("cams.json", root), { cams: [] });
const watch = (await readJson(new URL("watchlist.json", root), [])).map(id => catalog.find(c => c.id === id)).filter(Boolean);

// Regions: ski areas of the watchlist. Each cam belongs to the nearest one; forecasts are for 2000 m (mid-mountain).
const REGIONS = [
  { id: "arlberg", name: "Arlberg (Lech, Zürs)", lat: 47.20, lon: 10.15 },
  { id: "oetztal", name: "Ötztal und Pitztal", lat: 46.87, lon: 10.85 },
  { id: "stubai-tux", name: "Stubai und Zillertal", lat: 47.05, lon: 11.45 },
  { id: "tauern", name: "Hohe Tauern (Kaprun, Mölltal, Großglockner)", lat: 47.08, lon: 12.85 },
  { id: "suedtirol", name: "Südtirol (Ridnaun, Schnals)", lat: 46.88, lon: 11.25 },
  { id: "zugspitze", name: "Zugspitze und Wetterstein", lat: 47.41, lon: 10.98 },
  { id: "saastal", name: "Saastal (Saas-Fee)", lat: 46.10, lon: 7.95 },
  { id: "oberland", name: "Berner Oberland (Jungfrau)", lat: 46.56, lon: 7.95 },
  { id: "dolomiten", name: "Dolomiten (Cortina)", lat: 46.53, lon: 12.10 },
];
const ELEV = 2000;
const km = (a, b) => Math.hypot((a.lat - b.lat) * 111, (a.lon - b.lon) * 76);
const camRegion = Object.fromEntries(watch.map(c => [c.id, REGIONS.slice().sort((x, y) => km(c, x) - km(c, y))[0].id]));
const regions = REGIONS.filter(r => Object.values(camRegion).includes(r.id));
const out = { updated: Date.now(), elev: ELEV, camRegion, regions: regions.map(({ id, name, lat, lon }) => ({ id, name, lat, lon })) };

// ---------- ENSO (Oceanic Niño Index, 3-month running mean of Niño-3.4 anomalies) ----------
try {
  const rows = (await get("https://www.cpc.ncep.noaa.gov/data/indices/oni.ascii.txt", "text")).trim().split("\n").slice(1)
    .map(l => l.trim().split(/\s+/)).map(([seas, yr, total, anom]) => ({ seas, yr: +yr, anom: +anom }));
  const last = rows.slice(-12);
  out.enso = { latest: last[last.length - 1], history: last };
} catch (e) { console.warn("ENSO:", e.message); out.enso = prev.enso; }

// ---------- AO / NAO: observed (last 60 days) and GEFS ensemble forecast (15 days) ----------
async function index(name, obsUrl, fcUrl, col) {
  const obs = (await get(obsUrl, "text")).trim().split("\n").slice(-60).map(l => l.split(","))
    .filter(x => x.length >= 4 && !isNaN(+x[3])).map(([y, m, d, v]) => ({ d: `${y}-${m.padStart(2, "0")}-${d.padStart(2, "0")}`, v: round(+v, 2) }));
  const lines = (await get(fcUrl, "text")).trim().split("\n"), head = lines[0].split(","), iv = head.indexOf(col), it = head.indexOf("time"), ivt = head.indexOf("valid_time");
  const recs = lines.slice(1).map(l => l.split(",")).map(x => ({ init: x[it], valid: x[ivt], v: +x[iv] }));
  const lastInit = recs.reduce((m, r) => (r.init > m ? r.init : m), "");
  const byDay = {};
  for (const r of recs) if (r.init === lastInit) (byDay[r.valid] ||= []).push(r.v);
  const fc = Object.keys(byDay).sort().map(d => ({ d, mean: round(mean(byDay[d]), 2), lo: round(quant(byDay[d], .1), 2), hi: round(quant(byDay[d], .9), 2) }));
  return { name, obs, init: lastInit, fc };
}
try {
  out.ao = await index("AO", "https://ftp.cpc.ncep.noaa.gov/cwlinks/norm.daily.ao.cdas.z1000.19500101_current.csv",
    "https://ftp.cpc.ncep.noaa.gov/cwlinks/norm.daily.ao.gefs.z1000.120days.csv", "ao_index");
} catch (e) { console.warn("AO:", e.message); out.ao = prev.ao; }
try {
  out.nao = await index("NAO", "https://ftp.cpc.ncep.noaa.gov/cwlinks/norm.daily.nao.cdas.z500.19500101_current.csv",
    "https://ftp.cpc.ncep.noaa.gov/cwlinks/norm.daily.nao.gefs.z500.120days.csv", "nao_index");
} catch (e) { console.warn("NAO:", e.message); out.nao = prev.nao; }

// ---------- Polar vortex: zonal-mean zonal wind at 60°N, 10 hPa (GFS, 16 days). Below 0 = sudden stratospheric warming ----------
try {
  const lons = Array.from({ length: 24 }, (_, i) => -180 + i * 15);
  const q = new URLSearchParams({
    latitude: lons.map(() => 60).join(","), longitude: lons.join(","),
    hourly: "wind_speed_10hPa,wind_direction_10hPa", forecast_days: "16", past_days: "10", wind_speed_unit: "ms", timezone: "GMT",
  });
  const j = await get("https://api.open-meteo.com/v1/gfs?" + q);
  const pts = Array.isArray(j) ? j : [j], times = pts[0].hourly.time;
  const daily = {};
  times.forEach((t, i) => {
    if (!t.endsWith("12:00")) return;
    // u = westerly component; meteorological direction is where the wind comes from
    const u = mean(pts.map(p => { const s = p.hourly.wind_speed_10hPa[i], d = p.hourly.wind_direction_10hPa[i]; return s == null ? null : -s * Math.sin(d * Math.PI / 180); }));
    daily[t.slice(0, 10)] = round(u, 1);
  });
  out.vortex = { level: "10 hPa", lat: 60, days: Object.entries(daily).map(([d, u]) => ({ d, u })), today: new Date().toISOString().slice(0, 10) };
} catch (e) { console.warn("vortex:", e.message); out.vortex = prev.vortex; }

// ---------- Climatology 1991–2020 (ERA5) per region, by day of year (±7-day window). Kept once computed ----------
const prevClim = prev.climatology || {};
out.climatology = {};
const winters = {};
let fetches = 0;   // the 30-year request is heavy: at most 3 regions per run, the rest follow in later runs
for (const r of regions) {
  if (prevClim[r.id] && prevWinters[r.id]) { out.climatology[r.id] = prevClim[r.id]; winters[r.id] = prevWinters[r.id]; continue; }
  if (prevClim[r.id]) out.climatology[r.id] = prevClim[r.id];
  if (prevWinters[r.id]) winters[r.id] = prevWinters[r.id];
  if (fetches >= 3) continue;
  fetches++;
  try {
    const q = new URLSearchParams({ latitude: r.lat, longitude: r.lon, elevation: ELEV, start_date: "1991-01-01", end_date: "2020-12-31",
      daily: "snowfall_sum,temperature_2m_max,temperature_2m_min", timezone: "Europe/Vienna" });
    const d = (await get("https://archive-api.open-meteo.com/v1/archive?" + q)).daily;
    const doy = s => { const t = Date.parse(s + "T00:00:00Z"); return Math.floor((t - Date.parse(s.slice(0, 4) + "-01-01T00:00:00Z")) / 864e5); };
    const buckets = Array.from({ length: 366 }, () => ({ snow: [], tmax: [], tmin: [] }));
    d.time.forEach((t, i) => { const b = buckets[Math.min(365, doy(t))]; b.snow.push(d.snowfall_sum[i] || 0); b.tmax.push(d.temperature_2m_max[i]); b.tmin.push(d.temperature_2m_min[i]); });
    const days = [];
    for (let k = 0; k < 366; k++) {
      const w = []; for (let o = -7; o <= 7; o++) w.push(buckets[(k + o + 366) % 366]);
      const snow = w.flatMap(b => b.snow), tmax = w.flatMap(b => b.tmax), tmin = w.flatMap(b => b.tmin);
      days.push([round(mean(snow), 2), round(snow.filter(v => v >= 10).length / snow.length, 3), round(mean(tmax)), round(mean(tmin)), round(tmax.filter(v => v > 2).length / tmax.length, 3)]);
    }
    // [mean daily snowfall cm, share of days with 10 cm+, mean max °C, mean min °C, share of days above +2 °C]
    out.climatology[r.id] = { fields: ["snow", "p10", "tmax", "tmin", "pthaw"], days };
    // daily weather of each winter, 1 Oct – 31 May, for the snowpack scenarios in the trip check
    const idx = new Map(d.time.map((t, i) => [t, i]));
    const ws = [];
    for (let y = 1991; y <= 2019; y++) {
      const snow = [], tmean = [];
      for (let t = Date.parse(`${y}-10-01T00:00:00Z`); t <= Date.parse(`${y + 1}-05-31T00:00:00Z`); t += 864e5) {
        const i = idx.get(new Date(t).toISOString().slice(0, 10));
        snow.push(i == null ? 0 : round(d.snowfall_sum[i] || 0)); tmean.push(i == null ? null : round((d.temperature_2m_max[i] + d.temperature_2m_min[i]) / 2));
      }
      ws.push({ y, snow, tmean });
    }
    winters[r.id] = { start: "10-01", winters: ws };
    await new Promise(res => setTimeout(res, 3000));
  } catch (e) { console.warn("climatology", r.id, e.message); }
}

// ---------- Ensemble, 5 weeks (GFS 0.5°, 31 members, 35 days): weekly new snow median and chances ----------
out.ensemble = {};
for (const r of regions) {
  try {
    const q = new URLSearchParams({ latitude: r.lat, longitude: r.lon, elevation: ELEV, daily: "snowfall_sum,temperature_2m_mean", models: "gfs05", forecast_days: "35", timezone: "Europe/Vienna" });
    const d = (await get("https://ensemble-api.open-meteo.com/v1/ensemble?" + q)).daily;
    const members = Object.keys(d).filter(k => k.startsWith("snowfall_sum")).map(k => d[k]);
    const tmembers = Object.keys(d).filter(k => k.startsWith("temperature_2m_mean")).map(k => d[k]);
    const weeks = [];
    for (let w = 0; w * 7 < d.time.length; w++) {
      const a = w * 7, b = Math.min(d.time.length, a + 7);
      if (!tmembers.some(m => m.slice(a, b).some(v => v != null))) break;   // beyond the model's range
      const sums = members.map(m => m.slice(a, b).reduce((s, v) => s + (v || 0), 0));
      const temps = tmembers.map(m => mean(m.slice(a, b)));
      weeks.push({ from: d.time[a], to: d.time[b - 1], med: round(quant(sums, .5)), lo: round(quant(sums, .1)), hi: round(quant(sums, .9)),
        p10: round(sums.filter(v => v >= 10).length / sums.length, 2), p30: round(sums.filter(v => v >= 30).length / sums.length, 2), t: round(mean(temps)) });
    }
    out.ensemble[r.id] = { model: "GFS-Ensemble", members: members.length, weeks };
  } catch (e) { console.warn("ensemble", r.id, e.message); if (prev.ensemble?.[r.id]) out.ensemble[r.id] = prev.ensemble[r.id]; }
}

// ---------- Glacier height: seasonal forecast and 1991–2020 mean at the region's highest watched cam ----------
// The APIs only correct temperature for elevation, snowfall stays the grid value (identical at 2000 and
// 3500 m). So snow is derived here from precipitation and the height-corrected daily mean temperature,
// the same way for the forecast and for the climatology, so the two compare like for like.
const snowShare = t => t == null ? 0 : t <= 0.5 ? 1 : t >= 2.5 ? 0 : (2.5 - t) / 2;
const SNOW_PER_MM = 0.7;   // cm of snow per mm of water, as Open-Meteo uses
const highOf = r => { const e = Math.max(0, ...watch.filter(c => camRegion[c.id] === r.id).map(c => c.elev)); return e >= 2800 ? Math.floor(e / 100) * 100 : null; };
const prevHigh = prev.climatologyHigh || {};
out.climatologyHigh = {};
let highFetches = 0;
for (const r of regions) {
  const elev = highOf(r); if (!elev) continue;
  if (prevHigh[r.id]?.elev === elev) { out.climatologyHigh[r.id] = prevHigh[r.id]; continue; }
  if (highFetches >= 4) continue;   // heavy 30-year request: four regions per run
  highFetches++;
  try {
    const q = new URLSearchParams({ latitude: r.lat, longitude: r.lon, elevation: elev, start_date: "1991-01-01", end_date: "2020-12-31",
      daily: "precipitation_sum,temperature_2m_mean", timezone: "Europe/Vienna" });
    const d = (await get("https://archive-api.open-meteo.com/v1/archive?" + q)).daily;
    const snow = Array(12).fill(0), temp = Array(12).fill(0), n = Array(12).fill(0);
    d.time.forEach((t, i) => { const m = +t.slice(5, 7) - 1, tm = d.temperature_2m_mean[i]; if (tm == null) return;
      snow[m] += (d.precipitation_sum[i] || 0) * snowShare(tm) * SNOW_PER_MM; temp[m] += tm; n[m]++; });
    // per month: mean snowfall over a 30.4-day month (cm) and mean temperature
    out.climatologyHigh[r.id] = { elev, months: snow.map((s, m) => [round(s / n[m] * 30.4), round(temp[m] / n[m])]) };
    await new Promise(res => setTimeout(res, 3000));
  } catch (e) { console.warn("climatology high", r.id, e.message); if (prevHigh[r.id]) out.climatologyHigh[r.id] = prevHigh[r.id]; }
}
out.seasonalHigh = {};
for (const r of regions) {
  const elev = highOf(r); if (!elev) continue;
  try {
    const q = new URLSearchParams({ latitude: r.lat, longitude: r.lon, elevation: elev, daily: "precipitation_sum,temperature_2m_mean", forecast_days: "183", timezone: "Europe/Vienna" });
    const d = (await get("https://seasonal-api.open-meteo.com/v1/seasonal?" + q)).daily;
    const pk = Object.keys(d).filter(k => /^precipitation_sum_member/.test(k)), members = pk.map(k => [d[k], d[k.replace("precipitation_sum", "temperature_2m_mean")]]).filter(([, t]) => t);
    const months = {};
    d.time.forEach((t, i) => { (months[t.slice(0, 7)] ||= []).push(i); });
    const clim = out.climatologyHigh[r.id], res = [];
    for (const [m, idx] of Object.entries(months)) {
      if (idx.length < 20) continue;
      const snow = members.map(([p, t]) => idx.reduce((a, i) => a + (p[i] || 0) * snowShare(t[i]) * SNOW_PER_MM, 0) * 30.4 / idx.length);
      const temp = members.map(([, t]) => mean(idx.map(i => t[i])));
      const c = clim?.months[+m.slice(5, 7) - 1], sMed = quant(snow, .5), tMean = mean(temp);
      res.push({ month: m, snow: round(sMed), snowLo: round(quant(snow, .2)), snowHi: round(quant(snow, .8)), temp: round(tMean),
        climSnow: c ? c[0] : null, climTemp: c ? c[1] : null, snowPct: c && c[0] ? Math.round(sMed / c[0] * 100) : null, tempAnom: c ? round(tMean - c[1]) : null });
    }
    out.seasonalHigh[r.id] = { model: "CFSv2", members: members.length, elev, months: res };
  } catch (e) { console.warn("seasonal high", r.id, e.message); if (prev.seasonalHigh?.[r.id]) out.seasonalHigh[r.id] = prev.seasonalHigh[r.id]; }
}

// ---------- Per cam, 10 to 30 days: ensemble new snow at the cam's height ----------
// ECMWF (51 members, ~15 days) and GFS (31 members, ~35 days) pooled while both run, then GFS alone.
// For the overview's 10/14/21/30-day views: daily median and the 10-90 % range of each horizon's total.
out.cams = {};
for (const c of watch) {
  try {
    const q = new URLSearchParams({ latitude: c.lat, longitude: c.lon, elevation: c.elev, daily: "snowfall_sum", models: "ecmwf_ifs025,gfs05", forecast_days: "35", timezone: "Europe/Berlin" });
    const d = (await get("https://ensemble-api.open-meteo.com/v1/ensemble?" + q)).daily;
    const keys = Object.keys(d).filter(k => k.startsWith("snowfall_sum"));
    const ec = keys.filter(k => k.includes("ecmwf")).map(k => d[k]), gf = keys.filter(k => !k.includes("ecmwf")).map(k => d[k]);
    const lastOf = ms => Math.max(-1, ...ms.map(m => m.findLastIndex(v => v != null)));
    const ecEnd = lastOf(ec) + 1, gfEnd = lastOf(gf) + 1;
    const pool = i => [...(i < ecEnd ? ec : []), ...(i < gfEnd ? gf : [])].map(m => m[i]).filter(v => v != null);
    const n = Math.max(ecEnd, gfEnd), med = [];
    for (let i = 0; i < n; i++) med.push(round(quant(pool(i), .5)));
    const tot = {};
    for (const h of [10, 14, 21, 30]) {
      if (h > n) continue;
      const ms = [...(h <= ecEnd ? ec : []), ...(h <= gfEnd ? gf : [])];
      if (!ms.length) continue;
      const sums = ms.map(m => m.slice(0, h).reduce((s, v) => s + (v || 0), 0));
      // weekly blocks as medians of each run's block total (summing daily medians would undercount showery weeks)
      const weeks = [];
      for (let a = 0; a < h; a += 7) weeks.push(round(quant(ms.map(m => m.slice(a, Math.min(h, a + 7)).reduce((s, v) => s + (v || 0), 0)), .5)));
      tot[h] = { med: round(quant(sums, .5)), lo: round(quant(sums, .1)), hi: round(quant(sums, .9)), members: ms.length, weeks };
    }
    out.cams[c.id] = { from: d.time[0], med, tot, ecDays: ecEnd, gfDays: gfEnd };
  } catch (e) { console.warn("cam ensemble", c.id, e.message); if (prev.cams?.[c.id]) out.cams[c.id] = prev.cams[c.id]; }
  await new Promise(r => setTimeout(r, 1500));
}

// ---------- Seasonal (CFSv2 members, up to ~6 months): monthly new snow and temperature vs. climatology ----------
out.seasonal = {};
for (const r of regions) {
  try {
    const q = new URLSearchParams({ latitude: r.lat, longitude: r.lon, elevation: ELEV, daily: "snowfall_sum,temperature_2m_mean", forecast_days: "183", timezone: "Europe/Vienna" });
    const d = (await get("https://seasonal-api.open-meteo.com/v1/seasonal?" + q)).daily;
    const sm = Object.keys(d).filter(k => /^snowfall_sum_member/.test(k)).map(k => d[k]);
    const tm = Object.keys(d).filter(k => /^temperature_2m_mean_member/.test(k)).map(k => d[k]);
    const months = {};
    d.time.forEach((t, i) => { const m = t.slice(0, 7); (months[m] ||= []).push(i); });
    const clim = out.climatology[r.id];
    const res = [];
    for (const [m, idx] of Object.entries(months)) {
      if (idx.length < 20) continue;
      const snow = sm.map(s => idx.reduce((a, i) => a + (s[i] || 0), 0)), temp = tm.map(s => mean(idx.map(i => s[i])));
      let cs = null, ct = null;
      if (clim) {
        const doys = idx.map(i => Math.floor((Date.parse(d.time[i] + "T00:00:00Z") - Date.parse(d.time[i].slice(0, 4) + "-01-01T00:00:00Z")) / 864e5));
        cs = doys.reduce((a, k) => a + clim.days[k][0], 0) * 30.4 / idx.length;
        ct = mean(doys.map(k => (clim.days[k][2] + clim.days[k][3]) / 2));
      }
      const sMed = quant(snow, .5), tMean = mean(temp);
      res.push({ month: m, snow: round(sMed), snowLo: round(quant(snow, .2)), snowHi: round(quant(snow, .8)), temp: round(tMean),
        climSnow: round(cs), climTemp: round(ct), snowPct: cs ? Math.round(sMed * 30.4 / idx.length / cs * 100) : null, tempAnom: ct != null ? round(tMean - ct) : null });
    }
    out.seasonal[r.id] = { model: "CFSv2", members: sm.length, months: res };
  } catch (e) { console.warn("seasonal", r.id, e.message); if (prev.seasonal?.[r.id]) out.seasonal[r.id] = prev.seasonal[r.id]; }
}

await writeFile(outPath, JSON.stringify(out) + "\n");
await writeFile(climatePath, JSON.stringify({ regions: winters }) + "\n");
console.log(`outlook.json: ENSO ${out.enso?.latest?.anom}, AO ${out.ao?.fc?.at(-1)?.mean}, vortex ${out.vortex?.days?.at(-1)?.u} m/s, ` +
  `${Object.keys(out.climatology).length} climatologies, ${Object.keys(out.ensemble).length} ensembles, ${Object.keys(out.seasonal).length} seasonal`);
