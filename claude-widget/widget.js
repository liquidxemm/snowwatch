// Snowwatch: the live webcam picture of the Alpine cam that gets the most new snow in 2, 3 or 7 days, with its snow per day.
// Data: widget.json on the data branch of the Snowwatch repo (built every 30 min by its workflow). Pictures: the cams' own live images.
const URL_DATA = "https://raw.githubusercontent.com/liquidxemm/snowwatch/data/widget.json";
const SITE = "https://liquidxemm.github.io/snowwatch/";
const PIC_HOSTS = ["live-image.panomax.com", "www.foto-webcam.eu"];
const SPANS = [2, 3, 7];
const FULL = { maxWidth: "infinity", maxHeight: "infinity" };
const LEFT = { maxWidth: "infinity", frameAlign: "leading" };
const draw = (d, w, h, paint) => Path({ d, width: w, height: h, ...paint });
const system = ({ ground = { light: "#FFFFFF", dark: "#1F1F1F" }, well = { light: "#F4F4F4", dark: "#2C2C2C" }, ink = { light: "#1A1A1A", dark: "#EFEFEF" }, gray = { light: "#1A1A1AB3", dark: "#EFEFEFB3" }, accent = ink, muted = { light: "#1A1A1A9E", dark: "#EFEFEF8C" } } = {}) => {
  const t = (s, font, weight, o = {}) => Text(String(s), { font, weight, color: ink, lineLimit: 1, ...o }), pill = (label, color, { icon, font = 15, ...o }) => HStack({ spacing: 6, clip: "capsule", ...o }, icon ? Icon(icon, { font: 17, weight: "semibold", color }) : null, t(label, font, "semibold", { color, padding: { trailing: icon ? 4 : 0 } }));
  return { ground, well, ink, gray, accent, muted, t, second: (s, font = 15, o = {}) => t(s, font, "regular", { color: gray, ...o }),
    quiet: (label, action, args, o = {}) => Button({ action, args }, pill(label, ink, { height: 32, padding: { horizontal: 12 }, border: { color: { color: ink, opacity: 0.2 }, width: 1 }, ...o })),
    root: { containerBackground: { linear: [ground, ground] }, tint: accent, color: ink, lineGap: 3, padding: 4, ...FULL } }; };

// a night blue band under the picture, white words, icy blue for the snow
const S = system({ ground: "#0B1B3A", well: "#17315F", ink: "#FFFFFF", gray: "#FFFFFFB3", accent: "#8FDBFF", muted: "#FFFFFF94" });
const { t, second, quiet, root } = S;
const nice = s => String(s).replace(/(\S)-(\S)/g, "$1‑$2");
const cm = v => (v == null ? "–" : Math.round(v) + " cm");
const short = n => n + " Tage";
const deg = (c, ctx) => (c == null ? "" : ctx.units.temperature === "fahrenheit" ? Math.round(c * 9 / 5 + 32) + " °F" : String(Math.round(c * 10) / 10).replace(".", ",").replace("-", "−") + " °C");

// the cams sorted by new snow in the span; the one shown is the picked one, else the first
function ranked(ctx) {
  const d = ctx.state.data, n = ctx.state.span;
  if (!d) return [];
  return d.cams.map(c => {
    const r = c["d" + n] || {}, days = c.days.slice(0, n), top = days.reduce((a, x, i) => (x.snow > days[a].snow ? i : a), 0);
    return { ...c, med: r.med ?? 0, peak: days[top] };
  }).sort((a, b) => b.med - a.med);
}
const shownOf = (ctx, list) => list.find(c => c.id === ctx.state.pick) ?? list[0];

// the picture: the live webcam image (opens the cam's page), else a drawn peak; controls lie on it, on dark discs
const peak = (w, h) => ZStack({ width: w, height: h, label: "Berg ohne Webcam-Bild" }, Rectangle({ fill: S.well }),
  draw([["M", 0, 1], ["L", 0.22, 0.55], ["L", 0.36, 0.7], ["L", 0.6, 0.25], ["L", 0.82, 0.6], ["L", 1, 0.45], ["L", 1, 1], ["Z"]], w, h, { fill: "#24457F" }),
  draw([["M", 0.52, 0.39], ["L", 0.6, 0.25], ["L", 0.68, 0.39], ["L", 0.63, 0.36], ["L", 0.6, 0.41], ["L", 0.56, 0.36], ["Z"]], w, h, { fill: "#DCEBFF" }));
const photo = (c, w, h, o = {}) => ZStack({ align: "topLeading", width: w, height: h, background: S.well, ...o },
  c.img ? Link(c.url || SITE, Image(c.img, { mode: "fill", width: w, height: h, media: true, label: "Webcam " + c.name })) : peak(w, h));
const refresh = (o = {}) => Button({ action: "refresh" }, Icon("arrow-clockwise", { label: "Neu laden", font: 17, color: S.gray, width: 32, height: 32, ...o }));
const spanButton = n => quiet(short(n), "span", {}, { icon: "calendar", label: "Zeitraum " + short(n) + ", wechseln", font: 15 });

// the hero: the snow in icy blue with its flake, the place under it
const amount = (c, font) => HStack({ spacing: 6 }, Icon("snowflake", { font: font >= 34 ? 28 : 17, style: "fill", color: S.accent }),
  t(cm(c.med), font, "bold", { color: S.accent, contentTransition: "numericText", accentable: true, fixedSize: true }));
// the motif: snow per day on 1 base line, the span's days in icy blue, the others faint
function bars(c, n, w, h) {
  const max = Math.max(10, ...c.days.map(x => x.snow)), bw = 16;
  return ZStack({ label: "Neuschnee pro Tag: " + c.days.map(x => x.wd + " " + Math.round(x.snow) + " cm").join(", ") }, HStack({ align: "bottom", spacing: 0, width: w },
    c.days.map((x, i) => [i ? Spacer({ minLength: 0 }) : null, VStack({ spacing: 4, width: 36 },
      t(x.snow >= 1 ? Math.round(x.snow) : "0", 13, i < n ? "semibold" : "regular", { color: i < n ? S.ink : S.muted, height: 16 }),
      ZStack({ align: "bottom", width: bw, height: h }, Capsule({ fill: i < n ? S.accent : { color: S.ink, opacity: 0.22 }, width: bw, height: Math.max(bw, (x.snow / max) * h) })),
      t(x.wd, 13, "regular", { color: S.muted, height: 16 }))])));
}
const facts = (c, ctx) => [c.level ? "Lawine " + c.level : null, c.hs > 0 ? cm(c.hs) + " liegen" : null, deg(c.temp, ctx) || null].filter(Boolean).join(" · ") || c.elev + " m";
const name = (c, font, o = {}) => t(c.name, font, "semibold", { lineLimit: 2, ...LEFT, ...o });
// each cam as a card on its own page: picture, snow, place (large: its days too)
// small: the place in 15 letters at most, whole words
const shortName = s => s.split(" ").reduce((a, w) => (!a ? w : (a + " " + w).length <= 15 ? a + " " + w : a), "");
const card = h => c => VStack({ align: "leading", spacing: 4, height: h, maxWidth: "infinity", frameAlign: "topLeading" },
  ZStack({ align: "bottomLeading", width: 122, height: 78 }, photo(c, 122, 78, { cornerRadius: 8 }), t(cm(c.med), 28, "bold", { color: S.accent, accentable: true, fixedSize: true, background: S.ground, padding: { horizontal: 6 }, cornerRadius: 8, label: "Neuschnee " + cm(c.med) })),
  t(shortName(c.name), 13, "semibold", { ...LEFT, height: 16 }));
// a row of the ranking: a tap shows that cam in the picture
const line = (shown, h, rank) => (c, i) => { const on = c.id === shown.id, col = on ? S.accent : S.ink;
  return Button({ action: "pick", args: { id: c.id }, label: (on ? "Im Bild: " : "Ins Bild: ") + c.name + ", " + cm(c.med) }, HStack({ spacing: 8, height: h, maxWidth: "infinity" },
    rank ? (on ? Icon("camera", { font: 17, style: "fill", color: S.accent, width: 24, label: "Im Bild" }) : t(i + 1, 13, "regular", { color: S.muted, width: 24, frameAlign: "leading" })) : null,
    t(c.name, 13, "semibold", { lineLimit: rank ? 1 : 2, ...LEFT, color: col }), t(cm(c.med), 13, "bold", { fixedSize: true, color: col }))); };

widget = {
  layout: 2,
  initialState: { span: 7, data: null, pick: null },
  refreshMinutes: 30,
  async load(ctx) {
    const r = await fetch(URL_DATA);
    if (!r.ok) throw new Error("HTTP " + r.status + " for Snowwatch data: " + (await r.text()).slice(0, 200));
    const j = await r.json();
    if (!Array.isArray(j.cams)) throw new Error("Snowwatch data without cams");
    const pic = u => { try { const h = new URL(u).host; return PIC_HOSTS.includes(h) ? u.replace(/\/400\.jpg$/, "/720.jpg") : ""; } catch { return ""; } };
    ctx.state.data = { at: j.updated, cams: j.cams.slice(0, 25).map(c => ({ id: c.id, name: nice(c.name), elev: c.elev, url: c.url, img: pic(c.img), level: c.level ?? null, temp: c.temp ?? null,
      hs: c.measured?.hs ?? null, d2: c.d2, d3: c.d3, d7: c.d7, days: (c.days || []).slice(0, 7).map(x => ({ wd: x.wd, snow: x.snow || 0 })) })) };
  },
  actions: {
    async span(ctx) { ctx.state.span = SPANS[(SPANS.indexOf(ctx.state.span) + 1) % SPANS.length]; },
    async pick(ctx, args) { ctx.state.pick = args?.id ?? null; },
    async refresh(ctx) { await widget.load(ctx); },
  },
  leftOut: { small: ["refresh", "span", "pick"], medium: ["span"] },
  render(ctx) {
    const f = ctx.family, W = ctx.width, H = ctx.height, n = ctx.state.span, list = ranked(ctx), c = list.length ? shownOf(ctx, list) : null;
    const base = { ...root, padding: 0, fullBleed: true, spacing: 0, align: "leading" };
    if (!c) return VStack({ ...base, padding: 20, spacing: 6 }, peak(W - 40, 60), Spacer({ minLength: 0 }), t("Neuschnee", 17, "semibold"), second("Lädt", 15));
    const head = (title, o = {}) => Header({ height: 32, padding: { trailing: 36 }, ...o }, title);
    if (f === "small") return VStack({ ...root, align: "leading" }, List({ id: "cams", spacing: 0 }, list.map(card(H - 40 - 24))));
    if (f === "medium") return HStack({ ...root, align: "top", spacing: 12 }, photo(c, 88, H - 40, { cornerRadius: 12 }),
      ZStack({ align: "topTrailing", ...FULL }, List({ id: "rank", spacing: 0 }, head(t(short(n), 15, "semibold", LEFT)), list.map(line(c, 45, false))),
        refresh({ height: 32, frameAlign: "trailing" })));
    // large: the picked cam on top (picture, snow, place), then the ranking; extraLarge adds its days and facts
    const xl = f === "extraLarge", ph = 120, mid = xl ? 76 + 12 + 18 + 16 : 0, room = H - 40 - ph - 16 - mid - 32 - 8, k = Math.floor((room + 2) / 34), rowH = Math.floor((room - 2 * (k - 1)) / k);
    return ZStack({ ...root, align: "topTrailing" }, VStack({ align: "leading", spacing: 0, ...FULL },
      HStack({ spacing: 12, height: ph, maxWidth: "infinity" }, VStack({ align: "leading", spacing: 2, ...LEFT, maxHeight: "infinity" }, amount(c, 34), name(c, 15), Spacer({ minLength: 0 }), spanButton(n)), photo(c, 120, ph, { cornerRadius: 12 })),
      Spacer({ height: 16 }),
      xl ? VStack({ align: "leading", spacing: 12, height: mid - 16 }, bars(c, n, W - 40, 36), second(facts(c, ctx), 15, LEFT)) : null, xl ? Spacer({ height: 16 }) : null,
      List({ id: "rank", spacing: 2 }, Header({ height: 40, padding: { bottom: 8 } }, t("Rangliste " + short(n), 17, "semibold", { ...LEFT, minScale: 0.8 })), list.map(line(c, rowH, true)))),
      refresh({ background: S.ground, clip: "circle", color: S.ink, frameAlign: "trailing" }));
  },
  lockScreen: {
    circular: ctx => { const l = ranked(ctx), c = l.length ? shownOf(ctx, l) : null;
      return VStack({ spacing: 0 }, Icon("snowflake", { font: 17, style: "fill", label: "Neuschnee" }), Text(c ? String(Math.round(c.med)) : "–", { font: 20, weight: "bold", lineLimit: 1, minScale: 0.6 })); },
    rectangular: ctx => { const l = ranked(ctx), c = l.length ? shownOf(ctx, l) : null;
      return VStack({ align: "leading", spacing: 0, ...LEFT }, Text("Neuschnee " + short(ctx.state.span), { font: 15, weight: "semibold", lineLimit: 1 }),
        Text(c ? c.name : "Daten kommen", { font: 15, lineLimit: 1, minScale: 0.6 }), Text(c ? cm(c.med) + (c.peak?.snow >= 1 ? ", meist " + c.peak.wd : "") : "", { font: 15, lineLimit: 1, color: "secondary" })); },
    inline: ctx => { const l = ranked(ctx), c = l.length ? shownOf(ctx, l) : null;
      return Text(c ? c.name.split(" ")[0].slice(0, 10) + " " + cm(c.med) + " Schnee" : "Neuschnee"); },
  },
};
