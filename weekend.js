// Weekend trips ("Wochenende"): where to go from Darmstadt this Saturday or Sunday, not too far, and for what.
// DWD ICON forecast (icon_seamless via Open-Meteo) at each destination's typical height: snow depth, new snow,
// rain, sun, wind. From that an activity (skiing, cross-country, sledging, winter hike, sun above the fog),
// a crowd estimate (weekend, school holidays nearby, fresh snow plus sun) and a ranking with travel time.
import { $, esc, f0, fmtWd, fmtDM, dayKey, store, cached, DAY } from "./util.js?v=mxd9u0oo";
import { loadHolidays } from "./vacation.js?v=mxd9u0oo";
import { areaOfCam } from "./areas.js?v=mxd9u0oo";

const HOME = { name: "Darmstadt", lat: 49.87, lon: 8.65 };
// h: driving hours from Darmstadt without traffic (rough); elev: height the forecast is computed for;
// can: what the place offers (ski = lifts, nordic = cross-country trails, sled = sledging and winter hikes); snowmaking: lifts with snow cannons
const DEST = [
  { id: "taunus", dwd: 10635, name: "Großer Feldberg", where: "Taunus", lat: 50.232, lon: 8.457, elev: 850, h: .75, can: ["sled", "nordic"] },
  { id: "vogelsberg", dwd: 10534, name: "Hoherodskopf", where: "Vogelsberg", lat: 50.508, lon: 9.226, elev: 750, h: 1.25, can: ["ski", "nordic", "sled"], small: true },
  { id: "rhoen", dwd: 10544, name: "Wasserkuppe", where: "Rhön", lat: 50.498, lon: 9.938, elev: 900, h: 1.75, can: ["ski", "nordic", "sled"], small: true },
  { id: "nordschwarzwald", dwd: 10815, name: "Mehliskopf und Ruhestein", where: "Nordschwarzwald", lat: 48.6, lon: 8.21, elev: 1000, h: 2, can: ["ski", "nordic", "sled"], small: true, snowmaking: true },
  { id: "winterberg", dwd: 10427, name: "Winterberg", where: "Sauerland", lat: 51.19, lon: 8.52, elev: 750, h: 2.75, can: ["ski", "nordic", "sled"], snowmaking: true },
  { id: "feldberg", dwd: 10908, name: "Feldberg", where: "Hochschwarzwald", lat: 47.866, lon: 8.004, elev: 1300, h: 2.75, can: ["ski", "nordic", "sled"], snowmaking: true },
  { id: "oberhof", dwd: 10552, name: "Oberhof", where: "Thüringer Wald", lat: 50.705, lon: 10.73, elev: 820, h: 2.75, can: ["nordic", "sled"] },
  { id: "ochsenkopf", dwd: 10686, name: "Ochsenkopf", where: "Fichtelgebirge", lat: 50.031, lon: 11.808, elev: 950, h: 3, can: ["ski", "nordic", "sled"], small: true, snowmaking: true },
  { id: "oberjoch", dwd: 10948, name: "Oberjoch", where: "Allgäu", lat: 47.515, lon: 10.41, elev: 1300, h: 3.5, can: ["ski", "nordic", "sled"], snowmaking: true },
  { id: "balderschwang", dwd: 10948, name: "Balderschwang", where: "Allgäu", lat: 47.47, lon: 10.1, elev: 1300, h: 3.75, can: ["ski", "nordic", "sled"], snowmaking: true },
  { id: "wurmberg", dwd: 10453, name: "Wurmberg", where: "Harz", lat: 51.757, lon: 10.62, elev: 900, h: 3.5, can: ["ski", "nordic", "sled"], snowmaking: true },
  { id: "oberstdorf", dwd: 10948, name: "Fellhorn, Kanzelwand, Nebelhorn", where: "Oberstdorf", lat: 47.37, lon: 10.27, elev: 1700, h: 3.75, can: ["ski", "nordic", "sled"], snowmaking: true },
  { id: "kleinwalsertal", dwd: 10948, name: "Ifen", where: "Kleinwalsertal", lat: 47.34, lon: 10.12, elev: 1700, h: 4, can: ["ski", "sled"], snowmaking: true },
  { id: "damuels", name: "Damüls-Mellau", where: "Bregenzerwald", lat: 47.29, lon: 9.89, elev: 1700, h: 4, can: ["ski", "sled"], snowmaking: true },
  { id: "garmisch", dwd: 10963, name: "Garmisch-Classic", where: "Werdenfels", lat: 47.46, lon: 11.06, elev: 1500, h: 4, can: ["ski", "nordic", "sled"], snowmaking: true },
  { id: "zugspitze", name: "Zugspitzplatt", where: "Wetterstein", lat: 47.41, lon: 10.98, elev: 2400, h: 4.25, can: ["ski"] },
  { id: "arber", dwd: 10791, name: "Großer Arber", where: "Bayerischer Wald", lat: 49.113, lon: 13.135, elev: 1250, h: 4, can: ["ski", "nordic", "sled"], snowmaking: true },
];
const RESORTS_URL = "https://raw.githubusercontent.com/liquidxemm/snowwatch/data/resorts.json";
const DAILY = ["snowfall_sum", "rain_sum", "sunshine_duration", "temperature_2m_max", "temperature_2m_min", "wind_gusts_10m_max"];
const NEARBY_STATES = ["HE", "RP", "BW", "BY", "NW"];
const STATE = { HE: "Hessen", RP: "Rheinland-Pfalz", BW: "Baden-Württemberg", BY: "Bayern", NW: "NRW" };
const ACT = {
  ski: { name: "Skifahren", w: 1 }, nordic: { name: "Langlauf", w: .85 }, sled: { name: "Rodeln, Winterwandern", w: .65 },
  sun: { name: "Wandern in der Sonne", w: .45 }, none: { name: "lohnt eher nicht", w: .1 },
};

let opt = { day: null, maxH: store.get("weMaxH", 3) };
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const lbl = d => { const t = Date.parse(d + "T12:00:00Z"); return `${fmtWd(t)} ${fmtDM(t)}`; };
const iso = t => new Date(t).toISOString().slice(0, 10);

// next Saturday and Sunday (today and tomorrow on a weekend)
function weekendDays() {
  const today = dayKey(Date.now()), wd = new Date(today + "T12:00:00Z").getUTCDay();
  const sat = wd === 0 ? iso(Date.parse(today + "T12:00:00Z") - DAY) : iso(Date.parse(today + "T12:00:00Z") + ((6 - wd) % 7) * DAY);
  const sun = iso(Date.parse(sat + "T12:00:00Z") + DAY);
  return (wd === 0 ? [sun] : [sat, sun]);
}

async function fetchWeekend() {
  const pts = [HOME, ...DEST];
  const q = new URLSearchParams({
    latitude: pts.map(p => p.lat).join(","), longitude: pts.map(p => p.lon).join(","), elevation: pts.map(p => p.elev ?? "nan").join(","),
    daily: DAILY.join(","), hourly: "snow_depth", models: "icon_seamless", past_days: "3", forecast_days: "7", timezone: "Europe/Berlin",
  });
  const r = await fetch("https://api.open-meteo.com/v1/forecast?" + q);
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

// what the day is good for, and how good (0–1)
function judge(D, wx, day, home, st, lf) {
  const i = wx.days.indexOf(day); if (i < 0) return null;
  const x = wx.byDay[i], prev = wx.byDay.slice(Math.max(0, i - 3), i);
  const fresh = prev.reduce((s, v) => s + v.snow, 0) + x.snow * .5;
  // measured depth today (DWD station at a similar height) plus what the model adds or melts until the day
  const mod0 = wx.byDay[wx.days.indexOf(dayKey(Date.now()))]?.depth;
  const meas = st && Math.abs(st.elev - D.elev) <= 300 && Date.now() - st.t < 36 * 3600e3 ? st : null;
  const depth = meas && mod0 != null && x.depth != null ? Math.max(0, meas.hs + (x.depth - mod0)) : x.depth ?? 0;
  const cold = prev.concat(x).every(v => v.tmin == null || v.tmin <= -2);
  const thaw = (x.tmax ?? 0) >= 5 || x.rain >= 2;
  const fogHome = home && home.sun < 2 && x.sun >= 4.5;
  const why = [];
  let act = "none";
  const skiMin = D.small ? 40 : 30;
  if (D.can.includes("ski") && (depth >= skiMin || (D.snowmaking && depth >= 15 && cold))) act = "ski";
  else if (D.can.includes("nordic") && depth >= 20) act = "nordic";
  else if (D.can.includes("sled") && depth >= 8) act = "sled";
  else if (x.sun >= 4 && x.rain < 1) act = "sun";
  // what the operators say today: all lifts (or trails) shut counts, fully so for the next two days
  const lead = Math.round((Date.parse(day) - Date.parse(dayKey(Date.now()))) / DAY);
  const liftsShut = lf?.lifts && lf.lifts[1] > 0 && lf.lifts[0] === 0 && Date.now() - lf.t < 36 * 3600e3;
  const trailsShut = lf?.trails && lf.trails[0] === 0 && (lf.trailsKnown ?? 1) > 0;
  let liftPenalty = 0;
  // an opening date the operator announces ("Eröffnung … am 18.12.", "Start … am 11 Dezember")
  const opens = openingDate(lf?.info, day);
  const fresh24 = Date.now() - (lf?.t || 0) < 36 * 3600e3;
  const liftsOpen = lf?.lifts && lf.lifts[0] > 0 && fresh24;
  if (D.can.includes("ski") && liftsOpen && !thaw && act !== "ski" && !(opens && opens > day)) {
    act = "ski"; why.push(depth < skiMin ? "auf Kunstschnee" : "");
  }
  if (act === "ski" && liftsOpen) {
    const frac = lf.lifts[0] / lf.lifts[1];
    if (frac < .3) { liftPenalty = .2 * (1 - frac / .3); why.push(`erst ${lf.lifts[0]} von ${lf.lifts[1]} Liften`); }
  }
  if (act === "ski" && opens && opens > day) {
    act = D.can.includes("nordic") && depth >= 20 ? "nordic" : D.can.includes("sled") && depth >= 8 ? "sled" : x.sun >= 4 && x.rain < 1 ? "sun" : "none";
    why.push(`Lifte öffnen erst am ${fmtDM(Date.parse(opens + "T12:00:00Z"))}`);
  }
  else if (act === "ski" && liftsShut) {
    if (lead <= 2) { act = D.can.includes("nordic") && depth >= 20 && !trailsShut ? "nordic" : D.can.includes("sled") && depth >= 8 ? "sled" : x.sun >= 4 && x.rain < 1 ? "sun" : "none"; why.push("Lifte heute zu"); }
    else { liftPenalty = .25; why.push("heute noch alle Lifte zu"); }
  }
  if (act === "nordic" && trailsShut && lead <= 2) { act = D.can.includes("sled") && depth >= 8 ? "sled" : "none"; why.push("Loipen nicht gespurt"); }
  if (act === "ski" && depth < skiMin && !liftsOpen) why.push("vor allem Kunstschnee");
  // weather quality of the day itself
  let q = .35 + .35 * clamp(x.sun / 7) + (act !== "sun" ? .3 * clamp(fresh / 20) : 0);
  if (act === "ski" || act === "nordic") q += .15 * clamp((depth - 30) / 80);   // a deep base means all runs open, no stones
  if (x.snow >= 10 && x.sun < 2) q -= .15;              // snowing all day: deep but grey
  if (thaw && act !== "sun") { q -= .3; why.push(x.rain >= 2 ? `${f0(x.rain)} mm Regen` : `bis ${f0(x.tmax)} °C, weich`); }
  q -= liftPenalty;
  if (x.gust >= 70) { q -= .2; why.push(`Böen ${f0(x.gust)} km/h`); }
  if (fresh >= 10 && act !== "sun") why.unshift(`${f0(fresh)} cm Neuschnee`);
  if (x.sun >= 5) why.push(`${f0(x.sun)} h Sonne`);
  return { act, q: clamp(q), x, fresh, depth, why: why.filter(Boolean), fogHome, meas };
}

function crowd(D, j, day, hol) {
  const wd = new Date(day + "T12:00:00Z").getUTCDay();
  let v = wd === 6 ? .35 : wd === 0 ? .28 : .1;
  const on = (hol?.crowd?.[day]?.who || []).filter(w => NEARBY_STATES.includes(w));
  v += .06 * on.length;
  if (j.fresh >= 10 && j.x.sun >= 5) v += .3;            // powder plus sun: everyone goes
  else if (j.x.sun >= 6 && j.act !== "none") v += .12;
  if (D.h <= 2 && j.act !== "none") v += .1;             // day trips from Rhein-Main, Stuttgart, Frankfurt
  if (D.small && j.act === "ski") v += .05;               // few lifts, queues build quickly
  v = clamp(v);
  return { v, level: v < .4 ? "Ruhig" : v < .7 ? "Mittel" : "Voll", on };
}

export async function renderWeekend(ctx) {
  const el = $("weOut"), days = weekendDays();
  if (!opt.day || !days.includes(opt.day)) opt.day = days[0];
  $("weDay").innerHTML = days.map(d => `<button data-v="${d}" aria-pressed="${d === opt.day}">${lbl(d)}</button>`).join("");
  [...$("weMaxH").children].forEach(b => b.dataset.v && b.setAttribute("aria-pressed", String(+b.dataset.v === opt.maxH)));
  el.innerHTML = `<p class="note">Hole die DWD-Prognose für ${DEST.length} Ziele …</p>`;
  let wx, hol = null;
  try { wx = await cached("weekend:" + days[0], 60 * 60e3, fetchWeekend); }
  catch { el.innerHTML = `<p class="note">Die Wetterprognose ist gerade nicht erreichbar. Bitte in ein paar Minuten noch einmal.</p>`; return; }
  try { hol = await loadHolidays(days[0], days.at(-1)); } catch {}
  let dwd = {}, liftData = {};
  try { const rs = await cached("resorts", 20 * 60e3, () => fetch(RESORTS_URL, { cache: "no-cache" }).then(r => { if (!r.ok) throw new Error(r.status); return r.json(); })); dwd = rs.dwd || {}; liftData = rs.lifts || {}; } catch {}
  const homeDay = wx[0].byDay[wx[0].days.indexOf(opt.day)];
  const rows = DEST.map((D, k) => {
    const st = dwd[D.dwd], lf = liftData[D.id]; const j = judge(D, wx[k + 1], opt.day, homeDay, st, lf); if (!j) return null;
    const c = crowd(D, j, opt.day, hol);
    const score = ACT[j.act].w * (.4 + .6 * j.q) * (1 - .25 * c.v) - .06 * D.h;
    return { D, j, c, score, st, lf };
  }).filter(r => r && r.D.h <= opt.maxH).sort((a, b) => b.score - a.score);

  const top = rows[0];
  const fog = homeDay && homeDay.sun < 2 && rows.some(r => r.j.fogHome);
  const lead = top && top.j.act !== "none"
    ? `<p class="olead">${lbl(opt.day)}: am besten <b>${esc(top.D.name)}</b> (${esc(top.D.where)}, ${fmtH(top.D.h)}) zum ${ACT[top.j.act].name}${top.j.why.length ? `: ${esc(top.j.why.slice(0, 2).join(", "))}` : ""}.${fog ? ` In Darmstadt bleibt es grau, oben scheint die Sonne.` : ""}</p>`
    : `<p class="olead">${lbl(opt.day)}: In der Nähe lohnt sich kaum etwas. Mit mehr Fahrzeit geht mehr.</p>`;
  el.innerHTML = lead + `<div class="welist">${rows.map(r => {
    const area = areaOfCam({ id: "", lat: r.D.lat, lon: r.D.lon });
    return `<div class="werow${r.j.act === "none" ? " dim" : ""}">
      <div class="wewhere"><b>${esc(r.D.name)}</b><span>${esc(r.D.where)} · ${fmtH(r.D.h)} · ${r.D.elev} m</span></div>
      <div class="weact"><b>${ACT[r.j.act].name}</b><span>${esc(r.j.why.join(", ") || (r.j.act === "none" ? (r.j.depth < 5 ? "kein Schnee" : "zu wenig Schnee, kaum Sonne") : "ruhiges Wetter"))}</span>${liftLine(r.lf)}</div>
      <div class="wesnow tnum"><b>${r.j.depth >= 1 ? `${f0(r.j.depth)} cm` : "–"}</b><span>${r.j.meas ? "Messung + Prognose" : "Prognose"}${r.j.x.tmax != null ? ` · ${f0(r.j.x.tmin)} bis ${f0(r.j.x.tmax)} °C` : ""}</span>${r.st ? `<span title="DWD-Station ${esc(r.st.name)}, ${r.st.elev} m">heute ${f0(r.st.hs)} cm gemessen, ${esc(r.st.name)} ${r.st.elev} m</span>` : ""}</div>
      <div class="wecrowd"><b class="c-${r.c.level.toLowerCase()}">${r.c.level}</b><span>${r.c.level === "Voll" ? "vor 9 Uhr da sein" : r.c.on.length ? `Ferien: ${r.c.on.map(s => STATE[s] || s).join(", ")}` : "&nbsp;"}</span></div>
      <div class="welinks">${area ? `<a href="#gebiet-${area.id}">Cams</a>` : ""}<a href="https://duckduckgo.com/?q=${encodeURIComponent(`! site:bergfex.de ${r.D.name} ${r.D.where}`)}" target="_blank" rel="noopener" title="Lifte, Loipen und Schneebericht bei Bergfex">Bergfex ↗</a></div>
    </div>`;
  }).join("")}</div>
  <p class="note">Prognose: DWD ICON (über Open-Meteo), gerechnet für die angegebene Höhe. Gemessene Schneehöhen von DWD-Wetterstationen, stündlich; liegt die Station ähnlich hoch wie das Ziel, geht ihr Wert in die Schneehöhe ein. Lift-, Pisten- und Loipenstatus von heute direkt von den Betreibern (Intermaps, OK-Bergbahnen, Zugspitzbahn, Liftseiten), alle 30 Minuten; für den Hoherodskopf, den Taunus und den Nordschwarzwald gibt es keine maschinenlesbare Quelle.
    Andrang aus Wochentag, Schulferien in Hessen, Rheinland-Pfalz, Baden-Württemberg, Bayern und NRW, Neuschnee mit Sonne und Nähe zu den Städten. Fahrzeiten ab Darmstadt ohne Stau, grob.
    Veranstaltungen vor Ort fehlen noch: Dafür gibt es keine offene Datenquelle.</p>`;
}
// today's status from the operator: "Lifte 4 von 18 offen · Pisten 3 von 40 · Loipen 1 von 8"
const liftLine = lf => {
  if (!lf) return "";
  const p = [["Lifte", lf.lifts], ["Pisten", lf.slopes], ["Loipen", lf.trails]].filter(([, v]) => v).map(([n, v]) => `${n} ${v[0]} von ${v[1]}`);
  if (lf.snowTop) p.push(`Piste ${lf.snowTop} cm`);
  const tip = [lf.open?.length ? "Offen: " + lf.open.join(", ") : "", lf.info || ""].filter(Boolean).join(" · ");
  return p.length ? `<span class="lifts${lf.lifts?.[0] ? " on" : ""}" title="${esc(tip)}">Heute: ${p.join(" · ")}${lf.info ? ` · <i>${esc(lf.info.slice(0, 90))}${lf.info.length > 90 ? " …" : ""}</i>` : ""}</span>` : "";
};
const MONTHS = ["januar", "februar", "märz", "april", "mai", "juni", "juli", "august", "september", "oktober", "november", "dezember"];
function openingDate(info, day) {
  if (!info || !/(eröffn|saisonstart|start|geplant|voraussichtlich|ab dem)/i.test(info)) return null;
  const m = info.match(/(\d{1,2})\.\s?(\d{1,2})\./) || info.match(new RegExp(`(\\d{1,2})\\.?\\s+(${MONTHS.join("|")})`, "i"));
  if (!m) return null;
  const mon = /^\d+$/.test(m[2]) ? +m[2] : MONTHS.indexOf(m[2].toLowerCase()) + 1, dd = +m[1];
  if (!(mon >= 1 && mon <= 12 && dd >= 1 && dd <= 31)) return null;
  let y = +day.slice(0, 4); if (mon < 6 && +day.slice(5, 7) >= 10) y++;
  return `${y}-${String(mon).padStart(2, "0")}-${String(dd).padStart(2, "0")}`;
}
const fmtH = h => { const m = Math.round(h * 60); return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")} h`; };

export function initWeekend(ctx) {
  $("weDay").addEventListener("click", e => { const b = e.target.closest("[data-v]"); if (b) { opt.day = b.dataset.v; renderWeekend(ctx); } });
  $("weMaxH").addEventListener("click", e => { const b = e.target.closest("[data-v]"); if (b) { opt.maxH = +b.dataset.v; store.set("weMaxH", opt.maxH); renderWeekend(ctx); } });
}
