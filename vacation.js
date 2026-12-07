// Vacation finder ("Urlaub finden"): which stretches off work give the most ski days for the fewest
// vacation days (weekends and Hessen public holidays), where the snow will likely be best, and how full it gets.
// Snow: each region's snowpack from today's measured depth through the weather of 29 past winters,
// nudged by the GFS ensemble (5 weeks) and the CFSv2 seasonal forecast; powder chance from the same runs.
// Crowds: school holidays in Germany, the Netherlands, Belgium, Austria and Switzerland (OpenHolidays API).
import { $, esc, f0, fmtWd, fmtDM, dayKey, store, cached, DAY } from "./util.js?v=mxd9j103";
import { snowScenarios } from "./snow.js?v=mxd9j103";
import { loadOutlook, loadClimate, qtl, seasonOff, setTrip } from "./outlookpage.js?v=mxd9j103";

// Driving time from Darmstadt in hours, without traffic (rough)
const TRAVEL = { zugspitze: 4.25, arlberg: 4.5, "stubai-tux": 5, oberland: 5, oetztal: 5.25, saastal: 5.75, tauern: 6, suedtirol: 6, dolomiten: 7.5 };
const SHORT = { arlberg: "Arlberg", oetztal: "Ötztal", "stubai-tux": "Stubai, Zillertal", tauern: "Hohe Tauern", suedtirol: "Südtirol", zugspitze: "Zugspitze", saastal: "Saas-Fee", oberland: "Berner Oberland", dolomiten: "Dolomiten" };
const SEASON_END = "05-31";
// when the lifts usually close (glaciers run longer); windows after that don't count for the region
const CLOSE = { arlberg: "04-19", oetztal: "05-03", "stubai-tux": "05-31", tauern: "05-31", suedtirol: "05-02", zugspitze: "05-03", saastal: "04-26", oberland: "04-12", dolomiten: "04-06" };
const OH = "https://openholidaysapi.org/";
// people in school holidays, in millions; Bavaria and Baden-Württemberg count 1.5× (closest to the Alps), the Dutch 1.3× (keen skiers)
const DE = { BW: 11.2, BY: 13.4, BE: 3.8, BB: 2.6, HB: .7, HH: 1.9, HE: 6.4, MV: 1.6, NI: 8.1, NW: 18.1, RP: 4.2, SL: 1, SN: 4.1, ST: 2.2, SH: 3, TH: 2.1 };
const NEAR = { BW: 1.5, BY: 1.5 };
const AT = { WI: 2, "NÖ": 1.7, "OÖ": 1.5, SM: 1.25, TI: .77, "KÄ": .56, SB: .56, VA: .41, BL: .3 };
const BE = { "BE-NL": 6.8, "BE-FR": 4.8, "BE-DE": .08 };
const CROWD_FULL = 45;   // this many (weighted) millions on holiday counts as "voll"

let opt = { budget: store.get("vacBudget", 3), travel: store.get("vacTravel", 6), sort: "best" };
let cache = null;

const iso = t => new Date(t).toISOString().slice(0, 10);
const lbl = d => { const t = Date.parse(d + "T12:00:00Z"); return `${fmtWd(t)} ${fmtDM(t)}`; };
const range = (a, b) => { const out = []; for (let t = Date.parse(a + "T12:00:00Z"); t <= Date.parse(b + "T12:00:00Z"); t += DAY) out.push(iso(t)); return out; };
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));

// ---------- holidays ----------
export async function loadHolidays(from, to) {
  return cached(`holidays:${from}:${to}`, 3 * DAY, async () => {
    const q = (path, c, extra = "") => fetch(`${OH}${path}?countryIsoCode=${c}&languageIsoCode=DE&validFrom=${from}&validTo=${to}${extra}`).then(r => { if (!r.ok) throw new Error(r.status); return r.json(); });
    const [pub, ...school] = await Promise.all([q("PublicHolidays", "DE", "&subdivisionCode=DE-HE"), ...["DE", "NL", "BE", "AT", "CH"].map(c => q("SchoolHolidays", c))]);
    const he = pub.map(h => ({ d: h.startDate, name: h.name[0].text }));
    const crowd = {};
    ["DE", "NL", "BE", "AT", "CH"].forEach((c, i) => {
      for (const h of school[i]) {
        const subs = (h.subdivisions || []).map(s => s.shortName || s.code), groups = (h.groups || []).map(g => g.code);
        let pop = 0, who = [];
        if (c === "DE") { const st = h.nationwide ? Object.keys(DE) : subs; st.forEach(s => { pop += (DE[s] || 0) * (NEAR[s] || 1); }); who = st; }
        else if (c === "AT") { const st = h.nationwide ? Object.keys(AT) : subs; st.forEach(s => { pop += AT[s] || 0; }); who = ["AT"]; }
        else if (c === "NL") { pop = 17.9 * 1.3 * (h.nationwide ? 1 : Math.min(3, new Set(groups).size || 1) / 3); who = ["NL"]; }
        else if (c === "BE") { pop = h.nationwide ? 11.7 : groups.reduce((s, g) => s + (BE[g] || 0), 0); who = ["BE"]; }
        else { pop = 8.9 * (h.nationwide ? 1 : Math.min(26, new Set(subs.map(s => s.split("-")[0])).size) / 26); who = ["CH"]; }
        if (!pop) continue;
        for (const d of range(h.startDate, h.endDate)) {
          const x = crowd[d] ||= { pop: 0, who: [] };
          x.pop += pop; who.forEach(w => { if (!x.who.includes(w)) x.who.push(w); });
        }
      }
    });
    return { he, crowd };
  });
}

// ---------- snow per region ----------
async function regionSnow(ol, ctx, today, end) {
  const winters = await loadClimate();
  const o0 = seasonOff(today), oE = Math.min(seasonOff(end), 242);
  const doy = d => Math.floor((Date.parse(d + "T00:00:00Z") - Date.parse(d.slice(0, 4) + "-01-01T00:00:00Z")) / DAY);
  const out = {};
  for (const r of ol.regions) {
    const ws = winters[r.id]?.winters; if (!ws) continue;
    const ens = ol.ensemble?.[r.id], sea = ol.seasonal?.[r.id], clim = ol.climatology?.[r.id];
    const dateOf = k => iso(Date.parse(today + "T12:00:00Z") + (k - o0) * DAY);
    // ensemble weeks scale snowfall against the climate mean of that week, the seasonal forecast by month beyond
    const factor = k => {
      const d = dateOf(k), wk = ens?.weeks.find(w => d >= w.from && d <= w.to);
      if (wk && clim) { const m = range(wk.from, wk.to).reduce((s, x) => s + (clim.days[Math.min(365, doy(x))]?.[0] || 0), 0); if (m > 1) return clamp(wk.med / m, .2, 3); }
      const m = sea?.months.find(x => x.month === d.slice(0, 7)); return m?.snowPct ? clamp(m.snowPct / 100, .5, 1.5) : 1;
    };
    // today's depth: the measuring station closest to 2000 m among the region's cams, else the usual depth for the date
    const sts = ctx.catalog().filter(c => ol.camRegion[c.id] === r.id).map(c => ctx.stationFor(c)).filter(s => s && s.hs != null);
    const st = sts.sort((a, b) => Math.abs(a.elev - 2000) - Math.abs(b.elev - 2000))[0];
    const normal = snowScenarios(ws, 0, 0, o0);
    const nowDepth = st ? st.hs : qtl(normal.map(x => x.depth[o0]), .5) ?? 0;
    const sc = snowScenarios(ws, nowDepth, o0, oE, factor);
    // powder day: 20 cm in two days and below freezing; prefix counts make window lookups cheap
    const pre = sc.map(x => { const p = [0]; x.snow.forEach((v, k) => p.push(p[k] + ((v + (x.snow[k - 1] || 0)) >= 20 && (x.tmean[k] ?? 0) <= 0 ? 1 : 0))); return p; });
    const thawPre = sc.map(x => { const p = [0]; x.tmean.forEach((v, k) => p.push(p[k] + (v != null && v > 1 ? 1 : 0))); return p; });
    out[r.id] = { r, sc, pre, thawPre, o0, nowDepth, station: st, ens };
  }
  return out;
}

function windowSnow(R, from, to, today) {
  const a = seasonOff(from) - R.o0, b = seasonOff(to) - R.o0;
  if (a < 0 || b >= R.sc[0].depth.length) return null;
  const n = R.sc.length;
  const base = qtl(R.sc.map(x => x.depth[a]), .5), baseLo = qtl(R.sc.map(x => x.depth[a]), .2);
  const pClim = R.pre.filter(p => p[b + 1] - p[a] > 0).length / n;
  const thaw = R.thawPre.reduce((s, p) => s + (p[b + 1] - p[a]), 0) / (n * (b - a + 1));
  // ensemble: chance of 30 cm in a week, for the part of the stay it covers; trusted less the further out
  const lead = Math.round((Date.parse(from) - Date.parse(today)) / DAY);
  let pEns = null;
  if (R.ens) {
    let miss = 1, cover = 0;
    for (const w of R.ens.weeks) {
      const ov = Math.min(Date.parse(to), Date.parse(w.to)) - Math.max(Date.parse(from), Date.parse(w.from));
      if (ov < 0) continue;
      const frac = Math.min(1, (ov / DAY + 1) / 7); miss *= 1 - (w.p30 || 0) * frac; cover++;
    }
    if (cover) pEns = 1 - miss;
  }
  const w = pEns == null ? 0 : lead <= 10 ? .85 : lead <= 17 ? .65 : lead <= 24 ? .45 : lead <= 35 ? .25 : 0;
  const powder = w * (pEns ?? 0) + (1 - w) * pClim;
  const q = .5 * clamp((base - 20) / 100) + .4 * powder + .1 * (1 - clamp(thaw * 2));
  return { base, baseLo, powder, thaw, q, src: w >= .45 ? "Ensemble" : w > 0 ? "Ensemble und Wetterjahre" : "Wetterjahre und Saisonprognose" };
}

// ---------- windows ----------
function windows(today, end, he, budget) {
  const days = range(iso(Date.parse(today + "T12:00:00Z") + DAY), end);
  const hol = Object.fromEntries(he.map(h => [h.d, h.name]));
  const info = days.map(d => {
    const wd = new Date(d + "T12:00:00Z").getUTCDay();
    const half = d.endsWith("12-24") || d.endsWith("12-31");
    const free = wd === 0 || wd === 6 || !!hol[d];
    return { d, wd, free, cost: free ? 0 : half ? .5 : 1, hol: hol[d] || (half ? (d.endsWith("12-24") ? "Heiligabend (halber Tag)" : "Silvester (halber Tag)") : null) };
  });
  const out = [];
  for (let s = 0; s < info.length; s++) {
    if (s > 0 && info[s - 1].free) continue;               // would start later than it could
    let vac = 0;
    for (let e = s; e < info.length && e - s < 16; e++) {
      vac += info[e].cost;
      if (vac > budget) break;
      if (e + 1 < info.length && info[e + 1].free) continue; // could run on for free
      const len = e - s + 1;
      if (len < 2) continue;
      out.push({ from: info[s].d, to: info[e].d, len, vac, used: info.slice(s, e + 1).filter(x => x.hol).map(x => x.hol), off: info.slice(s, e + 1).filter(x => x.cost > 0).map(x => x.d) });
    }
  }
  return out;
}

const crowdOf = (crowd, from, to) => {
  const ds = range(from, to);
  let sum = 0; const who = new Set();
  for (const d of ds) {
    const c = crowd[d], wd = new Date(d + "T12:00:00Z").getUTCDay();
    sum += clamp((c?.pop || 0) / CROWD_FULL + (wd === 6 ? .15 : wd === 0 ? .08 : 0));
    (c?.who || []).forEach(w => who.add(w));
  }
  const v = sum / ds.length;
  return { v, level: v < .2 ? "Ruhig" : v < .45 ? "Mittel" : "Voll", who: [...who] };
};
const WHO = { NL: "Niederlande", BE: "Belgien", AT: "Österreich", CH: "Schweiz", HE: "Hessen", BY: "Bayern", BW: "Baden-Württemberg", NW: "NRW" };
const whoText = who => {
  const de = who.filter(w => DE[w]), other = who.filter(w => !DE[w]);
  const named = de.filter(w => WHO[w]).map(w => WHO[w]), rest = de.length - named.length;
  return [...named, ...(rest > 0 ? [rest === 1 ? "ein weiteres Bundesland" : `${rest} weitere Bundesländer`] : []), ...other.map(w => WHO[w] || w)].join(", ");
};

// ---------- render ----------
export async function renderVacation(ctx) {
  const el = $("vacOut");
  syncControls();
  el.innerHTML = `<p class="note">Rechne Ferien, Feiertage und Schnee durch …</p>`;
  const today = dayKey(Date.now());
  const sy = +today.slice(5, 7) >= 10 ? +today.slice(0, 4) + 1 : +today.slice(0, 4);
  const end = `${sy}-${SEASON_END}`;
  if (today > end) { el.innerHTML = `<p class="note">Die Saison ist vorbei. Ab Oktober geht es hier weiter.</p>`; return; }
  let ol, hol;
  try {
    if (!cache || cache.today !== today) {
      [ol, hol] = await Promise.all([loadOutlook(), loadHolidays(today, end)]);
      cache = { today, ol, hol, snow: await regionSnow(ol, ctx, today, end) };
    }
  } catch (e) { el.innerHTML = `<p class="note">Ferien- oder Schneedaten gerade nicht erreichbar. Bitte später noch einmal.</p>`; return; }
  ({ ol, hol } = cache);
  const snow = cache.snow;

  const regs = Object.values(snow).filter(R => (TRAVEL[R.r.id] ?? 9) <= opt.travel);
  const rows = [];
  for (const w of windows(today, end, hol.he, opt.budget)) {
    const crowd = crowdOf(hol.crowd, w.from, w.to);
    const per = regs.filter(R => w.to.slice(5) <= (CLOSE[R.r.id] || "04-15") || w.to.slice(5) >= "10-01").map(R => {
      const s = windowSnow(R, w.from, w.to, today); if (!s) return null;
      const ski = w.len - (TRAVEL[R.r.id] > 6 ? 1 : 0);
      return { R, s, ski, value: ski * (.35 + .65 * s.q) * (1 - .25 * crowd.v) - .02 * TRAVEL[R.r.id] };
    }).filter(Boolean).sort((a, b) => b.value - a.value);
    if (!per.length) continue;
    rows.push({ ...w, crowd, best: per[0], alt: per[1], value: per[0].value });
  }
  const key = { best: r => -r.value, snow: r => -(r.best.s.q * 10 + r.value / 100), quiet: r => r.crowd.v * 10 - r.value / 100, cheap: r => (r.vac + .3) / r.best.ski - r.value / 1000 }[opt.sort];
  rows.sort((a, b) => key(a) - key(b));
  const pick = [];
  for (const r of rows) { if (pick.length >= 10) break; if (!pick.some(p => !(r.to < p.from || r.from > p.to))) pick.push(r); }

  // big snow in sight (ensemble, next three weeks)
  const big = Object.values(snow).flatMap(R => (R.ens?.weeks || []).slice(0, 3).filter(w => (w.p30 || 0) >= .35).map(w => ({ R, w }))).sort((a, b) => b.w.p30 - a.w.p30);
  const bigHtml = big.length ? `<div class="vbig"><b>Viel Neuschnee in Sicht.</b> ${big.slice(0, 3).map(({ R, w }) => `${esc(SHORT[R.r.id] || R.r.name)} ${w.from <= today ? "diese Woche" : `${fmtDM(Date.parse(w.from))} bis ${fmtDM(Date.parse(w.to))}`}: ${Math.round(w.p30 * 100)} % Chance auf über 30 cm`).join(" · ")}. Am besten fährst du direkt danach, wenn es aufklart.</div>` : "";

  const holHtml = r => r.used.length ? `<span>${esc(r.used.join(", "))}</span>` : `<span>${r.off.length ? `frei nehmen: ${r.off.map(d => fmtWd(Date.parse(d + "T12:00:00Z"))).join(", ")}` : "nur Wochenende"}</span>`;
  el.innerHTML = bigHtml + (pick.length ? `<div class="vlist">${pick.map((r, i) => {
    const b = r.best, s = b.s;
    return `<div class="vrow">
      <div class="vwhen"><b>${lbl(r.from)} bis ${lbl(r.to)}</b><span>${r.len} Tage frei, ${b.ski} Skitage</span></div>
      <div class="vcost"><b class="tnum">${r.vac ? `${String(r.vac).replace(".", ",")} Urlaubstag${r.vac === 1 ? "" : "e"}` : "Kein Urlaub nötig"}</b>${holHtml(r)}</div>
      <div class="vsnow"><b>${esc(SHORT[b.R.r.id] || b.R.r.name)}</b><span>Schnee zu Beginn rund ${f0(s.base)} cm, Pulverchance ${Math.round(s.powder * 100)} %${r.alt ? ` · sonst ${esc(SHORT[r.alt.R.r.id] || r.alt.R.r.name)}` : ""}</span></div>
      <div class="vcrowd"><b class="c-${r.crowd.level.toLowerCase()}">${r.crowd.level}</b><span>${r.crowd.who.length ? `Ferien: ${esc(whoText(r.crowd.who))}` : "keine großen Ferien"}</span></div>
      <button class="vgo" data-i="${i}" title="Schneehöhe und Wetter für diese Tage im Detail">Prüfen ↗</button>
    </div>`;
  }).join("")}</div>` : `<p class="note">Mit diesen Einstellungen passt kein Zeitraum. Mehr Urlaubstage oder längere Fahrzeit erlauben.</p>`)
    + `<p class="note">Feiertage für Hessen. Anreise am Vorabend nach der Arbeit, Rückfahrt am letzten Abend; ab 6 Stunden Fahrt kostet die Anreise einen Skitag.
      Schnee auf 2000 m: heutige Schneehöhe der Messstation, dann das Wetter von 29 vergangenen Wintern, für die nächsten 5 Wochen nach dem GFS-Ensemble gewichtet, danach nach der CFSv2-Saisonprognose.
      Pulvertag heißt 20 cm in zwei Tagen bei Frost. Andrang aus den Schulferien in Deutschland (Bayern und Baden-Württemberg zählen mehr), den Niederlanden, Belgien, Österreich und der Schweiz, dazu Samstage. Fahrzeiten ab Darmstadt ohne Stau, grob. Saisonende je Region nach den üblichen Schließterminen der Lifte.</p>`;
  el.querySelectorAll(".vgo").forEach(b => b.onclick = () => { const r = pick[+b.dataset.i]; setTrip(r.best.R.r.id, r.from, r.to); location.hash = "ausblick"; });
}

function syncControls() {
  for (const [id, k] of [["vacBudget", "budget"], ["vacTravel", "travel"], ["vacSort", "sort"]])
    [...$(id).children].forEach(b => b.setAttribute("aria-pressed", String(b.dataset.v) === String(opt[k])));
}

export function initVacation(ctx) {
  for (const [id, k] of [["vacBudget", "budget"], ["vacTravel", "travel"], ["vacSort", "sort"]])
    $(id).addEventListener("click", e => {
      const b = e.target.closest("[data-v]"); if (!b) return;
      opt[k] = k === "sort" ? b.dataset.v : +b.dataset.v;
      if (k !== "sort") store.set(k === "budget" ? "vacBudget" : "vacTravel", opt[k]);
      renderVacation(ctx);
    });
}
