// Snowwatch: where the most new snow comes among the watched Alpine cams, in 2, 3 or 7 days.
// Data: widget.json on the data branch of the Snowwatch repo (built every 30 min by its workflow).
const URL_DATA = "https://raw.githubusercontent.com/liquidxemm/snowwatch/data/widget.json";
const SITE = "https://liquidxemm.github.io/snowwatch/";
const SPANS = [2, 3, 7];
const FULL = { maxWidth: "infinity", maxHeight: "infinity" };
const LEFT = { maxWidth: "infinity", frameAlign: "leading" };
const system = ({ ground = { light: "#FFFFFF", dark: "#1F1F1F" }, well = { light: "#F4F4F4", dark: "#2C2C2C" }, ink = { light: "#1A1A1A", dark: "#EFEFEF" }, gray = { light: "#1A1A1AB3", dark: "#EFEFEFB3" }, accent = ink, muted = { light: "#1A1A1A9E", dark: "#EFEFEF8C" } } = {}) => {
  const t = (s, font, weight, o = {}) => Text(String(s), { font, weight, color: ink, lineLimit: 1, ...o }), pill = (label, color, { icon, font = 15, ...o }) => HStack({ spacing: 6, clip: "capsule", ...o }, icon ? Icon(icon, { font: 17, weight: "semibold", color }) : null, t(label, font, "semibold", { color, padding: { trailing: icon ? 4 : 0 } }));
  return { ground, well, ink, gray, accent, muted, t, second: (s, font = 15, o = {}) => t(s, font, "regular", { color: gray, ...o }),
    quiet: (label, action, args, o = {}) => Button({ action, args }, pill(label, ink, { height: 32, padding: { horizontal: 12 }, border: { color: { color: ink, opacity: 0.2 }, width: 1 }, ...o })),
    round: (icon, label, action, args, o = {}) => Button({ action, args }, Icon(icon, { label, font: 17, color: gray, width: 32, height: 32, ...o })),
    hero: (label, value, font = 34, o = {}) => VStack({ align: "leading", spacing: 2 }, t(label, 15, "regular", { color: gray }), t(value, font, "bold", { contentTransition: "numericText", accentable: true, ...o })),
    root: { containerBackground: { linear: [ground, ground] }, tint: accent, color: ink, lineGap: 3, padding: 4, ...FULL } }; };

const P = (light, dark) => ({ light, dark });
const S = system({ ground: P("#F4F6FA", "#121419"), well: P("#E6EAF2", "#232733"), ink: P("#0A0A0A", "#F2F3F5"), gray: P("#0A0A0AB3", "#F2F3F5B3"), accent: P("#1F3DFF", "#8A9DFF"), muted: P("#0A0A0A9E", "#F2F3F58C") });
const { t, second, quiet, round, hero, root } = S;
// names: a hyphen inside a word does not break ("Saas-Fee"), a long word may break at its middle
const nice = s => String(s).replace(/(\S)-(\S)/g, "$1\u2011$2").split(" ").map(w => w.length > 12 ? w.slice(0, Math.ceil(w.length / 2)) + "\u00AD" + w.slice(Math.ceil(w.length / 2)) : w).join(" ");
const cm = v => (v == null ? "–" : Math.round(v) + " cm");
const spanWord = n => n === 2 ? "Heute + morgen" : n + " Tage";
const short = n => n === 2 ? "2 Tage" : n + " Tage";

// the cams sorted by new snow in the span, with the day that brings the most
function ranked(ctx) {
  const d = ctx.state.data, n = ctx.state.span;
  if (!d) return [];
  return d.cams.map(c => {
    const r = c["d" + n] || {}, days = c.days.slice(0, n), top = days.reduce((a, x, i) => (x.snow > days[a].snow ? i : a), 0);
    return { ...c, med: r.med ?? 0, lo: r.lo ?? 0, hi: r.hi ?? 0, peak: days[top] };
  }).sort((a, b) => b.med - a.med);
}

const nextLabel = n => "Zeitraum: " + spanWord(n) + ", wechseln";
const spanButton = (n, o = {}) => quiet(short(n), "span", {}, { icon: "calendar", label: nextLabel(n), ...o });
const refresh = o => round("arrow-clockwise", "Neu laden", "refresh", {}, o);

// the motif: the top cam's days as bars on 1 base line, the span's days in the accent
function bars(c, n, w, h, numbers) {
  const days = c.days, max = Math.max(10, ...days.map(x => x.snow)), bw = Math.min(24, Math.floor(w / 7) - 6);
  return ZStack({ label: "Neuschnee pro Tag: " + days.map(x => x.wd + " " + Math.round(x.snow)).join(", ") + " cm" }, HStack({ align: "bottom", spacing: 0, width: w },
    days.map((x, i) => [i ? Spacer({ minLength: 0 }) : null, VStack({ spacing: 4, width: bw + 6 },
      ZStack({ align: "bottom", width: bw, height: h }, Capsule({ fill: i < n ? S.accent : { color: S.ink, opacity: 0.22 }, width: bw, height: Math.max(bw / 3, (x.snow / max) * h) })),
      numbers ? t(x.snow >= 1 ? Math.round(x.snow) : "·", 13, i < n ? "semibold" : "regular", { color: i < n ? S.ink : S.muted, monospacedDigit: true, height: 16 }) : null,
      t(x.wd, 13, "regular", { color: S.muted, height: 16 }))])));
}

// a cam in each family's own form; each row opens the cam's page on the Snowwatch site
const tail = c => (c.elev ? c.elev + " m" : "") + (c.peak?.snow >= 1 ? " · meist " + c.peak.wd : "");
const value = (c, font) => t(cm(c.med), font, "bold", { monospacedDigit: font < 20, fixedSize: true, color: c.med >= 10 ? S.accent : S.ink });
const rowOf = (kind, h) => c => kind === "small" ? VStack({ align: "leading", spacing: 4, height: h, maxWidth: "infinity", frameAlign: "topLeading" }, value(c, 28), t(c.name, 13, "semibold", { lineLimit: 2, minScale: 0.6, height: 34, frameAlign: "topLeading" }), Spacer({ minLength: 0 }), second(tail(c), 13, { height: 16 }))
  : Link(c.url || SITE, kind === "name2" ? HStack({ spacing: 8, height: h, maxWidth: "infinity" }, t(c.name, 13, "semibold", { lineLimit: 2, ...LEFT }), value(c, 13))
  : kind === "line" ? HStack({ spacing: 8, height: h, maxWidth: "infinity" }, t(c.name, 13, "semibold", LEFT), second(c.peak?.snow >= 1 ? c.peak.wd : "", 13, { fixedSize: true }), value(c, 13))
  : HStack({ spacing: 8, height: h, maxWidth: "infinity" }, VStack({ align: "leading", spacing: kind === "two15" ? 6 : 4, ...LEFT }, t(c.name, kind === "two15" ? 15 : 13, "semibold"), second(tail(c), kind === "two15" ? 15 : 13)), value(c, kind === "two15" ? 15 : 13)));
const title = (s, o = {}) => t(s, 15, "semibold", { maxWidth: "infinity", frameAlign: "leading", minScale: 0.8, ...o });

widget = {
  layout: 2,
  initialState: { span: 7, data: null },
  refreshMinutes: 30,
  async load(ctx) {
    const r = await fetch(URL_DATA);
    if (!r.ok) throw new Error("HTTP " + r.status + " for Snowwatch data: " + (await r.text()).slice(0, 200));
    const j = await r.json();
    if (!Array.isArray(j.cams)) throw new Error("Snowwatch data without cams");
    ctx.state.data = { at: j.updated, total: j.total, snowing: j.snowing,
      cams: j.cams.slice(0, 40).map(c => ({ name: nice(c.name), elev: c.elev, url: c.url, status: c.status, d2: c.d2, d3: c.d3, d7: c.d7,
        hs: c.measured?.hs ?? null, days: (c.days || []).slice(0, 7).map(x => ({ wd: x.wd, snow: x.snow || 0 })) })) };
  },
  actions: {
    async span(ctx) { ctx.state.span = SPANS[(SPANS.indexOf(ctx.state.span) + 1) % SPANS.length]; },
    async refresh(ctx) { await widget.load(ctx); },
  },
  leftOut: { small: ["refresh", "span"] },
  render(ctx) {
    const f = ctx.family, W = ctx.width, H = ctx.height, n = ctx.state.span, list = ranked(ctx), top = list[0], d = ctx.state.data;
    const over = list.filter(c => c.med >= 10).length, flat = { ...root, padding: { top: 0, leading: 4, trailing: 4, bottom: 4 } };
    if (!top) return VStack({ ...root, align: "leading", spacing: 6 }, t("Neuschnee", 17, "semibold"), second("kommt gleich", 15), Spacer(), f === "small" ? null : spanButton(n));
    if (f === "small") return List({ ...flat, id: "cams", spacing: 0 }, Header({ height: 32 }, title(short(n), { font: 13 })), list.map(rowOf("small", H - 36 - 32)));
    // medium and larger: all cams as a list (name and cm, the top ones in blue), refresh at the top, the span at the bottom
    const rows = Math.max(2, Math.floor((H - 36 - 32) / 48)), rowH = Math.floor((H - 36 - 32) / rows);
    return HStack({ ...flat, align: "top", spacing: 12 },
      List({ id: "cams", spacing: 0 }, Header({ height: 32 }, title("Schnee")), list.map(rowOf("name2", rowH))),
      VStack({ align: "trailing", spacing: 0, width: 112, maxHeight: "infinity" }, refresh({ frameAlign: "trailing" }), Spacer({ minLength: 0 }), spanButton(n, { icon: null })));
  },
  lockScreen: {
    circular: ctx => { const top = ranked(ctx)[0]; return VStack({ spacing: 0 }, Icon("snowflake", { font: 13, label: "Neuschnee" }), Text(top ? Math.round(top.med) + "" : "–", { font: 17, weight: "bold", lineLimit: 1, minScale: 0.6 })); },
    rectangular: ctx => { const l = ranked(ctx), top = l[0], n = ctx.state.span;
      return VStack({ align: "leading", spacing: 0, maxWidth: "infinity", frameAlign: "leading" }, Text("Schnee " + short(n), { font: 15, weight: "semibold", lineLimit: 1, minScale: 0.6 }),
        Text(top ? top.name : "Prognose kommt", { font: 15, lineLimit: 1, minScale: 0.6 }), Text(top ? cm(top.med) + ", " + l.filter(c => c.med >= 10).length + " über 10" : "", { font: 15, lineLimit: 1, minScale: 0.6, color: "secondary" })); },
    inline: ctx => { const top = ranked(ctx)[0]; return Text(top ? (cm(top.med) + " " + top.name).slice(0, 24) : "Schneeprognose", { lineLimit: 1 }); },
  },
};
