// Map view: relief, ski areas, cams, rain/snow radar (RainViewer) and the DWD snow map (grid.json).
import { AREAS } from "./areas.js?v=mxdc5g8a";
import { $, esc, f0, fmtTime, fmtWd, fmtDM, cached, touch } from "./util.js?v=mxdc5g8a";

const LEAFLET = "https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/";
let L, map, layers = {}, radar = { frames: [], idx: 0, timer: null }, mode = "radar", ctxRef;

function loadLeaflet() {
  if (window.L) return Promise.resolve(window.L);
  return new Promise((res, rej) => {
    const css = document.createElement("link"); css.rel = "stylesheet"; css.href = LEAFLET + "leaflet.min.css"; document.head.appendChild(css);
    const s = document.createElement("script"); s.src = LEAFLET + "leaflet.min.js"; s.onload = () => res(window.L); s.onerror = rej; document.head.appendChild(s);
  });
}

const dark = () => matchMedia("(prefers-color-scheme: dark)").matches;
const css = v => getComputedStyle(document.documentElement).getPropertyValue(v).trim();

export async function renderMap(ctx) {
  ctxRef = ctx;
  if (!map) {
    try { L = await loadLeaflet(); } catch { $("map").innerHTML = `<p class="note">Die Karte konnte nicht geladen werden.</p>`; return; }
    map = L.map("map", { zoomControl: true, attributionControl: true, minZoom: 5, maxZoom: 12 }).setView([46.75, 10.2], 7);
    // Relief (Esri hillshade) with borders and place names on top; both grey, quiet under the snow colours
    const esri = p => `https://server.arcgisonline.com/ArcGIS/rest/services/${p}/MapServer/tile/{z}/{y}/{x}`;
    L.tileLayer(esri("Elevation/World_Hillshade"), { maxNativeZoom: 13, maxZoom: 19, className: "basemap", attribution: 'Relief © Esri' }).addTo(map);
    map.createPane("labels").style.zIndex = 450; map.getPane("labels").style.pointerEvents = "none";
    layers.grid = L.layerGroup();
    layers.radar = L.layerGroup().addTo(map);
    L.tileLayer(esri("Reference/World_Boundaries_and_Places"), { pane: "labels", maxZoom: 19, className: "labels", attribution: 'Orte © Esri · Schnee: DWD ICON über <a href="https://open-meteo.com/">Open-Meteo</a>' }).addTo(map);
    layers.areas = L.layerGroup().addTo(map);
    layers.cams = L.layerGroup().addTo(map);
    const Probe = L.Control.extend({ options: { position: "bottomleft" }, onAdd: () => { const d = L.DomUtil.create("div", "probe"); d.hidden = true; return d; } });
    probeCtl = new Probe().addTo(map);
    map.on("mousemove click", probe);
    map.on("mouseout", () => probe());
    const zoomClass = () => map.getContainer().classList.toggle("z-near", map.getZoom() >= 8);
    map.on("zoomend", zoomClass); zoomClass();
    drawAreas();
  }
  setTimeout(() => map.invalidateSize(), 50);
  drawCams();
  setMode(mode);
}

function drawCams() {
  layers.cams.clearLayers();
  const showAll = $("mapAll").getAttribute("aria-pressed") === "true";
  const watched = new Set(ctxRef.watched().map(c => c.id));
  const list = showAll ? ctxRef.catalog().filter(c => watched.has(c.id) || c.elev >= 1500) : ctxRef.watched();
  for (const c of list.sort((a, b) => watched.has(a.id) - watched.has(b.id))) {
    const st = ctxRef.statusOf(c), w = watched.has(c.id);
    const m = L.circleMarker([c.lat, c.lon], {
      radius: w ? 7 : 3.5, weight: w ? 1.5 : 0, color: css("--ink"),
      fillColor: st === "snow" ? css("--accent") : w ? css("--paper") : css("--mute"), fillOpacity: w ? 1 : .7,
    }).addTo(layers.cams);
    const a = ctxRef.analyses[c.id];
    m.bindTooltip(`<b>${esc(c.name)}</b> · ${c.elev} m${a ? `<br>${ctxRef.stateText(c)} · ${f0(a.temp)} °C · ${f0(a.next24)} cm in 24 h` : ""}`, { direction: "top", offset: [0, -6] });
    m.on("click", () => { location.hash = encodeURIComponent(c.id); });
  }
}

function setMode(m) {
  mode = m;
  [...$("mapMode").children].forEach(b => b.setAttribute("aria-pressed", b.dataset.mode === m));
  $("radarCtl").hidden = m !== "radar";
  clearInterval(radar.timer); radar.timer = null; $("radarPlay").textContent = "▶ Abspielen";
  if (m === "radar") { map.removeLayer(layers.grid); layers.radar.addTo(map); loadRadar(); legend("radar"); }
  else { map.removeLayer(layers.radar); layers.grid.addTo(map); $("mapLegend").innerHTML = ""; loadGrid(m); }
  probe();
}

// RainViewer: radar frames of the past 2 h (10 min apart), snow shown in its own colours
async function loadRadar() {
  let d;
  try { d = await fetch("https://api.rainviewer.com/public/weather-maps.json").then(r => r.json()); }
  catch { $("radarTime").textContent = "Radar nicht verfügbar"; return; }
  layers.radar.clearLayers();
  radar.frames = [...(d.radar?.past || []), ...(d.radar?.nowcast || [])].map(f => ({
    time: f.time * 1000, future: (d.radar?.nowcast || []).includes(f),
    layer: L.tileLayer(`${d.host}${f.path}/256/{z}/{x}/{y}/4/1_1.png`, { opacity: 0, maxNativeZoom: 7, maxZoom: 12, attribution: '<a href="https://www.rainviewer.com/">RainViewer</a>' }).addTo(layers.radar),
  }));
  radar.idx = (d.radar?.past || []).length - 1;
  $("radarScrub").max = radar.frames.length - 1;
  showRadar(radar.idx);
}
function showRadar(i) {
  radar.frames.forEach((f, k) => f.layer.setOpacity(k === i ? .75 : 0));
  radar.idx = i; $("radarScrub").value = i;
  const f = radar.frames[i];
  $("radarTime").textContent = f ? `${fmtTime(f.time)}${f.future ? " · Vorhersage" : ""}` : "";
}

// Snow map: grid.json from the data branch (DWD ICON-D2 / ICON-EU, 0.15°, rebuilt every 12 h),
// drawn as a smooth field: bilinear between grid points, coloured per pixel, rows placed in Web Mercator.
const GRID_URL = "https://raw.githubusercontent.com/liquidxemm/snowwatch/data/grid.json";
const SNOW_STOPS = [[0.5, [150, 190, 255, 0]], [2, [150, 190, 255, .45]], [5, [90, 150, 245, .62]], [10, [40, 105, 230, .72]], [20, [30, 60, 190, .8]], [40, [110, 40, 190, .85]], [80, [200, 40, 160, .9]]];
const DEPTH_STOPS = [[2, [170, 200, 240, 0]], [10, [170, 200, 240, .4]], [30, [110, 160, 235, .55]], [60, [60, 115, 220, .65]], [100, [35, 70, 185, .75]], [200, [100, 45, 175, .82]], [400, [190, 45, 150, .88]]];
const LEGEND = { snow: [1, 5, 10, 20, 40, 80], depth: [10, 30, 60, 100, 200, 400] };
let grid = null, field = null;

function colour(stops, v) {
  if (!(v >= stops[0][0])) return null;
  for (let k = 1; k < stops.length; k++) if (v < stops[k][0]) {
    const [a, ca] = stops[k - 1], [b, cb] = stops[k], t = (v - a) / (b - a);
    return ca.map((x, n) => x + (cb[n] - x) * t);
  }
  return stops.at(-1)[1];
}
const rgba = c => `rgba(${c.slice(0, 3).map(Math.round).join(",")},${c[3]})`;

function sample(arr, lat, lon) {
  const { box, step, nx, ny } = grid;
  const fj = (lat - box.lat0) / step, fi = (lon - box.lon0) / step;
  if (fj < 0 || fi < 0 || fj > ny - 1 || fi > nx - 1) return null;
  const j = Math.min(ny - 2, Math.floor(fj)), i = Math.min(nx - 2, Math.floor(fi)), tj = fj - j, ti = fi - i;
  const v = (jj, ii) => arr[jj * nx + ii] ?? 0;
  return (v(j, i) * (1 - ti) + v(j, i + 1) * ti) * (1 - tj) + (v(j + 1, i) * (1 - ti) + v(j + 1, i + 1) * ti) * tj;
}

async function loadGrid(m) {
  layers.grid.clearLayers();
  $("mapNote").textContent = "Schneekarte wird geladen …";
  try { grid ||= await cached("snowgrid", 30 * 60e3, () => fetch(GRID_URL, { cache: "no-cache" }).then(r => { if (!r.ok) throw new Error(r.status); return r.json(); })); }
  catch { $("mapNote").textContent = "Die Schneekarte ist gerade nicht verfügbar. Sie wird zweimal am Tag neu gerechnet."; return; }
  const depthMode = m === "depth", days = depthMode ? 0 : +m;
  field = depthMode ? grid.depth : grid.snow.map(s => s.slice(0, days).reduce((a, v) => a + v, 0));
  const stops = depthMode ? DEPTH_STOPS : SNOW_STOPS, { box, nx, ny, step } = grid;
  const merc = lat => Math.log(Math.tan(Math.PI / 4 + lat * Math.PI / 360));
  const W = (nx - 1) * 8, Hh = Math.round((ny - 1) * 8 * 1.45), y0 = merc(box.lat0), y1 = merc(box.lat1);
  const cv = document.createElement("canvas"); cv.width = W; cv.height = Hh;
  const g = cv.getContext("2d"), img = g.createImageData(W, Hh);
  for (let r = 0; r < Hh; r++) {
    const lat = (2 * Math.atan(Math.exp(y1 - (r + .5) / Hh * (y1 - y0))) - Math.PI / 2) * 180 / Math.PI;
    for (let c = 0; c < W; c++) {
      const lon = box.lon0 + (c + .5) / W * (box.lon1 - box.lon0);
      const col = colour(stops, sample(field, lat, lon));
      if (!col) continue;
      // fade out over the outer grid cell so the field has no hard rectangle edge
      const edge = Math.min(lat - box.lat0, box.lat1 - lat, lon - box.lon0, box.lon1 - lon) / step;
      const o = (r * W + c) * 4;
      img.data[o] = col[0]; img.data[o + 1] = col[1]; img.data[o + 2] = col[2]; img.data[o + 3] = col[3] * 255 * Math.min(1, Math.max(0, edge));
    }
  }
  g.putImageData(img, 0, 0);
  L.imageOverlay(cv.toDataURL(), [[box.lat0, box.lon0], [box.lat1, box.lon1]], { opacity: 1, interactive: false, className: "snowfield" }).addTo(layers.grid);
  legend(depthMode ? "depth" : "snow");
  const upd = new Date(grid.updated).toLocaleString("de-DE", { weekday: "short", hour: "2-digit", minute: "2-digit" });
  const when = depthMode ? "Schneehöhe heute Mittag"
    : (() => { const t0 = Date.parse(grid.days[0] + "T12:00:00Z"), t1 = Date.parse(grid.days[days - 1] + "T12:00:00Z"); return `Neuschnee ${fmtWd(t0)} ${fmtDM(t0)}${days > 1 ? ` bis ${fmtWd(t1)} ${fmtDM(t1)}` : ""}`; })();
  $("mapNote").textContent = `${when} · ${grid.model}, Gitter ${String(step).replace(".", ",")}° (rund 12 × 17 km), gerechnet ${upd}. Werte gelten für die Geländehöhe des Gitterpunkts, Gipfel bekommen meist mehr. ${touch ? "Tippe" : "Fahre"} auf die Karte für den Wert an einer Stelle.`;
  probe();
}

// Value under the pointer (or the last tap)
let probeCtl;
function probe(e) {
  if (!probeCtl) return;
  const el = probeCtl.getContainer();
  if (mode === "radar" || !grid || !field) { el.hidden = true; return; }
  if (!e) { el.hidden = true; return; }
  const { lat, lng } = e.latlng, v = sample(field, lat, lng);
  if (v == null) { el.hidden = true; return; }
  const h = sample(grid.elev, lat, lng);
  el.hidden = false;
  el.innerHTML = `<b class="tnum">${v < 1 && v > 0 ? "< 1" : f0(v)} cm</b> ${mode === "depth" ? "Schneehöhe" : "Neuschnee"}<br><span>Gelände im Gitter ${f0(h)} m</span>`;
}

// Areas: square markers, names from zoom 8, click opens the area page
function drawAreas() {
  layers.areas.clearLayers();
  for (const a of AREAS) {
    L.marker([a.lat, a.lon], { icon: L.divIcon({ className: "areaMk", html: `<i></i><span>${esc(a.name)}</span>`, iconSize: [10, 10], iconAnchor: [5, 5] }), keyboard: false, title: a.name })
      .on("click", () => { location.hash = "gebiet-" + a.id; }).addTo(layers.areas);
  }
}

function legend(kind) {
  if (kind === "radar") {
    $("mapLegend").innerHTML = `<span>Niederschlagsradar, Schnee in Weiß-Blau-Tönen</span>`;
    $("mapNote").textContent = "Radar der letzten 2 Stunden und 30 Minuten Vorhersage, alle 10 Minuten.";
    return;
  }
  const stops = kind === "depth" ? DEPTH_STOPS : SNOW_STOPS;
  $("mapLegend").innerHTML = LEGEND[kind].map(v => `<span><i style="background:${rgba(colour(stops, v))}"></i>${v} cm</span>`).join("")
    + `<span><i class="sq"></i>Skigebiet</span>`;
}

export function initMapControls() {
  $("mapMode").addEventListener("click", e => { const b = e.target.closest("[data-mode]"); if (b && map) setMode(b.dataset.mode); });
  $("mapAll").onclick = () => { $("mapAll").setAttribute("aria-pressed", $("mapAll").getAttribute("aria-pressed") !== "true"); if (map) drawCams(); };
  $("radarScrub").addEventListener("input", e => { clearInterval(radar.timer); radar.timer = null; $("radarPlay").textContent = "▶ Abspielen"; showRadar(+e.target.value); });
  $("radarPlay").onclick = () => {
    if (radar.timer) { clearInterval(radar.timer); radar.timer = null; $("radarPlay").textContent = "▶ Abspielen"; return; }
    $("radarPlay").textContent = "❚❚ Pause";
    radar.timer = setInterval(() => showRadar((radar.idx + 1) % radar.frames.length), 600);
  };
}
export const refreshMapCams = () => { if (map && !$("viewMap").hidden) drawCams(); };
