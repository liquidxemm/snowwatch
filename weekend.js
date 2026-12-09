// Weekend trips ("Wochenende"): where to go from Darmstadt this Saturday or Sunday, not too far, and for what.
// DWD ICON forecast (icon_seamless via Open-Meteo) at each destination's typical height: snow depth, new snow,
// rain, sun, wind. From that an activity (skiing, cross-country, sledging, winter hike, sun above the fog),
// a crowd estimate (weekend, school holidays nearby, fresh snow plus sun) and a ranking with travel time.
import { $, esc, f0, fmtWd, fmtDM, dayKey, store, cached, DAY } from "./util.js?v=mxgn0wpg";
import { loadHolidays } from "./vacation.js?v=mxgn0wpg";
import { packFromDepth, packStep, packDepth } from "./snow.js?v=mxgn0wpg";
import { areaOfCam } from "./areas.js?v=mxgn0wpg";
import { HOME, DEST, fetchWeekend } from "./destinations.js?v=mxgn0wpg";

const RESORTS_URL = "https://raw.githubusercontent.com/liquidxemm/snowwatch/data/resorts.json";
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

// what the day is good for, and how good (0–1)
function judge(D, wx, day, home, st, lf) {
  const i = wx.days.indexOf(day); if (i < 0) return null;
  const x = wx.byDay[i], prev = wx.byDay.slice(Math.max(0, i - 3), i);
  const fresh = prev.reduce((s, v) => s + v.snow, 0) + x.snow * .5;
  // measured depth today (DWD station at a similar height) plus what the model adds or melts until the day
  // depth: today's measurement (station at a similar height) or the model's depth today, then our own snowpack
  // (new snow, settling, melt) day by day; the model's own depth jumps where ICON-D2 hands over to ICON-EU
  const i0 = wx.days.indexOf(dayKey(Date.now()));
  const meas = st && Math.abs(st.elev - D.elev) <= 300 && Date.now() - st.t < 36 * 3600e3 ? st : null;
  let depth = x.depth ?? 0;
  const start = meas ? meas.hs : wx.byDay[i0]?.depth;
  if (i0 >= 0 && start != null && i >= i0) {
    let pk = packFromDepth(start);
    for (let k = i0 + 1; k <= i; k++) { const b = wx.byDay[k]; pk = packStep(pk, b.snow, b.tmax != null && b.tmin != null ? (b.tmax + b.tmin) / 2 : null); }
    depth = packDepth(pk);
  }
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
    if (frac < .3) { liftPenalty = (lead <= 2 ? .2 : .08) * (1 - frac / .3); if (lead <= 2) why.push(`erst ${lf.lifts[0]} von ${lf.lifts[1]} Liften offen`); }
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
  // quarters: a base, sun, fresh snow, and a deep snowpack (all runs open, no stones); walks only need the sun
  let q = act === "sun" ? .3 + .7 * clamp(x.sun / 7)
    : .25 + .25 * clamp(x.sun / 7) + .25 * clamp(fresh / 25) + (act === "ski" || act === "nordic" ? .25 * clamp((depth - 10) / 90) : .15);
  if (x.snow >= 10 && x.sun < 2) q -= .15;              // snowing all day: deep but grey
  if (thaw && act !== "sun") { q -= .3; why.push(x.rain >= 2 ? `${f0(x.rain)} mm Regen` : `bis ${f0(x.tmax)} °C, weich`); }
  q -= liftPenalty;
  if (x.gust >= 70) { q -= .2; why.push(`Böen ${f0(x.gust)} km/h`); }
  if (fresh >= 10 && act !== "sun") why.unshift(`${f0(fresh)} cm Neuschnee in 3 Tagen`);
  if (fresh >= 40 && act !== "none") why.push("Lawinenlage beachten");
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
  if (D.small && j.act === "ski") v += .05;
  if (D.popular && j.act !== "none") v += .1;            // Feldberg, Winterberg, Wasserkuppe, Oberstdorf, Garmisch               // few lifts, queues build quickly
  v = clamp(v);
  return { v, level: v < .4 ? "Ruhig" : v < .7 ? "Mittel" : "Voll", on };
}

// rank all destinations for one day; shared by the weekend page and the teaser on the home page
async function compute(days, day, maxH) {
  let wx = null, hol = null, dwd = {}, liftData = {};
  // measurements, lift status and the forecast come precomputed from GitHub; the forecast is fetched live only if that copy is stale
  try {
    const rs = await cached("resorts", 20 * 60e3, () => fetch(RESORTS_URL, { cache: "no-cache" }).then(r => { if (!r.ok) throw new Error(r.status); return r.json(); }));
    dwd = rs.dwd || {}; liftData = rs.lifts || {};
    if (rs.wx && Date.now() - rs.wxAt < 8 * 3600e3 && rs.wx.length === DEST.length + 1 && rs.wx[0].days.includes(days.at(-1))) wx = rs.wx;
  } catch {}
  if (!wx) {
    try { wx = await cached("weekend:" + days[0], 60 * 60e3, fetchWeekend); }
    catch { return null; }
  }
  try { hol = await loadHolidays(days[0], days.at(-1)); } catch {}
  const homeDay = wx[0].byDay[wx[0].days.indexOf(day)];
  const rows = DEST.map((D, k) => {
    const st = dwd[D.dwd], lf = liftData[D.id]; const j = judge(D, wx[k + 1], day, homeDay, st, lf); if (!j) return null;
    const c = crowd(D, j, day, hol);
    const score = ACT[j.act].w * (.4 + .6 * j.q) * (1 - .25 * c.v) - .06 * D.h;
    return { D, j, c, score, st, lf };
  }).filter(r => r && r.D.h <= maxH).sort((a, b) => b.score - a.score);

  return { rows, homeDay };
}

export async function renderWeekend(ctx) {
  const el = $("weOut"), days = weekendDays();
  if (!opt.day || !days.includes(opt.day)) opt.day = days[0];
  $("weDay").innerHTML = days.map(d => `<button data-v="${d}" aria-pressed="${d === opt.day}">${lbl(d)}</button>`).join("");
  [...$("weMaxH").children].forEach(b => b.dataset.v && b.setAttribute("aria-pressed", String(+b.dataset.v === opt.maxH)));
  el.innerHTML = `<p class="note">Hole die DWD-Prognose für ${DEST.length} Ziele …</p>`;
  const res = await compute(days, opt.day, opt.maxH);
  if (!res) { el.innerHTML = `<p class="note">Die Wetterprognose ist gerade nicht erreichbar. Bitte in ein paar Minuten noch einmal.</p>`; return; }
  const { rows, homeDay } = res;

  const top = rows[0];
  const fog = homeDay && homeDay.sun < 2 && rows.some(r => r.j.fogHome);
  const lead = top && top.j.act !== "none"
    ? `<p class="olead">${headline(opt.day, top, fog)}</p>`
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

const headline = (day, top, fog) => `${lbl(day)}: am besten <b>${esc(top.D.name)}</b> (${esc(top.D.where)}, ${fmtH(top.D.h)}) zum ${ACT[top.j.act].name}${top.j.why.length ? `: ${esc(top.j.why.slice(0, 2).join(", "))}` : ""}.${fog ? ` In Darmstadt bleibt es grau, oben scheint die Sonne.` : ""}`;

// Home page teaser: the best pick for the coming Saturday (or Sunday) within the usual driving time
export async function weekendTeaser(el) {
  try {
    const days = weekendDays(), day = days[0];
    const res = await compute(days, day, store.get("weMaxH", 3));
    const top = res?.rows[0];
    if (!top || top.j.act === "none") { el.hidden = true; return; }
    const fog = res.homeDay && res.homeDay.sun < 2 && res.rows.some(r => r.j.fogHome);
    // a clearly better day further away is worth a mention (big powder in the Allgäu, say)
    let far = "";
    const maxH = store.get("weMaxH", 3);
    if (maxH < 4.25) {
      const all = await compute(days, day, 4.25), best = all?.rows[0];
      if (best && best.D.id !== top.D.id && best.score > top.score + .08 && best.j.act === "ski")
        far = ` Lohnt die längere Fahrt: <b>${esc(best.D.name)}</b> (${fmtH(best.D.h)})${best.j.fresh >= 10 ? `, ${f0(best.j.fresh)} cm Neuschnee` : ""}${best.j.x.sun >= 5 ? ` und ${f0(best.j.x.sun)} h Sonne` : ""}.`;
    }
    el.innerHTML = `<a href="#wochenende"><span class="k">Wochenende</span> ${headline(day, top, fog)}${far} <span class="go">Alle Ziele ↗</span></a>`;
    el.hidden = false;
  } catch { el.hidden = true; }
}
