// Areas: one page per ski area that gathers everything the tool knows about it, and the search that leads there.
import { fetchWeather, fetchPlan, fetchHistory, analyse, spread, powderDays, CODE_TEXT } from "./snow.js?v=mxoko4sa";
import { $, esc, f0, f1, fmtWd, fmtDM, fmtWhen, cached, store, DAY } from "./util.js?v=mxoko4sa";
import { loadOutlook, weeksHtml, seasonHtml, conditionStrip } from "./outlookpage.js?v=mxoko4sa";
import { loadLog, groupEvents } from "./season.js?v=mxoko4sa";
import { LEVEL_DE, levelSplit } from "./measure.js?v=mxoko4sa";

// Ski areas: name, other names people search for, centre and radius (km). Cams are assigned by distance.
// Bergfex blocks automated access, so its page addresses can't be checked: DuckDuckGo's "first result" jump finds the right page
const bergfex = a => `https://duckduckgo.com/?q=${encodeURIComponent(`! site:bergfex.at ${a.name} Schneebericht`)}`;

export const AREAS = [
  { id: "lech-zuers", name: "Lech Zürs", alias: ["lech", "zürs", "oberlech", "arlberg", "mohnenfluh", "rüfikopf", "kriegerhorn"], lat: 47.205, lon: 10.15, r: 6, ids: ["lech", "mohnenfluh", "ruefikopf", "oberlech", "annamarialech", "haldenhof", "schmelzhof"] },
  { id: "st-anton", name: "St. Anton am Arlberg", alias: ["st anton", "sankt anton", "stuben", "st christoph", "arlberg", "valluga", "galzig"], lat: 47.135, lon: 10.24, r: 6 },
  { id: "warth-schroecken", name: "Warth-Schröcken", alias: ["warth", "schröcken", "körbersee", "salober"], lat: 47.255, lon: 10.17, r: 5 },
  { id: "soelden", name: "Sölden", alias: ["soelden", "ötztal", "oetztal", "rettenbach", "tiefenbach", "gaislachkogl", "hochsölden", "schwarze schneid"], lat: 46.95, lon: 10.96, r: 8, ids: ["soelden-"] },
  { id: "obergurgl", name: "Obergurgl-Hochgurgl", alias: ["gurgl", "obergurgl", "hochgurgl", "ötztal"], lat: 46.87, lon: 11.03, r: 6, ids: ["gurgl-"] },
  { id: "vent", name: "Vent und Rofental", alias: ["vent", "rofental", "hintereisferner", "wildspitze", "hochjoch", "ötztal"], lat: 46.81, lon: 10.84, r: 9, ids: ["hintereisferner", "tisenjoch"] },
  { id: "pitztal", name: "Pitztaler Gletscher", alias: ["pitztal", "mittelberg", "braunschweiger hütte", "rifflsee"], lat: 46.92, lon: 10.87, r: 6, ids: ["pitztal-", "braunschweiger"] },
  { id: "stubai", name: "Stubaier Gletscher", alias: ["stubai", "neustift", "eisgrat", "schaufeljoch"], lat: 46.99, lon: 11.12, r: 9, ids: ["stubai-"] },
  { id: "ridnaun", name: "Ridnaun", alias: ["ridnaun", "val ridanna", "becherhaus", "übeltalferner"], lat: 46.94, lon: 11.22, r: 8, ids: ["ridnaun", "becherhaus"] },
  { id: "hintertux", name: "Hintertux und Zillertal", alias: ["hintertux", "tux", "tuxer", "gefrorene wand", "zillertal", "eggalm", "wanglspitze"], lat: 47.10, lon: 11.70, r: 10 },
  { id: "kaprun", name: "Kaprun und Kitzsteinhorn", alias: ["kaprun", "kitzsteinhorn", "zell am see", "mooserboden"], lat: 47.20, lon: 12.70, r: 9 },
  { id: "glockner", name: "Großglockner und Heiligenblut", alias: ["großglockner", "glockner", "heiligenblut", "pasterze", "adlersruhe", "franz josefs höhe", "oberwalder"], lat: 47.07, lon: 12.77, r: 8 },
  { id: "sonnblick", name: "Sonnblick und Rauris", alias: ["sonnblick", "rauris", "kolm saigurn", "goldbergkees"], lat: 47.06, lon: 12.96, r: 6 },
  { id: "moelltal", name: "Mölltaler Gletscher", alias: ["mölltal", "mölltaler", "flattach", "schareck", "eissee"], lat: 46.99, lon: 13.05, r: 6, ids: ["gletscher-"] },
  { id: "obertauern", name: "Obertauern", alias: ["obertauern", "seekarspitz"], lat: 47.25, lon: 13.56, r: 5 },
  { id: "dachstein", name: "Dachstein", alias: ["dachstein", "ramsau", "gjaidstein", "simonyhütte", "hallstatt"], lat: 47.48, lon: 13.62, r: 9 },
  { id: "zugspitze", name: "Zugspitze und Garmisch", alias: ["zugspitze", "garmisch", "partenkirchen", "ehrwald", "sonnalpin", "wetterstein"], lat: 47.42, lon: 11.0, r: 8 },
  { id: "oberstdorf", name: "Oberstdorf und Kleinwalsertal", alias: ["oberstdorf", "nebelhorn", "kleinwalsertal", "fellhorn", "kanzelwand"], lat: 47.40, lon: 10.28, r: 10 },
  { id: "montafon", name: "Montafon und Gargellen", alias: ["montafon", "gargellen", "schruns", "tschagguns", "silvretta"], lat: 46.99, lon: 9.93, r: 10 },
  { id: "damuels", name: "Damüls-Mellau", alias: ["damüls", "mellau", "faschina", "bregenzerwald"], lat: 47.28, lon: 9.89, r: 6 },
  { id: "saastal", name: "Saas-Fee und Saastal", alias: ["saas", "saas-fee", "saas fee", "saastal", "allalin", "hohsaas", "saas-grund", "mattmark"], lat: 46.10, lon: 7.95, r: 9 },
  { id: "jungfrau", name: "Jungfrau-Region", alias: ["jungfrau", "jungfraujoch", "grindelwald", "wengen", "mürren", "lauterbrunnen", "eiger"], lat: 46.58, lon: 7.97, r: 10 },
  { id: "chamonix", name: "Chamonix-Mont-Blanc", alias: ["chamonix", "aiguille du midi", "mont blanc"], lat: 45.90, lon: 6.88, r: 9 },
  { id: "cortina", name: "Cortina d'Ampezzo", alias: ["cortina", "ampezzo", "tofana", "tofane", "faloria", "cristallo", "cinque torri", "5 torri", "col gallina", "lagazuoi", "pomedes"], lat: 46.53, lon: 12.10, r: 9 },
  { id: "alta-badia", name: "Alta Badia", alias: ["alta badia", "corvara", "san cassiano", "st. kassian", "la villa", "gadertal"], lat: 46.56, lon: 11.89, r: 7 },
  { id: "groeden", name: "Gröden und Seiser Alm", alias: ["gröden", "val gardena", "st. christina", "wolkenstein", "seiser alm", "alpe di siusi", "zallinger"], lat: 46.56, lon: 11.70, r: 9 },
  { id: "kronplatz", name: "Kronplatz", alias: ["kronplatz", "plan de corones", "bruneck", "olang"], lat: 46.74, lon: 11.95, r: 9 },
];

const norm = s => String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/ß/g, "ss").replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();
const km = (a, b) => Math.hypot((a.lat - b.lat) * 111, (a.lon - b.lon) * 111 * Math.cos(a.lat * Math.PI / 180));
// Each cam belongs to one area: the one whose id prefixes name it, else the nearest area within its radius.
export function areaOfCam(c) {
  const forced = AREAS.find(a => (a.ids || []).some(p => c.id.startsWith(p)));
  if (forced) return forced;
  return AREAS.map(a => ({ a, d: km(a, c) })).filter(x => x.d <= x.a.r).sort((x, y) => x.d - y.d)[0]?.a || null;
}
export const areaCams = (a, catalog) => catalog.filter(c => areaOfCam(c) === a).sort((x, y) => y.elev - x.elev);

/* ---------- search ---------- */

// Places that have no cam of their own (Ischgl, Innsbruck, ...) via Open-Meteo geocoding, limited to the Alps.
const geoCache = new Map();
export function geocode(q) {
  const key = norm(q);
  if (!geoCache.has(key)) geoCache.set(key, fetch(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(q)}&count=10&language=de&format=json`)
    .then(r => { if (!r.ok) throw new Error(r.status); return r.json(); })
    .then(j => (j.results || []).filter(p => p.latitude > 44.5 && p.latitude < 48.6 && p.longitude > 5 && p.longitude < 17)
      .sort((a, b) => (b.population || 0) - (a.population || 0))[0] || null)
    .catch(() => { geoCache.delete(key); return null; }));   // do not remember failures, try again next time
  return geoCache.get(key);
}

// Smart cam search: name, title and id, the area a cam belongs to (and its other names), else the nearest cams to a place.
export async function findCams(q, catalog) {
  const n = norm(q);
  if (n.length < 2) return { hits: [], place: null };
  const words = n.split(" ");
  const has = t => words.every(w => norm(t).includes(w));
  const hits = [];
  for (const c of catalog) {
    const a = areaOfCam(c);
    if (has(`${c.name} ${c.title} ${c.id}`)) hits.push({ c, why: a ? a.name : "", rank: 0 });
    else if (a && (has(a.name) || a.alias.some(has))) hits.push({ c, why: a.name, rank: 1 });
  }
  hits.sort((x, y) => x.rank - y.rank || y.c.elev - x.c.elev);
  let place = null;
  if (hits.length < 4) {
    place = await geocode(q);
    if (place) {
      const p = { lat: place.latitude, lon: place.longitude }, seen = new Set(hits.map(h => h.c.id));
      catalog.map(c => ({ c, d: km(p, c) })).filter(x => x.d <= 40 && !seen.has(x.c.id)).sort((x, y) => x.d - y.d).slice(0, 12)
        .forEach(x => hits.push({ c: x.c, why: `${x.d < 10 ? x.d.toFixed(1).replace(".", ",") : Math.round(x.d)} km von ${place.name}`, rank: 2, d: x.d }));
    }
  }
  return { hits, place };
}

export function search(q, catalog) {
  const n = norm(q);
  if (n.length < 2) return [];
  const words = n.split(" ");
  const hit = text => { const t = norm(text); return words.every(w => t.includes(w)) ? (t.startsWith(n) || t.split(" ").includes(n) ? 2 : 1) : 0; };
  const areas = AREAS.map(a => ({ type: "area", a, score: Math.max(hit(a.name) * 3, ...a.alias.map(x => hit(x) * 2.5)) }))
    .filter(x => x.score > 0).map(x => ({ ...x, count: areaCams(x.a, catalog).length }));
  const cams = catalog.map(c => ({ type: "cam", c, score: Math.max(hit(c.name) * 2, hit(c.id), hit(c.title) * .8) })).filter(x => x.score > 0);
  return [...areas, ...cams].sort((x, y) => y.score - x.score || (y.count || 0) - (x.count || 0) || (y.c?.elev || 0) - (x.c?.elev || 0)).slice(0, 10);
}

export function initSearch(ctx) {
  const input = $("search"), box = $("searchResults");
  let results = [], sel = 0;
  const go = r => { if (!r) return; box.hidden = true; input.value = ""; input.blur(); location.hash = r.type === "area" ? "gebiet-" + r.a.id : encodeURIComponent(r.c.id); };
  const draw = () => {
    box.hidden = !results.length;
    box.innerHTML = results.map((r, i) => `<button role="option" data-i="${i}" aria-selected="${i === sel}">${r.type === "area"
      ? `<b>${esc(r.a.name)}</b><span>Gebiet · ${r.count} Cams</span>`
      : `<b>${esc(r.c.name)}</b><span>Cam · ${r.c.elev} m${r.why ? ` · ${esc(r.why)}` : areaOfCam(r.c) ? ` · ${esc(areaOfCam(r.c).name)}` : ""}</span>`}</button>`).join("")
      || "";
  };
  let typed = 0;
  input.addEventListener("input", async () => {
    const q = input.value, my = ++typed;
    results = search(q, ctx.catalog()); sel = 0; draw();
    if (q.trim().length < 3 || results.length >= 3) return;
    // no area or cam of that name: look the place up and offer its nearest cams
    const place = await geocode(q.trim());
    if (my !== typed) return;
    if (place) {
      const near = await findCams(q.trim(), ctx.catalog());
      const nearest = near.hits.filter(h => h.rank === 2).slice(0, 4);
      results = [...results, ...nearest.map(h => ({ type: "cam", c: h.c, why: h.why }))];
      draw();
    } else if (!results.length) { box.hidden = false; box.innerHTML = `<p class="note">Nichts gefunden.</p>`; }
  });
  input.addEventListener("keydown", e => {
    if (e.key === "ArrowDown") { e.preventDefault(); sel = Math.min(results.length - 1, sel + 1); draw(); }
    else if (e.key === "ArrowUp") { e.preventDefault(); sel = Math.max(0, sel - 1); draw(); }
    else if (e.key === "Enter") { e.preventDefault(); go(results[sel]); }
    else if (e.key === "Escape") { box.hidden = true; input.blur(); }
  });
  box.addEventListener("mousedown", e => { const b = e.target.closest("[data-i]"); if (b) { e.preventDefault(); go(results[+b.dataset.i]); } });
  input.addEventListener("blur", () => setTimeout(() => { box.hidden = true; }, 150));
  input.addEventListener("focus", () => { if (results.length) box.hidden = false; });
}

/* ---------- area page ---------- */

const dl = d => { const t = Date.parse(d + "T12:00:00Z"); return `${fmtWd(t)} ${fmtDM(t)}`; };
const tint = cm => `color-mix(in srgb, var(--accent) ${Math.round(Math.min(1, cm / 30) * 55)}%, transparent)`;

export async function renderArea(ctx, id) {
  const a = AREAS.find(x => x.id === id);
  if (!a) { $("aHead").innerHTML = `<h1>Gebiet nicht gefunden</h1>`; return; }
  const cams = areaCams(a, ctx.catalog());
  const withImg = cams.filter(c => c.img);
  const elevs = cams.map(c => c.elev);
  $("aHead").innerHTML = `<h1>${esc(a.name)}</h1><div class="meta"><span>${cams.length} Cams${elevs.length ? ` · ${Math.min(...elevs)}–${Math.max(...elevs)} m` : ""}</span>
    <span><button id="aWatchAll"></button>&emsp;<button id="aTrip">Urlaubs-Check ↗</button>&emsp;<a href="${bergfex(a)}" target="_blank" rel="noopener" title="Schneebericht und Lifte bei Bergfex">Bergfex ↗</a></span></div>`;
  const updateWatch = () => {
    const missing = cams.filter(c => !ctx.isWatched(c.id));
    $("aWatchAll").textContent = missing.length ? `□ Alle ${cams.length} beobachten` : "■ Alle beobachtet";
    $("aWatchAll").onclick = () => { (missing.length ? missing : cams).forEach(c => ctx.toggleWatch(c.id)); updateWatch(); };
  };
  if (cams.length) updateWatch(); else $("aWatchAll").hidden = true;
  ["aFacts", "aLead", "aWall", "aPlan", "aCond", "aWeeks", "aSeason", "aEvents"].forEach(k => { $(k).innerHTML = ""; });
  if (!cams.length) { $("aLead").innerHTML = `<p class="note">Für dieses Gebiet gibt es im Katalog noch keine Cam.</p>`; return; }

  // cams: images right away
  $("aWall").innerHTML = withImg.map(c => `<button class="tile" data-open="${esc(c.id)}"><span class="frame"><img src="${esc(c.img)}" alt="Aktuelles Bild ${esc(c.name)}" loading="lazy" onerror="this.style.visibility='hidden'"></span>
      <span class="cap"><span class="alt">${c.elev}</span><b>${esc(c.name)}</b><i class="sq" data-sq="${esc(c.id)}" aria-hidden="true"></i></span><span class="sub" data-sub="${esc(c.id)}" style="display:block">&nbsp;</span></button>`).join("")
    + (cams.length > withImg.length ? `<p class="note" style="grid-column:1/-1">Ohne Bild: ${cams.filter(c => !c.img).map(c => `<button data-open="${esc(c.id)}" style="text-decoration:underline">${esc(c.name)}</button>`).join(", ")}</p>` : "");
  const token = (renderArea.token = (renderArea.token || 0) + 1);
  const still = () => token === renderArea.token;

  // weather now and the 7-day models for the (up to 12) cams
  const sub = cams.slice(0, 12);
  const [ws, plans] = await Promise.all([
    fetchWeather(sub).catch(() => null),
    cached("plan:" + sub.map(c => c.id).join(","), 30 * 60e3, () => fetchPlan(sub)).catch(() => null),
  ]);
  if (!still()) return;
  const an = ws ? Object.fromEntries(sub.map((c, i) => [c.id, analyse(ws[i])])) : {};
  for (const c of sub) {
    const x = an[c.id]; if (!x) continue;
    const st = x.snowingNow ? "snow" : x.next3 >= .5 ? "soon" : "dry";
    const sq = document.querySelector(`#aWall [data-sq="${CSS.escape(c.id)}"]`); if (sq) sq.className = "sq " + st;
    const sb = document.querySelector(`#aWall [data-sub="${CSS.escape(c.id)}"]`);
    if (sb) sb.textContent = [st === "snow" ? "Schneefall" : st === "soon" ? "Schnee in < 3 h" : ctx.codeText(x.code), `${f1(x.temp)} °C`, `${f1(x.past24)} cm in 24 h`].filter(Boolean).join(" · ");
  }

  // facts
  const top = sub[0], low = sub[sub.length - 1];
  const sTop = ctx.stationFor(top), sLow = sub.length > 1 ? ctx.stationFor(low) : null, b = ctx.bulletinFor(top);
  const snowing = sub.filter(c => an[c.id]?.snowingNow);
  const n3 = c => plans ? (plans[sub.indexOf(c)]?.snow.slice(0, 3).reduce((s, v) => s + (v || 0), 0) ?? null) : null;
  const most = plans ? sub.slice().sort((x, y) => (n3(y) || 0) - (n3(x) || 0))[0] : null;
  $("aFacts").innerHTML =
    `<div class="${snowing.length ? "hot" : ""}"><dt>Jetzt</dt><dd>${an[top.id] ? `${f1(an[top.id].temp)} °C` : "–"}<span>${snowing.length ? `Schneefall an ${snowing.length} von ${sub.length} Cams` : "kein Schneefall"} · oben (${top.elev} m)</span></dd></div>` +
    `<div class="${n3(most) >= 10 ? "hot" : ""}"><dt>Neuschnee, 3 Tage</dt><dd>${most ? `${f0(n3(most))} cm` : "–"}<span>${most ? `${esc(most.name)}${sub.length > 1 && most !== low ? ` · unten ${f0(n3(low))} cm` : ""}` : "Prognose nicht verfügbar"}</span></dd></div>` +
    `<div><dt>Schneehöhe gemessen</dt><dd>${sTop ? `${f0(sTop.hs)} cm` : "–"}<span>${sTop ? `${esc(sTop.name)}, ${sTop.elev} m${sTop.d24 != null ? ` · ${sTop.d24 >= 0 ? "+" : ""}${f0(sTop.d24)} cm in 24 h` : ""}${sLow && sLow.id !== sTop.id ? `<br>${esc(sLow.name)}, ${sLow.elev} m: ${f0(sLow.hs)} cm` : ""}` : "keine Messstation in der Nähe"}</span></dd></div>` +
    `<div><dt>Lawinengefahr</dt><dd>${b && b.valid ? `${ctx.levelBadge(b, true)} ${LEVEL_DE[b.level]}` : "–"}<span>${b && b.valid ? [levelSplit(b), b.problems.join(", ")].filter(Boolean).join(" · ") : b ? "kein aktueller Bericht" : "kein offener Bericht für diese Region"}</span></dd></div>`;

  // lead sentence
  if (plans) {
    const tot7 = plans.map(p => p.snow.reduce((s, v) => s + (v || 0), 0));
    const k7 = tot7.indexOf(Math.max(...tot7));
    const pw = plans.flatMap((p, i) => powderDays(p).map((on, k) => on ? { i, k } : null).filter(Boolean)).sort((x, y) => x.k - y.k)[0];
    $("aLead").innerHTML = `<p class="olead">${snowing.length ? "Gerade schneit es. " : ""}In den nächsten 3 Tagen ${n3(most) >= 1 ? `bis zu <b>${f0(n3(most))} cm</b> (${esc(most.name)})` : "kaum Neuschnee"}, in 7 Tagen bis zu <b>${f0(tot7[k7])} cm</b>.${pw ? ` Nächster Pulvertag: ${dl(plans[pw.i].days[pw.k])} bei ${esc(sub[pw.i].name)}.` : ""}</p>`;
  }

  // 7-day table
  if (plans) {
    const days = plans[0].days;
    $("aPlan").innerHTML = `<div class="scrollx"><table class="ptab"><thead><tr><th class="l">Cam</th>${days.map(d => { const t = Date.parse(d + "T12:00:00Z"); return `<th><span class="wd">${fmtWd(t)}</span><span class="dm">${fmtDM(t)}</span></th>`; }).join("")}<th>7 Tage</th></tr></thead><tbody>
      ${sub.map((c, i) => { const p = plans[i], pw = powderDays(p), tot = p.snow.reduce((s, v) => s + (v || 0), 0);
        return `<tr><th class="l"><button data-open="${esc(c.id)}"><span class="alt">${c.elev}</span> ${esc(c.name)}</button></th>
        ${days.map((_, k) => { const s = p.snow[k] || 0, sp = spread(p, "snow", k);
          return `<td class="${pw[k] ? "pow" : ""}" style="background:${s >= .5 ? tint(s) : "transparent"}"><b>${s >= .5 ? f0(s) : "·"}</b>${sp && sp.n > 1 && sp.max - sp.min >= 1 ? `<span class="rng">${f0(sp.min)}–${f0(sp.max)}</span>` : `<span class="rng">&nbsp;</span>`}<span class="sun"><i style="width:${Math.min(100, (p.sun[k] || 0) / 10 * 100)}%"></i></span>${pw[k] ? `<span class="tag">Pulver</span>` : ""}</td>`; }).join("")}
        <td class="tot"><b>${f0(tot)}</b></td></tr>`; }).join("")}</tbody></table></div>`;
  } else $("aPlan").innerHTML = `<p class="note">Prognose gerade nicht verfügbar.</p>`;

  // snow condition at a mid-height cam
  const mid = sub.slice().sort((x, y) => Math.abs(x.elev - 2200) - Math.abs(y.elev - 2200))[0];
  try {
    const h = await fetchHistory(mid, 7);
    if (!still()) return;
    $("aCond").innerHTML = `<p class="note" style="margin-top:4px">Auf Höhe von ${esc(mid.name)} (${mid.elev} m).</p>` + conditionStrip(h);
  } catch { $("aCond").innerHTML = `<p class="note">Wetterdaten gerade nicht verfügbar.</p>`; }

  // weeks and season from the nearest outlook region
  try {
    const ol = await loadOutlook();
    if (!still()) return;
    const reg = ol.regions.map(r => ({ r, d: km(r, a) })).sort((x, y) => x.d - y.d)[0];
    if (reg && reg.d < 45) {
      $("aWeeks").innerHTML = `<p class="note" style="margin-top:4px">Region ${esc(reg.r.name)}.</p>` + weeksHtml(ol.ensemble?.[reg.r.id]);
      $("aSeason").innerHTML = seasonHtml(ol.seasonal?.[reg.r.id], ol.seasonalHigh?.[reg.r.id]);
      $("aTrip").onclick = () => { store.set("olRegion", reg.r.id); location.hash = "ausblick"; };
    } else {
      $("aWeeks").innerHTML = `<p class="note">Für dieses Gebiet gibt es noch keine Langfristdaten. Sie kommen, sobald eine seiner Cams beobachtet wird.</p>`;
      $("aTrip").onclick = () => { location.hash = "ausblick"; };
    }
  } catch { $("aWeeks").innerHTML = `<p class="note">Langfristdaten gerade nicht verfügbar.</p>`; }

  // past snow events at these cams
  const ids = new Set(cams.map(c => c.id));
  const evs = groupEvents(await loadLog()).filter(e => e.cams.some(x => ids.has(x.id)));
  if (!still()) return;
  $("aEvents").innerHTML = evs.length ? evs.slice(0, 8).map(e => `<button class="evrow" data-event="${e.key}"><span class="when">${fmtDM(e.start)}</span>
      <span><b>${e.ongoing ? "Schneefall läuft" : "Schneefall"}</b> · ${e.cams.filter(x => ids.has(x.id)).length} Cams hier</span><span class="mute">${fmtWhen(e.start)}</span></button>`).join("")
    : `<p class="note">Noch keine Schneeereignisse im Log. Das Log erfasst nur beobachtete Cams.</p>`;
}
