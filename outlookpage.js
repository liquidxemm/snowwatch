// Outlook page: trip check (how will my holiday be?), large-scale drivers (El Niño, polar vortex, AO, NAO)
// with what they usually mean for the Alps, the 5-week ensemble and the seasonal forecast per region.
import { fetchPlan, fetchHistory, dailyWeather, snowConditions } from "./snow.js?v=mxb5kmz6";
import { $, esc, f0, f1, fmtDM, fmtWd, dayKey, cached, store, DAY } from "./util.js?v=mxb5kmz6";

const OUTLOOK_URL = "https://raw.githubusercontent.com/liquidxemm/snowwatch/data/outlook.json";
let ol = null, region = null, trip = null;

async function loadOutlook() {
  if (!ol) ol = await fetch(OUTLOOK_URL + "?t=" + Math.floor(Date.now() / 1800e3)).then(r => r.json());
  return ol;
}
const pct = v => (v == null ? "–" : `${Math.round(v * 100)} %`);
const sign = v => (v == null ? "–" : `${v > 0 ? "+" : v < 0 ? "−" : "±"}${Math.abs(v).toFixed(1).replace(".", ",")}`);
const dLabel = d => { const t = Date.parse(d + "T12:00:00Z"); return `${fmtWd(t)} ${fmtDM(t)}`; };

/* ---------- what the drivers mean ---------- */

function ensoText(e) {
  const a = e.latest.anom;
  const name = a >= 1.5 ? "sehr starker El Niño" : a >= 1 ? "starker El Niño" : a >= .5 ? "El Niño" : a <= -1 ? "starke La Niña" : a <= -.5 ? "La Niña" : "neutral";
  const alps = Math.abs(a) < .5 ? "Kein Einfluss zu erwarten."
    : a > 0 ? "Wirkt auf die Alpen nur schwach und über Umwege. In starken El-Niño-Wintern war der Spätwinter (Jänner, Februar) etwas öfter kalt, weil die NAO dann eher negativ ist. Ein verlässliches Signal für Schneemengen ist das nicht."
    : "Wirkt auf die Alpen nur schwach. La-Niña-Winter brachten im Mittel etwas öfter Westlagen, also Schnee eher in den Nordalpen.";
  return { name, value: `${sign(a)} °C`, sub: `Niño-3.4, ${e.latest.seas} ${e.latest.yr}`, alps };
}
function vortexText(v) {
  const past = v.days.filter(x => x.d <= dayKey(Date.now())), fc = v.days.filter(x => x.d > dayKey(Date.now()));
  const now = past.at(-1)?.u, end = fc.at(-1)?.u, min = Math.min(...fc.map(x => x.u));
  const state = u => (u < 0 ? "zusammengebrochen" : u < 10 ? "sehr schwach" : u < 25 ? "schwach" : u < 40 ? "normal bis stark" : "sehr stark");
  const ssw = min < 0;
  const alps = ssw ? "Eine plötzliche Stratosphärenerwärmung ist berechnet. Zwei bis vier Wochen danach kippen AO und NAO oft ins Negative: Kaltluft aus dem Norden bis in die Täler, Tiefs ziehen südlicher. Die Südalpen (Dolomiten) bekommen dann öfter Schnee, die Nordalpen kälteres, trockeneres Wetter."
    : end >= 40 ? "Ein starker Wirbel hält die Kaltluft meist in der Arktis. Mitteleuropa bekommt dann eher milde West- und Nordwestlagen: Schnee vor allem in Staulagen der Nordalpen (Arlberg) und in der Höhe, in den Südalpen eher trocken."
    : end < 20 ? "Ein schwacher Wirbel macht Kaltlufteinbrüche wahrscheinlicher. Ein Zusammenbruch ist aber noch nicht berechnet."
    : "Normale Stärke, kein besonderes Signal für die kommenden Wochen.";
  return { name: `${state(now)}${end != null && Math.abs(end - now) > 5 ? `, ${end > now ? "wird stärker" : "wird schwächer"}` : ""}`,
    value: `${f0(now)} m/s`, sub: `Westwind bei 60° N in 30 km Höhe, in 16 Tagen ${f0(end)} m/s`, alps, ssw };
}
function indexText(ix, kind) {
  const late = ix.fc.slice(7).map(x => x.mean), m = late.length ? late.reduce((a, v) => a + v, 0) / late.length : ix.fc.at(-1)?.mean;
  const now = ix.obs.at(-1)?.v;
  const phase = m > .7 ? "positiv" : m < -.7 ? "negativ" : "neutral";
  const alps = kind === "NAO"
    ? (phase === "positiv" ? "Kräftige Westströmung: mild, Schnee vor allem in den Nordalpen in Staulagen und in der Höhe, Südalpen meist trocken."
      : phase === "negativ" ? "Blockierte Lage über dem Atlantik: kälter, Tiefs ziehen südlicher. Begünstigt Südstau, also Schnee in den Südalpen (Dolomiten, Saastal)."
      : "Kein klares Muster in der zweiten Hälfte der Prognose.")
    : (phase === "positiv" ? "Kalte Luft bleibt in der Arktis, eher mild in Mitteleuropa."
      : phase === "negativ" ? "Kalte Luft fließt nach Süden: Kaltlufteinbrüche in Mitteleuropa wahrscheinlicher."
      : "Kein klares Signal.");
  return { name: `${phase} in Woche 2`, value: sign(now), sub: `jetzt, Mittel Tag 8–15: ${sign(m)}`, alps, phase };
}

// Small chart: observed (solid) and ensemble forecast (line with 10–90 % band)
function indexChart(ix) {
  const obs = ix.obs.slice(-30), fc = ix.fc, n = obs.length + fc.length, W = 300, Hh = 64;
  const all = [...obs.map(o => o.v), ...fc.flatMap(f => [f.lo, f.hi])].filter(v => v != null);
  const lim = Math.max(2, ...all.map(Math.abs)), y = v => Hh / 2 - v / lim * (Hh / 2 - 3), x = i => i / (n - 1) * W;
  const band = fc.map((f, i) => `${x(obs.length + i).toFixed(1)},${y(f.hi).toFixed(1)}`).join(" ") + " " + fc.slice().reverse().map((f, i) => `${x(obs.length + fc.length - 1 - i).toFixed(1)},${y(f.lo).toFixed(1)}`).join(" ");
  return `<svg viewBox="0 0 ${W} ${Hh}" class="ichart" preserveAspectRatio="none" role="img" aria-label="${ix.name}: beobachtet und Prognose">
    <line x1="0" x2="${W}" y1="${y(0)}" y2="${y(0)}" stroke="var(--rule)"/>
    <polygon points="${band}" fill="color-mix(in srgb, var(--accent) 18%, transparent)"/>
    <polyline fill="none" stroke="var(--ink)" stroke-width="1.5" vector-effect="non-scaling-stroke" points="${obs.map((o, i) => `${x(i).toFixed(1)},${y(o.v).toFixed(1)}`).join(" ")}"/>
    <polyline fill="none" stroke="var(--accent)" stroke-width="1.5" vector-effect="non-scaling-stroke" points="${fc.map((f, i) => `${x(obs.length + i).toFixed(1)},${y(f.mean).toFixed(1)}`).join(" ")}"/>
    <line x1="${x(obs.length - 1)}" x2="${x(obs.length - 1)}" y1="0" y2="${Hh}" stroke="var(--mute)" stroke-dasharray="2 2"/></svg>`;
}
function vortexChart(v) {
  const W = 300, Hh = 64, us = v.days.map(d => d.u), max = Math.max(50, ...us), min = Math.min(-5, ...us);
  const y = u => Hh - 3 - (u - min) / (max - min) * (Hh - 6), x = i => i / (v.days.length - 1) * W;
  const today = v.days.findIndex(d => d.d > dayKey(Date.now()));
  return `<svg viewBox="0 0 ${W} ${Hh}" class="ichart" preserveAspectRatio="none" role="img" aria-label="Polarwirbel: Westwind bei 60 Grad Nord">
    <line x1="0" x2="${W}" y1="${y(0)}" y2="${y(0)}" stroke="var(--accent)" stroke-dasharray="3 3"/>
    <polyline fill="none" stroke="var(--ink)" stroke-width="1.5" vector-effect="non-scaling-stroke" points="${v.days.map((d, i) => `${x(i).toFixed(1)},${y(d.u).toFixed(1)}`).join(" ")}"/>
    ${today > 0 ? `<line x1="${x(today - 1)}" x2="${x(today - 1)}" y1="0" y2="${Hh}" stroke="var(--mute)" stroke-dasharray="2 2"/>` : ""}</svg>`;
}

/* ---------- page ---------- */

export async function renderOutlookPage(ctx) {
  try { await loadOutlook(); }
  catch { $("olDrivers").innerHTML = `<p class="note">Die Ausblicksdaten werden gerade erstellt. Sie stehen nach dem nächsten Lauf auf GitHub bereit (alle 6 Stunden).</p>`; return; }
  const regions = ol.regions;
  if (!region || !regions.some(r => r.id === region)) {
    const saved = store.get("olRegion", null);
    const counts = {}; ctx.watched().forEach(c => { const r = ol.camRegion[c.id]; if (r) counts[r] = (counts[r] || 0) + 1; });
    region = regions.some(r => r.id === saved) ? saved : Object.entries(counts).sort((a, b) => b[1] - a[1])[0]?.[0] || regions[0].id;
  }
  $("olRegion").innerHTML = regions.map(r => `<option value="${r.id}" ${r.id === region ? "selected" : ""}>${esc(r.name)}</option>`).join("");
  if (!$("tripFrom").value) {
    const sat = new Date(); sat.setDate(sat.getDate() + ((6 - sat.getDay() + 7) % 7 || 7));
    $("tripFrom").value = dayKey(sat.getTime()); $("tripTo").value = dayKey(sat.getTime() + 7 * DAY);
  }
  renderDrivers();
  renderRegion();
  renderTrip(ctx);
}

function renderDrivers() {
  const cards = [];
  if (ol.enso) cards.push(["El Niño / La Niña", ensoText(ol.enso), ""]);
  if (ol.vortex) { const t = vortexText(ol.vortex); cards.push(["Polarwirbel", t, vortexChart(ol.vortex)]); }
  if (ol.ao) cards.push(["Arktische Oszillation (AO)", indexText(ol.ao, "AO"), indexChart(ol.ao)]);
  if (ol.nao) cards.push(["Nordatlantische Oszillation (NAO)", indexText(ol.nao, "NAO"), indexChart(ol.nao)]);
  $("olDrivers").innerHTML = cards.map(([title, t, chart]) => `<div class="drv${t.ssw ? " hot" : ""}"><dt>${title}</dt>
    <dd><b>${t.value}</b><span class="dname">${t.name}</span><span class="dsub">${t.sub}</span>${chart}<p>${t.alps}</p></dd></div>`).join("");
  $("olUpdated").textContent = `Stand ${new Date(ol.updated).toLocaleString("de-AT", { day: "numeric", month: "numeric", hour: "2-digit", minute: "2-digit" })}`;
}

function renderRegion() {
  const ens = ol.ensemble?.[region], sea = ol.seasonal?.[region];
  $("olWeeks").innerHTML = ens ? `<div class="scrollx"><table class="ptab wk"><thead><tr><th class="l">Woche</th><th>Neuschnee (Median)</th><th>Spanne 10–90 %</th><th>Chance 10 cm+</th><th>Chance 30 cm+</th><th>Temperatur</th></tr></thead><tbody>
    ${ens.weeks.map((w, i) => `<tr><th class="l">${i + 1} · ${dLabel(w.from)} – ${dLabel(w.to)}</th>
      <td><b>${f0(w.med)} cm</b></td><td>${f0(w.lo)}–${f0(w.hi)} cm</td>
      <td><span class="pbar"><i style="width:${Math.round(w.p10 * 100)}%"></i></span>${pct(w.p10)}</td><td><span class="pbar"><i style="width:${Math.round(w.p30 * 100)}%"></i></span>${pct(w.p30)}</td>
      <td>${f1(w.t)} °C</td></tr>`).join("")}</tbody></table></div>
    <p class="note">${ens.model}, ${ens.members} Läufe, auf ${ol.elev} m. Je weiter weg die Woche, desto mehr sagen die Chancen und desto weniger die Zentimeter.</p>`
    : `<p class="note">Noch keine Ensemble-Daten für diese Region.</p>`;
  const maxS = Math.max(150, ...(sea?.months || []).map(m => m.snowPct || 0));
  $("olSeason").innerHTML = sea ? `<div class="scrollx"><table class="ptab wk"><thead><tr><th class="l">Monat</th><th>Neuschnee</th><th>im Vergleich zum Mittel 1991–2020</th><th>Temperatur</th><th>Abweichung</th></tr></thead><tbody>
    ${sea.months.map(m => { const t = Date.parse(m.month + "-15T12:00:00Z"), p = m.snowPct;
      return `<tr><th class="l">${new Date(t).toLocaleDateString("de-AT", { month: "long", year: "numeric" })}</th>
      <td><b>${f0(m.snow)} cm</b><span class="rng">${f0(m.snowLo)}–${f0(m.snowHi)}</span></td>
      <td>${p == null ? "–" : `<span class="spct"><i style="width:${Math.min(100, p / maxS * 100)}%" class="${p >= 110 ? "up" : p <= 90 ? "down" : ""}"></i><em style="left:${100 / maxS * 100}%"></em></span>${p} %`}</td>
      <td>${f1(m.temp)} °C</td><td class="${m.tempAnom > .5 ? "warm" : m.tempAnom < -.5 ? "cold" : ""}">${m.tempAnom == null ? "–" : `${sign(m.tempAnom)} °C`}</td></tr>`; }).join("")}</tbody></table></div>
    <p class="note">${sea.model}, ${sea.members} Läufe. Saisonprognosen treffen in Mitteleuropa nur knapp besser als das langjährige Mittel. Nimm sie als Tendenz, nicht als Zusage.</p>`
    : `<p class="note">Noch keine Saisonprognose für diese Region.</p>`;
}

/* ---------- trip check ---------- */

// Date pickers (iOS especially) keep the year of the other field, which silently turns a week into a year.
// A stay longer than 45 days is treated as a year mix-up; a new start date moves the end along.
const MAX_STAY = 45;
const addDays = (d, n) => new Date(Date.parse(d + "T12:00:00Z") + n * DAY).toISOString().slice(0, 10);
const spanDays = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / DAY);
function fixTripDates(changed) {
  let from = $("tripFrom").value, to = $("tripTo").value;
  if (!from || !to) return;
  if (changed === "tripFrom") {
    if (to < from || spanDays(from, to) > MAX_STAY) {
      const sameYear = to.slice(0, 4) !== from.slice(0, 4) ? from.slice(0, 4) + to.slice(4) : null;
      to = sameYear && sameYear >= from && spanDays(from, sameYear) <= MAX_STAY ? sameYear : addDays(from, 7);
    }
  } else if (to < from || spanDays(from, to) > MAX_STAY) {
    const sameYear = from.slice(0, 4) !== to.slice(0, 4) ? to.slice(0, 4) + from.slice(4) : null;
    from = sameYear && sameYear <= to && spanDays(sameYear, to) <= MAX_STAY ? sameYear : addDays(to, -7);
  }
  $("tripFrom").value = from; $("tripTo").value = to;
}

async function renderTrip(ctx) {
  const from = $("tripFrom").value, to = $("tripTo").value;
  const el = $("tripOut");
  if (!from || !to || to < from) { el.innerHTML = `<p class="note">Bitte An- und Abreise wählen.</p>`; return; }
  if (spanDays(from, to) > MAX_STAY) { el.innerHTML = `<p class="note">Der Zeitraum ist länger als ${MAX_STAY} Tage. Bitte das Jahr bei An- und Abreise prüfen.</p>`; return; }
  if (to < dayKey(Date.now())) { el.innerHTML = `<p class="note">Dieser Zeitraum liegt in der Vergangenheit.</p>`; return; }
  const r = ol.regions.find(x => x.id === region);
  // days already past do not count
  const start = from < dayKey(Date.now()) ? dayKey(Date.now()) : from;
  const days = []; for (let t = Date.parse(start + "T12:00:00Z"); t <= Date.parse(to + "T12:00:00Z"); t += DAY) days.push(new Date(t).toISOString().slice(0, 10));
  const today = dayKey(Date.now()), lead = Math.round((Date.parse(from) - Date.parse(today)) / DAY);
  const cams = ctx.watched().filter(c => ol.camRegion[c.id] === region);
  const clim = ol.climatology?.[region], ens = ol.ensemble?.[region], sea = ol.seasonal?.[region];
  const doy = d => Math.floor((Date.parse(d + "T00:00:00Z") - Date.parse(d.slice(0, 4) + "-01-01T00:00:00Z")) / DAY);

  // sources by distance: models (7 days), ensemble (5 weeks), seasonal + climatology beyond
  const plan = cams.length ? await cached("plan:" + cams[0].id, 30 * 60e3, () => fetchPlan([cams[0]])).then(p => p[0]).catch(() => null) : null;
  let snow = 0, src = new Set(), pAny10 = 1, thaw = 0, climDays = 0;
  for (const d of days) {
    const k = plan ? plan.days.indexOf(d) : -1;
    const wk = ens?.weeks.find(w => d >= w.from && d <= w.to);
    const c = clim?.days[Math.min(365, doy(d))];
    if (k >= 0) {
      snow += plan.snow[k] || 0; src.add("Wettermodelle"); if ((plan.snow[k] || 0) >= 10) pAny10 = 0;
      const tx = plan.byModel.best_match.tmax[k]; if (tx != null) { thaw += tx > 2 ? 1 : 0; climDays++; }
    }
    else if (wk) { snow += wk.med / 7; src.add("Ensemble"); pAny10 *= Math.pow(1 - wk.p10, 1 / 7); }
    else if (c) {
      const m = sea?.months.find(x => d.startsWith(x.month)), f = m?.snowPct ? m.snowPct / 100 : 1;
      snow += c[0] * f; pAny10 *= 1 - c[1]; thaw += c[4]; climDays++; src.add(m ? "Saisonprognose und Klimamittel" : "Klimamittel 1991–2020");
    }
  }
  const pPowder = 1 - pAny10;

  // current base and conditions from the region's cams
  const base = cams.map(c => ({ c, s: ctx.stationFor(c) })).filter(x => x.s).sort((a, b) => b.s.hs - a.s.hs)[0];
  let cond = [], modelDepth = null;
  if (cams.length) {
    try {
      const h = await fetchHistory(cams[0], 3), dw = dailyWeather(h);
      modelDepth = dw.find(x => x.d === today)?.depth ?? null;
      if (lead < 8) cond = snowConditions(dw).filter(x => days.includes(x.d));
    } catch {}
  }
  // which large-scale driver matters for these dates
  const nao = ol.nao && indexText(ol.nao, "NAO"), vx = ol.vortex && vortexText(ol.vortex), en = ol.enso && ensoText(ol.enso);
  const driver = lead <= 15 && nao ? `NAO in den nächsten zwei Wochen ${nao.phase}: ${nao.alps}`
    : lead <= 45 && vx ? `Polarwirbel ${vx.name}: ${vx.alps}`
    : en ? `Für so weit voraus zählt vor allem der ${en.name}: ${en.alps}` : "";
  const tone = lead > 35 ? "Weit voraus: Das ist eine Tendenz aus Saisonprognose und 30 Jahren Klimadaten, keine Wettervorhersage."
    : lead > 7 ? "In Reichweite des Ensembles: Chancen sind belastbar, genaue Mengen noch nicht."
    : "Nah genug für die Wettermodelle.";
  const when = lead > 1 ? `in ${lead} Tagen` : lead === 1 ? "ab morgen" : lead === 0 ? "ab heute" : "läuft schon";
  el.innerHTML = `<p class="olead">${esc(r.name)}, ${dLabel(from)} bis ${dLabel(to)}: ${lead < 0 ? `noch ${days.length} Tage` : `${days.length} Tage, ${when}`}. ${tone}</p>
    <dl class="figs">
      <div class="${snow >= 20 ? "hot" : ""}"><dt>Neuschnee während deines Aufenthalts</dt><dd>${f0(snow)} cm<span>${[...src].join(", ")} · auf ${ol.elev} m</span></dd></div>
      <div><dt>Chance auf einen Pulvertag</dt><dd>${pct(pPowder)}<span>mindestens ein Tag mit 10 cm+ Neuschnee</span></dd></div>
      <div><dt>Tauwetter-Tage</dt><dd>${climDays ? pct(thaw / climDays) : "–"}<span>Tage über +2 °C${climDays ? "" : ", noch nicht abschätzbar"}</span></dd></div>
      <div><dt>Schneelage jetzt</dt><dd>${base ? `${f0(base.s.hs)} cm` : modelDepth != null ? `${f0(modelDepth)} cm` : "–"}<span>${base ? `gemessen, Station ${esc(base.s.name)} (${base.s.elev} m)` : modelDepth != null ? `Modell, auf Höhe der Cam ${esc(cams[0].name)} (keine Messstation in der Nähe)` : "keine Daten"}</span></dd></div>
    </dl>
    ${cond.length ? `<h3 class="sub">Erwarteter Schneezustand</h3><div class="conds">${cond.map(x => `<div class="cnd ${x.type}"><b>${dLabel(x.d)}</b><span>${x.label}</span><small>${esc(x.why)}</small></div>`).join("")}</div>` : ""}
    ${driver ? `<p class="drvnote"><b>Großwetterlage:</b> ${driver}</p>` : ""}
    <p class="note">Die Werte gelten für ${ol.elev} m. Gletscher und Gipfel bekommen meist mehr, Täler weniger.</p>`;
}

export function initOutlookPage(ctx) {
  $("olRegion").addEventListener("change", e => { region = e.target.value; store.set("olRegion", region); renderRegion(); renderTrip(ctx); });
  ["tripFrom", "tripTo"].forEach(id => $(id).addEventListener("change", () => { fixTripDates(id); renderTrip(ctx); }));
}

/* ---------- snow condition strip for the cam view ---------- */
export function conditionStrip(h) {
  if (!h || !h.gust) return "";
  const days = snowConditions(dailyWeather(h)), today = dayKey(Date.now());
  const i = days.findIndex(d => d.d === today);
  const show = days.slice(Math.max(0, i - 2), i + 6);
  const past7 = days.filter(d => d.d < today).slice(-7), next = days.filter(d => d.d >= today);
  const mkPast = past7.filter(d => d.mkHours >= 4).length, mkNext = next.filter(d => d.mkHours >= 4).length;
  return `<div class="conds">${show.map(x => `<div class="cnd ${x.type}${x.d === today ? " now" : ""}"><b>${x.d === today ? "Heute" : dLabel(x.d)}</b><span>${x.label}</span><small>${esc(x.why)}</small></div>`).join("")}</div>
    <p class="note">Beschneiung: in ${mkPast} der letzten ${past7.length} Nächte kalt und trocken genug (Feuchttemperatur unter −2,5 °C, mindestens 4 Stunden), in den nächsten ${next.length} Nächten ${mkNext}.
    Wie viel davon wirklich Kunstschnee ist, veröffentlichen die Skigebiete nicht. Der Zustand ist aus dem Wetter abgeleitet, auf Höhe der Cam.</p>`;
}
