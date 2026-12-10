// Time-lapse videos from the cams' own archive frames (ffmpeg, no AI):
//  - season:  one clear midday frame per day since October, per watched cam ("der Winter in Sekunden")
//  - events:  each snowfall from the log, a few hours before the start until after it clears, up to 4 cams
//  - daily:   yesterday in daylight for a few favourite cams (Mohnenfluh)
//  - night:   last night (sunset to sunrise) for the same cams; needs the run after ~9:00 local
// Videos go to the GitHub release "videos" (the workflow uploads everything in <outDir>), the manifest
// videos.json to the "media" branch. Frames are cached between runs (actions/cache on <cacheDir>).
// Usage: node scripts/videos.mjs <prev videos.json> <out videos.json> <outDir> <cacheDir>
import { readFile, writeFile, mkdir, stat, rm, symlink } from "node:fs/promises";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { resolve } from "node:path";
import jpeg from "jpeg-js";
import { frameUrl, hasArchive, isPanorama } from "../archive.js";

const run = promisify(execFile);
const [prevPath = "prev-videos.json", outPath = "videos.json", outDir = "video-out", cacheDir = "frame-cache"] = process.argv.slice(2);
const root = new URL("../", import.meta.url);
const readJson = async (p, d) => { try { return JSON.parse(await readFile(p, "utf8")); } catch { return d; } };

const DAILY_CAMS = ["mohnenfluh"];
const MAX_EVENT_VIDEOS = 8;                 // per run, newest events first; the backlog fills over a few days
const DEADLINE = Date.now() + 35 * 60e3;    // stop starting new videos after 35 minutes
const H = 3600e3, DAY = 24 * H, TZ = "Europe/Vienna";
const UA = { headers: { "User-Agent": "snowwatch (private snow dashboard, github.com/liquidxemm/snowwatch)" } };

const prev = await readJson(prevPath, {});
const catalog = (await readJson(new URL("cams.json", root), { cams: [] })).cams;
const byId = Object.fromEntries(catalog.map(c => [c.id, c]));
const watch = await readJson(new URL("watchlist.json", root), []);
const ONLY = process.env.ONLY ? process.env.ONLY.split(",") : null;   // testing: limit to some cams
const watched = (Array.isArray(watch) ? watch : watch.cams || []).map(id => byId[id]).filter(c => c && hasArchive(c) && (!ONLY || ONLY.includes(c.id)));
const log = await readJson(new URL("data/log.json", root), []);

const out = { updated: Date.now(), base: "https://github.com/liquidxemm/snowwatch/releases/download/videos/", pick: prev.pick || {}, season: prev.season || {}, events: prev.events || {}, daily: prev.daily || {}, night: prev.night || {} };
await mkdir(outDir, { recursive: true });

// ---------- helpers ----------
const hourOf = t => +new Date(t).toLocaleString("en-GB", { timeZone: TZ, hour: "2-digit", hourCycle: "h23" });
const dayKey = t => new Date(t).toLocaleDateString("sv-SE", { timeZone: TZ });
// local wall-clock time of a day as UTC ms (Vienna, DST-aware)
function localTime(d, hh, mm = 0) {
  const guess = Date.parse(`${d}T${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}:00Z`);
  return guess - ((hourOf(guess) - hh + 24) % 24) * H;     // Vienna is 1 or 2 hours ahead of UTC
}
// sun elevation in degrees at a place and time (NOAA approximation, good to a fraction of a degree)
function sunElevation(lat, lon, t) {
  const d = t / DAY - 10957.5, g = (357.529 + .98560028 * d) * Math.PI / 180, q = 280.459 + .98564736 * d;
  const L = (q + 1.915 * Math.sin(g) + .02 * Math.sin(2 * g)) * Math.PI / 180, e = (23.439 - 3.6e-7 * d) * Math.PI / 180;
  const dec = Math.asin(Math.sin(e) * Math.sin(L)), ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L));
  const gmst = (18.697374558 + 24.06570982441908 * d) % 24, ha = ((gmst * 15 + lon) * Math.PI / 180) - ra, la = lat * Math.PI / 180;
  return Math.asin(Math.sin(la) * Math.sin(dec) + Math.cos(la) * Math.cos(dec) * Math.cos(ha)) * 180 / Math.PI;
}
const stepOf = c => Math.max(c.interval || 600, c.source === "panomax" ? 300 : 600) * 1000;

async function getFrame(c, t, size) {
  const file = `${cacheDir}/${c.id}/${size}/${t}.jpg`;
  try { if ((await stat(file)).size > 3000) return file; } catch {}
  const url = await frameUrl(c, t, size);
  if (!url) return null;
  try {
    const r = await fetch(url, UA);
    if (!r.ok) return null;
    const b = Buffer.from(await r.arrayBuffer());
    if (b.length < 3000 || b[0] !== 0xff || b[1] !== 0xd8) return null;
    await mkdir(`${cacheDir}/${c.id}/${size}`, { recursive: true });
    await writeFile(file, b);
    return file;
  } catch { return null; }
}
// run tasks with limited parallelism
async function pool(items, n, fn) {
  const res = new Array(items.length); let i = 0;
  await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) { const k = i++; res[k] = await fn(items[k], k); } }));
  return res;
}
// brightness, contrast and sharpness on a ~200 px greyscale copy (same idea as scripts/visibility.mjs)
async function metrics(file) {
  try {
    const img = jpeg.decode(await readFile(file), { useTArray: true, maxMemoryUsageInMB: 512 });
    const f = Math.max(1, Math.floor(img.width / 200)), w = Math.floor(img.width / f), h = Math.floor(img.height / f);
    const g = new Float32Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = (y * f * img.width + x * f) * 4; g[y * w + x] = .299 * img.data[i] + .587 * img.data[i + 1] + .114 * img.data[i + 2]; }
    const y0 = Math.floor(h * .08); let n = 0, s = 0, q = 0;
    for (let y = y0; y < h; y++) for (let x = 0; x < w; x++) { const v = g[y * w + x]; s += v; q += v * v; n++; }
    const mean = s / n, std = Math.sqrt(Math.max(0, q / n - mean * mean));
    let ls = 0, lq = 0, m = 0;
    for (let y = y0 + 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { const i = y * w + x, l = g[i - 1] + g[i + 1] + g[i - w] + g[i + w] - 4 * g[i]; ls += l; lq += l * l; m++; }
    return { mean, std, sharp: lq / m - (ls / m) ** 2, w: img.width, h: img.height };
  } catch { return null; }
}
const clarity = m => (!m || m.mean < 45 ? -1 : m.sharp * Math.min(1, m.std / 45));

async function encode(files, name, { fps = 10, width }) {
  const dir = `${cacheDir}/_seq_${name}`;
  await rm(dir, { recursive: true, force: true }); await mkdir(dir, { recursive: true });
  for (let k = 0; k < files.length; k++) await symlink(resolve(files[k]), `${dir}/${String(k).padStart(5, "0")}.jpg`);
  const m = await metrics(files[Math.floor(files.length / 2)]);
  const W = Math.min(width, m?.w || width) & ~1, Hh = Math.round(W * ((m?.h || 9) / (m?.w || 16)) / 2) * 2;
  await run("ffmpeg", ["-loglevel", "error", "-y", "-framerate", String(fps), "-i", `${dir}/%05d.jpg`,
    "-vf", `scale=${W}:${Hh},framerate=fps=30:interp_start=0:interp_end=255:scene=100,format=yuv420p`,
    "-c:v", "libx264", "-crf", "26", "-preset", "medium", "-movflags", "+faststart", `${outDir}/${name}.mp4`], { maxBuffer: 1 << 24 });
  await rm(dir, { recursive: true, force: true });
  const size = (await stat(`${outDir}/${name}.mp4`)).size;
  console.log(`${name}.mp4: ${files.length} frames, ${(size / 1e6).toFixed(1)} MB`);
  return { file: `${name}.mp4`, frames: files.length, size, w: W, h: Hh, built: Date.now() };
}
// daylight frames of a cam between two times, every <step>
// daylight frames (sun above 1°) by default; night = the rest (floodlight / infrared), only black frames dropped
async function framesBetween(c, from, to, every, night = false) {
  const step = Math.max(stepOf(c), every), ts = [];
  for (let t = Math.ceil(from / step) * step; t <= to; t += step) if ((sunElevation(c.lat, c.lon, t) > 1) !== night) ts.push(t);
  const size = isPanorama(c) ? "view" : "large";
  const files = (await pool(ts, 6, t => getFrame(c, t, size))).filter(Boolean);
  const ms = await pool(files, 4, metrics);
  return files.filter((f, k) => ms[k] && ms[k].mean >= (night ? 6 : 40));   // drop the odd dark frame
}

// ---------- 1. season: one clear midday frame per day ----------
const today = dayKey(Date.now());
const yday = dayKey(Date.now() - DAY);
const seasonStart = `${+today.slice(5, 7) >= 9 ? today.slice(0, 4) : +today.slice(0, 4) - 1}-10-01`;
for (const c of watched) {
  if (Date.now() > DEADLINE) break;
  const pick = out.pick[c.id] ||= {};
  // days still to choose: yesterday first, then backfill up to 24 older days per run
  const todo = [];
  for (let t = Date.parse(today + "T12:00:00Z") - DAY; dayKey(t) >= seasonStart && todo.length < 25; t -= DAY) if (!(dayKey(t) in pick)) todo.push(dayKey(t));
  for (const d of todo) {
    const slots = []; for (let mm = 10 * 60 + 30; mm <= 14 * 60 + 30; mm += 30) slots.push(localTime(d, Math.floor(mm / 60), mm % 60));
    const thumbs = await pool(slots, 5, t => getFrame(c, t, "thumb"));
    const ms = await pool(thumbs, 5, f => (f ? metrics(f) : null));
    let best = null, bs = -1;
    ms.forEach((m, k) => { const s = clarity(m); if (s > bs) { bs = s; best = slots[k]; } });
    pick[d] = bs > 0 ? best : null;
  }
  const days = Object.entries(pick).filter(([d, t]) => t && d >= seasonStart).sort();
  const last = out.season[c.id];
  if (days.length < 5 || (last && last.to === days.at(-1)[0] && last.days === days.length)) continue;
  const files = (await pool(days, 6, ([, t]) => getFrame(c, t, isPanorama(c) ? "view" : "large"))).filter(Boolean);
  if (files.length < 5) continue;
  try { out.season[c.id] = { ...(await encode(files, `season-${c.id}`, { fps: 6, width: isPanorama(c) ? 1920 : 1200 })), days: files.length, from: days[0][0], to: days.at(-1)[0] }; }
  catch (e) { console.log("season", c.id, "failed", e.message); }
}

// ---------- 2. snowfall events ----------
function groupEvents(entries) {
  const open = {}, iv = [];
  for (const e of entries.slice().sort((a, b) => a.t - b.t)) {
    if (e.type === "start" || e.type === "first") { if (!open[e.id]) open[e.id] = { id: e.id, start: e.t, end: null }; }
    else if (e.type === "stop" && open[e.id]) { open[e.id].end = e.t; iv.push(open[e.id]); delete open[e.id]; }
  }
  iv.push(...Object.values(open)); iv.sort((a, b) => a.start - b.start);
  const evs = [];
  for (const x of iv) {
    const ev = evs.at(-1), evEnd = ev && (ev.ongoing ? Date.now() : ev.end);
    if (ev && x.start <= evEnd + 12 * H) { ev.cams.push(x); ev.ongoing ||= !x.end; ev.end = Math.max(ev.end || 0, x.end || 0); }
    else evs.push({ start: x.start, end: x.end || 0, ongoing: !x.end, cams: [x] });
  }
  return evs.map(e => ({ ...e, key: dayKey(e.start) })).reverse();
}
let built = 0;
for (const ev of groupEvents(log)) {
  if (built >= MAX_EVENT_VIDEOS || Date.now() > DEADLINE) break;
  const rec = out.events[ev.key];
  if (rec?.final) continue;
  if (rec && ev.ongoing && Date.now() - rec.built < 20 * H) continue;      // ongoing: once a day is enough
  const end = ev.ongoing ? Date.now() : Math.min(Date.now(), ev.end + 15 * H);
  // up to 4 cams with an archive, longest snowfall first, watched ones preferred
  const ids = [...new Set(ev.cams.sort((a, b) => ((b.end || Date.now()) - b.start) - ((a.end || Date.now()) - a.start)).map(x => x.id))]
    .map(id => byId[id]).filter(c => c && hasArchive(c) && (!ONLY || ONLY.includes(c.id)))
    .sort((a, b) => watched.includes(b) - watched.includes(a)).slice(0, 4);
  const vids = [];
  for (const c of ids) {
    if (built >= MAX_EVENT_VIDEOS || Date.now() > DEADLINE) break;
    const files = await framesBetween(c, ev.start - 4 * H, end, 20 * 60e3);
    if (files.length < 8) continue;
    try { vids.push({ id: c.id, name: c.name, ...(await encode(files, `event-${ev.key}-${c.id}`, { fps: 10, width: isPanorama(c) ? 1920 : 1200 })) }); built++; }
    catch (e) { console.log("event", ev.key, c.id, "failed", e.message); }
  }
  if (vids.length) out.events[ev.key] = { start: ev.start, end: ev.end || null, ongoing: ev.ongoing, final: !ev.ongoing && Date.now() > ev.end + 15 * H, built: Date.now(), cams: vids };
}

// ---------- 3. the latest complete day (today once it is past 17:00 local, else yesterday) ----------
const dayDone = Date.now() > localTime(today, 17) ? today : yday;
for (const id of DAILY_CAMS) {
  const c = byId[id];
  if (!c || !hasArchive(c) || (out.daily[id]?.d === dayDone && out.daily[id]?.full) || Date.now() > DEADLINE) continue;
  const files = await framesBetween(c, localTime(dayDone, 7), localTime(dayDone, 18), stepOf(c));
  if (files.length < 8) continue;
  try { out.daily[id] = { d: dayDone, full: true, ...(await encode(files, `day-${id}`, { fps: 10, width: 1200 })) }; }
  catch (e) { console.log("daily", id, "failed", e.message); }
}

// ---------- 4. last night (yesterday's sunset to this morning's sunrise) for the same cams ----------
for (const id of DAILY_CAMS) {
  const c = byId[id];
  if (!c || !hasArchive(c) || out.night[id]?.d === yday || Date.now() > DEADLINE) continue;
  const end = localTime(today, 9);
  if (Date.now() < end) { console.log("night", id, "not over yet"); continue; }
  const files = await framesBetween(c, localTime(yday, 14), end, stepOf(c), true);
  if (files.length < 8) continue;
  try { out.night[id] = { d: yday, ...(await encode(files, `night-${id}`, { fps: 10, width: 1200 })) }; }
  catch (e) { console.log("night", id, "failed", e.message); }
}

await writeFile(outPath, JSON.stringify(out) + "\n");
console.log(`videos.json: ${Object.keys(out.season).length} season, ${Object.keys(out.events).length} events, ${Object.keys(out.daily).length} daily, ${Object.keys(out.night).length} night`);
