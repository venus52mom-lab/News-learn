// 機票最低價桌面小工具（給 iPhone 免費 App「Scriptable」用）
// 1. App Store 安裝 Scriptable，新增腳本，貼上全部內容
// 2. 在 Scriptable 裡執行一次，貼上 SerpApi 金鑰（存在這支手機的鑰匙圈，不在程式裡）
// 3. 桌面長按 → 加入小工具 → Scriptable（中）→ 編輯小工具 → Script 選這個腳本
const TRIP = {"from":"TPE,TSA","to":"NRT,HND","fromName":"台北","toName":"東京","out":"2027-01-15","back":"2027-01-19","direct":false};
const SITE = "https://venus52mom-lab.github.io/News-learn/flights/";

const KC = "flights_serpapi_key", fm = FileManager.local();
const id = [TRIP.from, TRIP.to, TRIP.out, TRIP.back, TRIP.direct ? "n" : ""].join("_").replace(/[^\w-]/g, "-");
const file = fm.joinPath(fm.documentsDirectory(), "flights_" + id + ".json");
const pad = n => String(n).padStart(2, "0"), iso = d => d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
const md = s => +s.slice(5, 7) + "/" + +s.slice(8, 10), nt = n => Math.round(n).toLocaleString("en-US"), today = iso(new Date());
const NAVY = new Color("#14304d"), PAPER = new Color("#f1ebe0"), INK = new Color("#17324e"), SOFT = new Color("#5b6b78"), ORANGE = new Color("#c65f38");

if (!config.runsInWidget && !Keychain.contains(KC)) {
  const a = new Alert(); a.title = "SerpApi 金鑰"; a.message = "只存在這支手機"; a.addSecureTextField("貼上金鑰"); a.addAction("儲存"); a.addCancelAction("取消");
  if (await a.presentAlert() === 0 && a.textFieldValue(0).trim()) Keychain.set(KC, a.textFieldValue(0).trim());
}
let s = {p: null, d: "", hist: []}, err = "";
try { if (fm.fileExists(file)) s = JSON.parse(fm.readString(file)); } catch (e) {}

if (TRIP.out < today) err = "出發日已過，請回網頁重新複製";
else if (!Keychain.contains(KC)) err = "請先在 Scriptable 執行一次";
else if (s.d !== today) {                                 // 一天只查一次
  try {
    const q = {engine: "google_flights", departure_id: TRIP.from, arrival_id: TRIP.to, outbound_date: TRIP.out, type: TRIP.back ? "1" : "2", currency: "TWD", hl: "zh-TW", gl: "tw", adults: "1", sort_by: "2", api_key: Keychain.get(KC)};
    if (TRIP.back) q.return_date = TRIP.back;
    if (TRIP.direct) q.stops = "1";
    const r = new Request("https://serpapi.com/search.json?" + Object.keys(q).map(k => k + "=" + encodeURIComponent(q[k])).join("&")); r.timeoutInterval = 25;
    const j = await r.loadJSON(), code = r.response.statusCode;
    if (code === 401) { Keychain.remove(KC); throw new Error("金鑰不正確，請重新執行一次"); }
    if (code === 429) throw new Error("本月次數用完了");
    const ps = [...(j.best_flights || []), ...(j.other_flights || [])].map(f => f.price).filter(p => p > 0);
    if (!ps.length) throw new Error("沒有查到航班");
    const p = Math.min(...ps), h = new Map([...s.hist, ...((j.price_insights || {}).price_history || []).map(([t, v]) => [iso(new Date(t * 1000)), v])]);
    h.set(today, p);
    s = {p, d: today, hist: [...h].sort((a, b) => a[0] < b[0] ? -1 : 1).slice(-60)};
    fm.writeString(file, JSON.stringify(s));
  } catch (e) { err = e.message && /[\u4e00-\u9fff]/.test(e.message) ? e.message : "暫時連不上"; }
}

function line(v, W, H) {
  const c = new DrawContext(); c.size = new Size(W, H); c.opaque = false; c.respectScreenScale = true;
  const lo = Math.min(...v), hi = Math.max(...v), P = v.map((y, i) => new Point(6 + i / (v.length - 1) * (W - 12), hi === lo ? H / 2 : 6 + (hi - y) / (hi - lo) * (H - 12)));
  const p = new Path(); P.forEach((q, i) => i ? p.addLine(q) : p.move(q));
  c.addPath(p); c.setStrokeColor(ORANGE); c.setLineWidth(2.5); c.strokePath(); c.setFillColor(ORANGE);
  P.forEach(q => c.fillEllipse(new Rect(q.x - 4, q.y - 4, 8, 8)));
  return c.getImage();
}
const T = (st, t, size, color, bold) => { const x = st.addText(t); x.font = bold ? Font.boldSystemFont(size) : Font.systemFont(size); x.textColor = color; x.lineLimit = 1; x.minimumScaleFactor = 0.6; return x; };
const small = config.widgetFamily === "small", w = new ListWidget();
w.backgroundColor = PAPER; w.setPadding(0, 0, 0, 0); w.url = SITE;
const h = w.addStack(); h.backgroundColor = NAVY; h.setPadding(10, 14, 10, 14); h.centerAlignContent(); h.spacing = 6;
T(h, TRIP.fromName, small ? 13 : 17, Color.white(), true);
const im = h.addImage(SFSymbol.named("airplane").image); im.imageSize = new Size(small ? 14 : 18, small ? 14 : 18); im.tintColor = new Color("#f09467");
T(h, TRIP.toName, small ? 13 : 17, Color.white(), true);
h.addSpacer();
const when = md(TRIP.out) + (TRIP.back ? " – " + md(TRIP.back) : "");
if (!small) T(h, when, 14, Color.white(), true);
const b = w.addStack(); b.layoutVertically(); b.setPadding(8, 14, 10, 14);
const l = b.addStack(); l.centerAlignContent();
T(l, small ? when : TRIP.back ? "來回最低價" : "單程最低價", 13, INK, true); l.addSpacer();
if (s.d) T(l, md(s.d), 12, SOFT, true);
const pr = b.addStack(); pr.bottomAlignContent(); pr.spacing = 5;
T(pr, "NT$", small ? 13 : 17, INK, true); T(pr, s.p ? nt(s.p) : "—", small ? 27 : 36, INK, true); pr.addSpacer();
const v = s.hist.slice(-7).map(a => a[1]);
if (err) T(b, err, 12, ORANGE, true);
else if (v.length > 1) { b.addSpacer(2); const g = b.addImage(line(v, small ? 130 : 300, small ? 30 : 34)); g.imageSize = new Size(small ? 130 : 300, small ? 30 : 34); }
w.addSpacer();
const next = new Date(); if (err) next.setHours(next.getHours() + 3); else { next.setDate(next.getDate() + 1); next.setHours(7, 0, 0, 0); }
w.refreshAfterDate = next;
if (config.runsInWidget) Script.setWidget(w); else await w.presentMedium();
Script.complete();
