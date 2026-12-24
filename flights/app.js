"use strict";
/* 機票最低價：所有資料只存在這支手機的 localStorage，不寫回 GitHub */
const CITIES = `台北|TPE,TSA|taipei 桃園 松山 taoyuan 臺北
高雄|KHH|kaohsiung
台中|RMQ|taichung 臺中
東京|NRT,HND|tokyo 成田 羽田
大阪|KIX,ITM|osaka 關西 京都 神戶
名古屋|NGO|nagoya
福岡|FUK|fukuoka 九州
札幌|CTS|sapporo 北海道 新千歲
沖繩|OKA|okinawa 那霸
仙台|SDJ|sendai
熊本|KMJ|kumamoto
鹿兒島|KOJ|kagoshima
廣島|HIJ|hiroshima
岡山|OKJ|okayama
高松|TAK|takamatsu 四國
小松|KMQ|komatsu 金澤
函館|HKD|hakodate
石垣島|ISG|ishigaki
首爾|ICN,GMP|seoul 仁川 金浦 韓國
釜山|PUS|busan
濟州|CJU|jeju
大邱|TAE|daegu
香港|HKG|hong kong
澳門|MFM|macau
上海|PVG,SHA|shanghai 浦東 虹橋
北京|PEK,PKX|beijing
廣州|CAN|guangzhou
深圳|SZX|shenzhen
廈門|XMN|xiamen
成都|TFU,CTU|chengdu
曼谷|BKK,DMK|bangkok 泰國
清邁|CNX|chiang mai
普吉島|HKT|phuket
新加坡|SIN|singapore
吉隆坡|KUL|kuala lumpur 馬來西亞
檳城|PEN|penang
沙巴|BKI|kota kinabalu 亞庇
胡志明市|SGN|ho chi minh saigon 越南
河內|HAN|hanoi
峴港|DAD|da nang
富國島|PQC|phu quoc
馬尼拉|MNL|manila 菲律賓
宿霧|CEB|cebu
長灘島|KLO,MPH|boracay
峇里島|DPS|bali 印尼
雅加達|CGK|jakarta
金邊|KTI|phnom penh 柬埔寨
帛琉|ROR|palau
關島|GUM|guam
杜拜|DXB|dubai
伊斯坦堡|IST,SAW|istanbul 土耳其
德里|DEL|delhi 印度
雪梨|SYD|sydney 澳洲
墨爾本|MEL|melbourne
布里斯本|BNE|brisbane
奧克蘭|AKL|auckland 紐西蘭
倫敦|LHR,LGW,STN|london 英國
巴黎|CDG,ORY|paris 法國
阿姆斯特丹|AMS|amsterdam 荷蘭
法蘭克福|FRA|frankfurt 德國
慕尼黑|MUC|munich
維也納|VIE|vienna 奧地利
布拉格|PRG|prague 捷克
羅馬|FCO|rome 義大利
米蘭|MXP,LIN|milan
蘇黎世|ZRH|zurich 瑞士
巴塞隆納|BCN|barcelona 西班牙
馬德里|MAD|madrid
洛杉磯|LAX|los angeles 美國
舊金山|SFO|san francisco
西雅圖|SEA|seattle
紐約|JFK,EWR,LGA|new york
芝加哥|ORD|chicago
檀香山|HNL|honolulu 夏威夷 hawaii
溫哥華|YVR|vancouver 加拿大
多倫多|YYZ|toronto`.split("\n").map(l => { const [n, c, k] = l.split("|"); return {n, c, k: (n + " " + c + " " + k).toLowerCase()}; });
const cityName = c => (CITIES.find(x => x.c === c) || {n: c}).n;

const $ = id => document.getElementById(id);
const KEY = "flights_v1";
const pad = n => String(n).padStart(2, "0");
const iso = d => d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
const parse = s => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };
const add = (s, n) => { const d = parse(s); d.setDate(d.getDate() + n); return iso(d); };
const today = () => iso(new Date());
const md = s => +s.slice(5, 7) + "/" + +s.slice(8, 10);
const wd = s => "日一二三四五六"[parse(s).getDay()];
const nt = n => Math.round(n).toLocaleString("en-US");
const el = (t, cls, txt) => { const e = document.createElement(t); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; };

/* ---------- 本機資料 ---------- */
const fresh = () => ({key: "", proxy: "", active: 0, use: {}, routes: [{from: "TPE,TSA", to: "NRT,HND", way: "rt", start: add(today(), 1), nights: 4, days: 7, direct: false, data: {}, checked: ""}]});
let db = fresh(), storageOK = true;
try { const s = JSON.parse(localStorage.getItem(KEY)); if (s && Array.isArray(s.routes) && s.routes.length) db = {...db, ...s}; } catch (e) {}
function save() {
  const t = today();
  for (const r of db.routes) for (const k of Object.keys(r.data)) if (k.slice(0, 10) < t) delete r.data[k];   // 過期的出發日自動清掉
  try { localStorage.setItem(KEY, JSON.stringify(db)); storageOK = true; } catch (e) { storageOK = false; }
}
const cur = () => db.routes[db.active] || db.routes[db.active = 0];
/* 同一個出發日，來回晚數／直飛不同就是不同的價格 */
const slot = (r, d) => d + "|" + (r.way === "rt" ? r.nights : 0) + (r.direct ? "|n" : "");
const first = r => { const t = add(today(), 1); return r.start < t ? t : r.start; };
const dates = r => Array.from({length: r.days}, (_, i) => add(first(r), i));
let sel = null, busy = false, failed = false, prog = "";

/* ---------- 範例（還沒設定金鑰時） ---------- */
const demo = () => !db.key;
function demoRow(i) {
  const p = [8900, 9900, 9300, 11200, 9700, 10100, 9500, 10800, 12400, 11600, 9200, 9800, 10500, 9950][i % 14];
  const hist = Array.from({length: 30}, (_, k) => [add(today(), k - 29), Math.round(p + 900 * Math.sin((k + i) / 4) + (29 - k) * 28)]);
  hist[29][1] = p;
  return {p, d: today(), air: "", stops: null, hist};
}
const rowOf = (r, d, i) => demo() ? demoRow(i) : r.data[slot(r, d)];

/* ---------- 查價 ---------- */
class Stop extends Error {}
function proxyBase() {
  let u; try { u = new URL(db.proxy); } catch (e) { throw new Stop("還沒填轉接站網址，請到右上角設定。"); }
  if (u.protocol !== "https:") throw new Stop("轉接站網址要用 https:// 開頭。");
  return u.origin + u.pathname;
}
async function ask(r, d) {
  const q = new URLSearchParams({engine: "google_flights", departure_id: r.from, arrival_id: r.to, outbound_date: d, type: r.way === "rt" ? "1" : "2",
    currency: "TWD", hl: "zh-TW", gl: "tw", adults: "1", sort_by: "2", deep_search: "true", api_key: db.key});
  if (r.way === "rt") q.set("return_date", add(d, r.nights));
  if (r.direct) q.set("stops", "1");
  const ctl = new AbortController(), tm = setTimeout(() => ctl.abort(), 60000);
  let res, j;
  try { res = await fetch(proxyBase() + "?url=" + encodeURIComponent("https://serpapi.com/search.json?" + q), {signal: ctl.signal, cache: "no-store"}); j = await res.text(); }
  catch (e) { if (e instanceof Stop) throw e; if (e.name === "AbortError") throw new Error("查詢逾時"); throw new Stop(navigator.onLine === false ? "現在沒有網路。" : "連不上轉接站，請檢查設定裡的網址。"); }
  finally { clearTimeout(tm); }
  try { j = JSON.parse(j); } catch (e) { throw new Stop(res.status === 403 ? "轉接站拒絕了這個網站，請確認程式裡允許的網址。" : "轉接站回傳的不是票價資料，請檢查設定裡的網址。"); }
  if (res.status === 401) throw new Stop("SerpApi 金鑰不正確，請到設定重新貼上。");
  if (res.status === 429) throw new Stop("SerpApi 的免費次數用完了（或這小時查太多次），請晚點再查。");
  const m = today().slice(0, 7); db.use = {[m]: (db.use[m] || 0) + 1};
  const all = [...(j.best_flights || []), ...(j.other_flights || [])].filter(f => f.price > 0).sort((a, b) => a.price - b.price);
  if (!all.length) {
    if (j.error && !/any results|no results/i.test(j.error)) throw new Error(String(j.error).slice(0, 120));
    return {p: null};
  }
  const f = all[0], pi = j.price_insights || {}, seg = f.flights || [];
  return {p: f.price, air: [...new Set(seg.map(s => s.airline))].join("＋"), stops: Math.max(0, seg.length - 1),
    dep: ((seg[0] || {}).departure_airport || {}).time || "", lvl: pi.price_level || "", typ: pi.typical_price_range || null,
    url: (j.search_metadata || {}).google_flights_url || "", h: (pi.price_history || []).map(([t, p]) => [iso(new Date(t * 1000)), p])};
}
function put(r, d, x) {
  const k = slot(r, d), old = r.data[k], t = today();
  const h = new Map([...((old || {}).hist || []), ...(x.h || [])]);
  if (x.p) h.set(t, x.p);
  delete x.h;
  if (old && old.d === t) { x.prev = old.prev; x.prevD = old.prevD; } else if (old && old.p) { x.prev = old.p; x.prevD = old.d; }
  r.data[k] = {...x, d: t, hist: [...h].sort((a, b) => a[0] < b[0] ? -1 : 1).slice(-60)};
}
const missing = r => dates(r).filter(d => { const x = r.data[slot(r, d)]; return !x || x.d !== today(); });
async function check(force) {
  if (busy) return;
  if (demo()) { openSettings(); return; }
  const r = cur(), todo = force ? dates(r) : missing(r);
  if (!todo.length) return;
  busy = true; failed = false; let done = 0, stop = null; const bad = []; say(""); 
  const tick = () => { prog = "查價中 " + done + "/" + todo.length; render(); };
  tick();
  const queue = [...todo];
  await Promise.all([0, 1, 2].map(async () => {
    while (queue.length && !stop) {
      const d = queue.shift();
      try { put(r, d, await ask(r, d)); } catch (e) { if (e instanceof Stop) stop = e; else bad.push(md(d) + " " + e.message); }
      done++; save(); tick();
    }
  }));
  busy = false; prog = ""; failed = !!(stop || bad.length); sel = null; render();
  if (stop) say(stop.message, true); else if (bad.length) say("有 " + bad.length + " 天沒查到：" + bad[0], true);
  else say(storageOK ? "" : "手機儲存空間不能用，關掉後價格不會留下。", !storageOK);
}
/* 每天第一次打開時自動查 */
function auto() { render(); if (!demo() && !busy && !failed && missing(cur()).length) check(false); }

/* ---------- 圖 ---------- */
const NS = "http://www.w3.org/2000/svg";
const S = (t, a, txt) => { const e = document.createElementNS(NS, t); for (const k in a) e.setAttribute(k, a[k]); if (txt != null) e.textContent = txt; return e; };
function plot(box, pts, o) {
  box.replaceChildren();
  const ok = pts.map((p, i) => ({...p, i})).filter(p => p.y != null);
  if (!ok.length) return;
  const W = Math.max(240, box.clientWidth), H = o.h, L = 14, R = 14, T = 26, B = 26;
  const ys = ok.map(p => p.y), lo = Math.min(...ys), hi = Math.max(...ys), n = pts.length;
  const X = i => n < 2 ? W / 2 : L + i / (n - 1) * (W - L - R), Y = v => hi === lo ? (T + H - B) / 2 : T + (hi - v) / (hi - lo) * (H - T - B);
  const s = S("svg", {viewBox: `0 0 ${W} ${H}`, height: H, role: "img", "aria-label": o.label});
  let path = "", pen = false;
  pts.forEach((p, i) => { if (p.y == null) { pen = false; return; } path += (pen ? "L" : "M") + X(i).toFixed(1) + " " + Y(p.y).toFixed(1); pen = true; });
  s.append(S("path", {d: path, fill: "none", stroke: o.color, "stroke-width": 2.5, "stroke-linejoin": "round", "stroke-linecap": "round"}));
  if (o.dots) ok.forEach(p => s.append(S("circle", {cx: X(p.i), cy: Y(p.y), r: 4.5, fill: o.color})));
  const every = Math.ceil(n / Math.floor(W / 46));
  pts.forEach((p, i) => { if (o.dots ? i % every === 0 : i === 0 || i === n - 1)
    s.append(S("text", {x: X(i), y: H - 5, "text-anchor": o.dots ? (i === 0 && n > 6 ? "start" : i === n - 1 && n > 6 ? "end" : "middle") : i ? "end" : "start", ...(o.dots && i === 0 && n > 6 ? {dx: -8} : o.dots && i === n - 1 && n > 6 ? {dx: 8} : {})}, md(p.x))); });
  const g = S("g", {}); s.append(g);
  const mark = i => {
    const p = ok.reduce((a, b) => Math.abs(b.i - i) < Math.abs(a.i - i) ? b : a), x = X(p.i), y = Y(p.y);
    g.replaceChildren(S("line", {x1: x, x2: x, y1: y, y2: H - B + 4, stroke: o.color, "stroke-width": 1, "stroke-dasharray": "2 3"}),
      S("circle", {cx: x, cy: y, r: 7, fill: o.color, stroke: o.bg, "stroke-width": 2.5}),
      S("text", {class: "val", x: Math.min(W - 4, Math.max(4, x)), y: y - 13, "text-anchor": x < 60 ? "start" : x > W - 60 ? "end" : "middle"}, (o.dots ? "" : md(p.x) + "　") + nt(p.y)));
    return p.i;
  };
  mark(o.at);
  const at = e => { const b = s.getBoundingClientRect(); return n < 2 ? 0 : Math.round(((e.clientX - b.left) / b.width * W - L) / (W - L - R) * (n - 1)); };
  if (o.pick) s.addEventListener("click", e => { const i = at(e); o.pick(ok.reduce((a, b) => Math.abs(b.i - i) < Math.abs(a.i - i) ? b : a).i); });
  else { s.addEventListener("pointermove", e => mark(at(e))); s.addEventListener("pointerdown", e => mark(at(e))); s.addEventListener("pointerleave", () => mark(o.at)); }
  box.append(s);
}

/* ---------- 畫面 ---------- */
function say(t, err) { $("msg").textContent = t; $("msg").className = "msg" + (err ? " err" : ""); }
const span = (r, d) => r.way === "rt" ? md(d) + " – " + md(add(d, r.nights)) : md(d) + "（" + wd(d) + "）";
function verdict(x) {
  if (!x || !x.p) return "";
  if (!x.prev) return "";
  const df = x.p - x.prev, w = x.prevD === add(today(), -1) ? "昨天" : md(x.prevD);
  return df < 0 ? "比" + w + "便宜 " + nt(-df) : df > 0 ? "比" + w + "貴 " + nt(df) : "跟" + w + "一樣";
}
function render() {
  const r = cur(), ds = dates(r), rows = ds.map((d, i) => rowOf(r, d, i));
  const good = ds.map((d, i) => i).filter(i => rows[i] && rows[i].p);
  const best = good.length ? good.reduce((a, b) => rows[b].p < rows[a].p ? b : a) : -1;
  let at = sel ? ds.indexOf(sel) : -1; if (at < 0) at = best < 0 ? 0 : best;
  const x = rows[at], d = ds[at];

  $("routes").replaceChildren(...(db.routes.length > 1 ? db.routes : []).map((q, i) => {
    const c = el("div", "chip" + (i === db.active ? " on" : "")), b = el("button", "", cityName(q.from) + " → " + cityName(q.to)), k = el("button", "", "✕");
    b.onclick = () => { if (busy) return; db.active = i; sel = null; failed = false; save(); say(""); auto(); };
    k.setAttribute("aria-label", "刪除 " + b.textContent);
    k.onclick = () => { if (busy) return; db.routes.splice(i, 1); if (db.active >= i && db.active) db.active--; sel = null; save(); auto(); };
    c.append(b, k); return c;
  }));
  $("cFrom").textContent = cityName(r.from); $("cTo").textContent = cityName(r.to); $("cDates").textContent = span(r, d);
  $("cLabel").textContent = (r.way === "rt" ? "來回" : "單程") + (at === best ? "最低價" : "票價");
  $("cPill").textContent = demo() ? "範例價格" : x && x.d ? (x.d === today() ? "今天查的" : md(x.d) + " 查的") : "還沒查";
  $("cPrice").textContent = x && x.p ? nt(x.p) : "—";
  const lv = x && {low: "目前偏低", typical: "價格正常", high: "目前偏高"}[x.lvl];
  const l1 = demo() ? "" : [x && x.air, x && x.stops != null ? (x.stops ? "轉 " + x.stops + " 次" : "直飛") : "", x && x.dep ? x.dep.slice(11, 16) + " 起飛" : ""].filter(Boolean).join("・");
  const v = el("b", "", demo() ? "設定好金鑰後，這裡會換成真的票價" : [verdict(x), lv].filter(Boolean).join("，"));
  $("cMeta").replaceChildren(v, ...(v.textContent && l1 ? [el("br")] : []), x && x.p === null ? "這天沒有查到航班" : l1);
  plot($("chart"), ds.map((d, i) => ({x: d, y: rows[i] ? rows[i].p : null})), {h: 128, dots: true, color: "#c65f38", bg: "#f1ebe0", at, label: "不同出發日的最低價", pick: i => { sel = ds[i]; render(); }});

  $("check").disabled = busy; $("check").textContent = busy ? prog : demo() ? "開始設定" : "現在查價";
  const bk = $("book"); bk.hidden = demo();
  let url = ""; try { const u = new URL(x.url); if (u.protocol === "https:" && /(^|\.)google\.[a-z.]+$/.test(u.hostname)) url = u.href; } catch (e) {}
  bk.href = url || "https://www.google.com/travel/flights?hl=zh-TW&curr=TWD&q=" + encodeURIComponent(`flights from ${r.from.split(",")[0]} to ${r.to.split(",")[0]} on ${d}` + (r.way === "rt" ? " through " + add(d, r.nights) : " one way"));

  for (const [id, c] of [["pickFrom", r.from], ["pickTo", r.to]]) { $(id).querySelector("b").textContent = cityName(c); $(id).querySelector("i").textContent = c.replace(/,/g, "・"); }
  document.querySelectorAll("#way button").forEach(b => b.setAttribute("aria-pressed", b.dataset.v === r.way));
  document.querySelectorAll("#days button").forEach(b => b.setAttribute("aria-pressed", +b.dataset.v === r.days));
  $("start").min = add(today(), 1); if (document.activeElement !== $("start")) $("start").value = first(r);
  $("nightRow").hidden = r.way !== "rt"; $("nights").textContent = r.nights + " 晚"; $("direct").checked = r.direct;
  const used = db.use[today().slice(0, 7)] || 0, est = r.days * 31;
  $("quota").textContent = `每天第一次打開會自動查，一天用 ${r.days} 次、一個月約 ${est} 次` + (est > 250 ? "，會超過免費的 250 次。" : "（免費額度 250 次）。") + (demo() ? "" : ` 這支手機本月已查 ${used} 次。`);

  $("list").replaceChildren(...ds.map((d, i) => {
    const y = rows[i], b = el("button", "day"); b.setAttribute("aria-pressed", i === at);
    b.append(el("b", "", md(d) + "（" + wd(d) + "）"), el("span"), el("span", "p" + (i === best ? " low" : ""), y ? y.p ? "NT$ " + nt(y.p) : "沒有航班" : "還沒查"),
      el("small", "", r.way === "rt" ? md(add(d, r.nights)) + " 回" : ""), el("span"), el("small", "r", (i === best ? "最便宜" : "") + (i === best && verdict(y) ? "・" : "") + verdict(y)));
    b.onclick = () => { sel = d; render(); };
    return b;
  }));
  const h = x && x.hist && x.hist.length > 1 ? x.hist : null;
  $("histBox").hidden = !h;
  if (h) {
    $("histT").textContent = md(d) + " 出發，最近的價格變化";
    plot($("hist"), h.map(([x, y]) => ({x, y})), {h: 150, color: "#f3a27a", bg: "#123f52", at: h.length - 1, label: "這個出發日最近的價格變化"});
    const p = h.map(a => a[1]);
    $("histN").textContent = (demo() ? "範例資料。" : "") + `期間最低 ${nt(Math.min(...p))}，最高 ${nt(Math.max(...p))}` + (x.typ ? `，一般行情 ${nt(x.typ[0])}–${nt(x.typ[1])}` : "") + "。手指在線上滑動可看每一天。";
  }
}

/* ---------- 操作 ---------- */
/* 改條件不會馬上花次數，按「現在查價」才查（已設定金鑰時） */
function change(f) { if (busy) return; f(cur()); sel = null; failed = true; save(); render(); say(demo() || !missing(cur()).length ? "" : "條件改好後，按「現在查價」。"); }
$("way").onclick = e => { const v = e.target.dataset.v; if (v) change(r => r.way = v); };
$("days").onclick = e => { const v = +e.target.dataset.v; if (v) change(r => r.days = v); };
$("nMinus").onclick = () => change(r => r.nights = Math.max(1, r.nights - 1));
$("nPlus").onclick = () => change(r => r.nights = Math.min(60, r.nights + 1));
$("direct").onchange = e => change(r => r.direct = e.target.checked);
$("start").onchange = e => { const v = e.target.value; if (v) change(r => r.start = v); };
/* 換地點＝另一條路線，舊的留在上方可切回（最多 6 條） */
function route(from, to) {
  if (busy || from === to) { if (from === to) say("出發地和目的地不能一樣。", true); return; }
  const r = cur(), i = db.routes.findIndex(q => q.from === from && q.to === to);
  if (i >= 0) db.active = i;
  else {
    const q = {...r, from, to, data: {}};
    if (Object.keys(r.data).length) { db.routes.unshift(q); db.routes.length = Math.min(6, db.routes.length); db.active = 0; } else db.routes[db.active] = q;
  }
  change(() => {});
}
$("swap").onclick = () => { const r = cur(); route(r.to, r.from); };
let side = "from";
function options() {
  const q = $("q").value.trim().toLowerCase(), code = q.toUpperCase();
  const hit = CITIES.filter(c => !q || c.k.includes(q));
  if (/^[A-Z]{3}$/.test(code) && !hit.some(c => c.c === code)) hit.unshift({n: "機場 " + code, c: code});
  $("opts").replaceChildren(...hit.map(c => { const b = el("button", "opt"); b.append(el("span", "", c.n), el("small", "", c.c.replace(/,/g, "・")));
    b.onclick = () => { $("picker").close(); const r = cur(); side === "from" ? route(c.c, r.to) : route(r.from, c.c); }; return b; }));
  if (!hit.length) $("opts").append(el("p", "note", "找不到這個城市，可以直接輸入 3 個字母的機場代碼。"));
}
$("q").oninput = options;
for (const [id, s, t] of [["pickFrom", "from", "從哪裡出發"], ["pickTo", "to", "要去哪裡"]]) $(id).onclick = () => { side = s; $("pickT").textContent = t; $("q").value = ""; options(); $("picker").showModal(); };
document.querySelectorAll("dialog").forEach(d => d.addEventListener("click", e => { if (e.target === d || e.target.hasAttribute("data-close")) d.close(); }));

function openSettings() {
  let shared = ""; try { shared = (JSON.parse(localStorage.getItem("nl_listen")) || {}).proxy || ""; } catch (e) {}
  $("key").value = db.key; $("proxy").value = db.proxy || shared;
  const n = $("pxNote"), a = el("a", "", "聽新聞頁"); a.href = "../listen.html"; a.target = "_blank";
  n.replaceChildren(...(!db.proxy && shared ? ["已帶入你在聽新聞頁設定過的轉接站，直接儲存就好。"] : ["跟聽新聞用同一個 Cloudflare 轉接站，貼同一個網址就好。還沒做過的話，", a, "的「設定自己的轉接站」有步驟。"]));
  $("settings").showModal();
}
$("openSet").onclick = openSettings;
$("save").onclick = () => {
  db.key = $("key").value.trim(); let p = $("proxy").value.trim(); if (p && !/^https?:/.test(p)) p = "https://" + p; db.proxy = p;
  save(); $("settings").close(); failed = false; sel = null; say(""); render(); if (db.key) check(false);
};
$("check").onclick = () => { const r = cur(); check(!demo() && !missing(r).length); };
$("wipe").onclick = () => { if (!confirm("金鑰、路線和價格紀錄都會刪除，不能復原。要清除嗎？")) return; try { localStorage.removeItem(KEY); } catch (e) {} db = fresh(); sel = null; $("settings").close(); say("已清除。"); render(); };
$("copyW").onclick = async () => {
  const b = $("copyW"), r = cur(), ds = dates(r), rows = ds.map((d, i) => rowOf(r, d, i)), g = ds.map((_, i) => i).filter(i => rows[i] && rows[i].p);
  const d = sel || (g.length ? ds[g.reduce((a, c) => rows[c].p < rows[a].p ? c : a)] : ds[0]);
  const trip = {from: r.from, to: r.to, fromName: cityName(r.from), toName: cityName(r.to), out: d, back: r.way === "rt" ? add(d, r.nights) : "", direct: r.direct};
  /* Safari 要在點擊當下就寫入剪貼簿，所以先把程式抓好（見下方 widgetSrc） */
  try { await navigator.clipboard.writeText(widgetSrc.replace(/^const TRIP = .*$/m, () => "const TRIP = " + JSON.stringify(trip) + ";")); b.textContent = "已複製（" + md(d) + " 出發）"; }
  catch (e) { b.textContent = "複製失敗，請再按一次"; }
  setTimeout(() => b.textContent = "複製小工具程式", 3000);
};
let widgetSrc = "";
fetch("widget/flight-widget.js").then(r => r.ok ? r.text() : "").then(t => { widgetSrc = t; $("copyW").disabled = !t; }).catch(() => { $("copyW").disabled = true; });

let rw = innerWidth; addEventListener("resize", () => { if (innerWidth !== rw) { rw = innerWidth; render(); } });
let seen = today();
document.addEventListener("visibilitychange", () => { if (document.visibilityState !== "visible") return; if (seen !== today()) { seen = today(); failed = false; sel = null; } auto(); });
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js", {updateViaCache: "none"}).catch(() => {});
auto();
