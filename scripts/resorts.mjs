// Weekend destinations: measured snow depth from DWD weather stations (hourly reports, opendata.dwd.de),
// published as resorts.json on the data branch. DWD sends no CORS headers, so this runs in the Action.
// Usage: node scripts/resorts.mjs <output resorts.json>
import { writeFile } from "node:fs/promises";

const [outPath = "resorts.json"] = process.argv.slice(2);
// WMO id, name and height of the stations next to the weekend destinations
export const DWD_STATIONS = {
  10635: ["Kleiner Feldberg (Taunus)", 805], 10534: ["Hoherodskopf", 743], 10544: ["Wasserkuppe", 921],
  10815: ["Freudenstadt", 797], 10427: ["Kahler Asten", 839], 10908: ["Feldberg (Schwarzwald)", 1486],
  10552: ["Schmücke", 937], 10686: ["Wunsiedel", 622], 10453: ["Brocken", 1142], 10452: ["Braunlage", 607],
  10948: ["Oberstdorf", 810], 10963: ["Garmisch-Partenkirchen", 719], 10791: ["Großer Arber", 1446],
};

const num = s => (s == null || s === "---" || s === "" ? null : +s.replace(",", "."));
const when = (d, t) => { const [dd, mm, yy] = d.split("."); return Date.parse(`20${yy}-${mm}-${dd}T${t}:00Z`); };

const dwd = {};
for (const [id, [name, elev]] of Object.entries(DWD_STATIONS)) {
  try {
    const r = await fetch(`https://opendata.dwd.de/weather/weather_reports/poi/${id}-BEOB.csv`);
    if (!r.ok) throw new Error(r.status);
    const rows = (await r.text()).trim().split("\n").map(l => l.split(";"));
    const head = rows[2], col = n => head.indexOf(n);
    const cHs = col("Schneehoehe"), cNew = col("Neuschneehoehe"), cT = col("Temperatur (2m)");
    const obs = rows.slice(3).map(x => ({ t: when(x[0], x[1]), hs: num(x[cHs]), nw: num(x[cNew]), temp: num(x[cT]) })).filter(o => o.t);
    const last = obs.find(o => o.hs != null);                       // newest first
    if (!last) { console.log(id, name, "no snow depth"); continue; }
    const dayAgo = obs.find(o => o.hs != null && o.t <= last.t - 22 * 3600e3);
    const nw = obs.find(o => o.nw != null);
    dwd[id] = {
      name, elev, hs: last.hs, t: last.t, d24: dayAgo ? last.hs - dayAgo.hs : null,
      newSnow: nw && last.t - nw.t < 30 * 3600e3 ? nw.nw : null, temp: obs.find(o => o.temp != null)?.temp ?? null,
    };
    console.log(id, name, `${last.hs} cm`);
  } catch (e) { console.log(id, name, "failed", e.message); }
}
await writeFile(outPath, JSON.stringify({ updated: Date.now(), dwd }) + "\n");
