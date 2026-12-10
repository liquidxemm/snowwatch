// Time-lapse videos built by the videos workflow (scripts/videos.mjs): season, snowfall events, yesterday.
// The manifest lives on the "media" branch, the MP4 files are assets of the release "videos".
import { esc, fmtDM, cached } from "./util.js?v=mxi5i43d";

const RAW = "https://raw.githubusercontent.com/liquidxemm/snowwatch/media/";
const MANIFEST = RAW + "videos.json";
// Served next to the site (Pages deploy, proper video/mp4) when available, else from the release
const getJson = url => fetch(url, { cache: "no-cache" }).then(r => { if (!r.ok) throw new Error(r.status); return r.json(); });
export const loadVideos = () => cached("videos", 30 * 60e3, async () => {
  try { const m = await getJson("videos/videos.json"); return { ...m, base: "videos/" }; }
  catch { return { ...(await getJson(MANIFEST)), raw: true }; }
});

const dm = d => fmtDM(Date.parse(d + "T12:00:00Z"));
// Same-origin (Pages deploy): plain <video>. Otherwise the file comes from the media branch via
// raw.githubusercontent.com (CORS, but served as text/octet-stream, which Safari refuses to play),
// so it is fetched on tap and played from a blob with the right type. Poster = last frame.
function figure(m, v, title, sub) {
  const dl = `${m.base}${v.file}`;
  if (!m.raw) return `<figure class="vid"><video src="${esc(dl)}?v=${v.built}#t=0.1" controls playsinline muted loop preload="metadata"${v.w ? ` width="${v.w}" height="${v.h}"` : ""}></video>
    <figcaption><b>${esc(title)}</b> <span>${esc(sub)}</span> <a href="${esc(dl)}" download>Speichern ↓</a></figcaption></figure>`;
  const src = `${RAW}${v.file}?v=${v.built}`, poster = `${RAW}${v.file.replace(/\.mp4$/, ".jpg")}?v=${v.built}`;
  return `<figure class="vid"><div class="vbox"${v.w ? ` style="aspect-ratio:${v.w}/${v.h}"` : ""}><video data-src="${esc(src)}" poster="${esc(poster)}" playsinline muted loop preload="none"></video><button class="vplay" aria-label="Abspielen">▶</button></div>
    <figcaption><b>${esc(title)}</b> <span>${esc(sub)}</span> <a href="${esc(dl)}" download>Speichern ↓</a></figcaption></figure>`;
}

async function startBlob(btn) {
  const video = btn.parentElement.querySelector("video");
  btn.disabled = true; btn.textContent = "lädt …";
  try {
    const r = await fetch(video.dataset.src); if (!r.ok) throw new Error(r.status);
    const blob = new Blob([await r.arrayBuffer()], { type: "video/mp4" });
    video.src = URL.createObjectURL(blob); video.controls = true; btn.remove();
    await video.play().catch(() => {});
  } catch { btn.disabled = false; btn.textContent = "▶"; btn.title = "Laden fehlgeschlagen, nochmal tippen"; }
}
document.addEventListener("click", e => { const b = e.target.closest(".vplay"); if (b) startBlob(b); });

const relDay = d => { const k = Math.round((Date.parse(new Date().toISOString().slice(0, 10)) - Date.parse(d)) / 864e5); return k <= 0 ? "Heute" : k === 1 ? "Gestern" : dm(d); };

// cam view: yesterday, the season so far, the latest snowfalls at this cam
export async function camVideos(id, el) {
  el.innerHTML = "";
  let m; try { m = await loadVideos(); } catch { return 0; }
  const parts = [];
  if (m.daily?.[id]) parts.push(figure(m, m.daily[id], relDay(m.daily[id].d), `${dm(m.daily[id].d)}, Tageslicht in ${Math.round(m.daily[id].frames / 10)} Sekunden`));
  if (m.night?.[id]) { const n = m.night[id]; parts.push(figure(m, n, "Letzte Nacht", `${dm(n.d)} auf ${fmtDM(Date.parse(n.d + "T12:00:00Z") + 864e5)}, Sonnenuntergang bis -aufgang`)); }
  if (m.season?.[id]) { const s = m.season[id]; parts.push(figure(m, s, "Der Winter bisher", `ein klares Mittagsbild pro Tag, ${dm(s.from)} bis ${dm(s.to)}, ${s.days} Tage`)); }
  const evs = Object.entries(m.events || {}).filter(([, e]) => e.cams.some(c => c.id === id)).sort((a, b) => b[1].start - a[1].start).slice(0, 2);
  for (const [, e] of evs) { const v = e.cams.find(c => c.id === id); parts.push(figure(m, v, `Schneefall ${fmtDM(e.start)}`, e.ongoing ? "läuft noch, wird täglich verlängert" : "vom Einsetzen bis nach dem Aufklaren")); }
  el.innerHTML = parts.length ? `<div class="vids">${parts.join("")}</div>` : "";
  return parts.length;
}

// event page: the snowfall at up to four cams
export async function eventVideos(key, el) {
  el.innerHTML = "";
  let m; try { m = await loadVideos(); } catch { return; }
  const e = m.events?.[key];
  if (!e?.cams?.length) return;
  el.innerHTML = `<h2>Zeitraffer <span class="mute">${e.ongoing ? "läuft noch, wird täglich verlängert" : "vom Einsetzen bis nach dem Aufklaren"}</span></h2><div class="vids">${e.cams.map(v => figure(m, v, v.name, `${v.frames} Bilder`)).join("")}</div>`;
}
