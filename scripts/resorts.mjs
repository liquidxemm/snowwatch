// Weekend destinations: measured snow depth from DWD weather stations (hourly reports, opendata.dwd.de)
// and lift / slope / trail status from the operators' own public sources (Intermaps feeds, OK-Bergbahnen,
// Zugspitze, their status pages). Published as resorts.json on the data branch; none of these send CORS headers.
// Also the DWD forecast for every destination (every 3 h), so the page needs no weather call of its own.
// Usage: node scripts/resorts.mjs <output resorts.json> [<previous resorts.json>]
import { readFile, writeFile } from "node:fs/promises";
import { fetchWeekend } from "../destinations.js";

const [outPath = "resorts.json", prevPath = "prev-resorts.json"] = process.argv.slice(2);
const prev = await (async () => { try { return JSON.parse(await readFile(prevPath, "utf8")); } catch { return null; } })();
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

// ---------- lifts ----------
const UA = { headers: { "User-Agent": "snowwatch (private snow dashboard, github.com/liquidxemm/snowwatch)" } };
const text = async url => { const r = await fetch(url, UA); if (!r.ok) throw new Error(`${r.status} ${url}`); return r.text(); };
const json = async url => JSON.parse(await text(url));
const strip = h => h.replace(/<[^>]+>/g, " ").replace(/&shy;/g, "").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
const count = (items, isOpen) => items.length ? [items.filter(isOpen).length, items.length] : null;
const OPEN = new Set(["open", "open_ungroomed"]);

// Intermaps feed, optionally only the lifts whose name matches
async function intermaps(slug, pick = () => true) {
  const j = await json(`https://winter.intermaps.com/${slug}/data?lang=de`);
  const name = x => x.popup?.title || "";
  const lifts = (j.lifts || []).filter(x => pick(name(x)));
  const slopes = (j.slopes || []).filter(x => pick(name(x)));
  const trails = (j.routes || []).filter(x => /^Loipe/i.test(x.subtitle || x.popup?.subtitle || "") && pick(name(x)));
  return {
    lifts: count(lifts, x => OPEN.has(x.status)), slopes: count(slopes, x => OPEN.has(x.status)),
    trails: trails.some(x => x.status !== "unknown") ? count(trails, x => OPEN.has(x.status)) : null,
    open: lifts.filter(x => OPEN.has(x.status)).map(name).slice(0, 6),
  };
}
async function okb(key) {
  const o = (await json("https://www.ok-bergbahnen.com/api/okb/live/?jz=winter&lang=de"))[key];
  if (!o) throw new Error("okb " + key);
  return { lifts: o.anlagen ? [o.anlagen_offen || 0, o.anlagen] : null, slopes: o.pisten_anzahl ? [o.pisten_offen || 0, o.pisten_anzahl] : null,
    snowTop: num(String(o.schnee_piste ?? "")), info: o.info ? strip(o.info).slice(0, 220) : null };
}
async function zugspitze(area) {
  const h = await text("https://zugspitze.de/en/Service-information/Facilities");
  const lab = id => { const m = h.match(new RegExp(`id="${id}"[\\s\\S]{0,300}?(\\d+) of (\\d+) open`)); return m ? [+m[1], +m[2]] : null; };
  return { lifts: lab(`${area}-lifts`), slopes: lab(`${area}-slopes`) };
}
// Wasserkuppe and Hoherodskopf: same CMS, cards with attraction-open / -closed / -maybe; winter items only
async function arena(url) {
  const h = await text(url);
  const items = [...h.matchAll(/attraction-list-item-inner[^"]*attraction-(open|closed|maybe)[\s\S]*?attraction-list-item-headline[^>]*>([\s\S]*?)<\/h2>[\s\S]*?href="([^"]*)"/g)]
    .map(m => ({ st: m[1], name: strip(m[2]), href: m[3] })).filter(x => !/sommer/i.test(x.href));
  const lifts = items.filter(x => /lift|bahn|hang/i.test(x.name) && !/bob|coaster/i.test(x.name));
  return { lifts: count(lifts, x => x.st === "open"), open: lifts.filter(x => x.st === "open").map(x => x.name) };
}
async function wurmberg() {
  const h = await text("https://www.wurmberg-seilbahn.de/uebersicht-lifte-pisten.html");
  const row = n => { const m = h.match(new RegExp(`<td>${n}</td><td>(\\d+)</td><td>(\\d+)</td>`)); return m ? [+m[2], +m[1]] : null; };
  return { lifts: row("Lifte"), slopes: row("Pisten") };
}
async function oberjoch() {
  const h = await text("https://www.bergbahnen-hindelang-oberjoch.de/status/");
  const box = cls => { const m = h.match(new RegExp(`status-box ${cls}[\\s\\S]*?</ul>`)); return m ? [...m[0].matchAll(/status-icon (\w+)/g)].map(x => x[1]) : []; };
  return { lifts: count(box("lifts"), s => s === "open"), slopes: count(box("skiruns"), s => s === "open") };
}
async function ochsenkopf() {
  const h = await text("https://www.ochsenkopf.info/aktuelles-vom-ochsenkopf/");
  const rows = [...h.matchAll(/class="row (open|closed)[^"]*">[\s\S]*?class="name"><span>([^<]+)<\/span>[\s\S]*?class="text">([\s\S]*?)<\/div>/g)].map(m => ({ st: m[1], name: strip(m[2]), note: strip(m[3]) }));
  const lifts = rows.filter(x => /bahn|lift/i.test(x.name) && !/coaster|rodel/i.test(x.name));
  return { lifts: count(lifts, x => x.st === "open"), info: lifts.find(x => x.note && x.note.length > 12)?.note.slice(0, 160) || null };
}
async function oberhofLoipen() {
  const h = await text("https://www.loipenportal.de/thueringerwald");
  const tr = [...h.matchAll(/data-zid="1702"[^>]*data-status="(\d)"[^>]*data-lastset="([^"]*)"/g)].map(m => ({ st: m[1], set: m[2] }));
  return { trails: count(tr, x => x.st === "1"), trailsKnown: tr.filter(x => x.set).length };
}

const LIFTS = {
  rhoen: () => arena("https://www.ski-und-rodelarena-wasserkuppe.de/infos/oeffnungszeiten/"),
  vogelsberg: () => arena("https://www.ski-und-rodelarena-hoherodskopf.de/infos/oeffnungszeiten/"),
  winterberg: () => intermaps("winterberg"),
  feldberg: () => intermaps("feldberg"),
  oberhof: oberhofLoipen,
  ochsenkopf,
  oberjoch,
  balderschwang: () => intermaps("hoernerdoerfer", n => /^[A-FK] /.test(n) && /schelpen|schwarzenberg|gelbhanse|höfle|schwabenhof/i.test(n)),
  wurmberg,
  oberstdorf: async () => {
    const [f, n] = await Promise.all([okb("fellhorn"), okb("nebelhorn")]);
    const add = (a, b) => a || b ? [(a?.[0] || 0) + (b?.[0] || 0), (a?.[1] || 0) + (b?.[1] || 0)] : null;
    return { lifts: add(f.lifts, n.lifts), slopes: add(f.slopes, n.slopes), snowTop: Math.max(f.snowTop || 0, n.snowTop || 0) || null, info: f.info };
  },
  kleinwalsertal: () => okb("ifen"),
  damuels: () => intermaps("damuels_mellau_faschina"),
  garmisch: () => zugspitze("garmisch-classic"),
  zugspitze: () => zugspitze("zugspitze"),
  arber: () => intermaps("arber"),
};
const lifts = {};
for (const [id, fn] of Object.entries(LIFTS)) {
  try { lifts[id] = { ...(await fn()), t: Date.now() }; console.log("lifts", id, JSON.stringify(lifts[id]).slice(0, 160)); }
  catch (e) { console.log("lifts", id, "failed", e.message); }
}


// ---------- weekend forecast ----------
let wx = prev?.wx, wxAt = prev?.wxAt || 0;
if (!wx || Date.now() - wxAt > 3 * 3600e3) {
  try { wx = await fetchWeekend(); wxAt = Date.now(); console.log("forecast", wx.length, "places, snow depth at", wx.filter(p => p.byDay.some(d => d.depth != null)).length); }
  catch (e) { console.log("forecast failed", e.message); }
}

await writeFile(outPath, JSON.stringify({ updated: Date.now(), dwd, lifts, wx, wxAt }) + "\n");
