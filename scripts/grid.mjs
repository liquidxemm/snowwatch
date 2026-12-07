// Snow map: new snow for the next 3 days and today's snow depth on a regular grid over the Alps,
// from the DWD models (ICON-D2 2.2 km for the first two days, ICON-EU after). Rebuilt every 12 hours,
// published as grid.json on the data branch; the map draws it as a smooth field.
// Usage: node scripts/grid.mjs <previous grid.json> <output grid.json>
import { readFile, writeFile } from "node:fs/promises";

const [prevPath = "prev-grid.json", outPath = "grid.json"] = process.argv.slice(2);
const prev = await (async () => { try { return JSON.parse(await readFile(prevPath, "utf8")); } catch { return null; } })();
if (prev && Date.now() - prev.updated < 12 * 3600e3 && !process.env.FORCE) {
  await writeFile(outPath, JSON.stringify(prev) + "\n");
  console.log("grid.json is recent, kept");
  process.exit(0);
}

const BOX = { lat0: 45.6, lat1: 48.15, lon0: 5.7, lon1: 16.2 }, STEP = 0.15;
const ny = Math.round((BOX.lat1 - BOX.lat0) / STEP) + 1, nx = Math.round((BOX.lon1 - BOX.lon0) / STEP) + 1;
const pts = [];
for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) pts.push([+(BOX.lat0 + j * STEP).toFixed(3), +(BOX.lon0 + i * STEP).toFixed(3)]);

const get = async url => {
  for (let k = 1; ; k++) {
    try { const r = await fetch(url, { headers: { "User-Agent": "snowwatch (github.com/liquidxemm/snowwatch)" } }); if (!r.ok) throw new Error(`${r.status}`); return r.json(); }
    catch (e) { if (k >= 4) throw e; await new Promise(res => setTimeout(res, (String(e.message) === "429" ? 65000 : 5000) * k)); }
  }
};

const snow = [], depth = [], elev = [];
let days = null;
// Open-Meteo counts every point × model as one call (limit about 600 a minute): 50 points every 12 s
for (let a = 0; a < pts.length; a += 50) {
  const part = pts.slice(a, a + 50);
  const q = new URLSearchParams({
    latitude: part.map(p => p[0]).join(","), longitude: part.map(p => p[1]).join(","),
    daily: "snowfall_sum", hourly: "snow_depth", models: "icon_d2,icon_eu", forecast_days: "3", timezone: "Europe/Vienna",
  });
  const j = await get("https://api.open-meteo.com/v1/forecast?" + q);
  for (const w of Array.isArray(j) ? j : [j]) {
    const d = w.daily, h = w.hourly;
    days ||= d.time;
    // ICON-D2 where it reaches (its own domain, 2 days), ICON-EU otherwise
    snow.push(d.time.map((_, k) => Math.round((d.snowfall_sum_icon_d2?.[k] ?? d.snowfall_sum_icon_eu?.[k] ?? 0) * 10) / 10));
    const noon = h.time.findIndex(t => t.endsWith("T12:00"));
    const sd = h.snow_depth_icon_d2?.[noon] ?? h.snow_depth_icon_eu?.[noon];
    depth.push(sd == null ? null : Math.round(sd * 100));
    elev.push(Math.round(w.elevation));
  }
  if (a + 50 < pts.length) await new Promise(res => setTimeout(res, 12000));
}

const out = { updated: Date.now(), model: "DWD ICON-D2 (2,2 km, 2 Tage), danach ICON-EU", box: BOX, step: STEP, nx, ny, days, snow, depth, elev };
await writeFile(outPath, JSON.stringify(out) + "\n");
console.log(`grid.json: ${nx}×${ny} = ${pts.length} points, max 72 h ${Math.max(...snow.map(s => s.reduce((a, v) => a + v, 0))).toFixed(0)} cm`);
