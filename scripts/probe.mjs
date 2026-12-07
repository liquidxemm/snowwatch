// Records Open-Meteo responses for two area pages (test fixtures).
import { readFile, writeFile } from "node:fs/promises";
globalThis.document = {}; globalThis.matchMedia = () => ({ matches: false });
const { fetchWeather, fetchPlan, fetchHistory } = await import("../snow.js");
const { AREAS, areaCams } = await import("../areas.js");
const rec = {};
const keyOf = u => { const x = new URL(u), p = x.searchParams; return [x.host + x.pathname, p.get("latitude"), p.get("models") || "", p.get("daily") || "", p.get("hourly") || "", p.get("current") || ""].join("|"); };
const recFetch = async u => { const r = await fetch(u); const body = await r.text(); rec[keyOf(u)] = { status: r.status, body }; console.log(r.status, keyOf(u).slice(0, 100)); return new Response(body, { status: r.status }); };
const { cams } = JSON.parse(await readFile("cams.json", "utf8"));
for (const id of ["soelden", "cortina"]) {
  const sub = areaCams(AREAS.find(a => a.id === id), cams).slice(0, 12);
  for (const fn of [() => fetchWeather(sub, recFetch), () => fetchPlan(sub, 7, recFetch)]) { try { await fn(); } catch (e) { console.log("FAIL", e.message); } await new Promise(r => setTimeout(r, 1500)); }
  const mid = sub.slice().sort((x, y) => Math.abs(x.elev - 2200) - Math.abs(y.elev - 2200))[0];
  try { await fetchHistory(mid, 7, recFetch); } catch (e) { console.log("FAIL", e.message); }
}
await writeFile("fixtures.json", JSON.stringify(rec));
