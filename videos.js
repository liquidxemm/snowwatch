// Time-lapse videos built by the videos workflow (scripts/videos.mjs): season, snowfall events, yesterday.
// The manifest lives on the "media" branch, the MP4 files are assets of the release "videos".
import { esc, fmtDM, cached } from "./util.js?v=mxgm77sf";

const MANIFEST = "https://raw.githubusercontent.com/liquidxemm/snowwatch/media/videos.json";
// Served next to the site (Pages deploy, proper video/mp4) when available, else from the release
const getJson = url => fetch(url, { cache: "no-cache" }).then(r => { if (!r.ok) throw new Error(r.status); return r.json(); });
export const loadVideos = () => cached("videos", 30 * 60e3, async () => {
  try { const m = await getJson("videos/videos.json"); return { ...m, base: "videos/" }; }
  catch { return getJson(MANIFEST); }
});

const dm = d => fmtDM(Date.parse(d + "T12:00:00Z"));
function figure(m, v, title, sub) {
  const url = `${m.base}${v.file}?v=${v.built}`;
  return `<figure class="vid"><video src="${esc(url)}" controls playsinline muted loop preload="metadata"${v.w ? ` width="${v.w}" height="${v.h}"` : ""}></video>
    <figcaption><b>${esc(title)}</b> <span>${esc(sub)}</span> <a href="${esc(url)}" download>Speichern ↓</a></figcaption></figure>`;
}

// cam view: yesterday, the season so far, the latest snowfalls at this cam
export async function camVideos(id, el) {
  el.innerHTML = "";
  let m; try { m = await loadVideos(); } catch { return; }
  const parts = [];
  if (m.daily?.[id]) parts.push(figure(m, m.daily[id], "Gestern", `${dm(m.daily[id].d)}, Tageslicht in ${Math.round(m.daily[id].frames / 10)} Sekunden`));
  if (m.season?.[id]) { const s = m.season[id]; parts.push(figure(m, s, "Der Winter bisher", `ein klares Mittagsbild pro Tag, ${dm(s.from)} bis ${dm(s.to)}, ${s.days} Tage`)); }
  const evs = Object.entries(m.events || {}).filter(([, e]) => e.cams.some(c => c.id === id)).sort((a, b) => b[1].start - a[1].start).slice(0, 2);
  for (const [, e] of evs) { const v = e.cams.find(c => c.id === id); parts.push(figure(m, v, `Schneefall ${fmtDM(e.start)}`, e.ongoing ? "läuft noch, wird täglich verlängert" : "vom Einsetzen bis nach dem Aufklaren")); }
  if (parts.length) el.innerHTML = `<h2>Zeitraffer-Videos <span class="mute">aus den Archivbildern der Cam</span></h2><div class="vids">${parts.join("")}</div>`;
}

// event page: the snowfall at up to four cams
export async function eventVideos(key, el) {
  el.innerHTML = "";
  let m; try { m = await loadVideos(); } catch { return; }
  const e = m.events?.[key];
  if (!e?.cams?.length) return;
  el.innerHTML = `<h2>Zeitraffer <span class="mute">${e.ongoing ? "läuft noch, wird täglich verlängert" : "vom Einsetzen bis nach dem Aufklaren"}</span></h2><div class="vids">${e.cams.map(v => figure(m, v, v.name, `${v.frames} Bilder`)).join("")}</div>`;
}
