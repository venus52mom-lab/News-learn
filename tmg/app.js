/* 組合控制台（GitHub Pages 靜態網頁）。主角＝排行榜第 3 名「積電穩金進取」；以後換主角：改 update.py 的 MAIN 和這裡的 MAIN_KEY
   資料：data/live.json（每天收盤後 GitHub Actions 更新）、data/static.json（20 年回測、平行宇宙、提領模擬）
   你輸入的持股、本金只存在這台手機／電腦的瀏覽器裡（localStorage），不會上傳。 */
"use strict";
const PASS_HASH = "54f8b9f2994f0ce86c4c68a7db6d4f22a75a6d01bab427c11c4fddb09d978fbb"; // SHA-256(SALT + 密碼)
const SALT = "tmg-2026";
const $ = (s, el = document) => el.querySelector(s);
const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const fmt = (x, d = 0) => x == null || isNaN(x) ? "—" : Number(x).toLocaleString("zh-TW", { minimumFractionDigits: d, maximumFractionDigits: d });
const pct = (x, d = 1) => x == null || isNaN(x) ? "—" : (x * 100).toFixed(d) + "%";
const spct = (x, d = 1) => x == null || isNaN(x) ? "—" : (x >= 0 ? "+" : "") + (x * 100).toFixed(d) + "%";
const wan = x => x == null || isNaN(x) ? "—" : (Math.abs(x) >= 1e4 ? fmt(x / 1e4, Math.abs(x) >= 1e6 ? 0 : 1) + " 萬" : fmt(x));
const LS = {
  get(k, d) { try { const v = localStorage.getItem("tmg_" + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem("tmg_" + k, JSON.stringify(v)); if (k === "hold" || k === "journal") localStorage.setItem("tmg_acct_upd", JSON.stringify(new Date().toISOString().slice(0, 10))); } catch (e) { } },
};
const COLORS = { TW50h: "var(--tw)", TQQQ200: "var(--us)", GOLD: "var(--gold)", QQQh: "var(--us)", T50h: "var(--pos)", TSMCh: "var(--ts)" };
const SHORT = { TW50h: "00631L", TQQQ200: "TQQQ", GOLD: "黃金 GLDM", QQQh: "QQQ", T50h: "0050", TSMCh: "台積電 2330" };
const MAIN_KEY = "K", MAIN_POOL = "jk";            // 主角：積電穩金進取（排行榜第 3 名）
let MAIN = "積電穩金進取"; let KEYS = ["TW50h", "GOLD", "TSMCh", "QQQh"];
let LIVE = null, STAT = null, B = null, TMG = null, OBS = null, OLD = null;   // OLD＝原本的主角「穩金組合」（放在觀察區）
const charts = {};

/* ---------------- 密碼 ---------------- */
async function sha(s) {
  const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(SALT + s));
  return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, "0")).join("");
}
async function gate() {
  if (LS.get("ok") === PASS_HASH) return start();
  $("#gate").hidden = false;
  $("#gate-p").focus();
  $("#gate-f").addEventListener("submit", async e => {
    e.preventDefault();
    const h = await sha($("#gate-p").value.trim());
    if (h === PASS_HASH) { LS.set("ok", h); start(); }
    else { $("#gate-e").hidden = false; $("#gate-p").select(); }
  });
}
$("#logout").addEventListener("click", e => { e.preventDefault(); LS.set("ok", null); location.reload(); });

/* ---------------- 載入 ---------------- */
async function start() {
  $("#gate").hidden = true; $("#app").hidden = false;
  try {
    const [a, b] = await Promise.all([fetch("data/live.json?" + Date.now()).then(r => r.json()), fetch("data/static.json?v=6").then(r => r.json())]);
    try { OBS = await fetch("data/obs.json?" + Date.now()).then(r => r.json()); } catch (e) { OBS = null; }
    LIVE = a; STAT = b; B = LIVE.combos.find(c => c.key === MAIN_KEY && !c.error) || LIVE.combos.find(c => c.key === "J"); TMG = LIVE.combos.find(c => c.key === "B"); OLD = LIVE.combos.find(c => c.key === "J");
    if (B && !B.error) { MAIN = B.name; KEYS = B.sleeves.map(x => x.key); }
  } catch (e) {
    $("#p-home").innerHTML = `<div class="banner bad big"><div class="t">資料讀不到</div>網路可能斷了，或資料檔壞了。重新整理試試；還是不行就到元大 App 自己看收盤價，對照「說明」頁的規則。</div>`;
    return;
  }
  $("#upd").textContent = "資料更新：" + LIVE.made;
  window.addEventListener("hashchange", route);
  route();
}
function route() {
  const p = (location.hash || "#home").slice(1);
  const pages = ["home", "tmg", "plan", "lab", "cap", "real", "hist", "wd", "obs", "use", "help"];
  const cur = pages.includes(p) ? p : "home";
  pages.forEach(x => { $("#p-" + x).hidden = x !== cur; });
  document.querySelectorAll("nav a").forEach(a => a.classList.toggle("on", a.dataset.p === cur));
  ({ home: renderHome, tmg: renderTmg, plan: renderPlan, lab: renderLab, cap: renderCap, real: renderReal, hist: renderHist, wd: renderWd, obs: renderObs, use: renderUse, help: renderHelp })[cur]();
  window.scrollTo(0, 0);
}

/* ---------------- 共用計算 ---------------- */
const today = () => new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10);   // 台灣日期
const daysBetween = (a, b) => Math.round((new Date(b) - new Date(a)) / 864e5);
function stateName(e) { return e >= 1 ? "持有" : e > 0 ? "半倉" : "空手"; }
function stateCls(e) { return e >= 1 ? "long" : e > 0 ? "half" : "flat"; }
// 你手動補的價格：{代號: {日期: 收盤}}；伺服器之後抓到同一天就以伺服器為準
function fills(sym) { const f = LS.get("fill", {}); return f[sym] || {}; }
function lastFill(sym, after) {
  const f = fills(sym); const ds = Object.keys(f).filter(d => !after || d > after).sort();
  return ds.length ? { d: ds[ds.length - 1], c: +f[ds[ds.length - 1]] } : null;
}
function px(k) { const q = LIVE.px[k]; const m = lastFill(k, q && q.d); return m ? m.c : (q ? q.c : null); }
function pxDate(k) { const q = LIVE.px[k]; const m = lastFill(k, q && q.d); return m ? m.d + "（手動）" : (q ? q.d : "—"); }
function fx() { const s = LIVE.status.FX || {}; const m = lastFill("FX", s.last); return m ? m.c : (LIVE.fx || 32); }

// 資料缺漏：每一腳用到的資料
const HOL_US = { "2026-01-01": "元旦", "2026-01-19": "金恩紀念日", "2026-02-16": "總統日", "2026-04-03": "耶穌受難日", "2026-05-25": "陣亡將士紀念日", "2026-06-19": "六月節", "2026-07-03": "獨立紀念日補假", "2026-09-07": "勞動節", "2026-11-26": "感恩節", "2026-12-25": "聖誕節", "2027-01-01": "元旦", "2027-01-18": "金恩紀念日", "2027-02-15": "總統日", "2027-03-26": "耶穌受難日" };
function dataItems(key) { return (LIVE.data && LIVE.data[key]) || []; }
function itemIssue(it) {
  const f = fills(it.sym);
  const miss = (it.miss || []).filter(d => !(d in f));
  const behind = it.behind && !lastFill(it.sym, it.last);
  const old = it.last ? daysBetween(it.last, today()) > 4 && !lastFill(it.sym, it.last) : true;
  const maybe = (it.maybe || []).filter(d => !(d in f) && !(SYMS_MKT[it.sym] === "US" && HOL_US[d]));
  return { miss, behind, old, failed: !it.ok, maybe, bad: miss.length > 0 || behind || old };
}
const SYMS_MKT = { "00631L": "TW", "0050": "TW", "2330": "TW", "0056": "TW", "TWII": "TW", QQQ: "US", TQQQ: "US", GLDM: "US", GLD: "US", SOXX: "US", SOXL: "US", FX: "FX", IRX: "US" };
// 會影響訊號或下單的資料有沒有問題
function dataProblems() {
  const out = [];
  for (const key of KEYS) for (const it of dataItems(key)) {
    if (key === "TW50h" && it.sym === "0050") continue;
    if (it.sym === "GLD") continue;
    const s = itemIssue(it); if (s.bad) out.push({ key, it, s });
  }
  return out;
}
function staleList() {
  const P = dataProblems();
  const seen = new Set(); const list = [];
  for (const p of P) { if (seen.has(p.it.sym)) continue; seen.add(p.it.sym); list.push({ k: p.it.sym, last: p.it.last, ok: p.it.ok, err: (p.it.err || []).join("；"), miss: p.s.miss, behind: p.s.behind }); }
  const runAge = (Date.now() / 1000 - LIVE.made_ts) / 3600;
  // 排程（UTC）：週一到五 06:40、07:40、21:30、22:30；週二到六 01:30。算從上次更新後「應該跑」的次數（多給 90 分鐘延遲）
  let missed = 0; const end = Date.now() - 90 * 60e3;
  for (let t = Math.ceil(LIVE.made_ts * 1000 / 600e3) * 600e3; t <= end && missed < 99; t += 600e3) {
    const d = new Date(t), w = d.getUTCDay(), hm = d.getUTCHours() * 60 + d.getUTCMinutes();
    if ((w >= 1 && w <= 5 && [400, 460, 1290, 1350].includes(hm)) || (w >= 2 && w <= 6 && hm === 90)) missed++;
  }
  return { list, runAge, missed };
}

// 用伺服器的歷史收盤＋你補的價格，照回測同一套規則重算
function recompute(sl) {
  const lv = sl.lv;
  if (sl.kind === "hold" || !lv.hist || !lv.hist_d) return { state: sl.state, lv, used: [] };
  const f = fills(sl.sig_sym);
  const m = new Map(lv.hist_d.map((d, i) => [d, lv.hist[i]]));
  const used = Object.keys(f).filter(d => !m.has(d) && d >= lv.hist_d[0]).sort();
  if (!used.length) return { state: sl.state, lv, used };
  used.forEach(d => m.set(d, +f[d]));
  const ds = [...m.keys()].sort(); const h = ds.map(d => m.get(d)); const n = h.length; const c = h[n - 1];
  const avg = a => a.reduce((x, y) => x + y, 0) / a.length;
  if (sl.kind === "trend") {
    const ma = avg(h.slice(-sl.n));
    return { state: c > ma ? 1 : 0, lv: { c, ma, gap: c / ma - 1 }, used, date: ds[n - 1] };
  }
  let st = 0, out = 0, ma20 = c, hi60 = c;
  for (let i = 0; i < n; i++) {
    ma20 = i >= 19 ? avg(h.slice(i - 19, i + 1)) : Infinity;
    hi60 = Math.max(...h.slice(Math.max(0, i - 59), i + 1));
    const el = h[i] > ma20, xl = h[i] / hi60 - 1 < -0.15;
    if (st && xl) st = 0; else if (!st && el) st = 1;
    out = (xl && el) ? 0.5 : st;
  }
  return { state: out, lv: { c, ma20, hi60, stop: hi60 * 0.85, dd: c / hi60 - 1, gap20: c / ma20 - 1 }, used, date: ds[n - 1] };
}

// 每個子策略「現在」的狀態（含手動補的價格）
function sleevesNow(C0 = B) {
  return C0.sleeves.map(sl => {
    const r = recompute(sl);
    return { ...sl, stateNow: r.state, lvNow: r.lv, manual: r.used.length ? r.used : null, manualDate: r.date };
  });
}

// 是否接近觸發
function nearInfo(sl) {
  const lv = sl.lvNow, e = sl.stateNow;
  if (sl.kind === "hold") return null;
  if (sl.kind === "trend") {
    if (Math.abs(lv.gap) < 0.02) return e > 0 ? `QQQ 只比 200 日線高 ${pct(lv.gap)}，再跌一點收盤就會出場` : `QQQ 只比 200 日線低 ${pct(-lv.gap)}，再漲一點收盤就會進場`;
    return null;
  }
  if (e >= 1 && lv.dd < -0.12) return `00631L 離 60 日高點已經 ${pct(lv.dd)}，跌到 −15%（${fmt(lv.stop, 2)}）就減碼`;
  if (e === 0.5 && lv.gap20 < 0.02) return `00631L 只比 20 日線高 ${pct(lv.gap20)}，收盤跌破 ${fmt(lv.ma20, 2)} 就全部出場`;
  if (e === 0 && lv.gap20 > -0.02) return `00631L 只比 20 日線低 ${pct(-lv.gap20)}，收盤站上 ${fmt(lv.ma20, 2)} 就進場`;
  return null;
}

// 持股（使用者輸入的股數）→ 市值
// 交易紀錄（分批買賣）：只存在這台裝置
const JSYM = { "00631L": { ccy: "TWD", key: "TW50h" }, GLDM: { ccy: "USD", key: "GOLD" }, QQQ: { ccy: "USD", key: "QQQh" }, "2330": { ccy: "TWD", key: "TSMCh" }, "0050": { ccy: "TWD", key: "T50h" }, TQQQ: { ccy: "USD", key: "TQQQ200" } };
function journal() { return LS.get("journal", []) || []; }
function ledger() {
  const J = journal().map((e, i) => ({ ...e, i })).sort((a, b) => a.d < b.d ? -1 : a.d > b.d ? 1 : a.i - b.i);
  const pos = {}; let cash = 0, dep = 0, real = 0;
  for (const s of Object.keys(JSYM)) pos[s] = { sh: 0, cost: 0, real: 0, n: 0 };
  for (const e of J) {
    if (e.t === "dep") { cash += +e.amt; dep += +e.amt; continue; }
    if (e.t === "wd") { cash -= +e.amt; dep -= +e.amt; continue; }
    if (e.t === "adj") { cash += +e.amt; continue; }                       // 對帳：現金差額（不算存入）
    if (e.t === "fix") { const P = pos[e.s]; if (P) { const f = JSYM[e.s].ccy === "USD" ? (+e.fx || fx()) : 1; P.sh += +e.sh; P.cost += (+e.sh) * (+e.px || 0) * f; if (P.sh < 1e-9) { P.sh = 0; P.cost = 0; } } continue; }   // 對帳：股數差額
    const P = pos[e.s]; if (!P) continue;
    const f = JSYM[e.s].ccy === "USD" ? (+e.fx || fx()) : 1;
    const gross = (+e.sh) * (+e.px) * f, fee = +e.fee || 0;
    if (e.t === "buy") { cash -= gross + fee; P.sh += +e.sh; P.cost += gross + fee; P.n++; }
    if (e.t === "sell") {
      const avg = P.sh > 0 ? P.cost / P.sh : 0, q = Math.min(+e.sh, P.sh);
      const got = gross - fee; P.real += got - avg * q; real += got - avg * q;
      P.cost -= avg * q; P.sh -= q; cash += got; P.n++;
    }
  }
  return { pos, cash, dep, real, n: J.length };
}
function holdings() {
  let h = LS.get("hold", null), L = null;
  if (journal().length) {
    L = ledger();
    h = { tw: L.pos["00631L"].sh, tq: L.pos.TQQQ.sh, gd: L.pos.GLDM.sh, qq: L.pos.QQQ.sh, t50: L.pos["0050"].sh, ts: L.pos["2330"].sh, twd: L.cash, usd: 0 };
  }
  if (!h) return null;
  const f = fx();
  const v = {
    TW50h: (h.tw || 0) * (px("00631L") || 0),
    PH: 0,
    T50h: ((h.t50 || 0) + (h.ph || 0)) * (px("0050") || 0),
    TSMCh: (h.ts || 0) * (px("2330") || 0),
    QQQh: (h.qq || 0) * (px("QQQ") || 0) * f,
    TQQQ200: (h.tq || 0) * (px("TQQQ") || 0) * f,
    GOLD: (h.gd || 0) * (px("GLDM") || (px("GLD") ? px("GLD") / 5.0 : 0)) * f,
    cash: (h.twd || 0) + (h.usd || 0) * f,
  };
  v.total = v.TW50h + v.T50h + v.TSMCh + v.QQQh + v.TQQQ200 + v.GOLD + v.cash;
  return { h, v, L };
}
function capInit() { return +LS.get("cap", 0) || 6_000_000; }   // 總覽設定的「初始投入總金額」，各頁的本金預設都跟它
function capital() {
  const H = holdings();
  const c0 = +LS.get("cap", 0);
  if (c0 && LS.get("cap_force", true) !== false) return { total: c0, from: "你在總覽設定的初始投入總金額", init: true };
  if (H && H.v.total > 0) return { total: H.v.total, from: H.L ? "你的交易紀錄（持股市值＋剩下的現金）" : "你輸入的持股" };
  const c = LS.get("cap", null);
  if (c) return { total: c, from: "你輸入的本金", init: true };
  return { total: 6_000_000, from: "預設 600 萬（在總覽最上面可以改）", init: true };
}
// 00631L 這個部位已經實現的賺賠（從上次月初調比例到現在；賠填負數）。只在用「初始投入總金額」算的時候用；有持股紀錄時，持股本身就反映了賺賠
function pnl631() { return +LS.get("pnl631", 0) || 0; }
function slMoney(sl, total, C) { const base = total * sl.w; return sl.key === "TW50h" && C && C.init ? Math.max(0, base + pnl631()) : base; }
function priceOf(sl) {
  if (sl.key === "TW50h") return { p: px("00631L"), ccy: "元", unit: "股", sym: "00631L" };
  if (sl.key === "TQQQ200") return { p: px("TQQQ"), ccy: "美元", unit: "股", sym: "TQQQ" };
  if (sl.key === "QQQh") return { p: px("QQQ"), ccy: "美元", unit: "股", sym: "QQQ" };
  if (sl.key === "T50h") return { p: px("0050"), ccy: "元", unit: "股", sym: "0050" };
  if (sl.key === "TSMCh") return { p: px("2330"), ccy: "元", unit: "股", sym: "2330" };
  return { p: px("GLDM") || (px("GLD") ? px("GLD") / 5.0 : null), ccy: "美元", unit: "股", sym: "GLDM" };
}
function toShares(sl, twd) {
  const P = priceOf(sl);
  if (!P.p) return null;
  return twd / (P.p * (P.ccy === "美元" ? fx() : 1));
}

// 下單清單：目標 vs 現在
function orders(sls, cap, H) {
  const usePH = false;   // 0050 是正式的一個部位，不再用「暫放」
  const res = [];
  for (const sl of sls) {
    const tgt = slMoney(sl, cap, capital()) * sl.stateNow;
    const cur = H ? H.v[sl.key] : null;
    res.push({ sl, tgt, cur, diff: cur == null ? null : tgt - cur });
    if (sl.key === "TW50h" && usePH) {
      const t2 = sl.stateNow === 0.5 ? cap * sl.w * 0.5 : 0;
      res.push({ sl: { key: "PH", name: "0050（00631L 另一半的暫放）", w: sl.w * 0.5 }, tgt: t2, cur: H ? H.v.PH : null, diff: H ? t2 - H.v.PH : null, ph: true });
    }
  }
  return res;
}

// 新訊號：最近一次改變發生在最新一根收盤（或手動價格讓狀態改變）
function newSignals(sls) {
  const ack = LS.get("ack", {});
  const out = [];
  for (const sl of sls) {
    if (sl.kind === "hold") continue;
    let ch = null;
    if (sl.manual != null && sl.stateNow !== sl.state) ch = { date: sl.manualDate, from: sl.state, to: sl.stateNow, manual: true };
    else if (sl.last_change && daysBetween(sl.last_change.date, today()) <= 4 && sl.last_change.date === sl.sig_date) ch = sl.last_change;
    if (!ch) continue;
    const id = sl.key + ":" + ch.date + ":" + ch.to;
    out.push({ sl, ch, id, acked: !!ack[id] });
  }
  return out;
}
function actionText(sl, from, to, cap) {
  const P = priceOf(sl);
  const amt = slMoney(sl, cap, capital()) * Math.abs(to - from);
  const sh = toShares(sl, amt);
  const verb = to > from ? "買進" : "賣出";
  const what = to === 0 ? `賣出全部 ${P.sym}` : to === 1 && from === 0 ? `買進 ${P.sym}（全倉）` : to === 0.5 && from === 0 ? `買進 ${P.sym}（半倉）` : to === 0.5 ? `賣掉一半 ${P.sym}` : `加碼到全倉 ${P.sym}`;
  const when = ACCT[sl.key] === "tw" ? "下一個台股交易日 9:00 開盤" : "下一個美股交易日開盤（台灣晚上 9:30／冬令 10:30）";
  return { what, verb, amt, sh, when, P };
}

// 資料來源與缺漏（每一腳）＋手動補資料
const SYMN = { "00631L": "00631L", "0050": "0050", "2330": "台積電 2330", "0056": "0056", QQQ: "QQQ", TQQQ: "TQQQ", GLDM: "GLDM", GLD: "GLD", FX: "美元匯率", IRX: "美國 3 個月國庫券利率" };
const SLN = { TW50h: "00631L 回撤出場", TQQQ200: "TQQQ 趨勢", GOLD: "黃金 長抱", QQQh: "QQQ 長抱", T50h: "0050 長抱", TSMCh: "台積電 長抱", OTHER: "其他" };
function issueText(it, s) {
  const t = [];
  if (!it.ok) t.push(`今天沒抓到（${(it.err || []).map(e => e.split("：")[0]).join("、") || "全部來源失敗"}），用上次存的`);
  if (s.behind) t.push(`落後：別的${SYMS_MKT[it.sym] === "TW" ? "台股" : "美股"}已經有 ${it.peer_last}，它只到 ${it.last}`);
  else if (s.old) t.push(`最新只到 ${it.last}，已經 ${daysBetween(it.last, today())} 天`);
  if (s.miss.length) t.push(`漏了 ${s.miss.length} 天：${s.miss.join("、")}`);
  return t;
}
function dataCard() {
  const D = LIVE.data;
  if (!D) return `<div class="card" style="margin-top:12px"><h3>資料來源與缺漏</h3><div class="muted small">等下一次自動更新後才會顯示。</div></div>`;
  const groups = [];
  for (const key of [...KEYS, "OTHER"]) {
    const lines = (D[key] || []).filter(it => !(key === "TW50h" && it.sym === "0050")).map(it => {
      const s = itemIssue(it); const t = issueText(it, s);
      const minor = key === "OTHER" || it.sym === "GLD";
      const cls = !t.length ? "long" : minor ? "half" : "flat";
      const man = lastFill(it.sym, it.last);
      return `<div style="padding:8px 0;border-top:1px solid var(--line)">
        <div class="row" style="gap:6px 10px"><b>${esc(SYMN[it.sym] || it.sym)}</b><span class="muted small">${esc(it.role)}</span><span class="sp"></span><span class="chip ${cls}">${!t.length ? "完整" : minor ? "有缺（影響小）" : "有缺"}</span></div>
        <div class="small">這次用：<b>${esc(it.src || "沒抓到")}</b>・最新到 <span class="num">${esc(it.last || "—")}</span>${man ? `・你補到 <span class="num">${esc(man.d)}</span>` : ""}</div>
        ${t.length ? `<div class="small ${minor ? "" : "neg"}">${t.map(esc).join("<br>")}</div>` : ""}
        ${(it.srcs || []).length ? `<div class="small muted">來源順序（${it.srcs.length} 個）：${it.srcs.map(esc).join(" → ")}</div>` : ""}
        ${s.maybe.length ? `<div class="small muted">所有來源都沒有：${s.maybe.join("、")}（多半是休市；那天如果有開盤，請補上）</div>` : ""}</div>`;
    }).join("");
    if (lines) groups.push(`<div class="card" style="padding:10px 14px"><b class="${key === "OTHER" ? "muted" : ""}">${esc(SLN[key])}</b>${lines}</div>`);
  }
  // 需要補的日期 → 快速按鈕
  const need = [];
  for (const key of KEYS) for (const it of D[key] || []) {
    if (it.sym === "GLD" || (key === "TW50h" && it.sym === "0050")) continue;
    const s = itemIssue(it);
    s.miss.forEach(d => need.push([it.sym, d]));
    if (s.behind && it.peer_last) need.push([it.sym, it.peer_last]);
  }
  const uniq = [...new Map(need.map(x => [x.join("|"), x])).values()];
  const F = LS.get("fill", {});
  const flist = Object.entries(F).flatMap(([k, m]) => Object.entries(m).map(([d, v]) => [k, d, v])).sort((a, b) => a[1] < b[1] ? 1 : -1);
  return `<div class="card" style="margin-top:12px" id="data-card"><h3>資料來源與缺漏</h3>
    <div class="muted small">每一支都有 3 個以上的來源：美股 Yahoo → Stooq → Nasdaq → FinMind → CNBC；台股 Yahoo → 證交所 → FinMind → 證交所即時；匯率 Yahoo → Stooq → FinMind → 台銀 → 兩個匯率 API。第一個抓到的為主，最新日期不夠新就用下一個補。「漏了」＝同市場其他商品那天有收盤、它卻沒有。</div>
    <div class="grid g2" style="margin-top:8px">${groups.join("")}</div>
    <h3 style="margin-top:14px">手動補資料</h3>
    <div class="muted small">有「有缺」的時候，到元大 App 查那一天的<b>收盤價</b>填進來，網頁會用跟回測一樣的規則重算訊號和股數。只存在這台裝置；之後自動更新抓到同一天，就以自動抓到的為準。</div>
    ${uniq.length ? `<div class="row" style="margin-top:8px">${uniq.map(([k, d]) => `<button type="button" class="btn sm" data-need="${esc(k)}|${esc(d)}">補 ${esc(SYMN[k] || k)} ${esc(d)}</button>`).join("")}</div>` : `<div class="banner ok small" style="margin-top:8px">目前不用補，資料都齊。</div>`}
    <form id="fill-f" class="grid g4" style="margin-top:8px">
      <label class="f">哪一個<select name="sym">${["00631L", "GLDM", "2330", "QQQ", "0050", "FX"].map(k => `<option value="${k}">${esc(SYMN[k])}</option>`).join("")}</select></label>
      <label class="f">哪一天<input name="d" type="date" value="${today()}"></label>
      <label class="f">收盤價<input name="v" type="number" step="0.0001" inputmode="decimal" placeholder="例如 27.35"></label>
      <div class="row"><button type="submit">補上並重算</button></div></form>
    ${flist.length ? `<div class="small" style="margin-top:6px">你補過的：${flist.map(([k, d, v]) => `<span class="chip" style="margin:2px">${esc(SYMN[k] || k)} ${esc(d)} = ${fmt(v, 2)} <a href="#" data-del="${esc(k)}|${esc(d)}">刪除</a></span>`).join("")}</div>` : ""}
  </div>`;
}
function bindDataCard(rerender) {
  const f = $("#fill-f"); if (!f) return;
  f.addEventListener("submit", e => {
    e.preventDefault(); const fd = new FormData(f); const k = fd.get("sym"), d = fd.get("d"), v = +fd.get("v");
    if (!d || !(v > 0)) return;
    const F = LS.get("fill", {}); (F[k] = F[k] || {})[d] = v; LS.set("fill", F); rerender();
  });
  document.querySelectorAll("[data-need]").forEach(b => b.addEventListener("click", () => {
    const [k, d] = b.dataset.need.split("|"); f.sym.value = k; f.d.value = d; f.v.focus();
  }));
  document.querySelectorAll("[data-del]").forEach(a => a.addEventListener("click", e => {
    e.preventDefault(); const [k, d] = a.dataset.del.split("|"); const F = LS.get("fill", {}); if (F[k]) { delete F[k][d]; if (!Object.keys(F[k]).length) delete F[k]; } LS.set("fill", F); rerender();
  }));
}
// 用現在的數字（含你補的價格）寫出原因
function whyNow(sl) {
  const lv = sl.lvNow, e = sl.stateNow;
  if (sl.kind === "hold") return "長期持有，不看訊號；每月第一個交易日偏離目標超過 15% 才調回";
  if (!sl.manual) return sl.why;
  if (sl.kind === "trend") return `QQQ 收 ${fmt(lv.c, 2)}，${sl.n} 日線 ${fmt(lv.ma, 2)}（${spct(lv.gap)}）→ ` + (e > 0 ? `持有中；收盤跌破 ${sl.n} 日線就出場` : `空手；收盤站上 ${sl.n} 日線就進場`);
  return `00631L 收 ${fmt(lv.c, 2)}，20 日線 ${fmt(lv.ma20, 2)}，60 日高 ${fmt(lv.hi60, 2)}（離高點 ${spct(lv.dd)}）→ ` +
    ({ 1: `全倉；收盤跌到 ${fmt(lv.stop, 2)} 以下就減碼／出場`, 0.5: `半倉；收盤跌破 20 日線（約 ${fmt(lv.ma20, 2)}）就全部出場` }[e] || `空手；收盤站上 20 日線（約 ${fmt(lv.ma20, 2)}）就進場`);
}

/* ---------------- 今天的訊號（不看持股，每天固定顯示） ---------------- */
function signalCard(sls) {
  const d0 = (sls.find(x => x.sig_date) || {}).sig_date || "";
  const changed = sls.filter(sl => sl.last_change && sl.last_change.date === sl.sig_date && sl.kind !== "hold");
  const dd = +today().slice(8, 10);
  const rows = sls.map(sl => {
    const lv = sl.lvNow || sl.lv || {}, e = sl.stateNow; let today_ = "", next = "";
    if (sl.kind === "hold") { today_ = "長期持有，沒有進出場訊號"; next = dd <= 7 ? "這個月第一個交易日檢查比例（偏離超過 15% 才調）" : "下個月第一個交易日檢查比例"; }
    else if (sl.kind === "trend") {
      const ch = sl.last_change && sl.last_change.date === sl.sig_date; today_ = ch ? `<b class="neg">今天有訊號：${stateName(sl.last_change.from)} → ${stateName(sl.last_change.to)}</b>` : "今天沒有訊號";
      next = e > 0 ? `QQQ 收盤跌破 ${sl.n} 日線（約 ${fmt(lv.ma, 2)}）就出場` : `QQQ 收盤站上 ${sl.n} 日線（約 ${fmt(lv.ma, 2)}）就進場`;
    } else {
      const ch = sl.last_change && sl.last_change.date === sl.sig_date;
      today_ = ch ? `<b class="neg">今天有訊號：${stateName(sl.last_change.from)} → ${stateName(sl.last_change.to)}</b>` : `今天沒有訊號${sl.last_change ? `（上次 ${esc(sl.last_change.date)}：${stateName(sl.last_change.from)} → ${stateName(sl.last_change.to)}）` : ""}`;
      const m = lv.ma20_next || lv.ma20, st = lv.stop_next || lv.stop, c = lv.c;
      const gap = x => c ? `${x >= c ? "還要漲" : "還差跌"} ${pct(Math.abs(x / c - 1), 1)}` : "";
      if (e === 0) next = `收盤站上約 <b class="num">${fmt(m, 2)}</b> 就<b>進場</b>（${gap(m)}）`;
      else if (e === 0.5) next = `收盤跌破約 <b class="num">${fmt(m, 2)}</b> 就<b>全部出場</b>（${gap(m)}）`;
      else next = `收盤跌到約 <b class="num">${fmt(st, 2)}</b> 以下就<b>減碼</b>（${gap(st)}）`;
      if (lv.c) today_ += `<br><span class="muted">收盤 ${fmt(lv.c, 2)}、20 日線 ${fmt(lv.ma20, 2)}、離 60 日高點 ${spct(lv.dd)}</span>`;
    }
    return `<tr><td><b>${esc(SHORT[sl.key])}</b><br><span class="chip ${stateCls(sl.stateNow)}">${stateName(sl.stateNow)}</span></td><td>${today_}</td><td>${next}</td></tr>`;
  }).join("");
  return `<div class="card"><div class="row"><h3 style="margin:0">今天的訊號</h3><span class="sp"></span><span class="muted small">依 ${esc(d0)} 收盤</span></div>
    <div class="banner ${changed.length ? "bad" : "ok"}" style="margin-top:8px">${changed.length ? `🔔 <b>有訊號</b>：${changed.map(sl => `${esc(SHORT[sl.key])} ${stateName(sl.last_change.from)} → <b>${stateName(sl.last_change.to)}</b>`).join("、")}。${nextTradeDay() ? `${md(nextTradeDay())} 開盤執行，下面會算要買賣多少。` : ""}` : `✓ <b>今天沒有新訊號</b>，維持現在的部位，什麼都不用做。`}</div>
    <div class="tw"><table class="tbl small" style="margin-top:6px"><tr><th>部位</th><th>今天</th><th>下一個訊號</th></tr>${rows}</table></div>
    <div class="muted small">每天台股收盤後（約 14:40、15:40）自動更新。「還要漲／還差跌」是跟今天收盤比；20 日線每天會變，以每天更新的數字為準。</div></div>`;
}

/* ---------------- 今天要做什麼：一步一步（錢從哪裡來、到哪裡去） ---------------- */
const ACCT = { TW50h: "tw", T50h: "tw", TSMCh: "tw", GOLD: "us", QQQh: "us", TQQQ200: "us" };
function bizAdd(d, n) { const x = new Date(d + "T12:00:00"); let k = 0; while (k < n) { x.setDate(x.getDate() + 1); const w = x.getDay(); if (w && w < 6) k++; } return x.toISOString().slice(0, 10); }
function nextTradeDay() { const n = new Date(); const t = today(); const w = new Date(t + "T12:00:00").getDay(); const early = n.getHours() < 9; return (w && w < 6 && early) ? t : bizAdd(t, 1); }
function md(d) { const x = new Date(d + "T12:00:00"); return `${x.getMonth() + 1}/${x.getDate()}（${"日一二三四五六"[x.getDay()]}）`; }
function usdMode() { return LS.get("usdmode", "twd"); }
function tradeSteps(trades, note) {
  // trades: [{key, sym, amt(台幣，+買 −賣), sh, cashOnly}]
  const f = fx(), mode = usdMode(), T0 = nextTradeDay(), T1 = bizAdd(T0, 1), T2 = bizAdd(T0, 2), T3 = bizAdd(T0, 3);
  const sells = trades.filter(t => t.amt < 0 && !t.cashOnly), buys = trades.filter(t => t.amt > 0 && !t.cashOnly);
  const sum = (a, m) => a.filter(t => ACCT[t.key] === m).reduce((x, t) => x + Math.abs(t.amt), 0);
  const twIn = sum(sells, "tw"), usIn = sum(sells, "us"), twOut = sum(buys, "tw"), usOut = sum(buys, "us");
  const usNet = usOut - usIn;
  const L = [];
  const line = t => `<b>${t.amt > 0 ? "買" : "賣"} ${esc(SYMN[t.sym] || t.sym)}</b> 約 <b class="num">${t.sh != null ? fmt(Math.abs(t.sh)) : "—"}</b> 股（${wan(Math.abs(t.amt))}）`;
  const tws = sells.filter(t => ACCT[t.key] === "tw"), uss = sells.filter(t => ACCT[t.key] === "us");
  if (tws.length) L.push(`<b>${md(T0)} 9:00 台股賣出</b>（元大 App「下單 → 證券」，市價或略低於前一天收盤的限價；不足 1 張用盤中零股）：${tws.map(line).join("、")}。<br>💰 錢 <b>T+2＝${md(T2)}</b> 進元大銀行交割帳戶。`);
  if (uss.length) L.push(`<b>${md(T0)} 白天下複委託預約賣單</b>（晚上美股開盤成交）：${uss.map(line).join("、")}。<br>💰 美國是 T+1 交割；${mode === "twd" ? `你用<b>台幣扣款</b>，元大會自動把美元換回台幣，約 <b>${md(T2)}～${md(T3)}</b> 進交割帳戶（以元大的入帳通知為準）` : `美元約 <b>${md(T2)}</b> 進複委託外幣帳戶`}。`);
  if (mode === "usd") {
    if (usNet > 1000) L.push(`<b>搬錢：台幣 → 美元</b>。轉約 <b class="num">${wan(usNet)}</b>（約 ${fmt(usNet / f)} 美元）到複委託，在「複委託 → 換匯」換成美元。${twIn > 0 ? `要等 ${md(T2)} 台股的錢入帳後才能換。` : ""}`);
    if (usNet < -1000) L.push(`<b>搬錢：美元 → 台幣</b>。複委託多出約 <b class="num">${fmt(-usNet / f)}</b> 美元，入帳後在「複委託 → 換匯」換成台幣再出金，多半再 1–2 個工作天才到台幣帳戶。`);
  }
  const twb = buys.filter(t => ACCT[t.key] === "tw"), usb = buys.filter(t => ACCT[t.key] === "us");
  if (twb.length) L.push(`<b>${md(T0)} 9:00 台股買進</b>（市價或略高於前一天收盤的限價）：${twb.map(line).join("、")}。<br>💸 ${md(T2)}（T+2）從交割帳戶扣款${twIn > 0 ? "；同一天賣出的錢也是 T+2 入帳，剛好抵掉，<b>可以同一天賣和買</b>" : "，扣款前一天帳戶要有足夠的錢"}。`);
  if (usb.length) {
    const wait = (twIn > 0 || usIn > 0) && usOut > 0;
    const day = wait ? (usIn > 0 ? T3 : T2) : T0;
    L.push(`<b>${md(day)} 下複委託買單</b>${wait ? "（要等上面賣出的錢先進帳）" : ""}：${usb.map(line).join("、")}。<br>💸 ${mode === "twd" ? `你用台幣扣款：下單前交割帳戶要有足夠台幣，約 <b>${wan(usOut * 1.01)}</b>（多留 1% 給匯差和手續費），元大會自動換匯扣款，不用自己換美元。` : "要先有美元在複委託帳戶。"}`);
  }
  const cashMv = trades.filter(t => t.cashOnly && Math.abs(t.amt) > 1000);
  for (const t of cashMv) L.push(`${esc(t.sym)}：${t.amt > 0 ? "<b>補進</b>" : "<b>拿出</b>"} <b class="num">${wan(Math.abs(t.amt))}</b>${t.amt > 0 ? "（就是留在交割帳戶的台幣，算 00631L 的錢；等進場訊號再用，不要拿去買別的）" : "（從 00631L 等進場的現金裡拿，用來補其他部位）"}。`);
  L.push(`<b>記帳</b>：每一筆成交都到交易紀錄記下來（股數、成交價、手續費；美股填成交匯率）。帳戶數字對不上時，到「資金」頁用「對帳」一次對齊。`);
  return `<ol class="rules small" style="margin-top:6px">${L.map(x => `<li>${x}</li>`).join("")}</ol>${note ? `<div class="muted small">${note}</div>` : ""}
    <div class="muted small">日期只跳過週末，沒算國定假日；遇到休市順延。複委託扣款方式：<b>${mode === "twd" ? "台幣扣款（自動換匯）" : "外幣（自己換美元）"}</b>，可以在「資金」頁改。</div>`;
}
function rebalPlan(sls, C, H) {
  if (!H || !(C.total > 0)) return null;
  const T = C.total; const out = [];
  for (const sl of sls) {
    const val = sl.key === "TW50h" ? (H.v.TW50h || 0) + (H.v.cash || 0) : (H.v[sl.key] || 0);   // 00631L 部位＝股票＋它等進場的現金
    const tgt = T * sl.w, dev = tgt ? val / tgt - 1 : 0, hit = Math.abs(dev) > sl.band;
    out.push({ sl, val, tgt, dev, hit, lo: sl.w * (1 - sl.band), hi: sl.w * (1 + sl.band) });
  }
  const trades = [];
  for (const o of out) if (o.hit) {
    const d = o.tgt - o.val, P = priceOf(o.sl);
    if (o.sl.key === "TW50h") {
      const st = o.sl.stateNow;
      if (st > 0) trades.push({ key: "TW50h", sym: "00631L", amt: d * st, sh: toShares(o.sl, d * st) });
      if (st < 1) trades.push({ key: "TW50h", sym: "00631L 等進場的現金", amt: d * (1 - st), cashOnly: true });
    } else trades.push({ key: o.sl.key, sym: P.sym, amt: d, sh: toShares(o.sl, d) });
  }
  for (const [k, sym, hk] of [["TQQQ200", "TQQQ", "tq"], ["T50h", "0050", "t50"], ["TSMCh", "2330", "ts"], ["QQQh", "QQQ", "qq"], ["GOLD", "GLDM", "gd"]])   // 不在主角裡的舊持股：賣掉，錢補到主角的部位
    if (!sls.find(x => x.key === k) && (H.v[k] || 0) > 1000) trades.push({ key: k, sym: `${sym}（不在${MAIN}裡，全部賣掉）`, amt: -H.v[k], sh: -(H.h[hk] || 0) });
  return { out, trades, any: trades.length > 0 };
}
function planCard(sls, C, H, sig, where) {
  const t = today(), ym = t.slice(0, 7), dd = +t.slice(8, 10);
  const ack = LS.get("ack", {});
  let h = `<div class="card" style="margin-top:12px" id="plan-${where}"><h3>今天要做什麼（一步一步）</h3>`;
  if (!H) return h + `<div class="small">要先在「主角」頁輸入持股或記交易紀錄，網頁才知道你現在有多少，才能算「賣哪個、搬多少錢、買哪個」。</div></div>`;
  let did = false;
  // ① 訊號（只有 00631L 會有）
  for (const s of sig.filter(x => !x.acked)) {
    const sl = s.sl, tgt = slMoney(sl, C.total, C) * s.ch.to, cur = H.v[sl.key] || 0, d = tgt - cur;
    if (Math.abs(d) < Math.max(3000, tgt * 0.02)) continue;
    did = true;
    const trades = [{ key: sl.key, sym: "00631L", amt: d, sh: toShares(sl, d) }];
    let note = "";
    if (d > 0) {
      const cash = H.v.cash || 0;
      if (cash < d * 0.98) {
        const short = d - cash;
        note = `⚠ 台幣帳戶現金約 ${wan(cash)}，比要買的少 ${wan(short)}。先用現有的現金買（約 ${fmt(toShares(sl, cash))} 股），差的部分等月初調比例時，從超出目標的部位補（下面「月初預覽」會算）。`;
        trades[0].amt = cash; trades[0].sh = toShares(sl, cash);
      }
    } else note = "賣出的錢留在台幣交割帳戶，屬於 00631L 這個部位；等下次進場訊號再買回來，<b>不要拿去買黃金、台積電或 QQQ</b>。";
    h += `<div class="banner ${d > 0 ? "ok" : "bad"}" style="margin-top:8px"><b>① 00631L 訊號：${stateName(s.ch.from)} → ${stateName(s.ch.to)}</b>（${esc(s.ch.date)} 收盤）。目標 ${wan(tgt)}，你現在有 ${wan(cur)}。下一個台股交易日開盤：${tradeSteps(trades, note)}</div>`;
  }
  // ② 月初調比例
  const RP = rebalPlan(sls, C, H); const rid = "reb:" + ym;
  const isWin = dd <= 7;
  if (RP) {
    const tbl = `<div class="tw"><table class="tbl small" style="margin-top:6px"><tr><th>部位</th><th class="r">現在</th><th class="r">目標</th><th class="r">偏離</th><th>容許範圍</th><th></th></tr>${RP.out.map(o => `<tr><td>${esc(SHORT[o.sl.key])}${o.sl.key === "TW50h" ? `<span class="muted">（含等進場的現金）</span>` : ""}</td><td class="r num">${wan(o.val)}</td><td class="r num">${wan(o.tgt)}</td><td class="r num ${o.hit ? "neg" : ""}">${spct(o.dev)}</td><td class="num">${pct(o.lo, 1)}–${pct(o.hi, 1)}</td><td>${o.hit ? "<b class='neg'>要調</b>" : "✓"}</td></tr>`).join("")}</table></div>`;
    if (RP.any && isWin && !ack[rid]) {
      did = true;
      h += `<div class="banner warn" style="margin-top:8px"><b>② 月初調比例（這個月第一個交易日做；${ym} 還沒做）</b>：有部位超出容許範圍，只調超出的那幾個，其他不動。${tbl}<b>照這個順序做：</b>${tradeSteps(RP.trades, "先賣、等錢到、需要時換匯，最後再買。美股買單一定要等美元到帳。")}
        <div class="row" style="margin-top:8px"><button class="btn sm ghost" data-reb="${rid}">我這個月已經調完了</button></div></div>`;
    } else {
      h += `<details style="margin-top:8px" ${RP.any && !isWin ? "open" : ""}><summary>② 月初預覽：${RP.any ? `<span class="neg">現在有部位超出範圍，下個月第一個交易日要調</span>` : "目前都在範圍內，月初不用調"}${ack[rid] ? "（這個月已經調過）" : ""}</summary>${tbl}
        ${RP.any ? `<div class="small" style="margin-top:6px"><b>如果月初還是這樣，要這樣做：</b></div>${tradeSteps(RP.trades, "實際以月初那天的價格為準，網頁那天會重新算。")}` : `<div class="muted small">每個月第一個交易日會自動檢查一次。00631L 容許 ±8%，其他長抱部位容許 ±15%（相對目標）。</div>`}</details>`;
    }
  }
  if (!did) h += `<div class="banner ok" style="margin-top:8px">今天什麼都不用做。${sls.find(x => x.key === "TW50h") ? `00631L 現在是<b>${stateName(sls.find(x => x.key === "TW50h").stateNow)}</b>，` : ""}等訊號或下個月第一個交易日再看。</div>`;
  return h + `<div class="muted small" style="margin-top:6px">依據：${esc(C.from)}；價格用最新收盤，實際成交價會有一點差。台股 T+2、美股 T+1 交割；複委託買美股要先有美元。</div></div>`;
}
function bindPlan(rerender) {
  document.querySelectorAll("[data-reb]").forEach(b => b.addEventListener("click", () => { const a = LS.get("ack", {}); a[b.dataset.reb] = 1; LS.set("ack", a); rerender(); }));
}

/* ---------------- 計劃書：五個版本 ---------------- */
const PLANS = {
  PK: { star: true, title: "積電穩金進取計劃書（主角）", one: "核心放排行榜第 3 名「積電穩金進取」；第 1 年不領，第 2 年 1 月開始領，第 2～7 年每月 2 萬、第 8～9 年 4 萬，第 10 年起照你選的領法（推薦 ⭐1 平滑領）。", who: "現在的主角。想要穩、又想讓錢長大，第 2 年起就有一點收入的人。",
    stages: [["第 1–5 年", 1, 5, "打底：不領", []], ["第 6 年起", 6, 99, "每年 1 月領一次", []]] },
  P2: { star: true, title: "穩金台強・晚領・租屋・早衛星", one: "核心放穩金台強，前 5 年靠預備金和打工不領；第 4 年起用「賺來的錢」放一點台美金三腳衛星；不背房貸。", who: "想讓錢長最大、又不想背房貸的人。五個版本裡最平衡。",
    stages: [
      ["第 1–3 年", 1, 3, "打底", ["500 萬全部放<b>穩金台強</b>（00631L 回撤出場 45／黃金 35／QQQ 15／0050 5），一毛都不領。", "生活費每月約 2.5 萬，從 100 萬預備金拿，大約撐 3 年多。", "每天照控制台「今天要做什麼」：00631L 訊號出來才動，月初檢查比例。", "每筆買賣記進交易紀錄；每個月備份一次。"]],
      ["第 4–5 年", 4, 5, "打工＋開始衛星", ["找兼職或接案，每月約 2.5 萬付生活費；預備金剩下的至少留 6 個月生活費當緊急金。", "<b>第 4 年 1 月開始衛星</b>：保本線＝500 萬 ×（1.02 的年數次方）；衛星＝（總資產 − 保本線）× 2，上限總資產 30%，全部放台美金三腳。", "每年 1 月用下面的「衛星計算機」重算一次，多的移進衛星、少的移回穩金台強。"]],
      ["第 6 年起", 6, 99, "開始領", ["每年 1 月照「去年賺多少」規則領：年初資產 × 5%（去年賺 ≥20% 領 6.25%、小虧領 3.75%、虧超過 15% 領 2.5%、資產低於 400 萬停領）。", "第一次領的時候先把預備金補到 12 個月生活費。", "怎麼賣、錢幾天到、怎麼轉帳，看「提領」頁的「一月怎麼領：一步一步」。", "衛星照樣每年 1 月重算；開始領之後衛星上限降到 25%。"]],
      ["想買房時", 0, 0, "用賺的錢買", ["等組合 ≥ 1,500 萬再考慮；頭期最多用組合的 15%，房貸月付不超過每月提領的一半。", "房子登記在自己名下。"]]] },
  P1: { star: true, title: "穩金台強・晚領・買房・利潤衛星", one: "照你自己的想法：前 5 年靠預備金和打工；第 6 年開始領錢，組合夠大就用賺的錢付頭期買房、用提領繳房貸；第 8 年起用利潤放衛星（台美金三腳＋一點 RB-4）。", who: "想要有自己的房子當安穩感，又想保留成長空間的人。",
    stages: [
      ["第 1–3 年", 1, 3, "打底", ["500 萬全部放<b>穩金台強</b>，不領。", "生活費每月約 2.5 萬，從 100 萬預備金拿。", "照控制台操作、每筆記帳、每月備份。"]],
      ["第 4–5 年", 4, 5, "打工過渡", ["兼職或接案每月約 2.5 萬付生活費；預備金留至少 6 個月生活費。", "還是不從組合領錢。"]],
      ["第 6 年 1 月", 6, 7, "開始領＋有條件買房", ["照「去年賺多少」規則開始領（同 P2）；先把預備金補到 12 個月。", "<b>買房只在組合 ≥ 900 萬時</b>：從組合拿 200 萬付頭期，房價約 800 萬、貸款 600 萬、30 年，每月約 2.3 萬，用每月提領的錢繳。不到 900 萬就延後，每年 1 月再看。", "房子登記在自己名下。"]],
      ["第 8 年起", 8, 99, "利潤衛星", ["每年 1 月：保本線＝500 萬 ×（1.02 的年數次方）；衛星＝（總資產 − 保本線）× 2，上限總資產 25%。", "衛星裡 <b>80% 台美金三腳、20% RB-4</b>（RB-4 要接受交易所和機器人的風險；不想碰就全部台美金三腳）。", "總資產跌回保本線附近，衛星會自動縮到 0，錢回到穩金台強，本金受保護。"]]] },
  P3: { star: false, title: "金盾最穩・晚領・不冒險", one: "核心改成金盾組合（黃金 50／00631L 回撤出場 30／現金 20），時間表跟 P2 一樣，但不放衛星。", who: "最怕看到大跌、寧可少賺的人。",
    stages: [["第 1–3 年", 1, 3, "打底", ["500 萬放金盾組合，不領；生活費用預備金。"]], ["第 4–5 年", 4, 5, "打工過渡", ["兼職付生活費，不領。"]], ["第 6 年起", 6, 99, "開始領", ["照「去年賺多少」規則領；不放衛星。"]]] },
  P4: { star: false, title: "穩金・第 3 年就開始領・不打工", one: "核心放穩金組合；第 1–2 年用預備金，第 3 年起就照規則領，不打工、不放衛星。", who: "沒辦法打工、需要早一點有固定收入的人。",
    stages: [["第 1–2 年", 1, 2, "打底", ["500 萬放穩金組合，不領；生活費用預備金。"]], ["第 3 年起", 3, 99, "開始領", ["照「去年賺多少」規則領，金額會比 P1、P2 少，碰到壞年停領的機會也比較高。"]]] },
  P5: { star: false, title: "台美金三腳為主・RB-4 衛星・積極", one: "核心放台美金三腳；第 4 年起用利潤放 RB-4 衛星（上限總資產 20%）；第 6 年開始領。", who: "相信美股會繼續強、能接受大起大落和幣圈風險的人。",
    stages: [["第 1–3 年", 1, 3, "打底", ["500 萬放台美金三腳，不領。"]], ["第 4–5 年", 4, 5, "打工＋RB-4 衛星", ["衛星＝（總資產 − 保本線）× 2，上限 20%，放 RB-4（需要機器人和交易所帳戶）。"]], ["第 6 年起", 6, 99, "開始領", ["照規則領；要特別注意 TQQQ 和幣圈同時大跌的年份。"]]] },
};
function planCardBtn(k) {
  const sel = LS.get("planview2", LS.get("myplan", null) || "PK"), mine = LS.get("myplan", null); const p = PLANS[k];
  let sum = "";
  if (k === "PK") { const K = STAT.planK; sum = `第 2 年起每月 <b>${wan(pkCap() * 0.04 / 12)}</b>、第 8 年起 <b>${wan(pkCap() * 0.08 / 12)}</b>；平滑領第 10～20 年最安全每月約 <b>${wan(WD7S.smooth.cons.dec[1][0] * pkCap())}</b>`; }
  else { const d = ((STAT.plans || {})[k] || {}).b || {}; sum = `第 6–10 年每月約 <b>${d.inc6_10_med ? wan(d.inc6_10_med) : "—"}</b>・第 10 年組合 <b>${d.port10_med ? wan(d.port10_med) : "—"}</b>`; }
  return `<button type="button" class="card" data-pv="${k}" style="text-align:left;cursor:pointer;color:var(--fg);background:${k === sel ? "var(--chip)" : "var(--card)"};border:${k === sel ? "2px solid var(--gold)" : "1px solid var(--line)"}">
      <div style="font-weight:700">${p.star ? "⭐ " : ""}${k === "PK" ? "" : esc(k) + "　"}${esc(p.title)}</div><div class="small muted" style="margin-top:4px">${esc(p.who)}</div>
      <div class="small" style="margin-top:6px">${sum}${mine === k ? '　<span class="chip long">我選的</span>' : ""}</div></button>`;
}
function planList(sel, mine) {
  const old = Object.keys(PLANS).filter(k => k !== "PK");
  return `<div class="grid g2" style="margin-top:12px">${planCardBtn("PK")}</div>
    <details style="margin-top:8px" ${sel !== "PK" ? "open" : ""}><summary>原本的五個計劃書（穩金台強、穩金組合、金盾、台美金三腳；留著對照）</summary>
    <div class="grid g2" style="margin-top:8px">${old.sort((a, b) => (PLANS[b].star - PLANS[a].star) || a.localeCompare(b)).map(planCardBtn).join("")}</div></details>`;
}
function bindPlanList(el, rerender) { el.querySelectorAll("[data-pv]").forEach(b => b.addEventListener("click", () => { LS.set("planview2", b.dataset.pv); rerender(); })); }
function pkCap() { return +LS.get("pk_cap", 0) || capInit(); }
// 保守估計（逐年翻牌的誤差範圍；以 600 萬算，其他金額照比例）：[最可能, 一半機會下緣, 上緣]
const PK_CONS = { nw10: [136000, 74000, 212000], nw20: [320000, 130000, 660000], nw30: [833000, 237000, 2370000], safe: [49000, 29000, 67000], lb10: [122000, null, null], lb20: [240000, 90000, 540000], lb30: [560000, 120000, 1800000], safe84: [63000, 36000, 86000], lb84_10: [131000, 72000, 204000], lb84_20: [252000, 107000, 520000], lb84_30: [572000, 172000, 1682000], cagr: [.14, .095, .18] };
const PK_WD = {
  perf: { n: "看實績提領（好年多領、壞年少領）", star: true, rule: "每年 1 月：年初資產 × 5% ÷ 12 ＝ 今年每月。去年賺 ≥ 20% → × 1.25；去年小虧（0～−15%）→ × 0.75；虧超過 15% → × 0.5；資產低於本金 80% → 今年停領，用預備金過。", good: "資產長大，領的錢跟著變多；壞年自動少領，本金不容易被掏空。", bad: "每年金額會變，要接受壞年只領 5–7 成。", who: "大部分人（推薦）" },
  fixed: { n: "固定最安全額", rule: "第 6 年起每月固定領「最安全每月」，不管好壞年都一樣。", good: "最簡單、每月金額固定，好規劃生活。", bad: "不會跟著資產長大，30 年後購買力只剩約一半；剛開始領就碰到大空頭時壓力最大。", who: "每月一定要固定金額的人" },
  infl: { n: "固定額＋每年加 2%（跟通膨）", rule: "第 6 年起每月領「最安全每月（跟通膨版）」，之後每年 1 月加 2%。", good: "購買力不會被通膨吃掉。", bad: "一開始領得比固定額少一點；壞年也照樣加，風險比固定額高一點。", who: "想要生活水準一直不變的人" },
  pct4: { n: "固定 4%", rule: "每年 1 月：年初資產 × 4% ÷ 12 ＝ 今年每月，不看去年賺賠。", good: "永遠領不光；資產長大領得多。", bad: "大跌後下一年會直接少領很多（跟資產一起跌）。", who: "能接受每年收入跟著股市上下的人" },
  profit: { n: "只領賺的（保本線以上的一半）", rule: "每年 1 月：保本線＝本金 × 1.02 的年數次方；今年可領＝（資產 − 保本線）× 50% ÷ 12；資產沒超過保本線就不領。", good: "本金（含通膨）永遠不動，最安心。", bad: "金額非常不穩定，壞年常常是 0；照歷史前幾年會領很多、後面變少。", who: "有其他收入、只想領「多出來」的錢的人" },
};

/* ---------------- 七種提領方法（第 2 年起領）---------------- */
// 模擬結果：4000 個平行宇宙，本金 = 1（畫面上乘以你的本金）；dec＝每 10 年平均每月 [最差10%, 中位]；tot＝30 年總共領；ruin＝30 年內領光機率
const WD7S = {"stable":{"hist":{"dec":[[0.004,0.004],[0.00666667,0.00666667],[0.00666667,0.00666667]],"tot":[2.08,2.08],"ruin":0.0005,"left":111.725,"minp":0.00333333,"short":0.0005,"cut":0.0,"y":[0.00666667,0.00666667,0.00666667]},"cons":{"dec":[[0.004,0.004],[0.00666667,0.00666667],[0.00666667,0.00666667]],"tot":[2.08,2.08],"ruin":0.0235,"left":23.7289,"minp":0.00333333,"short":0.0235,"cut":0.0,"y":[0.00666667,0.00666667,0.00666667]},"bad":{"dec":[[0.004,0.004],[0.006,0.00666667],[0.0,0.00666667]],"tot":[1.2,2.08],"ruin":0.22875,"left":3.25708,"minp":0.0,"short":0.22875,"cut":0.0,"y":[0.00666667,0.00666667,0.00666667]}},"follow":{"hist":{"dec":[[0.004,0.00458215],[0.0113065,0.0277104],[0.0320149,0.103837]],"tot":[6.00086,16.5946],"ruin":0.0,"left":58.5895,"minp":0.00333333,"short":0.0195,"cut":0.131239,"y":[0.0124895,0.0454784,0.172682]},"cons":{"dec":[[0.004,0.00413066],[0.00666667,0.0133041],[0.00865733,0.0314118]],"tot":[2.35058,5.98673],"ruin":0.0,"left":14.3779,"minp":0.00254395,"short":0.12525,"cut":0.170172,"y":[0.00800081,0.0184297,0.0443443]},"bad":{"dec":[[0.00303985,0.004],[0.00350649,0.00696297],[0.00322731,0.00888052]],"tot":[1.31225,2.42242],"ruin":0.0,"left":3.08514,"minp":0.00154129,"short":0.438,"cut":0.221309,"y":[0.00666667,0.00685343,0.00984137]}},"ratchet":{"hist":{"dec":[[0.00407051,0.00489435],[0.0136879,0.0331524],[0.0348096,0.111531]],"tot":[6.65221,18.311],"ruin":0.0,"left":46.4751,"minp":0.00333333,"short":0.0195,"cut":0.0133289,"y":[0.0156119,0.0526014,0.178427]},"cons":{"dec":[[0.004,0.00433111],[0.00689493,0.0162691],[0.0100622,0.0341199]],"tot":[2.60622,6.71749],"ruin":0.0,"left":11.1377,"minp":0.0025377,"short":0.12625,"cut":0.0887591,"y":[0.010001,0.0216857,0.0459224]},"bad":{"dec":[[0.00303985,0.004],[0.00350649,0.00813122],[0.00320818,0.0102328]],"tot":[1.31435,2.72424],"ruin":0.0,"left":2.5185,"minp":0.0015385,"short":0.45,"cut":0.202299,"y":[0.00666667,0.00860157,0.0110312]}},"vpw":{"hist":{"dec":[[0.00430822,0.00539572],[0.0165868,0.0404215],[0.0397636,0.125594]],"tot":[7.61028,20.9062],"ruin":0.0,"left":29.9183,"minp":0.00333333,"short":0.01975,"cut":0.153814,"y":[0.020626,0.0621464,0.195637]},"cons":{"dec":[[0.004,0.00465184],[0.0079243,0.0195287],[0.0119144,0.0383738]],"tot":[3.00478,7.678],"ruin":0.0,"left":7.33917,"minp":0.00252259,"short":0.1325,"cut":0.198748,"y":[0.0132131,0.0251062,0.0502811]},"bad":{"dec":[[0.00304026,0.00415127],[0.0035562,0.00948],[0.00312678,0.0117601]],"tot":[1.34494,3.08538],"ruin":0.0,"left":1.78373,"minp":0.00152279,"short":0.4785,"cut":0.261609,"y":[0.00831321,0.0100264,0.0128407]}},"smooth":{"hist":{"dec":[[0.00410463,0.00484107],[0.0134971,0.0321348],[0.0341637,0.108624]],"tot":[6.55048,17.8562],"ruin":0.0,"left":47.8636,"minp":0.00333333,"short":0.0195,"cut":0.0,"y":[0.0150792,0.0514589,0.177316]},"cons":{"dec":[[0.004,0.00434919],[0.00695096,0.0161614],[0.0100438,0.0335482]],"tot":[2.60077,6.62074],"ruin":0.0,"left":11.0869,"minp":0.00253199,"short":0.128,"cut":0.064455,"y":[0.0101972,0.0213326,0.0457916]},"bad":{"dec":[[0.00303985,0.00400425],[0.00350649,0.00818231],[0.00319675,0.0101532]],"tot":[1.3158,2.73893],"ruin":0.0,"left":2.43629,"minp":0.00153784,"short":0.4535,"cut":0.175523,"y":[0.00681653,0.00856223,0.0109972]}},"share":{"hist":{"dec":[[0.004,0.00519977],[0.015863,0.0417794],[0.0350636,0.113583]],"tot":[7.2417,19.8544],"ruin":0.0,"left":29.0789,"minp":0.00333333,"short":0.02,"cut":0.852029,"y":[0.0186798,0.0421708,0.119993]},"cons":{"dec":[[0.004,0.00431922],[0.00823392,0.0188955],[0.00984029,0.0342912]],"tot":[2.80205,7.31102],"ruin":0.0,"left":8.24085,"minp":0.00249737,"short":0.13675,"cut":0.841152,"y":[0.00998353,0.0165479,0.0313706]},"bad":{"dec":[[0.00311612,0.004],[0.00387537,0.00951528],[0.00300861,0.0100988]],"tot":[1.39239,2.94125],"ruin":0.0,"left":1.79286,"minp":0.00145946,"short":0.484,"cut":0.81665,"y":[0.00666667,0.00666667,0.00749499]}},"newhigh":{"hist":{"dec":[[0.00401625,0.00493186],[0.0131113,0.0331693],[0.0344209,0.112621]],"tot":[6.58989,18.371],"ruin":0.0,"left":47.3084,"minp":0.00333333,"short":0.0195,"cut":0.489326,"y":[0.0159852,0.0500356,0.169706]},"cons":{"dec":[[0.004,0.0042591],[0.00689952,0.0151729],[0.00922895,0.0335425]],"tot":[2.48067,6.53351],"ruin":0.0,"left":12.4534,"minp":0.00254302,"short":0.1255,"cut":0.486429,"y":[0.00928876,0.0193372,0.0429984]},"bad":{"dec":[[0.00305662,0.004],[0.00353727,0.00742653],[0.00320893,0.00924181]],"tot":[1.31889,2.557],"ruin":0.0,"left":2.8623,"minp":0.00153608,"short":0.44175,"cut":0.516448,"y":[0.00666667,0.00707789,0.00973573]}}};
const WD7_ORDER = ["smooth", "ratchet", "vpw", "follow", "stable", "share", "newhigh"];
const WD7 = {
  smooth: { rank: 1, n: "平滑領", one: "用最近 3 年的平均資產算，再加上只升不降：收入最穩，大跌一年幾乎不用少領。",
    r10: ["算「3 年平均」：把今年、去年、前年這 3 個 1 月的帳戶金額加起來，除以 3。", "算「新金額」：3 年平均 × 5.5% ÷ 12。如果新金額不到 4 萬基準，新金額就改成 4 萬基準。", "拿新金額跟「去年每個月領的金額」比：新金額比較多或一樣 → 今年每個月就領新金額，結束。", "新金額比去年每個月領的少 → 先算「上限」：今年 1 月的帳戶金額 × 6.5% ÷ 12。去年每個月領的金額和上限，取比較小的那個，叫「保留金額」。", "今年每個月領：新金額和保留金額，取比較大的那個。（意思是：盡量照去年領、不往下降；但去年的金額如果已經超過今年帳戶的 6.5%，就降下來，最低降到新金額。）"],
    good: "收入最穩定，好安排生活；30 年後還留很多錢。", bad: "要用到前兩年的資產（網頁會幫你記、幫你算）；比人生花完領少領一些。", who: "想要每年收入穩、不想被股市嚇到的人（最推薦）" },
  ratchet: { rank: 2, n: "棘輪領", one: "只看今年的資產，領 5%，只升不降：規則最簡單，錢和平滑領差不多。",
    r10: ["算「新金額」：今年 1 月的帳戶金額 × 5% ÷ 12。如果不到 4 萬基準，新金額就改成 4 萬基準。", "拿新金額跟「去年每個月領的金額」比：新金額比較多或一樣 → 今年每個月就領新金額，結束。", "新金額比去年每個月領的少 → 先算「上限」：今年 1 月的帳戶金額 × 6% ÷ 12。去年每個月領的金額和上限，取比較小的那個，叫「保留金額」。", "今年每個月領：新金額和保留金額，取比較大的那個。（意思是：盡量照去年領、不往下降；但去年的金額如果已經超過今年帳戶的 6%，就降下來，最低降到新金額。）"],
    good: "只要看今年資產，最好算；錢跟平滑領差不多。", bad: "大跌後如果去年的金額超過資產 6%，就要往下調（中位數約砍 1 成）。", who: "想要規則簡單的人" },
  vpw: { rank: 3, n: "人生花完領", one: "照剩下要用的年數（到 85 歲）慢慢花：領最多，但留給以後的最少。",
    r10: ["算「剩下年數」：85 − 今年幾歲。", "算「年紀比例」：6% ÷（1 − 1.06 的「負剩下年數」次方）。例如 44 歲剩 41 年 → 6.61%；54 歲 → 7.10%；64 歲 → 8.30%；74 歲 → 11.9%。", "今年每個月領：今年 1 月的帳戶金額 × 年紀比例 ÷ 12；如果不到 4 萬基準，就領 4 萬基準。", "沒有「照去年領」的規定：帳戶跌多少，今年就跟著少領多少。"],
    good: "30 年總共領最多；年紀越大領的比例越高。", bad: "壞年可能一次少領 2 成；設計上是慢慢花完，留給後人的少。", who: "想在人生中多用一點錢、能接受收入有起伏的人" },
  follow: { n: "跟漲領", one: "4 萬保底，資產變大就領資產的 4%。",
    r10: ["今年每個月領：今年 1 月的帳戶金額 × 4% ÷ 12；如果不到 4 萬基準，就領 4 萬基準。"],
    good: "很簡單、很安全。", bad: "比例低，錢留在帳上比較多，總共領的比前三名少。", who: "想多留錢給以後的人" },
  stable: { n: "穩穩領", one: "你原本的固定法：第 8 年起永遠每月 4 萬，沒有保護。",
    r10: ["今年每個月領 4 萬基準，不管帳戶多少。⚠ 沒有保護，帳戶跌破 480 萬也照領。"],
    good: "每月金額完全固定。", bad: "資產長大也不會多領；未來變差時有 23% 機率把錢領光。", who: "不建議照原樣用" },
  share: { n: "分紅領", one: "底薪 3.5%，去年賺超過 8% 的部分分一半出來。", warn: "收入忽高忽低，一年可能砍 8 成，不推薦。",
    r10: ["算「底薪」：今年 1 月的帳戶金額 × 3.5% ÷ 12；如果不到 4 萬基準，底薪就是 4 萬基準。", "算「分紅」：（今年 1 月的帳戶金額 − 去年 1 月的帳戶金額 × 1.08）× 50% ÷ 12；算出來是負的，分紅就是 0。", "今年每個月領：底薪 ＋ 分紅。"],
    good: "好年領很多。", bad: "壞年紅利歸零，收入起伏很大。", who: "有其他固定收入的人" },
  newhigh: { n: "新高紅利領", one: "底薪 4%，資產創新高時多拿一筆紅利。", warn: "一年可能砍 5 成，不推薦。",
    r10: ["算「底薪」：今年 1 月的帳戶金額 × 4% ÷ 12；如果不到 4 萬基準，底薪就是 4 萬基準。", "算「紅利」：（今年 1 月的帳戶金額 − 以前每年 1 月帳戶金額裡最高的那個）× 10% ÷ 12；沒有超過以前最高，紅利就是 0。", "今年每個月領：底薪 ＋ 紅利。"],
    good: "創新高時有額外收入。", bad: "沒創新高的年份就沒紅利，收入不穩。", who: "有其他固定收入的人" },
};
const WD7_PMT = left => { const L = Math.max(1, left); return 0.06 / (1 - Math.pow(1.06, -L)); };
// 算某一年每月要領多少，順便寫出每一步的算式
function wd7Pay(m, c) {
  const cap = c.cap, b2 = cap * 0.04 / 12, b4 = cap * 0.08 / 12, S = [], W = v => `<b class="num">${fmt(v)}</b> 元`;
  S.push(`今年是計劃的<b>第 ${c.n} 年</b>，1 月年初資產 ${W(c.A)}。`);
  if (c.n <= 1) { S.push("第 1 年不領，生活費用預備金。"); return { p: 0, S }; }
  if (m !== "stable") {
    const line = cap * 0.8;
    if (c.A < line) { const p = c.A * 0.04 / 12; S.push(`<b>保護檢查</b>：年初資產 ${W(c.A)} <b class="neg">低於</b>保護線（本金 ${fmt(cap)} × 80% ＝ ${fmt(line)}）。`, `今年只領：${fmt(c.A)} × 4% ÷ 12 ＝ ${W(p)}。資產回到保護線以上，明年就恢復正常規則。`); return { p, S, guard: true }; }
    S.push(`<b>保護檢查</b>：年初資產 ${W(c.A)} ≥ 保護線 ${fmt(line)}（本金 × 80%）→ 沒跌破，照正常規則。`);
  } else S.push("穩穩領沒有保護檢查。");
  if (c.n <= 7) { S.push(`第 2～7 年：本金 ${fmt(cap)} × 4% ÷ 12 ＝ ${W(b2)}。`); return { p: b2, S }; }
  if (c.n <= 9 || m === "stable") { S.push(`第 ${c.n <= 9 ? "8～9" : "10"} 年${c.n > 9 ? "起" : ""}：4 萬基準 ＝ 本金 ${fmt(cap)} × 8% ÷ 12 ＝ ${W(b4)}。`); return { p: b4, S }; }
  S.push(`第 10 年起，4 萬基準 ＝ 本金 × 8% ÷ 12 ＝ ${W(b4)}。`);
  const big = (a, lab) => { const p = Math.max(b4, a); S.push(`${lab} ${W(a)}${a < b4 ? `，不到 4 萬基準 ${fmt(b4)}，所以用 4 萬基準 → ${W(p)}` : `，比 4 萬基準 ${fmt(b4)} 多 → 新金額 ${W(p)}`}。`); return p; };
  const keep = (p, pct_) => { if (!(c.last > p)) { S.push(`去年每個月領 ${fmt(c.last || 0)}，新金額 ${fmt(p)} 比較多或一樣 → 今年每個月就領新金額 ${W(p)}。`); return p; }
    const lim = c.A * pct_ / 12, k = Math.min(c.last, lim), q = Math.max(p, k);
    S.push(`新金額 ${fmt(p)} 比去年每個月領的 ${fmt(c.last)} 少 → 算上限：今年 1 月帳戶 ${fmt(c.A)} × ${Math.round(pct_ * 1000) / 10}% ÷ 12 ＝ ${fmt(lim)}。`);
    S.push(`保留金額 ＝ 去年每個月 ${fmt(c.last)} 和上限 ${fmt(lim)} 取小的 ＝ ${fmt(k)}${k < c.last ? "（去年的金額超過上限，所以降到上限）" : "（沒超過上限，照去年的金額）"}。`);
    S.push(`今年每個月 ＝ 新金額 ${fmt(p)} 和保留金額 ${fmt(k)} 取大的 ＝ ${W(q)}。`); return q; };
  if (m === "follow") return { p: big(c.A * 0.04 / 12, `今年資產 ${fmt(c.A)} × 4% ÷ 12 ＝`), S };
  if (m === "ratchet") { const p = big(c.A * 0.05 / 12, `新金額：今年 1 月帳戶 ${fmt(c.A)} × 5% ÷ 12 ＝`); return { p: keep(p, 0.06), S }; }
  if (m === "vpw") { const left = Math.max(1, 85 - c.age), r = WD7_PMT(left);
    S.push(`今年 ${c.age} 歲，到 85 歲還剩 ${left} 年。年紀比例 ＝ 6% ÷（1 − 1.06<sup>−${left}</sup>）＝ <b>${(r * 100).toFixed(2)}%</b>。`);
    return { p: big(c.A * r / 12, `今年資產 ${fmt(c.A)} × ${(r * 100).toFixed(2)}% ÷ 12 ＝`), S }; }
  if (m === "smooth") { const avg = (c.A + c.J1 + c.J2) / 3;
    S.push(`3 年平均：今年 1 月帳戶 ${fmt(c.A)}、去年 1 月 ${fmt(c.J1)}、前年 1 月 ${fmt(c.J2)}；（${fmt(c.A)} ＋ ${fmt(c.J1)} ＋ ${fmt(c.J2)}）÷ 3 ＝ ${W(avg)}。`);
    const p = big(avg * 0.055 / 12, `新金額：3 年平均 ${fmt(avg)} × 5.5% ÷ 12 ＝`); return { p: keep(p, 0.065), S }; }
  if (m === "share") { const base = big(c.A * 0.035 / 12, `今年資產 ${fmt(c.A)} × 3.5% ÷ 12 ＝`); const g = c.A - c.J1 * 1.08, bo = Math.max(g, 0) * 0.5 / 12;
    S.push(`分紅：今年資產 ${fmt(c.A)} − 去年 1 月資產 ${fmt(c.J1)} × 1.08 ＝ ${fmt(g)}；${g > 0 ? `× 50% ÷ 12 ＝ ${W(bo)}` : "不是正的，今年沒有分紅"}。`);
    S.push(`今年每月 ＝ ${fmt(base)} ＋ ${fmt(bo)} ＝ ${W(base + bo)}。`); return { p: base + bo, S }; }
  if (m === "newhigh") { const base = big(c.A * 0.04 / 12, `今年資產 ${fmt(c.A)} × 4% ÷ 12 ＝`); const g = c.A - c.hi, bo = Math.max(g, 0) * 0.1 / 12;
    S.push(`紅利：今年資產 ${fmt(c.A)} − 以前最高的 1 月資產 ${fmt(c.hi)} ＝ ${fmt(g)}；${g > 0 ? `× 10% ÷ 12 ＝ ${W(bo)}` : "沒有創新高，今年沒有紅利"}。`);
    S.push(`今年每月 ＝ ${fmt(base)} ＋ ${fmt(bo)} ＝ ${W(base + bo)}。`); return { p: base + bo, S }; }
  return { p: 0, S };
}
function wd7Examples(m, cap) {
  const ex = [["一般的年份（帳戶比去年多）", { cap, n: 12, A: cap * 2.5, J1: cap * 2.3, J2: cap * 2.1, last: cap * 0.1 / 12, hi: cap * 2.3, age: 46 }],
    ["大跌後的年份（帳戶從 " + wan(cap * 2.5) + " 跌到 " + wan(cap * 5 / 3) + "）", { cap, n: 13, A: cap * 5 / 3, J1: cap * 2.5, J2: cap * 2.3, last: cap * 0.1265 / 12, hi: cap * 2.5, age: 47 }]];
  return ex.map(([t, c]) => { const r = wd7Pay(m, c); return `<div class="card" style="margin-top:6px"><b>${esc(t)}</b><div class="muted small">今年 1 月帳戶 ${fmt(c.A)}、去年 1 月 ${fmt(c.J1)}、前年 1 月 ${fmt(c.J2)}、去年每個月領 ${fmt(c.last)}、今年 ${c.age} 歲</div><ol class="rules small">${r.S.map(x => `<li>${x}</li>`).join("")}</ol><div class="small">→ 今年每個月領 <b class="num">${fmt(r.p)}</b> 元</div></div>`; }).join("");
}
function wd7Birth() { return +LS.get("birthy", 1992) || 1992; }
function wd7Mine() { return LS.get("wd7_mine", "smooth"); }
function eqAt(d) { if (!B || !B.eq || !B.eq.length) return null; let v = B.eq[0][1]; for (const x of B.eq) { if (x[0] > d) break; v = x[1]; } return v; }
// 從計劃開始那年一路算到今年：每年 1 月資產（有記錄用記錄、今年用你的帳戶、其他用組合紙上報酬估）、每年每月領多少
function wd7Replay(m) {
  const cap = pkCap(), st = planYear().st, Yc = +today().slice(0, 4), mon = +today().slice(5, 7);
  const Y1 = st.slice(5) === "01-01" ? +st.slice(0, 4) : +st.slice(0, 4) + 1;
  const snap = LS.get("wd7_snap", {}) || {}, man = LS.get("wd7_man", {}) || {}, H = holdings(), rows = []; let J = [], last = 0, hi = cap, prevA = cap, prevD = st, prevPay = 0;
  if (H && H.v.total > 0 && mon === 1 && !snap[Yc] && Yc >= Y1) { snap[Yc] = Math.round(H.v.total); LS.set("wd7_snap", snap); }
  for (let Y = Y1; Y <= Yc; Y++) {
    const d = `${Y}-01-01`; let A, src;
    if (man[Y]) { A = man[Y]; src = "你手動輸入的 1 月帳戶金額"; }
    else if (snap[Y]) { A = snap[Y]; src = "網頁在 1 月自動記下的帳戶金額"; }
    else if (Y === Yc && H && H.v.total > 0) { A = H.v.total; src = "你現在帳戶的金額（主角頁的持股／交易紀錄）"; }
    else { const e0 = eqAt(prevD), e1 = eqAt(d > today() ? today() : d), g = e0 && e1 ? e1 / e0 : 1; A = Math.max(0, prevA * g - prevPay * 12);
      src = `估計：${Y === Y1 ? "本金" : "去年 1 月"} ${fmt(prevA)} × 組合紙上報酬 ${(g * 100 - 100).toFixed(1)}%${prevPay ? ` − 去年領走 ${fmt(prevPay * 12)}` : ""}`; }
    const n = Y - Y1 + 1, age = Y - wd7Birth();
    const c = { cap, n, A, J1: J.length ? J[J.length - 1] : A, J2: J.length > 1 ? J[J.length - 2] : (J.length ? J[J.length - 1] : A), last, hi, age };
    const r = wd7Pay(m, c); rows.push({ Y, n, A, src, p: r.p, c, S: r.S, guard: r.guard });
    J.push(A); hi = Math.max(hi, A); last = r.p; prevA = A; prevD = d; prevPay = r.p;
  }
  return { cap, Y1, Yc, rows, now: rows.length ? rows[rows.length - 1] : null, man };
}
// 帳戶金額多久沒更新：回傳 {days, txt}；手動輸入今年的就不算過期
function wd7Stale(R) {
  const r = R.now; if (!r) return null;
  if (r.src.startsWith("你手動輸入") || r.src.startsWith("網頁在 1 月")) return null;
  if (r.src.startsWith("估計")) return { txt: `今年 1 月的帳戶金額是<b>估計</b>的（你沒填持股，也沒手動輸入），算出來的金額可能不準。` };
  const u = LS.get("acct_upd", null), d = u ? daysBetween(u, today()) : null;
  if (d == null || d > 45) return { txt: `你的持股${d == null ? "沒有記錄更新日期" : `已經 <b>${d} 天</b>沒更新（上次 ${esc(u)}）`}，帳戶金額可能跟元大的不一樣。` };
  return null;
}
function wd7ManualBox(R) {
  const years = []; for (let Y = R.Y1; Y <= Math.max(R.Yc, R.Y1 + 1); Y++) years.push(Y);
  const Ys = LS.get("wd7_man_y", Math.max(R.Y1, Math.min(R.Yc, years[years.length - 1]))) ;
  const cur = R.man[Ys] || "";
  const list = Object.keys(R.man).sort().map(Y => `<span class="chip" style="white-space:nowrap">${Y}：${fmt(R.man[Y])}</span>`).join(" ");
  return `<div class="card" style="margin-top:8px;background:var(--chip)" id="wd7-man"><b>✍️ 手動輸入 1 月帳戶金額</b><div class="muted small">忘了更新持股、或網頁算的跟元大 App 不一樣時用。打開元大 App 把<b>證券庫存市值 ＋ 複委託庫存市值（換成台幣）＋ 交割帳戶現金</b>加起來填進去。手動輸入的金額最優先，填了馬上重算。</div>
    <form id="wd7-man-f" class="row" style="gap:8px;align-items:flex-end;flex-wrap:wrap;margin-top:6px">
      <label class="f" style="margin:0">年份<select name="y">${years.map(Y => `<option value="${Y}" ${Y === +Ys ? "selected" : ""}>${Y}（第 ${Y - R.Y1 + 1} 年）</option>`).join("")}</select></label>
      <label class="f" style="margin:0">那年 1 月帳戶總金額（台幣）<input name="a" type="number" inputmode="numeric" step="1000" min="0" value="${cur}" placeholder="例如 7500000" style="max-width:12em"></label>
      <button class="btn sm" type="submit">儲存並重算</button><button class="btn sm ghost" type="button" id="wd7-man-del">清除這一年</button></form>
    ${list ? `<div class="small" style="margin-top:6px">已經手動輸入：${list}</div>` : ""}</div>`;
}
function wd7Card(m, cap, mine) {
  const D = WD7[m], s = WD7S[m].cons;
  return `<button type="button" class="card" data-w7="${m}" style="text-align:left;cursor:pointer;color:inherit;font:inherit;width:100%;margin:0;${D.rank ? "border:2px solid var(--gold)" : ""}${mine ? ";box-shadow:0 0 0 2px var(--pos) inset" : ""}">
    <div class="row"><b>${D.rank ? `⭐ 第 ${D.rank} 名　` : ""}${esc(D.n)}</b><span class="sp"></span>${mine ? '<span class="chip long">我用這個</span>' : ""}</div>
    <div class="small" style="margin-top:4px">${esc(D.one)}</div>
    <div class="small muted" style="margin-top:4px">保守估計第 10～20 年：最安全 <b>${wan(s.dec[1][0] * cap)}</b>／通常 <b>${wan(s.dec[1][1] * cap)}</b>；第 20～30 年：${wan(s.dec[2][0] * cap)}／${wan(s.dec[2][1] * cap)}${D.warn ? `<br><span class="neg">⚠ ${esc(D.warn)}</span>` : ""}</div></button>`;
}
function wd7Section() {
  const cap = pkCap(), mine = wd7Mine(), sel = LS.get("wd7_view", mine), D = WD7[sel], S7 = WD7S[sel];
  const R = wd7Replay(sel), now = R.now;
  const dec = (w, i, j) => wan(S7[w].dec[i][j] * cap);
  let h = `<div class="card" style="margin-top:12px;border:2px solid var(--pos)" id="wd7"><h3>💸 提領方法：第 2 年起領（七種，點一個看細節）</h3>
    <div class="small">共同規則：第 1 年不領；第 2～7 年每月 <b>${wan(cap * 0.04 / 12)}</b>（本金 × 4% ÷ 12）；第 8～9 年每月 <b>${wan(cap * 0.08 / 12)}</b>（本金 × 8% ÷ 12，叫「4 萬基準」）；第 10 年起各領法不同。除了穩穩領，都有<b>保護</b>：1 月資產跌破本金 8 成（${wan(cap * 0.8)}），那年只領資產的 4%。<b>每年 1 月決定一次</b>，那一年 12 個月都領同一個金額。</div>
    <div class="small" style="margin-top:4px">⭐ 是我推薦的三個，數字越小越推薦。金額都照你的本金 ${wan(cap)} 算（在總覽改）。</div>
    <div class="grid g2" style="margin-top:8px">${WD7_ORDER.map(m => wd7Card(m, cap, m === mine)).join("")}</div></div>`;
  // 詳細
  h += `<div class="card" style="margin-top:12px;border:2px solid var(--gold)" id="wd7-d"><div class="row"><h3 style="margin:0">${D.rank ? `⭐ 第 ${D.rank} 名　` : ""}${esc(D.n)}：計算細節</h3><span class="sp"></span><button type="button" class="btn sm ${mine === sel ? "ghost" : ""}" id="wd7-pick">${mine === sel ? "✓ 我用這個領法" : "我用這個領法"}</button></div>
    <div style="margin-top:6px">${esc(D.one)}</div>${D.warn ? `<div class="banner warn small" style="margin-top:6px">⚠ ${esc(D.warn)}</div>` : ""}
    <h4 style="margin:12px 0 4px">規則</h4><ol class="rules small">
      <li>第 1 年（${R.Y1}）：不領，生活費用預備金。</li>
      <li>第 2～7 年（${R.Y1 + 1}～${R.Y1 + 6}）：每月 ${wan(cap * 0.04 / 12)}。</li>
      <li>第 8～9 年（${R.Y1 + 7}～${R.Y1 + 8}）：每月 ${wan(cap * 0.08 / 12)}。</li>
      <li>第 10 年起（${R.Y1 + 9}～），每年 1 月照順序算（「4 萬基準」＝ ${wan(cap * 0.08 / 12)}）：<ol class="small" style="margin-top:4px">${D.r10.map(x => `<li>${esc(x)}</li>`).join("")}</ol>
        <details style="margin-top:4px"><summary>看兩個算好的例子（一般的年份、大跌後的年份）</summary>${wd7Examples(sel, cap)}</details></li>
      ${sel !== "stable" ? `<li><b>保護（每一年都先檢查）</b>：1 月資產低於 ${wan(cap * 0.8)}，那年只領「資產 × 4% ÷ 12」。</li>` : ""}</ol>
    <h4 style="margin:12px 0 4px">每年 1 月怎麼判斷（網頁會自動算，你也可以照著自己驗算）</h4><ol class="rules small">
      <li>到「資金」頁按「對齊」，確認 1 月的帳戶總金額。</li>
      ${sel !== "stable" ? `<li>跟保護線 ${wan(cap * 0.8)} 比：低於 → 今年每月 ＝ 資產 × 4% ÷ 12，結束。</li>` : ""}
      <li>看今年是第幾年：第 1 年 0；第 2～7 年 ${wan(cap * 0.04 / 12)}；第 8～9 年 ${wan(cap * 0.08 / 12)}；第 10 年起照上面規則第 4 條的小步驟一步一步算。</li>
      <li>決定後整年固定：1 月一次賣夠一整年的錢，放活存，每月自動轉給自己。</li></ol>`;
  // 今年
  if (!now) {
    h += `<h4 style="margin:12px 0 4px">今年該領多少</h4>${wd7ManualBox(R)}<div class="banner info small" style="margin-top:8px">計劃還沒開始：${R.Y1} 年 1 月是第 1 年（不領），<b>${R.Y1 + 1} 年 1 月第一次領</b>，那時候總覽會跳出提醒，這裡會自動用你的帳戶金額算好。下面可以先試算。</div>`;
  } else {
    const r = now, stl = wd7Stale(R);
    const paid = R.rows.reduce((a, x) => a + x.p * 12, 0), months = R.rows.length * 12;
    h += `<h4 style="margin:12px 0 4px">今年（${r.Y}）該領多少：用你的帳戶自動算</h4>
      ${stl ? `<div class="banner warn small">⚠ ${stl.txt}請到「<a href="#tmg">主角</a>」頁更新持股，或在下面<b>手動輸入今年 1 月的帳戶金額</b>。</div>` : ""}
      <div class="banner ${r.p > 0 ? "ok" : "info"}" style="font-size:1.05em">${r.Y} 年每月領 <b class="num">${fmt(r.p)}</b> 元，一年 <b class="num">${fmt(r.p * 12)}</b> 元</div>
      <div class="small" style="margin:4px 0">今年平均每月 ＝ 一年 ${fmt(r.p * 12)} ÷ 12 ＝ <b class="num">${fmt(r.p)}</b> 元（1 月決定後整年固定，所以每個月一樣）。從第 1 年（${R.Y1}）到今年，照這個領法總共 ${fmt(paid)} 元 ÷ ${months} 個月 ＝ 平均每月 <b class="num">${fmt(months ? paid / months : 0)}</b> 元。</div>
      <ol class="rules small">${r.S.map(x => `<li>${x}</li>`).join("")}</ol>
      ${wd7ManualBox(R)}
      <div class="muted small" style="margin-top:6px">今年 1 月資產的來源：${esc(r.src)}。${r.src.startsWith("估計") ? "到「主角」頁填持股或交易紀錄，就會改用你帳戶的真實金額；1 月打開網頁時會自動記下當時的金額，明年用。" : ""}</div>
      <details style="margin-top:6px"><summary class="small">每一年怎麼算出來的（從第 1 年到今年）</summary><div class="tw"><table class="tbl small"><tr><th>年份</th><th>第幾年</th><th class="r">1 月資產</th><th class="r">每月領</th><th>資產來源</th></tr>
        ${R.rows.map(x => `<tr><td>${x.Y}</td><td>${x.n}</td><td class="r num">${fmt(x.A)}</td><td class="r num"><b>${fmt(x.p)}</b>${x.guard ? ' <span class="neg">保護</span>' : ""}</td><td class="small">${x.src.startsWith("你手動輸入") ? "✍️ " : ""}${esc(x.src)}</td></tr>`).join("")}</table></div><div class="muted small">哪一年不對，就在上面「手動輸入」選那一年填正確的金額，後面每一年會跟著重算。</div></details>`;
  }
  // 試算
  const c0 = now && now.n >= 2 ? now.c : { cap, n: 10, A: cap * 2.5, J1: cap * 2.3, J2: cap * 2.1, last: cap * 0.08 / 12, hi: cap * 2.3, age: R.Y1 + 9 - wd7Birth() };
  const t = Object.assign({}, c0, LS.get("wd7_try", {}) || {});
  const need = { smooth: ["J1", "J2", "last"], ratchet: ["last"], vpw: ["age"], share: ["J1"], newhigh: ["hi"] }[sel] || [];
  const F = (k, lab) => `<label class="f">${lab}<input name="${k}" type="number" inputmode="numeric" value="${Math.round(t[k] || 0)}"></label>`;
  h += `<h4 style="margin:12px 0 4px">試算：自己改數字看看</h4>${now && now.n >= 2 ? "" : `<div class="muted small">還沒到第 2 年，先放<b>第 10 年的範例數字</b>（資產 ${wan(cap * 2.5)}，大約是保守估計的中位數），讓你看第 10 年起的算法；數字都可以改。</div>`}
    <form id="wd7-try" class="grid g4">${F("n", "第幾年")}${F("A", "今年 1 月資產")}${need.includes("J1") ? F("J1", "去年 1 月資產") : ""}${need.includes("J2") ? F("J2", "前年 1 月資產") : ""}${need.includes("last") ? F("last", "去年每月領") : ""}${need.includes("hi") ? F("hi", "以前最高的 1 月資產") : ""}${need.includes("age") ? F("age", "今年幾歲") : ""}</form>
    <div id="wd7-try-out" class="small" style="margin-top:6px"></div><div class="row" style="margin-top:4px"><button type="button" class="btn sm ghost" id="wd7-try-reset">恢復成自動帶入的數字</button></div>`;
  // 平均每月
  h += `<h4 style="margin:12px 0 4px">平均每個月領多少（4,000 個平行宇宙）</h4>
    <div class="tw"><table class="tbl small"><tr><th></th><th class="r">保守估計<br>最安全</th><th class="r">保守估計<br>通常</th><th class="r">照歷史<br>通常</th><th class="r">未來變差<br>最壞打算</th></tr>
      ${[["第 1～10 年", 0], ["第 10～20 年", 1], ["第 20～30 年", 2]].map(([l, i]) => `<tr><td>${l}</td><td class="r num"><b>${dec("cons", i, 0)}</b></td><td class="r num">${dec("cons", i, 1)}</td><td class="r num">${dec("hist", i, 1)}</td><td class="r num">${dec("bad", i, 0)}</td></tr>`).join("")}
      <tr style="border-top:2px solid var(--line)"><td>30 年總共領</td><td class="r num">${wan(S7.cons.tot[0] * cap)}</td><td class="r num">${wan(S7.cons.tot[1] * cap)}</td><td class="r num">${wan(S7.hist.tot[1] * cap)}</td><td class="r num">${wan(S7.bad.tot[0] * cap)}</td></tr>
      <tr><td>30 年內錢領光的機率</td><td class="r num" colspan="2">${pct(S7.cons.ruin, 0)}</td><td class="r num">${pct(S7.hist.ruin, 0)}</td><td class="r num ${S7.bad.ruin > .05 ? "neg" : ""}">${pct(S7.bad.ruin, 0)}</td></tr>
      <tr><td>最少的那一年每月（最差 10%）</td><td class="r num" colspan="2">${wan(S7.cons.minp * cap)}</td><td class="r num">${wan(S7.hist.minp * cap)}</td><td class="r num">${wan(S7.bad.minp * cap)}</td></tr>
      <tr><td>曾經有幾年要少領的機率</td><td class="r num" colspan="2">${pct(S7.cons.short, 0)}</td><td class="r num">${pct(S7.hist.short, 0)}</td><td class="r num">${pct(S7.bad.short, 0)}</td></tr>
      <tr><td>第 30 年帳上還剩（中位數）</td><td class="r num" colspan="2">${wan(S7.cons.left * cap)}</td><td class="r num">${wan(S7.hist.left * cap)}</td><td class="r num">${wan(S7.bad.left * cap)}</td></tr></table></div>
    <ul class="rules small"><li><b>最安全</b>：保守估計（報酬打 75 折）裡最差的 10%，等於 9 成機率至少領這麼多。<b>規劃生活請看這欄。</b></li>
      <li><b>通常</b>：中位數。<b>照歷史</b>：未來像過去 20 年，偏樂觀。<b>最壞打算</b>：報酬打 5 折的世界裡最差的 10%。</li>
      <li>「平均每月」＝ 那 10 年領的總額 ÷ 120 個月（第 1～10 年包含第 1 年不領）。都是名目金額，沒扣通膨（每年 2% 的話，20 年後購買力約剩 2/3）。</li>
      <li>用的是積電穩金進取 20 年的每月回測報酬，打亂重組成平行宇宙；不是保證。</li></ul></div>`;
  return h;
}
function bindWd7(rerender) {
  document.querySelectorAll("[data-w7]").forEach(b => b.addEventListener("click", () => { LS.set("wd7_view", b.dataset.w7); LS.set("wd7_try", null); rerender(); setTimeout(() => { const e = $("#wd7-d"); if (e) e.scrollIntoView(); }, 30); }));
  const pk = $("#wd7-pick"); if (pk) pk.addEventListener("click", () => { LS.set("wd7_mine", LS.get("wd7_view", wd7Mine())); rerender(); setTimeout(() => { const e = $("#wd7-d"); if (e) e.scrollIntoView(); }, 30); });
  const mf = $("#wd7-man-f");
  if (mf) {
    mf.y.addEventListener("change", () => { LS.set("wd7_man_y", +mf.y.value); rerender(); setTimeout(() => { const e = $("#wd7-man"); if (e) e.scrollIntoView(); }, 30); });
    mf.addEventListener("submit", e => { e.preventDefault(); const Y = +mf.y.value, a = Math.round(+mf.a.value || 0); if (!(a > 0)) return;
      const m = LS.get("wd7_man", {}) || {}; m[Y] = a; LS.set("wd7_man", m); LS.set("wd7_man_y", Y); LS.set("wd7_try", null); rerender(); setTimeout(() => { const e = $("#wd7-d"); if (e) e.scrollIntoView(); }, 30); });
    $("#wd7-man-del").addEventListener("click", () => { const Y = +mf.y.value, m = LS.get("wd7_man", {}) || {}; delete m[Y]; LS.set("wd7_man", m); rerender(); setTimeout(() => { const e = $("#wd7-man"); if (e) e.scrollIntoView(); }, 30); });
  }
  const f = $("#wd7-try"); if (!f) return;
  const calc = () => { const sel = LS.get("wd7_view", wd7Mine()), R = wd7Replay(sel), cp = pkCap(), base = R.now && R.now.n >= 2 ? R.now.c : { cap: cp, J1: cp * 2.3, J2: cp * 2.1, last: cp * 0.08 / 12, hi: cp * 2.3, age: R.Y1 + 9 - wd7Birth() };
    const c = Object.assign({}, base); for (const el of f.elements) if (el.name) c[el.name] = +el.value || 0; c.cap = pkCap();
    LS.set("wd7_try", Object.fromEntries([...f.elements].filter(e => e.name).map(e => [e.name, +e.value || 0])));
    const r = wd7Pay(sel, c); $("#wd7-try-out").innerHTML = `<div class="banner info">試算結果：每月 <b class="num">${fmt(r.p)}</b> 元，一年 <b class="num">${fmt(r.p * 12)}</b> 元</div><ol class="rules small">${r.S.map(x => `<li>${x}</li>`).join("")}</ol>`; };
  f.addEventListener("input", calc); calc();
  $("#wd7-try-reset").addEventListener("click", () => { LS.set("wd7_try", null); rerender(); setTimeout(() => { const e = $("#wd7-try"); if (e) e.scrollIntoView(); }, 30); });
}
// 總覽：每年 1 月跳提醒
function wd7Banner() {
  try {
    if (+today().slice(5, 7) !== 1) return "";
    const m = wd7Mine(), R = wd7Replay(m), r = R.now; if (!r || r.n < 2) return "";
    const ack = LS.get("wd7_ack", {}) || {}; if (ack[r.Y]) return "";
    return `<div class="banner ok" style="margin-top:12px">📅 <b>${r.Y} 年提領</b>：照「${esc(WD7[m].n)}」，今年每月領 <b class="num">${fmt(r.p)}</b> 元，一年 <b class="num">${fmt(r.p * 12)}</b> 元。<a href="#plan" id="wd7-go">看計算細節</a>
      ${wd7Stale(R) ? `<div class="small" style="margin-top:4px">⚠ ${wd7Stale(R).txt}<a href="#plan">到計劃書手動輸入 1 月帳戶金額</a>，會馬上重算。</div>` : ""}
      <div class="row" style="margin-top:6px"><button type="button" class="btn sm" id="wd7-ack">我已經領好了</button><span class="muted small">用的 1 月資產：${fmt(r.A)}（${esc(r.src.split("：")[0])}）</span></div></div>`;
  } catch (e) { return ""; }
}
function bindWd7Banner() { const b = $("#wd7-ack"); if (b) b.addEventListener("click", () => { const a = LS.get("wd7_ack", {}) || {}; a[today().slice(0, 4)] = 1; LS.set("wd7_ack", a); renderHome(); }); }
function renderPlanK(el, mine) {
  const K = STAT.planK; const cap = pkCap(); const sc = cap / 6e6; const { st, y } = planYear();
  const wdSel = LS.get("pk_wd", "perf"), world = LS.get("pk_world", "hist");
  const C = (k, i = 0) => PK_CONS[k][i] == null ? "—" : wan(PK_CONS[k][i] * sc);
  const rng = k => PK_CONS[k][1] == null ? "" : `<br><span class="muted small">一半機會 ${C(k, 1)}–${C(k, 2)}</span>`;
  const KH = K ? K.worlds.hist : null, KS = K ? K.worlds.slow : null;
  const H_ = (W, f) => { const v = W ? f(W) : null; return v == null ? "—" : wan(v * cap); };
  const fixedP = W => W.plans.fixed;
  let h = `<h2>計劃書</h2>${planList("PK", mine)}
  <div class="card" style="margin-top:12px;border:2px solid var(--gold)"><div class="row"><h3 style="margin:0">⭐ 積電穩金進取計劃書</h3><span class="sp"></span><button type="button" class="btn sm ${mine === "PK" ? "ghost" : ""}" id="pick-plan">${mine === "PK" ? "✓ 我選的計劃" : "我選這個"}</button></div>
    <div style="margin-top:6px">${esc(PLANS.PK.one)}</div>
    <div class="row" style="gap:8px;align-items:flex-end;margin-top:10px"><label class="f" style="margin:0">本金<input id="pk-cap" type="number" inputmode="numeric" value="${cap}" style="width:140px"></label>
      <label class="f" style="margin:0">第 1 年從<input type="month" id="plan-st" value="${esc(st.slice(0, 7))}"></label><span class="small">現在是第 <b>${y || "0（還沒開始）"}</b> 年</span></div>
    <div class="muted small" style="margin-top:4px">組合：00631L 回撤出場 25%／黃金 40%／台積電長抱 30%／QQQ 長抱 5%。另外留 1–2 年生活費當預備金（放活存，不算在本金裡）。改本金，下面所有數字會照比例變。</div></div>`;
  h += wd7Section();
  // 三個問題
  h += `<div class="card" style="margin-top:12px"><h3>你問的三件事：${wan(cap)} 放下去，每月平均有多少</h3>
    <div class="tw"><table class="tbl small"><tr><th></th><th class="r">保守估計<br><span class="muted">（建議用這個規劃）</span></th><th class="r">照歷史洗牌<br><span class="muted">（未來像過去 20 年）</span></th><th class="r">未來變差<br><span class="muted">（報酬砍半）</span></th></tr>
      <tr><td><b>① 20 年都不領</b>，平均每月賺</td><td class="r num"><b>${C("nw20")}</b>${rng("nw20")}</td><td class="r num">${H_(KH, W => W.nw["20"].med)}</td><td class="r num">${H_(KS, W => W.nw["20"].med)}</td></tr>
      <tr><td><b>② 30 年都不領</b>，平均每月賺</td><td class="r num"><b>${C("nw30")}</b>${rng("nw30")}</td><td class="r num">${H_(KH, W => W.nw["30"].med)}</td><td class="r num">${H_(KS, W => W.nw["30"].med)}</td></tr>
      <tr><td>（參考）10 年都不領，平均每月賺</td><td class="r num">${C("nw10")}${rng("nw10")}</td><td class="r num">${H_(KH, W => W.nw["10"].med)}</td><td class="r num">${H_(KS, W => W.nw["10"].med)}</td></tr>
      <tr><td><b>③ 前 5 年不領、第 6 年開始領</b>，最安全每月</td><td class="r num pos"><b>${C("safe")}</b>${rng("safe")}</td><td class="r num">${H_(KH, W => W.safe)}</td><td class="r num">${H_(KS, W => W.safe)}</td></tr>
      <tr><td>　第 6 年起照最安全額領，<b>第 10 年</b>回頭看平均每月（含已領）</td><td class="r num">${C("lb10")}</td><td class="r num">${H_(KH, W => fixedP(W).y10.lb_med)}</td><td class="r num">${H_(KS, W => fixedP(W).y10.lb_med)}</td></tr>
      <tr><td>　<b>第 20 年</b>回頭看</td><td class="r num">${C("lb20")}${rng("lb20")}</td><td class="r num">${H_(KH, W => fixedP(W).y20.lb_med)}</td><td class="r num">${H_(KS, W => fixedP(W).y20.lb_med)}</td></tr>
      <tr><td>　<b>第 30 年</b>回頭看</td><td class="r num">${C("lb30")}${rng("lb30")}</td><td class="r num">${H_(KH, W => fixedP(W).y30.lb_med)}</td><td class="r num">${H_(KS, W => fixedP(W).y30.lb_med)}</td></tr>
      <tr style="border-top:2px solid var(--line)"><td><b>④ 前 7 年不領、第 8 年初才開始領</b>，最安全每月</td><td class="r num pos"><b>${C("safe84")}</b>${rng("safe84")}</td><td class="r num">${H_(KH, W => W.d84 ? W.d84.safe : null)}</td><td class="r num">${H_(KS, W => W.d84 ? W.d84.safe : null)}</td></tr>
      <tr><td>　第 8 年起照最安全額領，<b>第 10 年</b>回頭看平均每月（含已領）</td><td class="r num">${C("lb84_10")}${rng("lb84_10")}</td><td class="r num">${H_(KH, W => W.d84 ? W.d84.y10.lb_med : null)}</td><td class="r num">${H_(KS, W => W.d84 ? W.d84.y10.lb_med : null)}</td></tr>
      <tr><td>　<b>第 20 年</b>回頭看</td><td class="r num">${C("lb84_20")}${rng("lb84_20")}</td><td class="r num">${H_(KH, W => W.d84 ? W.d84.y20.lb_med : null)}</td><td class="r num">${H_(KS, W => W.d84 ? W.d84.y20.lb_med : null)}</td></tr>
      <tr><td>　<b>第 30 年</b>回頭看</td><td class="r num">${C("lb84_30")}${rng("lb84_30")}</td><td class="r num">${H_(KH, W => W.d84 ? W.d84.y30.lb_med : null)}</td><td class="r num">${H_(KS, W => W.d84 ? W.d84.y30.lb_med : null)}</td></tr></table></div>
    <ul class="rules small"><li><b>保守估計</b>：用逐年翻牌研究的誤差修正過（未來 10 年年化最可能約 14%，一半機會 9.5–18%）。照歷史洗牌的數字會比較漂亮，因為過去 20 年剛好是台積電最好的 20 年，<b>規劃生活請用保守估計那一欄</b>。</li>
      <li>「平均每月賺」＝（那一年的資產 − 本金 ＋ 已經領出來的錢）÷ 月數。都是名目金額；每年通膨 2% 的話，20 年後的錢購買力約只剩 2/3，30 年後約剩一半。</li>
      <li>「最安全」＝照這個金額每月領，20 年後至少 90% 的情況本金還在、領光的不超過 1%。</li>
      <li><b>晚 2 年領（第 8 年起）</b>：保守估計每月約多 ${wan((PK_CONS.safe84[0] - PK_CONS.safe[0]) * sc)}（${C("safe")} → ${C("safe84")}），因為錢多滾了 2 年、要撐的年數也少 2 年；代價是第 6、7 年沒有這筆收入（少領約 ${wan(PK_CONS.safe[0] * sc * 24)}），大約 第 ${Math.ceil(7 + PK_CONS.safe[0] * 24 / (PK_CONS.safe84[0] - PK_CONS.safe[0]) / 12)} 年左右才追回來，之後就一直比較多。</li></ul></div>`;
  // 時間表
  const yr0 = +st.slice(0, 4);
  const stage = (a, b, name, items) => { const now = y >= a && y <= b; return `<div class="card" style="margin-top:8px;${now ? "border:2px solid var(--pos)" : ""}"><div class="row"><b>第 ${a}${b < 99 ? (b > a ? "–" + b : "") : ""} 年${b >= 99 ? "起" : ""}${stageCal(st, a, b)}：${esc(name)}</b>${now ? '<span class="chip long">你現在在這裡</span>' : ""}</div><ol class="rules small">${items.map(x => `<li>${x}</li>`).join("")}</ol></div>`; };
  h += `<h3 style="margin-top:16px">一步一步做</h3>
    ${stage(1, 1, "打底：第 1 年不領", [`把 ${wan(cap)} 照「<a href="#tmg">主角</a>」頁的「第一次換成積電穩金進取」一次配好（00631L 的那份照訊號：空手時先放台幣現金）。`, "生活費從預備金拿；有打工收入更好，錢多就再投進來（記一筆「存入資金」）。", "每天：總覽有紅色橫幅（00631L 訊號）才動；每月第一個交易日看「今天要做什麼」有沒有部位超出範圍。", "每筆買賣都記進交易紀錄；每月到「資金」頁下載備份。", "第 1 年 12 月：在上面「提領方法」選好領法，把預備金補到 12 個月生活費。"])}
    ${stage(2, 99, "每年 1 月領一次（照你選的領法）", ["1 月總覽會跳出今年每月要領多少；照下面「每年 1 月怎麼領：一步一步」做，一年只賣一次股票，錢放活存、每月自動轉給自己。", "其他時間跟第 1 年一樣：照訊號、月初調比例。", "大跌的年份照規則少領，不要因為害怕多賣，也不要因為大漲就加碼領。", "第 11 年起：可以考慮用「賺來的錢」放一點比特幣趨勢衛星（排行榜第 1 名的做法，上限總資產 10%），想穩就不用。"])}`;
  // 每年 1 月怎麼領
  h += `<div class="card" style="margin-top:12px"><h3>每年 1 月怎麼領：一步一步</h3><ol class="rules small">
    <li><b>1 月第一個星期：對帳。</b>到「<a href="#cap">資金</a>」頁，照元大 App 的庫存和交割帳戶餘額按「對齊」，確認總資產。</li>
    <li><b>算今年每月領多少。</b>看上面「提領方法」你選的領法：網頁已經用你的帳戶金額算好<b>今年每月</b>和<b>一年總額</b>，每一步算式都列出來（總覽 1 月也會跳提醒）。</li>
    <li><b>決定從哪裡拿錢</b>（順序）：① 00631L 空手或半倉時，先用它等進場的台幣現金以外的錢——<b>不要動 00631L 那份現金</b>；② 先賣<b>超出目標比例最多</b>的部位（例如黃金漲很多就先賣黃金）；③ 都差不多，就照比例賣：黃金 40、台積電 30、00631L 25、QQQ 5。賣完剛好讓各部位回到目標比例，<b>領錢和調比例一次做完</b>。</li>
    <li><b>下單。</b>台積電、00631L：9:00 開盤在元大 App「證券」賣，不足 1 張用盤中零股，<b>T+2</b> 錢進交割帳戶；GLDM、QQQ：白天下複委託預約賣單，晚上成交，台幣扣款約 <b>T+2～T+3</b> 進交割帳戶。</li>
    <li><b>把一年的錢轉到生活用的活存。</b>錢進交割帳戶後，一次轉出一整年的金額；在網銀設「每月 1 號自動轉帳」給自己，每月轉今年的每月金額。</li>
    <li><b>記帳。</b>到「主角」頁交易紀錄：每筆賣出記「賣出」，再記一筆「提領資金」（一年總額）。明年 1 月網頁才算得出去年真正賺多少。</li>
    <li><b>預備金補回 12 個月生活費。</b>壞年少領時，就是靠它過。</li></ol>
    <div class="muted small">為什麼一年只領一次：每月賣一點，手續費和稅比較多、也比較麻煩；一年一次、而且跟調比例一起做，最省事。</div></div>`;
  // 動態領法
  const Wd = K ? K.worlds[world] : null;
  const row = (k) => { const P = Wd ? Wd.plans[k] : null; const D = PK_WD[k]; if (!P) return "";
    return `<tr data-pw="${k}" style="cursor:pointer;${k === wdSel ? "background:var(--chip)" : ""}"><td style="min-width:9.5em">${k === wdSel ? "●" : "○"} <b>${esc(D.n)}</b>${D.star ? " ⭐" : ""}</td><td class="r num">${wan(P.first * cap)}</td><td class="r num">${wan(P.avg6_10.med * cap)}</td><td class="r num">${wan(P.avg11_20.med * cap)}</td><td class="r num">${wan(P.avg21_30.med * cap)}</td><td class="r num">${wan(P.tot.med * cap)}</td><td class="r num">${wan(P.y30.v_med * cap)}</td><td class="r num">${pct(P.stop_any, 0)}</td><td class="r num">${pct(P.y30.below, 0)}</td></tr>`; };
  const D = PK_WD[wdSel], P = Wd ? Wd.plans[wdSel] : null;
  h += `<details style="margin-top:12px"><summary>舊版：第 6 年才開始領的五種領法和計算機（留著對照；現在請用上面的「提領方法」）</summary>`;
  h += `<div class="card" style="margin-top:12px" id="pk-wd"><h3>動態領取：五種領法，自己選</h3>
    <div class="row small" style="gap:8px;margin-bottom:6px"><span class="seg"><button type="button" data-pk-world="hist" class="${world === "hist" ? "on" : ""}">未來像過去（照歷史洗牌）</button><button type="button" data-pk-world="slow" class="${world === "slow" ? "on" : ""}">未來變差（報酬砍半）</button></span><span class="muted">都是第 6 年開始領、中位數；點一列看細節；表格可以左右滑</span></div>
    <div class="banner ${world === "hist" ? "warn" : "info"} small">${world === "hist" ? `這張表現在是<b>「未來像過去」</b>的樂觀算法：固定最安全額是 <b>${Wd ? wan(Wd.safe * cap) : "—"}</b>。上面建議規劃用的<b>保守估計只有 ${C("safe")}</b>，兩個不要混在一起看。` : `這張表現在是<b>「未來變差」</b>的悲觀算法（報酬砍半）：固定最安全額只有 ${Wd ? wan(Wd.safe * cap) : "—"}。`}</div>
    <div class="tw"><table class="tbl small" style="white-space:nowrap"><tr><th>領法</th><th class="r">第 6 年每月</th><th class="r">第 6–10 年平均每月</th><th class="r">第 11–20 年</th><th class="r">第 21–30 年</th><th class="r">30 年共領</th><th class="r">第 30 年還剩</th><th class="r">曾經停領</th><th class="r">第 30 年低於本金</th></tr>
      ${Object.keys(PK_WD).map(row).join("")}</table></div>
    ${D && P ? `<div class="card" style="margin-top:10px;background:var(--chip)"><b>${esc(D.n)}</b>${D.star ? "（推薦）" : ""}<ul class="rules small"><li><b>規則</b>：${esc(D.rule)}</li><li><b>好處</b>：${esc(D.good)}</li><li><b>缺點</b>：${esc(D.bad)}</li><li><b>適合</b>：${esc(D.who)}</li>
      <li>${world === "hist" ? "照歷史" : "未來變差時"}：第 6–10 年每月差的 10% ${wan(P.avg6_10.p10 * cap)}、中位數 ${wan(P.avg6_10.med * cap)}、好的 10% ${wan(P.avg6_10.p90 * cap)}；第 30 年回頭看平均每月賺（含已領）${wan(P.y30.lb_med * cap)}。</li></ul>
      <div class="row" style="margin-top:6px"><button type="button" class="btn sm ${LS.get("pk_wd_mine", null) === wdSel ? "ghost" : ""}" id="pk-wd-pick">${LS.get("pk_wd_mine", null) === wdSel ? "✓ 我用這個領法" : "我用這個領法"}</button></div></div>` : ""}
    <div class="small" style="margin-top:6px"><b>為什麼「最安全」的固定額，第一年反而比「看實績提領」多？</b>「最安全」不是「領最少」，而是「<b>每個月都領一樣多</b>、20 年後九成情況本金還在」的最高金額。看實績提領故意從比較少開始（年初資產的 5%），把錢留在組合裡繼續滾，之後資產變大領的就跟著變多：${Wd ? `照這張表，看實績提領第 11–20 年平均每月約是固定額的 ${fmt(Wd.plans.perf.avg11_20.med / Wd.plans.fixed.avg11_20.med, 1)} 倍、第 21–30 年約 ${fmt(Wd.plans.perf.avg21_30.med / Wd.plans.fixed.avg21_30.med, 1)} 倍，30 年共領 ${wan(Wd.plans.perf.tot.med * cap)} 對 ${wan(Wd.plans.fixed.tot.med * cap)}。` : ""}所以：<b>前幾年想多領、要固定金額 → 固定額；願意前面少一點、換後面多很多 → 看實績提領</b>。</div>
    <div class="muted small" style="margin-top:6px">怎麼選：要每月固定金額 → 固定額；想讓領的錢跟著資產長大、又不怕壞年少領 → <b>看實績提領</b>（推薦）；只想動「多出來的錢」→ 只領賺的。照歷史洗牌的數字偏樂觀，實際大概落在「未來像過去」和「未來變差」中間。</div></div>`;
  // 今年可以領多少
  const myW = LS.get("pk_wd_mine", "perf"); const ty = LS.get("pk_ty", {});
  const H0 = holdings(); const a0 = ty.a || (H0 ? Math.round(H0.v.total) : cap);
  h += `<div class="card" style="margin-top:12px"><h3>今年可以領多少（每年 1 月用）</h3>
    <form id="pk-ty" class="grid g4"><label class="f">年初總資產<input name="a" type="number" inputmode="numeric" value="${a0}"></label><label class="f">去年報酬（%）<input name="g" type="number" step="0.1" value="${ty.g ?? ""}" placeholder="例如 12.5"></label><label class="f">第幾年開始領後的第幾年<input name="n" type="number" value="${ty.n ?? 1}"></label><div class="row"><button type="submit">算</button></div></form>
    <div id="pk-ty-out" class="small" style="margin-top:8px"></div>
    <div class="muted small">去年報酬：看「資金」頁的總損益，或「提領」頁的「去年實際賺多少」。「第幾年」：第 6 年 1 月第一次領就填 1。</div></div>`;
  h += `</details>`;
  el.innerHTML = h;
  bindPlanList(el, renderPlan);
  bindWd7(renderPlan);
  $("#pick-plan").addEventListener("click", () => { LS.set("myplan", "PK"); renderPlan(); });
  $("#plan-st").addEventListener("change", e => { if (e.target.value) LS.set("planstart", e.target.value + "-01"); renderPlan(); });
  $("#pk-cap").addEventListener("change", e => { LS.set("pk_cap", +e.target.value || 6_000_000); renderPlan(); });
  el.querySelectorAll("[data-pw]").forEach(r => r.addEventListener("click", () => { LS.set("pk_wd", r.dataset.pw); renderPlan(); setTimeout(() => $("#pk-wd").scrollIntoView(), 30); }));
  el.querySelectorAll("[data-pk-world]").forEach(b => b.addEventListener("click", () => { LS.set("pk_world", b.dataset.pkWorld); renderPlan(); setTimeout(() => $("#pk-wd").scrollIntoView(), 30); }));
  { const b = $("#pk-wd-pick"); if (b) b.addEventListener("click", () => { LS.set("pk_wd_mine", wdSel); renderPlan(); setTimeout(() => $("#pk-wd").scrollIntoView(), 30); }); }
  const calc = () => { const f = $("#pk-ty"); const a = +f.a.value || 0, g = f.g.value === "" ? null : +f.g.value / 100, n = Math.max(1, +f.n.value || 1);
    LS.set("pk_ty", { a: +f.a.value || null, g: f.g.value === "" ? null : +f.g.value, n });
    const line = 1.02 ** (5 + n - 1) * cap; const safeC = PK_CONS.safe[0] * sc; const KHs = STAT.planK && STAT.planK.worlds.hist; const safeI = safeC * (KHs ? KHs.safe_infl / KHs.safe : .92);
    let k = 1, why = "普通年"; if (g != null && n > 1) { if (g >= .2) { k = 1.25; why = "去年賺 ≥ 20%：好年 × 1.25"; } else if (g < -.15) { k = .5; why = "去年虧超過 15%：× 0.5"; } else if (g < 0) { k = .75; why = "去年小虧：× 0.75"; } }
    if (a < .8 * cap) { k = 0; why = "資產低於本金 80%：今年停領，用預備金過"; }
    const res = { perf: a * .05 * k / 12, fixed: safeC, infl: safeI * 1.02 ** (n - 1), pct4: a * .04 / 12, profit: Math.max(0, a - line) * .5 / 12 };
    $("#pk-ty-out").innerHTML = `<div class="tw"><table class="tbl small"><tr><th>領法</th><th class="r">今年每月</th><th class="r">今年一年</th><th>說明</th></tr>${Object.keys(PK_WD).map(x => `<tr${x === myW ? ' style="background:var(--chip)"' : ""}><td>${x === myW ? "● " : ""}${esc(PK_WD[x].n)}</td><td class="r num"><b>${fmt(res[x])}</b></td><td class="r num">${fmt(res[x] * 12)}</td><td class="small muted">${x === "perf" ? esc(why) + (n === 1 ? "（第一次領不看去年）" : "") : x === "fixed" ? "保守估計的最安全額" : x === "infl" ? `跟通膨版起始額 ${fmt(safeI)} × 1.02 的 ${n - 1} 次方` : x === "profit" ? `保本線 ${wan(line)}` : "年初資產 × 4%"}</td></tr>`).join("")}</table></div>
      <div class="small" style="margin-top:4px">你選的領法：<b>${esc(PK_WD[myW].n)}</b> → 今年每月 <b>${fmt(res[myW])}</b> 元，一年 <b>${fmt(res[myW] * 12)}</b> 元。照上面「每年 1 月怎麼領」的步驟賣股、轉帳。</div>`; };
  $("#pk-ty").addEventListener("submit", e => { e.preventDefault(); calc(); }); calc();
}
function planYear() { const st = LS.get("planstart", "2026-12-01"); const d = daysBetween(st, today()); return { st, y: d < 0 ? 0 : Math.floor(d / 365.25) + 1 }; }
function satCalc(tot, y, cap = 5_000_000, lim = .3) { const floor = cap * Math.pow(1.02, Math.max(0, y - 1)); const sat = Math.max(0, Math.min(2 * (tot - floor), lim * tot)); return { floor, sat, core: tot - sat }; }
function renderPlan() {
  const el = $("#p-plan"); const PD = STAT.plans || {}; const mine = LS.get("myplan", null); const sel = LS.get("planview2", mine || "PK");
  if (sel === "PK") return renderPlanK(el, mine); const P = PLANS[sel]; const D = PD[sel] || {}; const { st, y } = planYear();
  const row = (lab, k, fm) => `<tr><td>${lab}</td><td class="r num">${D.b ? fm(D.b[k]) : "—"}</td><td class="r num">${D.s ? fm(D.s[k]) : "—"}</td></tr>`;
  const pc = v => pct(v, 0), wn = v => wan(v);
  let h = `<h2>計劃書</h2>
    <div class="card small"><b>共同假設</b>（每個版本都一樣，方便比較）：投資 500 萬、另外 100 萬預備金（放活存）、生活費每月約 2.5 萬且每年漲 2%；有打工的版本第 4–5 年打工每月約 2.5 萬；提領都照「去年賺多少」規則（5%，好年多、壞年少、低於 400 萬停領）。打 ⭐ 的是我最推薦的兩個。</div>
    ${planList(sel, mine)}
    <div class="card" style="margin-top:12px;border:2px solid var(--gold)"><div class="row"><h3 style="margin:0">${P.star ? "⭐ " : ""}${esc(sel)}　${esc(P.title)}</h3><span class="sp"></span><button type="button" class="btn sm ${mine === sel ? "ghost" : ""}" id="pick-plan">${mine === sel ? "✓ 我選的計劃" : "我選這個"}</button></div>
      <div style="margin-top:6px">${esc(P.one)}</div>
      <div class="tw"><table class="tbl small" style="margin-top:10px"><tr><th>模擬結果（2000 個平行宇宙，含 2000 年網路泡沫）</th><th class="r">未來像過去（洗牌）</th><th class="r">未來變差（降速洗牌）</th></tr>
        ${row("第 10 年組合（中位數）", "port10_med", wn)}${row("第 10 年組合（最差 10%）", "port10_p10", wn)}${row("第 10 年總資產，含預備金和房子淨值", "net10_med", wn)}
        ${row("第 6–10 年平均每月領（中位數）", "inc6_10_med", wn)}${row("第 6–10 年平均每月領（最差 10%）", "inc6_10_p10", wn)}${row("第 11–20 年平均每月領（中位數）", "inc11_20_med", wn)}
        ${row("第 20 年組合（中位數）", "port20_med", wn)}${row("第 10 年組合低於 500 萬的機率", "below_cap10", pc)}${row("曾經停領過的機率", "stop_any", pc)}${row("預備金用完、要多賣股票的機率", "short_any", pc)}
        ${sel === "P1" ? row("第 6 年買得起房的機率（組合 ≥ 900 萬）", "bought", pc) : ""}</table></div>
      <div class="muted small">「未來變差」＝台股、美股、黃金、債券的長期漲幅都只剩過去的一半，每條路徑重算 00631L 和 TQQQ 的訊號。在那種世界裡，每個版本都會吃緊：光靠 500 萬又要付逐年上漲的生活費，20 年後有相當比例會用完。所以<b>能多打工幾年、或生活費壓低一點，比換任何組合都有用</b>。</div>
      <h3 style="margin-top:14px">一步一步做（你的第 1 年從 <input type="month" id="plan-st" value="${esc(st.slice(0, 7))}" style="font:inherit;padding:2px 6px;border-radius:6px;border:1px solid var(--line);background:var(--bg);color:var(--fg)"> 開始算，現在是第 <b>${y || "0（還沒開始）"}</b> 年）</h3>
      ${P.stages.map(([lab, a, b, name, items]) => { const now = y >= a && y <= b && a > 0; const yr0 = +st.slice(0, 4); const cal = a ? stageCal(st, a, b) : "";
        return `<div class="card" style="margin-top:8px;${now ? "border:2px solid var(--pos)" : ""}"><div class="row"><b>${esc(lab)}${cal}：${esc(name)}</b>${now ? '<span class="chip long">你現在在這裡</span>' : ""}</div><ol class="rules small">${items.map(x => `<li>${x}</li>`).join("")}</ol></div>`; }).join("")}
    </div>`;
  // 衛星計算機
  const H = holdings(); const tot0 = H ? Math.round(H.v.total) : 5_000_000; const lim = sel === "P1" ? .25 : sel === "P5" ? .2 : .3;
  h += `<div class="card" style="margin-top:12px"><h3>衛星計算機（每年 1 月用）</h3>
    <div class="row" style="gap:8px;align-items:flex-end"><label class="f" style="margin:0">現在總資產<input id="sc-t" type="number" value="${tot0}"></label><label class="f" style="margin:0">第幾年<input id="sc-y" type="number" value="${Math.max(1, y)}" style="width:80px"></label><label class="f" style="margin:0">衛星上限<input id="sc-l" type="number" value="${lim * 100}" style="width:80px"></label></div>
    <div id="sc-out" class="small" style="margin-top:8px"></div>
    <div class="muted small">規則：保本線＝500 萬 ×（1.02 的年數次方），代表本金加上通膨；只有「超過保本線的錢」才能拿去冒險，最多放 2 倍、而且不超過總資產的上限。賺越多衛星越大；跌回保本線，衛星自動歸零。</div></div>
    <div class="card" style="margin-top:12px"><h3>每年 1 月的檢查清單（每個版本都一樣）</h3><ol class="rules small">
      <li>到「資金」頁對帳，確認總資產跟元大一致。</li><li>到「提領」頁看今年每月可以領多少，照「一月怎麼領」的步驟賣股、轉到生活費帳戶。</li>
      <li>有衛星的版本：用上面的衛星計算機重算，把差額在穩金台強和衛星之間移動。</li><li>預備金補到 12 個月生活費；不夠就先別擴大衛星。</li>
      <li>到「資金」頁下載備份檔、截一張備份圖。</li><li>想換版本的話，一年最多換一次，而且只在 1 月換，不要在大跌的時候換。</li></ol></div>`;
  el.innerHTML = h;
  bindPlanList(el, renderPlan);
  $("#pick-plan").addEventListener("click", () => { LS.set("myplan", sel); renderPlan(); });
  $("#plan-st").addEventListener("change", e => { if (e.target.value) LS.set("planstart", e.target.value + "-01"); renderPlan(); });
  const sc = () => { const t = +$("#sc-t").value, yy = +$("#sc-y").value, l = (+$("#sc-l").value || 30) / 100; const c = satCalc(t, yy, 5_000_000, l);
    const rb = sel === "P1" ? .2 : sel === "P5" ? 1 : 0;
    $("#sc-out").innerHTML = `保本線 <b>${wan(c.floor)}</b>；可以冒險的錢 ${wan(Math.max(0, t - c.floor))} → 衛星 <b>${wan(c.sat)}</b>${c.sat ? `（台美金三腳 ${wan(c.sat * (1 - rb))}${rb ? `、RB-4 ${wan(c.sat * rb)}` : ""}）` : "（還沒超過保本線，全部放核心）"}；核心 <b>${wan(c.core)}</b>。`; };
  ["sc-t", "sc-y", "sc-l"].forEach(i => $("#" + i).addEventListener("input", sc)); sc();
}

/* ---------------- 實驗室：拉滑桿自己配 ---------------- */
const LABK = ["tw", "gold", "tsmc", "qqq", "t50", "tqqq", "qldx", "tlt", "cash", "l631", "rb4"];
const LABP = { "積電穩金進取（主角）": { tw: 25, gold: 40, tsmc: 30, qqq: 5 }, "積電保守": { tw: 20, gold: 40, tsmc: 25, qqq: 15 }, "積電積極": { tw: 30, gold: 30, tsmc: 40 }, "穩金台強": { tw: 45, gold: 35, qqq: 15, t50: 5 }, "穩金組合": { tw: 37, gold: 37, qqq: 21, t50: 5 }, "金盾": { gold: 50, tw: 30, cash: 20 }, "金橋": { gold: 50, tw: 35, tlt: 15 }, "台美金三腳": { tw: 35, tqqq: 25, gold: 40 }, "穩金雙倍": { tw: 37, gold: 37, qldx: 21, t50: 5 } };
let LABU = null;
function labIdx(n, T, U) { if (LABU && LABU.n === n) return LABU.idx; let a = 20261208 >>> 0; const rnd = () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  const idx = new Int16Array(U * T); for (let u = 0; u < U; u++) { let c = Math.floor(rnd() * n); for (let t = 0; t < T; t++) { if (t && rnd() < 1 / 12) c = Math.floor(rnd() * n); else if (t) c = (c + 1) % n; idx[u * T + t] = c; } } LABU = { n, idx }; return idx; }
function labCalc(w, cap, slow) {
  const L = STAT.lab; const n = L.months.length, T = 360, U = 1000; const tot = LABK.reduce((a, k) => a + (w[k] || 0), 0) || 1;
  const rp = new Float64Array(n);
  for (const k of LABK) { const x = (w[k] || 0) / 100; if (!x) continue; const r = L.s[k].r; const mu = r.reduce((a, b) => a + b, 0) / n; const adj = slow && k !== "cash" ? .5 * mu : 0; for (let i = 0; i < n; i++) rp[i] += x * (r[i] - adj); }
  const left = Math.max(0, 1 - tot / 100); if (left > 0) { const r = L.s.cash.r; for (let i = 0; i < n; i++) rp[i] += left * r[i]; }
  let e = 1, pk = 1, mdd = 0; for (let i = 0; i < n; i++) { e *= 1 + rp[i]; pk = Math.max(pk, e); mdd = Math.max(mdd, 1 - e / pk); } const cagr = Math.pow(e, 12 / n) - 1;
  const idx = labIdx(n, T, U);
  const sim = (W, delay) => { let keep = 0, ruin = 0; for (let u = 0; u < U; u++) { let v = cap, dead = false; const o = u * T; for (let t = 0; t < 240; t++) { v *= 1 + rp[idx[o + t]]; if (t >= delay) v -= W; if (v <= 1) { dead = true; break; } } if (dead) ruin++; else if (v >= cap) keep++; } return { keep: keep / U, ruin: ruin / U }; };
  const safe = delay => { let lo = 0, hi = cap * .02; for (let i = 0; i < 18; i++) { const m = (lo + hi) / 2; const r = sim(m, delay); if (r.keep >= .9 && r.ruin <= .01) lo = m; else hi = m; } return lo; };
  const nw = yrs => { const M = yrs * 12, a = new Float64Array(U); for (let u = 0; u < U; u++) { let v = 1; const o = u * T; for (let t = 0; t < M; t++) v *= 1 + rp[idx[o + t]]; a[u] = v; } a.sort(); const q = p => a[Math.min(U - 1, Math.floor(p * U))]; const pm = v => (v - 1) * cap / M; return { med: pm(q(.5)), p10: pm(q(.1)), p90: pm(q(.9)), v: q(.5) * cap, loss: a.findIndex(x => x >= 1) / U }; };
    const lb = (W, delay, yrs) => { const M = yrs * 12, a = new Float64Array(U); for (let u = 0; u < U; u++) { let v = cap, got = 0; const o = u * T; for (let t = 0; t < M; t++) { v *= 1 + rp[idx[o + t]]; if (t >= delay && v > 0) { const x = Math.min(W, v); v -= x; got += x; } } a[u] = (v - cap + got) / M; } a.sort(); return a[Math.floor(U / 2)]; };
  const s5 = safe(60);
  return { cagr, mdd, s0: safe(0), s1: safe(12), s5, n10: nw(10), n20: nw(20), n30: nw(30), lb10: lb(s5, 60, 10), lb20: lb(s5, 60, 20), lb30: lb(s5, 60, 30), tot };
}
function labNotes(w, R) {
  const g = k => w[k] || 0; const N = [];
  const lev = (2 * g("tw") * .75 + 2 * g("l631") + 3 * g("tqqq") * .7 + 2 * g("qldx") * .75 + g("qqq") + g("t50") + g("tsmc") + g("gold") + g("tlt") + g("rb4")) / 100;
  const tw = (2 * (g("tw") + g("l631")) + g("t50") + g("tsmc")) / 100; const tsx = (g("tsmc") + (g("tw") + g("l631")) * 2 * .5 + g("t50") * .5) / 100;   // 00631L、0050 裡約一半是台積電
  if (R.tot !== 100) N.push(["warn", `加起來是 ${R.tot}%。${R.tot < 100 ? `沒分配的 ${100 - R.tot}% 當成台幣現金計算。` : "超過 100%，等於借錢投資，數字只供參考。"}`]);
  if (g("tqqq") > 15) N.push(["bad", `TQQQ 趨勢 ${g("tqqq")}%：五關驗證裡，TQQQ 越多，「未來變差」時賠錢機率上升越快（15% 時約 18%，25% 時約 20–34%）。照過去會多賺，但最怕美股長期盤整。`]);
  else if (g("tqqq") > 0) N.push(["warn", `TQQQ 趨勢 ${g("tqqq")}%：小比例可以提高報酬，但它是 3 倍槓桿，看「未來變差」那欄才準。`]);
  if (g("gold") < 25) N.push(["warn", `黃金只有 ${g("gold")}%：股災時沒什麼東西撐，2008、2022 那種年份會跌比較深。穩金系列都放 35% 以上。`]);
  if (g("gold") > 60) N.push(["warn", `黃金 ${g("gold")}%：很穩，但黃金曾經 2011–2015 年跌掉約 4 成、橫盤好幾年，報酬會被拉低。`]);
  if (tw > .95) N.push(["warn", `台股曝險約 ${pct(tw, 0)}（00631L 算 2 倍）：等於大部分押在台灣一個市場，台股若長期不好會受傷較多。`]);
  if (g("tsmc") > 30) N.push(["warn", `台積電 ${g("tsmc")}%：加上 00631L 裡的台積電，00631L 持有時實際押在台積電上約 ${pct(tsx, 0)}。單抱台積電過去最大跌過 47%（網路泡沫時 69%），排行榜建議台積電不超過 30%。`]);
  else if (g("tsmc") > 0 && tsx > .5) N.push(["info", `00631L 持有時，實際押在台積電上約 ${pct(tsx, 0)}（00631L 裡約一半是台積電）。`]);
  if (g("l631") > 0) N.push(["bad", `00631L 長抱 ${g("l631")}%：不出場的 2 倍槓桿，2008 年那種崩跌會跌掉 8–9 成，建議改用「00631L 回撤出場」。`]);
  if (g("qldx") > 0) N.push(["info", `QLD 回撤出場 ${g("qldx")}%：跟 00631L 用同一條出場規則，回撤比較小；但多一條訊號要看（控制台目前沒有它的每日訊號）。`]);
  if (g("tlt") > 25) N.push(["warn", `長債 ${g("tlt")}%：債券不是永遠安全，2022 年升息時 TLT 換算台幣跌了約 4 成，跟股票一起跌。`]);
  if (g("cash") > 25) N.push(["info", `現金 ${g("cash")}%：很穩，但現金只有約 1% 利息，報酬會被拉低。`]);
  if (g("rb4") > 0) N.push([g("rb4") > 10 ? "bad" : "warn", `RB-4 ${g("rb4")}%：回測數字很好，但幣的資料只有 2017 年以後，交易所被駭、倒閉、機器人出錯的風險都沒算進去；建議不超過 10%，而且只用賺來的錢。`]);
  if (R.mdd > .35) N.push(["bad", `照過去 20 年，最大回撤 ${pct(R.mdd, 0)}：帳面上曾經少掉三分之一以上，要確定自己撐得住不賣。`]);
  if (lev > 1.4) N.push(["warn", `平均槓桿約 ${fmt(lev, 2)} 倍：報酬和波動都會放大。`]);
  if (!N.length || (N.length === 1 && R.tot === 100 && N[0][0] === "info")) N.push(["ok", "這個配置沒有明顯的弱點。記得切到「未來變差」看看底線。"]);
  return N;
}
function renderLab() {
  const el = $("#p-lab"); if (!STAT.lab) { el.innerHTML = `<div class="banner warn">實驗室資料還沒產生。</div>`; return; }
  const st = Object.assign({ w: { ...LABP["積電穩金進取（主角）"] }, cap: 6_000_000, slow: false }, LS.get("lab2", {}));
  const L = STAT.lab;
  el.innerHTML = `<h2>實驗室：自己拉比例、改金額，馬上看結果</h2><div class="muted small" style="margin:-6px 0 10px">第一個按鈕是主角「積電穩金進取」。改本金就能看金額不同時，每月能領多少、10／20／30 年後賺多少。</div>
    <div class="card"><div class="row" style="gap:6px">${Object.keys(LABP).map(k => `<button type="button" class="btn sm ghost" data-lp="${esc(k)}">${esc(k)}</button>`).join("")}</div>
      <div id="lab-sl" style="margin-top:10px">${LABK.map(k => `<div class="row" style="gap:8px;margin:6px 0"><div style="width:150px" class="small">${esc(L.s[k].n)}</div><input type="range" min="0" max="100" step="1" data-lk="${k}" value="${st.w[k] || 0}" style="flex:1;min-width:120px"><b class="num" style="width:44px;text-align:right" id="lv-${k}">${st.w[k] || 0}%</b></div>`).join("")}</div>
      <div class="row small" style="gap:8px;margin-top:6px"><span>合計 <b class="num" id="lab-tot"></b></span><button type="button" class="btn sm ghost" id="lab-norm">按比例調成 100%</button>
        <label>本金 <input type="number" id="lab-cap" value="${st.cap}" style="width:120px;font:inherit;padding:2px 6px;border-radius:6px;border:1px solid var(--line);background:var(--bg);color:var(--fg)"></label>
        <span class="seg"><button type="button" data-ls="0" class="${st.slow ? "" : "on"}">未來像過去</button><button type="button" data-ls="1" class="${st.slow ? "on" : ""}">未來變差</button></span></div></div>
    <div id="lab-out"></div>`;
  let tm = null;
  const run = () => {
    const w = {}; el.querySelectorAll("[data-lk]").forEach(i => { w[i.dataset.lk] = +i.value; $("#lv-" + i.dataset.lk).textContent = i.value + "%"; });
    const tot = LABK.reduce((a, k) => a + w[k], 0); $("#lab-tot").textContent = tot + "%"; $("#lab-tot").className = "num " + (tot === 100 ? "pos" : "neg");
    const cap = +$("#lab-cap").value || 5_000_000; LS.set("lab2", { w, cap, slow: st.slow });
    clearTimeout(tm); $("#lab-out").style.opacity = .5;
    tm = setTimeout(() => {
      const R = labCalc(w, cap, st.slow); const N = labNotes(w, R);
      $("#lab-out").style.opacity = 1;
      $("#lab-out").innerHTML = `<div class="grid g4" style="margin-top:12px">
        <div class="card kpi"><div class="l">馬上開始領，最安全每月</div><div class="v num">${wan(R.s0)}</div></div>
        <div class="card kpi"><div class="l">第 2 年開始領，最安全每月</div><div class="v num">${wan(R.s1)}</div></div>
        <div class="card kpi"><div class="l">第 6 年開始領，最安全每月</div><div class="v num pos">${wan(R.s5)}</div></div>
        <div class="card kpi"><div class="l">${st.slow ? "「未來變差」情境的年化／最大回撤" : "過去 20 年年化／最大回撤"}</div><div class="v num">${pct(R.cagr)}／${pct(R.mdd, 0)}</div></div></div>
        <div class="card" style="margin-top:12px"><h3>都不領的話</h3><div class="tw"><table class="tbl small"><tr><th></th><th class="r">平均每月賺（中位數）</th><th class="r">最差 10%</th><th class="r">最好 10%</th><th class="r">期末資產（中位數）</th><th class="r">賠錢機率</th></tr>
          <tr><td>第 10 年回頭看</td><td class="r num"><b>${wan(R.n10.med)}</b></td><td class="r num">${wan(R.n10.p10)}</td><td class="r num">${wan(R.n10.p90)}</td><td class="r num">${wan(R.n10.v)}</td><td class="r num">${pct(R.n10.loss, 1)}</td></tr>
          <tr><td>第 20 年回頭看</td><td class="r num"><b>${wan(R.n20.med)}</b></td><td class="r num">${wan(R.n20.p10)}</td><td class="r num">${wan(R.n20.p90)}</td><td class="r num">${wan(R.n20.v)}</td><td class="r num">${pct(R.n20.loss, 1)}</td></tr>
          <tr><td>第 30 年回頭看</td><td class="r num"><b>${wan(R.n30.med)}</b></td><td class="r num">${wan(R.n30.p10)}</td><td class="r num">${wan(R.n30.p90)}</td><td class="r num">${wan(R.n30.v)}</td><td class="r num">${pct(R.n30.loss, 1)}</td></tr></table></div></div>
        <div class="card" style="margin-top:12px"><h3>第 6 年起照「最安全每月 ${wan(R.s5)}」領，回頭看平均每月賺（含已經領出來的錢，中位數）</h3>
          <div class="grid g3"><div class="kpi"><div class="l">第 10 年回頭看</div><div class="v num">${wan(R.lb10)}</div></div><div class="kpi"><div class="l">第 20 年回頭看</div><div class="v num">${wan(R.lb20)}</div></div><div class="kpi"><div class="l">第 30 年回頭看</div><div class="v num">${wan(R.lb30)}</div></div></div>
          <div class="muted small">＝（那一年的資產 − 本金 ＋ 已經領出來的錢）÷ 月數。改上面的本金，這裡會跟著變。</div></div>
        <div class="card" style="margin-top:12px"><h3>這個配置要注意什麼</h3>${N.map(([c, t]) => `<div class="banner ${c} small" style="margin:6px 0">${t}</div>`).join("")}</div>
        <div class="muted small" style="margin-top:8px">怎麼算的：把每個部位 2006–2026 每個月的真實報酬（訊號照規則跑過）按你的比例加起來、每月調回比例，再洗牌成 1,000 個 20 年的平行宇宙。「最安全」＝照這個金額每月領 20 年，至少 90% 的宇宙還保本、領光的不超過 1%。「未來變差」＝每個部位的平均月報酬減一半（快速估計；正式的五關驗證會重算訊號，數字會更嚴）。這是快速試算，跟計劃書、五關驗證的數字會有一點差。</div>`;
    }, 120);
  };
  el.querySelectorAll("[data-lk]").forEach(i => i.addEventListener("input", run));
  $("#lab-cap").addEventListener("input", run);
  el.querySelectorAll("[data-lp]").forEach(b => b.addEventListener("click", () => { const p = LABP[b.dataset.lp]; el.querySelectorAll("[data-lk]").forEach(i => i.value = p[i.dataset.lk] || 0); run(); }));
  $("#lab-norm").addEventListener("click", () => { const ins = [...el.querySelectorAll("[data-lk]")]; const t = ins.reduce((a, i) => a + +i.value, 0); if (!t) return; let acc = 0; ins.forEach((i, j) => { const v = j === ins.length - 1 ? 0 : Math.round(+i.value * 100 / t); i.value = v; acc += v; }); const lastNZ = ins.filter(i => +i.value > 0).pop() || ins[0]; lastNZ.value = +lastNZ.value + (100 - acc); run(); });
  el.querySelectorAll("[data-ls]").forEach(b => b.addEventListener("click", () => { st.slow = b.dataset.ls === "1"; LS.set("lab2", { ...LS.get("lab2", {}), slow: st.slow }); renderLab(); }));
  run();
}

/* ---------------- 換手機：備份與還原（檔案／截圖 QR code） ---------------- */
const BK_SKIP = ["tmg_ok"];                         // 密碼不備份
function bkAll() { const o = {}; try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k.startsWith("tmg_") && !BK_SKIP.includes(k)) o[k] = JSON.parse(localStorage.getItem(k)); } } catch (e) {} return o; }
function bkApply(o) { for (const [k, v] of Object.entries(o)) if (k.startsWith("tmg_") && !BK_SKIP.includes(k)) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} } }
function loadJs(src) { return new Promise((ok, no) => { if (document.querySelector(`script[src="${src}"]`)) return ok(); const x = document.createElement("script"); x.src = src; x.onload = ok; x.onerror = no; document.head.appendChild(x); }); }
const QR_GEN = "https://cdn.jsdelivr.net/npm/qrcode-generator@1.4.4/qrcode.js", QR_READ = "https://cdn.jsdelivr.net/npm/jsqr@1.4.0/dist/jsQR.js";
const JK = ["d", "t", "s", "sh", "px", "fee", "fx", "amt"];
function packJ(J) { return J.map(e => JK.map(k => e[k] ?? null)); }
function unpackJ(A) { return A.map(r => Object.fromEntries(JK.map((k, i) => [k, r[i]]).filter(([, v]) => v !== null && v !== undefined))); }
async function deflateB64(str) {
  const bytes = new TextEncoder().encode(str);
  if (window.CompressionStream) { const cs = new Blob([bytes]).stream().pipeThrough(new CompressionStream("deflate-raw")); const buf = new Uint8Array(await new Response(cs).arrayBuffer()); return "Z" + btoa(String.fromCharCode(...buf)); }
  return "P" + btoa(String.fromCharCode(...bytes));
}
async function inflateB64(s) {
  const raw = Uint8Array.from(atob(s.slice(1)), c => c.charCodeAt(0));
  if (s[0] === "Z") { const ds = new Blob([raw]).stream().pipeThrough(new DecompressionStream("deflate-raw")); return await new Response(ds).text(); }
  return new TextDecoder().decode(raw);
}
const QR_CHUNK = 1800;   // 每張 QR code 放的字數（留餘裕，手機截圖也讀得到）
async function qrPayload() {
  const all = bkAll(); const J = journal();
  const full = { v: 1, m: "full", j: packJ(J), o: { tmg_hold: all.tmg_hold, tmg_cap: all.tmg_cap, tmg_usdmode: all.tmg_usdmode, tmg_realstart: all.tmg_realstart, tmg_yrec: all.tmg_yrec } };
  const z = await deflateB64(JSON.stringify(full));
  const id = (() => { let h = 0; for (let i = 0; i < z.length; i++) h = (h * 31 + z.charCodeAt(i)) >>> 0; return h.toString(36).slice(0, 6); })();
  const n = Math.max(1, Math.ceil(z.length / QR_CHUNK)); const parts = [];
  for (let i = 0; i < n; i++) parts.push(`SG2:${id}:${i + 1}/${n}:` + z.slice(i * QR_CHUNK, (i + 1) * QR_CHUNK));
  return { parts, n: J.length, id };
}
function csvOf(J) {
  const h = ["日期", "類型", "標的", "股數", "價格", "手續費", "匯率", "金額"]; const q = v => v == null ? "" : /[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : v;
  return "\ufeff" + [h.join(","), ...J.map(e => [e.d, TNAME[e.t] || e.t, e.s, e.sh, e.px, e.fee, e.fx, e.amt].map(q).join(","))].join("\n");
}
function parseCsv(txt) {
  const rev = Object.fromEntries(Object.entries(TNAME).map(([k, v]) => [v, k])); const lines = txt.replace(/^\ufeff/, "").split(/\r?\n/).filter(x => x.trim()); const out = [];
  for (const ln of lines.slice(1)) { const c = []; let cur = "", qq = false; for (let i = 0; i < ln.length; i++) { const ch = ln[i]; if (qq) { if (ch === '"' && ln[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') qq = false; else cur += ch; } else if (ch === '"') qq = true; else if (ch === ",") { c.push(cur); cur = ""; } else cur += ch; } c.push(cur);
    const t = rev[c[1]] || c[1]; if (!TNAME[t]) continue; const e = { d: c[0], t }; if (c[2]) e.s = c[2]; [["sh", 3], ["px", 4], ["fee", 5], ["fx", 6], ["amt", 7]].forEach(([k, i]) => { if (c[i] !== "" && c[i] != null) e[k] = +c[i]; }); out.push(e); }
  return out;
}
function saveBlob(name, text, type) {
  const blob = new Blob([text], { type }); const file = new File([blob], name, { type });
  if (navigator.canShare && navigator.canShare({ files: [file] })) return navigator.share({ files: [file], title: name }).catch(() => {});
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}
function backupCard() {
  return `<div class="card" style="margin-top:12px" id="bk-card"><h3>換手機：備份與還原</h3>
    <div class="small">交易紀錄、持股、對帳、每日資產紀錄和設定，都只存在這支手機。換手機前用下面任一種方式帶走，到新手機的這一頁還原。</div>
    <h3 style="margin-top:12px">方法一：存成檔案（最完整，建議）</h3>
    <div class="row" style="gap:8px"><button type="button" class="btn sm" id="bk-json">下載完整備份（.json）</button><button type="button" class="btn sm ghost" id="bk-csv">下載交易紀錄（.csv，Excel 可開）</button></div>
    <div class="muted small">iPhone 會跳出分享選單：選「儲存到檔案」，或傳到 LINE／Email 給自己。完整備份檔包含所有資料；CSV 只有交易紀錄，方便自己看，也能還原交易紀錄。</div>
    <h3 style="margin-top:12px">方法二：截圖一張（QR code）</h3>
    <button type="button" class="btn sm" id="bk-snap">產生總結截圖頁</button>
    <div id="bk-snap-out"></div>
    <h3 style="margin-top:12px">在新手機還原</h3>
    <label class="f">選擇備份檔（.json／.csv）或截圖（圖片，可以一次選好幾張）<input type="file" id="bk-file" multiple accept=".json,.csv,application/json,text/csv,image/*"></label>
    <div id="bk-prev"></div></div>`;
}
async function bkPreview(obj, label) {
  const box = $("#bk-prev"); const J = obj.tmg_journal || [];
  const L0 = (() => { const keep = LS.get("journal", []); LS.set("journal", J); const x = ledger(); LS.set("journal", keep); return x; })();
  const pos = Object.entries(L0.pos).filter(([, p]) => p.sh > 0).map(([k, p]) => `${k} ${fmt(p.sh)} 股`).join("、") || "沒有持股";
  box.innerHTML = `<div class="banner info" style="margin-top:8px"><b>讀到了：${esc(label)}</b><br>交易紀錄 ${J.length} 筆；還原後持股：${esc(pos)}；現金 ${wan(L0.cash)}；投入本金 ${wan(L0.dep)}。${journal().length ? `<br><b class="neg">注意：這支手機現在已經有 ${journal().length} 筆紀錄，還原會整個蓋掉。</b>` : ""}
    <div class="row" style="margin-top:8px;gap:8px"><button type="button" class="btn sm" id="bk-ok">確定還原</button><button type="button" class="btn sm ghost" id="bk-no">取消</button></div></div>`;
  $("#bk-ok").addEventListener("click", () => { bkApply(obj); box.innerHTML = `<div class="banner ok" style="margin-top:8px">還原好了。到「主角」「資金」「實戰」頁看看數字對不對；有差的話用「對帳」修正。</div>`; setTimeout(() => route(), 600); });
  $("#bk-no").addEventListener("click", () => { box.innerHTML = ""; });
}
function bindBackup() {
  const stamp = today();
  $("#bk-json").addEventListener("click", () => saveBlob(`組合控制台備份-${stamp}.json`, JSON.stringify({ app: "組合控制台", made: new Date().toISOString(), data: bkAll() }), "application/json"));
  $("#bk-csv").addEventListener("click", () => saveBlob(`組合控制台交易紀錄-${stamp}.csv`, csvOf(journal()), "text/csv"));
  $("#bk-snap").addEventListener("click", async () => {
    const out = $("#bk-snap-out"); out.innerHTML = `<div class="muted small">產生中…</div>`;
    try { await loadJs(QR_GEN); } catch (e) { out.innerHTML = `<div class="banner warn small">QR code 工具載入失敗（網路問題），請改用方法一下載檔案。</div>`; return; }
    const { parts, n, id } = await qrPayload(); const N = parts.length;
    const svg = t => { const q = qrcode(0, "L"); q.addData(t); q.make(); return q.createSvgTag({ cellSize: 4, margin: 4, scalable: true }).replace("<svg ", '<svg style="width:100%;max-width:360px;height:auto" '); };
    const H = holdings(); const L = H && H.L; const sls = sleevesNow();
    const rows = L ? Object.entries(L.pos).filter(([, p]) => p.sh > 0).map(([k, p]) => { const f = JSYM[k].ccy === "USD" ? fx() : 1; const pr = k === "GLDM" ? (px("GLDM") || px("GLD") / 5) : px(k); return `<tr><td>${esc(k)}</td><td class="r num">${fmt(p.sh)}</td><td class="r num">${fmt(p.cost / p.sh / f, 2)}</td><td class="r num">${wan(p.sh * (pr || 0) * f)}</td></tr>`; }).join("") : "";
    const box = (i, inner) => `<div class="bk-shot" id="bk-shot${i === 0 ? "" : "-" + i}" style="margin-top:10px;background:#fff;color:#111;border-radius:12px;padding:14px;max-width:420px">${inner}
      <div style="margin-top:8px;display:flex;justify-content:center">${svg(parts[i])}</div>
      <div style="font-size:12px;color:#111;text-align:center;font-weight:700">第 ${i + 1} 張／共 ${N} 張（代號 ${esc(id)}）</div>
      <div style="font-size:11px;color:#666;text-align:center">到新手機「資金」頁 →「在新手機還原」→ 一次選好 ${N} 張截圖</div></div>`;
    const head = `<div style="font-weight:700;font-size:17px">組合控制台 備份總結</div><div style="font-size:12px;color:#555">${esc(new Date().toLocaleString("zh-TW"))}・完整備份（${n} 筆交易，共 ${N} 張 QR code）</div>
      <table style="width:100%;font-size:13px;border-collapse:collapse;margin-top:6px"><tr style="color:#666"><td>標的</td><td style="text-align:right">股數</td><td style="text-align:right">均價</td><td style="text-align:right">市值</td></tr>${rows}
      <tr><td>現金</td><td></td><td></td><td style="text-align:right">${L ? wan(L.cash) : "—"}</td></tr></table>
      <div style="font-size:13px;margin-top:4px">投入本金 ${L ? wan(L.dep) : "—"}・總資產 ${H ? wan(H.v.total) : "—"}・00631L ${stateName((sls.find(x => x.key === "TW50h") || {}).stateNow || 0)}</div>`;
    out.innerHTML = parts.map((_, i) => box(i, i === 0 ? head : `<div style="font-weight:700">組合控制台 備份（續）</div>`)).join("") +
      `<div class="banner ${N > 1 ? "warn" : "info"} small" style="margin-top:8px">${N > 1 ? `資料比較多，分成 <b>${N} 張</b>。請<b>每一個白色框各截一張圖</b>（共 ${N} 張），QR code 不要被裁掉；還原時要 ${N} 張全部一起選。` : "截圖這一個白色框（QR code 不要被裁掉）。"}${N > 6 ? " 張數很多，建議改用方法一下載檔案比較方便。" : ""}</div>`;
    $("#bk-shot").scrollIntoView({ block: "center" });
  });
  const got = window.__bkParts || (window.__bkParts = {});   // 截圖拼圖：{代號: {共幾張, 各張內容}}
  async function readQr(file) {
    const img = await createImageBitmap(file); const found = [];
    for (const W of [img.width, 1600, 1100, 800]) {
      const sc = Math.min(1, W / img.width); const c = document.createElement("canvas"); c.width = Math.round(img.width * sc); c.height = Math.round(img.height * sc);
      const g = c.getContext("2d"); g.drawImage(img, 0, 0, c.width, c.height); const d = g.getImageData(0, 0, c.width, c.height);
      const r = jsQR(d.data, d.width, d.height, { inversionAttempts: "attemptBoth" }); if (r && /^(SG2:|STABLEGOLD1:)/.test(r.data)) { found.push(r.data); break; }
    }
    return found[0] || null;
  }
  async function useZ(z, label) {
    const o = JSON.parse(await inflateB64(z));
    const obj = { ...Object.fromEntries(Object.entries(o.o || {}).filter(([, v]) => v !== undefined)), tmg_journal: unpackJ(o.j) };
    return bkPreview(obj, label);
  }
  $("#bk-file").addEventListener("change", async e => {
    const files = [...e.target.files]; if (!files.length) return; const box = $("#bk-prev"); box.innerHTML = `<div class="muted small">讀取中…</div>`;
    try {
      const imgs = files.filter(f => f.type.startsWith("image/")), others = files.filter(f => !f.type.startsWith("image/"));
      if (others.length) {
        const f = others[0]; const txt = await f.text();
        if (/\.csv$/i.test(f.name) || f.type.includes("csv")) { const J = parseCsv(txt); if (!J.length) throw new Error("CSV 裡沒有讀到交易紀錄"); return bkPreview({ tmg_journal: J }, `CSV 交易紀錄（${f.name}）`); }
        const o = JSON.parse(txt); const data = o.data || o; if (!data.tmg_journal && !data.tmg_hold) throw new Error("這個檔案不是組合控制台的備份");
        return bkPreview(data, `完整備份檔（${f.name}）`);
      }
      await loadJs(QR_READ); const bad = [];
      for (const f of imgs) {
        const t = await readQr(f); if (!t) { bad.push(f.name); continue; }
        if (t.startsWith("STABLEGOLD1:")) return useZ(t.slice(12), "截圖（舊版單張）");
        const m = t.match(/^SG2:([^:]+):(\d+)\/(\d+):(.*)$/s); if (!m) { bad.push(f.name); continue; }
        const [, id, i, n, z] = m; (got[id] = got[id] || { n: +n, p: {} }).p[+i] = z;
      }
      const ids = Object.keys(got); if (!ids.length) throw new Error("截圖裡找不到組合控制台的 QR code。請確認 QR code 完整、沒有被裁掉，或改用檔案。");
      const id = ids.sort((a, b) => Object.keys(got[b].p).length / got[b].n - Object.keys(got[a].p).length / got[a].n)[0]; const G = got[id];
      const have = Object.keys(G.p).map(Number).sort((a, b) => a - b); const miss = []; for (let i = 1; i <= G.n; i++) if (!G.p[i]) miss.push(i);
      if (miss.length) { box.innerHTML = `<div class="banner warn small" style="margin-top:8px">已經讀到第 ${have.join("、")} 張（共 ${G.n} 張，代號 ${esc(id)}），還缺第 <b>${miss.join("、")}</b> 張。請再按一次「選擇」，把缺的截圖選進來（已讀到的會記住）。${bad.length ? `<br>讀不到 QR code 的圖片：${bad.map(esc).join("、")}` : ""}</div>`; e.target.value = ""; return; }
      const z = Array.from({ length: G.n }, (_, i) => G.p[i + 1]).join(""); delete got[id]; e.target.value = "";
      return useZ(z, `截圖（${G.n} 張 QR code 拼回完整備份）`);
    } catch (err) { box.innerHTML = `<div class="banner warn small" style="margin-top:8px">${esc(err.message || "讀不到")}</div>`; }
  });
}

/* ---------------- 資金：本金、每個部位有多少錢、對帳 ---------------- */
function renderCap() {
  const el = $("#p-cap"); const sls = sleevesNow(); const C = capital(); const H = holdings(); const L = H && H.L;
  const mode = usdMode();
  let h = `<h2>資金：投入多少、現在多少、每個部位有多少錢</h2>`;
  if (!H) h += `<div class="banner warn">還沒有你的持股資料。最簡單：在下面「對帳」直接填元大帳戶上的股數和交割帳戶餘額，按「對齊」；或在「主角」頁記交易紀錄。</div>`;
  else {
    const dep = L ? L.dep : (LS.get("cap", null) || LS.get("wd2", {}).cap || 6_000_000), tot = H.v.total, gain = tot - dep;
    const J = journal(); const d0 = J.length ? J.map(e => e.d).sort()[0] : null; const yrs = d0 ? daysBetween(d0, today()) / 365.25 : 0;
    h += `<div class="grid g4">
      <div class="card kpi"><div class="l">投入本金（存入 − 提領）</div><div class="v num">${wan(dep)}</div><div class="muted small">${d0 ? `從 ${esc(d0)} 開始` : `沒有交易紀錄，先用「提領」頁填的本金（${wan(dep)}）`}</div></div>
      <div class="card kpi"><div class="l">現在總資產</div><div class="v num">${wan(tot)}</div><div class="muted small">股票市值＋交割帳戶現金，用最新收盤價</div></div>
      <div class="card kpi"><div class="l">總共賺（賠）</div><div class="v num ${gain >= 0 ? "pos" : "neg"}">${wan(gain)}</div><div class="muted small">${dep > 0 ? spct(gain / dep) : ""}${yrs >= 1 && dep > 0 ? `，年化 ${spct(Math.pow(tot / dep, 1 / yrs) - 1)}` : ""}</div></div>
      <div class="card kpi"><div class="l">算訊號下單用的資金</div><div class="v num">${wan(C.total)}</div><div class="muted small">${esc(C.from)}</div></div></div>`;
    // 每個部位
    const rows = sls.map(sl => {
      const inv = H.v[sl.key] || 0, cash = sl.key === "TW50h" ? (H.v.cash || 0) : 0, val = inv + cash, tgt = tot * sl.w, dev = tgt ? val / tgt - 1 : 0, hit = Math.abs(dev) > sl.band;
      const want = tot * sl.w * sl.stateNow;
      return `<tr><td><b>${esc(SHORT[sl.key])}</b><br><span class="chip ${stateCls(sl.stateNow)}">${stateName(sl.stateNow)}</span></td><td class="r num">${pct(sl.w, 0)}</td><td class="r num">${wan(tgt)}</td>
        <td class="r num"><b>${wan(val)}</b>${sl.key === "TW50h" ? `<br><span class="muted small">股票 ${wan(inv)}＋現金 ${wan(cash)}</span>` : ""}</td><td class="r num ${hit ? "neg" : ""}">${spct(dev)}${hit ? "<br><b>月初要調</b>" : ""}</td>
        <td class="r num small">${sl.key === "TW50h" ? `該買的股票 ${wan(want)}<br>${Math.abs(want - inv) < Math.max(3000, want * .02) ? "✓ 到位" : (want > inv ? "還要買 " : "要賣 ") + wan(Math.abs(want - inv))}` : "—"}</td></tr>`;
    }).join("");
    const other = [["TQQQ200", "TQQQ"], ["T50h", "0050"], ["TSMCh", "台積電 2330"], ["QQQh", "QQQ"], ["GOLD", "GLDM"]].filter(([k]) => !sls.find(x => x.key === k) && (H.v[k] || 0) > 1000)
      .map(([k, n]) => `<tr><td><b>${n}</b>（舊組合）</td><td class="r">0%</td><td class="r">0</td><td class="r num">${wan(H.v[k])}</td><td colspan="2" class="small neg">不在${esc(MAIN)}裡，月初調整時賣掉，錢補到其他部位</td></tr>`).join("");
    h += `<div class="card" style="margin-top:12px"><h3>每個部位現在有多少錢（總資產 ${wan(tot)}）</h3><div class="tw"><table class="tbl small"><tr><th>部位</th><th class="r">比例</th><th class="r">該有</th><th class="r">現在有</th><th class="r">偏離</th><th class="r">照訊號</th></tr>${rows}${other}</table></div>
      <div class="muted small">「該有」＝現在總資產 × 比例，資產變多變少都會自動跟著算。00631L 這個部位＝00631L 股票＋交割帳戶裡等進場的台幣；空手或半倉時錢在現金裡是正常的。偏離超過容許範圍（00631L ±8%、其他 ±15%）才在月初調。</div></div>`;
    // 成長圖
    const snaps = LS.get("jsnap", {}) || {}; const ds = Object.keys(snaps).sort();
    h += `<div class="card" style="margin-top:12px"><h3>資產成長</h3>${ds.length >= 2 ? `<div class="chart"><canvas id="c-cap"></canvas></div>` : `<div class="muted small">網頁每天打開時會自動記一次總資產（只存在這台裝置），記滿兩天以上就會畫成圖。</div>`}</div>`;
  }
  // 對帳
  const pos = L ? L.pos : null; const hv = LS.get("hold", {}) || {};
  const curSh = { "00631L": pos ? pos["00631L"].sh : hv.tw, GLDM: pos ? pos.GLDM.sh : hv.gd, "2330": pos ? pos["2330"].sh : hv.ts, QQQ: pos ? pos.QQQ.sh : hv.qq, "0050": pos ? pos["0050"].sh : hv.t50, TQQQ: pos ? pos.TQQQ.sh : hv.tq };
  const curCash = H ? H.v.cash : 0;
  h += `<div class="card" style="margin-top:12px" id="rec-card"><h3>對帳：讓網頁跟元大帳戶一致</h3>
    <div class="small">打開元大 App，看「庫存」的股數和「交割帳戶（元大銀行）」的台幣餘額，填在下面。跟網頁不一樣的地方，按「對齊」就會自動補一筆「對帳調整」到交易紀錄（不會算成存錢或賺賠），之後就以你帳戶的數字為準。</div>
    <form id="rec-f" class="grid g4" style="margin-top:8px">
      ${Object.entries(curSh).map(([k, v]) => `<label class="f">${esc(k)} 股數（網頁現在 ${fmt(v || 0)}）<input name="${k}" type="number" inputmode="decimal" placeholder="${fmt(v || 0)}"></label>`).join("")}
      <label class="f">交割帳戶台幣餘額（網頁現在 ${fmt(curCash)}）<input name="cash" type="number" inputmode="decimal" placeholder="${fmt(curCash)}"></label>
      <div class="row"><button type="submit">對齊</button></div></form>
    <div class="muted small">沒填的欄位就不改。股數差額用今天的收盤價當成本。</div>
    <h3 style="margin-top:14px">只想對總數</h3>
    <form id="rec-t" class="row" style="gap:8px;align-items:flex-end"><label class="f" style="flex:1;min-width:200px">元大帳戶的總資產（台股庫存市值＋複委託庫存市值＋交割帳戶餘額）<input name="tot" type="number" inputmode="decimal" placeholder="${H ? fmt(H.v.total) : "例如 5000000"}"></label><button type="submit">用總數對齊</button></form>
    <div class="muted small">網頁會把差額當成現金調整（例如手續費、匯差、股息造成的差）。股數差很多時，請用上面的逐項對帳。</div>
    <h3 style="margin-top:14px">複委託怎麼扣款</h3>
    <div class="seg">${[["twd", "台幣扣款（自動換匯）"], ["usd", "外幣（自己換美元）"]].map(([k, lab]) => `<button type="button" class="${mode === k ? "on" : ""}" data-um="${k}">${lab}</button>`).join("")}</div>
    <div class="muted small">台幣扣款：錢放在元大銀行交割帳戶就好，買美股時元大自動換匯扣款、賣出時自動換回台幣入帳，「今天要做什麼」就不會叫你自己換匯。</div></div>`;
  h += backupCard();
  el.innerHTML = h;
  bindBackup();
  const ss = LS.get("jsnap", {}) || {}; const ks = Object.keys(ss).sort();
  if (ks.length >= 2 && window.Chart) { const dep = L ? L.dep : null; lineChart("c-cap", [{ label: "總資產", data: ks.map(d => ({ x: d, y: ss[d] })), color: cssVar("--gold") }].concat(dep ? [{ label: "投入本金", data: ks.map(d => ({ x: d, y: dep })), color: cssVar("--muted") }] : []), false, ""); }
  el.querySelectorAll("[data-um]").forEach(b => b.addEventListener("click", () => { LS.set("usdmode", b.dataset.um); renderCap(); }));
  const addJ = es => { const J = journal(); LS.set("journal", J.concat(es)); };
  $("#rec-f").addEventListener("submit", e => {
    e.preventDefault(); const f = new FormData(e.target); const es = [];
    if (!journal().length) {                                  // 沒有交易紀錄：直接更新持股表
      const map = { "00631L": "tw", GLDM: "gd", "2330": "ts", QQQ: "qq", "0050": "t50", TQQQ: "tq" }; const n = { ...hv };
      for (const [k, key] of Object.entries(map)) if (f.get(k) !== "") n[key] = +f.get(k);
      if (f.get("cash") !== "") n.twd = +f.get("cash"); LS.set("hold", n); renderCap(); return;
    }
    for (const k of Object.keys(curSh)) { if (f.get(k) === "") continue; const d = +f.get(k) - (curSh[k] || 0); if (Math.abs(d) > 1e-6) es.push({ d: today(), t: "fix", s: k, sh: d, px: k === "GLDM" ? (px("GLDM") || px("GLD") / 5) : px(k), fx: fx() }); }
    if (f.get("cash") !== "") { const H2 = holdings(); const d = +f.get("cash") - (H2 ? H2.v.cash : 0); if (Math.abs(d) >= 1) es.push({ d: today(), t: "adj", amt: d }); }
    // 股數先調，現金最後（現金要用股數調完後的帳本算）
    const sh = es.filter(x => x.t === "fix"); addJ(sh);
    const cashE = es.filter(x => x.t === "adj"); if (cashE.length) { const H3 = holdings(); cashE[0].amt = +f.get("cash") - (H3 ? H3.v.cash : 0); if (Math.abs(cashE[0].amt) >= 1) addJ(cashE); }
    renderCap();
  });
  $("#rec-t").addEventListener("submit", e => {
    e.preventDefault(); const v = +new FormData(e.target).get("tot"); if (!(v > 0)) return; const H2 = holdings();
    if (!journal().length) { if (H2) { const n = { ...hv, twd: (hv.twd || 0) + v - H2.v.total }; LS.set("hold", n); } else LS.set("cap", v); renderCap(); return; }
    const d = v - (H2 ? H2.v.total : 0); if (Math.abs(d) >= 1) addJ([{ d: today(), t: "adj", amt: d }]); renderCap();
  });
}

function alertMsg(t) { const m = $("#j-msg"); if (m) m.textContent = t; }

/* ---------------- 實戰：你自己的進出場、每次賺賠、累積損益 ---------------- */
let PXH = null;
async function loadPxh() { if (PXH) return PXH; try { PXH = await (await fetch("data/px.json?t=" + Date.now())).json(); } catch (e) { PXH = {}; } return PXH; }
function closeOn(P, sym, d) {   // d 那天（或之前最近一天）的收盤
  const k = sym === "GLDM" && !(P.GLDM && P.GLDM.d[0] <= d) ? "GLD" : sym; const s = P[k]; if (!s) return null;
  let lo = 0, hi = s.d.length - 1, ans = -1; while (lo <= hi) { const m = (lo + hi) >> 1; if (s.d[m] <= d) { ans = m; lo = m + 1; } else hi = m - 1; }
  if (ans < 0) return null; const v = s.c[ans]; return k === "GLD" && sym === "GLDM" ? v / 5.0 : v;
}
function rounds() {             // 每個標的：從 0 股買進 → 又回到 0 股＝一次「回合」
  const J = journal().map((e, i) => ({ ...e, i })).sort((a, b) => a.d < b.d ? -1 : a.d > b.d ? 1 : a.i - b.i);
  const st = {}, out = [];
  for (const e of J) {
    if (!(e.t === "buy" || e.t === "sell" || e.t === "fix") || !JSYM[e.s]) continue;
    const f = JSYM[e.s].ccy === "USD" ? (+e.fx || fx()) : 1; let r = st[e.s];
    if (!r || r.sh <= 1e-9) { if (e.t === "sell") continue; r = st[e.s] = { s: e.s, in: e.d, sh: 0, cost: 0, bought: 0, got: 0, real: 0, fees: 0, n: 0, pin: +e.px || 0 }; }
    if (e.t === "buy" || (e.t === "fix" && +e.sh > 0)) { const g = (+e.sh) * (+e.px) * f + (+e.fee || 0); r.sh += +e.sh; r.cost += g; r.bought += g; r.fees += +e.fee || 0; r.n++; }
    else { const q = Math.min(Math.abs(+e.sh), r.sh), avg = r.cost / r.sh, got = e.t === "fix" ? q * (+e.px) * f : q * (+e.px) * f - (+e.fee || 0); r.real += got - avg * q; r.got += got; r.cost -= avg * q; r.sh -= q; r.fees += +e.fee || 0; r.n++; r.pout = +e.px; r.out = e.d;
      if (r.sh <= 1e-9) { out.push({ ...r, open: false, pct: r.real / r.bought }); delete st[e.s]; } }
  }
  for (const r of Object.values(st)) { const p = r.s === "GLDM" ? (px("GLDM") || px("GLD") / 5) : px(r.s); const f = JSYM[r.s].ccy === "USD" ? fx() : 1; const mv = r.sh * (p || 0) * f; out.push({ ...r, open: true, mv, un: mv - r.cost, pct: (r.real + mv - r.cost) / r.bought, pout: p, out: null }); }
  return out.sort((a, b) => a.in < b.in ? 1 : -1);
}
function dailyEquity(P, start) {
  const J = journal().map((e, i) => ({ ...e, i })).sort((a, b) => a.d < b.d ? -1 : a.d > b.d ? 1 : a.i - b.i);
  const days = (P["00631L"] || { d: [] }).d.filter(d => d >= start); const lastJ = J.length ? J[J.length - 1].d : null;
  if (lastJ && days.length && lastJ > days[days.length - 1]) days.push(lastJ > today() ? lastJ : today());   // 今天的買賣先用最新收盤價算
  const sh = {}; let cash = 0, dep = 0, k = 0; const out = [];
  for (const d of days) {
    while (k < J.length && J[k].d <= d) { const e = J[k++]; const f = e.s && JSYM[e.s] && JSYM[e.s].ccy === "USD" ? (+e.fx || closeOn(P, "FX", e.d) || fx()) : 1;
      if (e.t === "dep") { cash += +e.amt; dep += +e.amt; } else if (e.t === "wd") { cash -= +e.amt; dep -= +e.amt; } else if (e.t === "adj") cash += +e.amt;
      else if (e.t === "buy") { sh[e.s] = (sh[e.s] || 0) + +e.sh; cash -= (+e.sh) * (+e.px) * f + (+e.fee || 0); }
      else if (e.t === "sell") { sh[e.s] = (sh[e.s] || 0) - +e.sh; cash += (+e.sh) * (+e.px) * f - (+e.fee || 0); }
      else if (e.t === "fix") sh[e.s] = (sh[e.s] || 0) + +e.sh; }
    const fxd = closeOn(P, "FX", d) || fx(); let v = cash;
    for (const [s_, n] of Object.entries(sh)) if (n) v += n * (closeOn(P, s_, d) || 0) * (JSYM[s_].ccy === "USD" ? fxd : 1);
    out.push({ d, v, dep, pl: v - dep });
  }
  return out;
}
// 實戰試算：如果從某個月拿某個金額照主角的規則做，現在會有多少（20 年回測＋之後每天紙上接上）
function whatIfCard() {
  const o = Object.assign({ m: "2021-01", amt: 6_000_000 }, LS.get("whatif", {}));
  const run = (k) => { const r = cmpSeries(k); if (!r) return null; const pts = r.pts; const i = pts.findIndex(q => q.x >= o.m); if (i < 0) return null; const a = pts[i].y, b = pts.at(-1).y; const yrs = Math.max(1 / 12, (pts.length - 1 - i) / 12);
    let pk = a, mdd = 0; for (let j = i; j < pts.length; j++) { pk = Math.max(pk, pts[j].y); mdd = Math.max(mdd, 1 - pts[j].y / pk); }
    return { v: o.amt * b / a, g: o.amt * (b / a - 1), cagr: Math.pow(b / a, 1 / yrs) - 1, mdd, low: o.amt * (1 - mdd), from: pts[i].x, to: r.last, mon: (pts.length - 1 - i) }; };
  const rows = [[MAIN_POOL, MAIN + "（主角）"], ["jg", "穩金組合"], ["ref_0050", "0050 長抱"]].map(([k, n]) => { const x = run(k); return x ? `<tr${k === MAIN_POOL ? ' style="background:var(--chip)"' : ""}><td><b>${esc(n)}</b></td><td class="r num">${wan(x.v)}</td><td class="r num ${x.g >= 0 ? "pos" : "neg"}">${wan(x.g)}</td><td class="r num">${x.mon ? wan(x.g / x.mon) : "—"}</td><td class="r num">${spct(x.cagr)}</td><td class="r num neg">${pct(x.mdd, 0)}<br><span class="muted small">最低約 ${wan(x.low)}</span></td></tr>` : ""; }).join("");
  return `<div class="card" style="margin-top:12px" id="whatif"><h3>試算：如果當初拿這筆錢照${esc(MAIN)}的規則做</h3>
    <form id="wi-f" class="row" style="gap:8px;align-items:flex-end"><label class="f" style="margin:0">從哪個月開始<input name="m" type="month" min="2006-01" value="${esc(o.m)}"></label><label class="f" style="margin:0">金額（台幣）<input name="amt" type="number" inputmode="numeric" value="${o.amt}"></label><button type="submit">算</button></form>
    <div class="tw"><table class="tbl small" style="margin-top:8px"><tr><th>組合</th><th class="r">現在會有</th><th class="r">賺（賠）</th><th class="r">平均每月賺</th><th class="r">年化</th><th class="r">中間最大跌幅</th></tr>${rows}</table></div>
    <div class="muted small">用 2006 年起的回測月資料，${esc(STAT.end)} 之後接每天收盤的紙上模擬；都不領、每月照規則調比例、已扣買賣成本。這是「如果照規則做」的結果，跟你自己的實際紀錄（上面）比，可以看出你有沒有落後規則。</div></div>`;
}
function bindWhatIf(rerender) { const f = $("#wi-f"); if (!f) return; f.addEventListener("submit", e => { e.preventDefault(); const d = new FormData(f); LS.set("whatif", { m: d.get("m") || "2021-01", amt: +d.get("amt") || 6_000_000 }); rerender(); setTimeout(() => { const c = $("#whatif"); if (c) c.scrollIntoView(); }, 30); }); }
async function renderReal() {
  const el = $("#p-real"); const J = journal();
  if (!J.length) { el.innerHTML = `<h2>實戰紀錄</h2><div class="banner warn">還沒有交易紀錄。到「主角」頁的「交易紀錄」記下你每一次存錢、買、賣，這一頁就會自動算出每次賺賠和累積損益。紀錄只存在你這支手機的瀏覽器，不佔 GitHub 空間。</div>` + whatIfCard(); bindWhatIf(renderReal); return; }
  el.innerHTML = `<h2>實戰紀錄</h2><div class="muted">讀取價格中…</div>`;
  const P = await loadPxh();
  const first = J.map(e => e.d).sort()[0]; const start = LS.get("realstart", first) || first;
  const E = dailyEquity(P, start); const RD = rounds(); const last = E.at(-1) || { v: 0, dep: 0, pl: 0 };
  const done = RD.filter(r => !r.open), win = done.filter(r => r.real > 0), lose = done.filter(r => r.real <= 0);
  const avg = a => a.length ? a.reduce((x, r) => x + r.real, 0) / a.length : 0;
  // 策略訊號（從開始那天起）和你有沒有照做
  const mv = (B.moves || []).filter(m => m.j === "TW50h" && m.d >= start);
  const sig = mv.map(m => { const c = closeOn(P, "00631L", m.d); const nx = bizAdd(m.d, 1);
    const hit = J.find(e => e.s === "00631L" && (e.t === (m.to > m.from ? "buy" : "sell")) && e.d >= m.d && daysBetween(m.d, e.d) <= 4);
    return `<tr><td class="num">${esc(m.d)}</td><td>${stateName(m.from)} → <b>${stateName(m.to)}</b></td><td class="r num">${c ? fmt(c, 2) : "—"}</td><td>${md(nx)} 開盤${m.to > m.from ? "買" : "賣"}</td><td>${hit ? `<span class="pos">✓ ${esc(hit.d)} ${fmt(+hit.sh)} 股 @ ${fmt(+hit.px, 2)}</span>` : `<span class="neg">沒找到紀錄</span>`}</td></tr>`; }).join("");
  let h = `<h2>實戰紀錄：你自己的進出場和損益</h2>
    <div class="card"><div class="row" style="gap:8px;align-items:flex-end"><label class="f" style="margin:0">實戰從哪一天算起<input id="rs" type="date" value="${esc(start)}"></label><button type="button" class="btn sm ghost" id="rs-reset">用第一筆紀錄（${esc(first)}）</button></div>
      <div class="muted small">全部用你在交易紀錄記的買賣和存提款算；每天的價值用那天的收盤價（美股乘那天的匯率）。紀錄只存在這支手機，換手機前到「主角」頁按備份。</div></div>
    <div class="grid g4" style="margin-top:12px">
      <div class="card kpi"><div class="l">投入本金</div><div class="v num">${wan(last.dep)}</div></div>
      <div class="card kpi"><div class="l">現在價值（${esc(last.d || "")} 收盤）</div><div class="v num">${wan(last.v)}</div></div>
      <div class="card kpi"><div class="l">累積賺賠</div><div class="v num ${last.pl >= 0 ? "pos" : "neg"}">${wan(last.pl)}</div><div class="muted small">${last.dep > 0 ? spct(last.pl / last.dep) : ""}</div></div>
      <div class="card kpi"><div class="l">已結束的回合</div><div class="v num">${done.length} 次</div><div class="muted small">${done.length ? `賺 ${win.length}、賠 ${lose.length}；平均賺 ${wan(avg(win))}、平均賠 ${wan(avg(lose))}` : "還沒有完整買進→賣光的回合"}</div></div></div>
    <div class="card" style="margin-top:12px"><h3>累積損益（元）</h3><div class="chart"><canvas id="c-real"></canvas></div>
      <div class="muted small">金色＝你的實際累積賺賠；藍色＝同一段時間、同樣本金照${esc(MAIN)}規則的紙上模擬，可以看你有沒有落後規則（例如晚下單、少買）。</div></div>
    <div class="card" style="margin-top:12px"><h3>每一次回合賺多少、賠多少</h3><div class="chart" style="height:240px"><canvas id="c-rounds"></canvas></div>
      <div class="tw"><table class="tbl small"><tr><th>標的</th><th>買進</th><th>賣光</th><th class="r">投入</th><th class="r">賺賠</th><th class="r">報酬</th><th class="r">交易次數</th></tr>
      ${RD.map(r => `<tr><td><b>${esc(r.s)}</b></td><td class="num">${esc(r.in)}<br><span class="muted">@ ${fmt(r.pin, 2)}</span></td><td class="num">${r.open ? "<b>還抱著</b>" : esc(r.out)}<br><span class="muted">@ ${fmt(r.pout, 2)}${r.open ? "（現價）" : ""}</span></td><td class="r num">${wan(r.bought)}</td><td class="r num ${(r.open ? r.real + r.un : r.real) >= 0 ? "pos" : "neg"}"><b>${wan(r.open ? r.real + r.un : r.real)}</b>${r.open ? `<br><span class="muted">未實現 ${wan(r.un)}</span>` : ""}</td><td class="r num">${spct(r.pct)}</td><td class="r num">${r.n}</td></tr>`).join("")}</table></div>
      <div class="muted small">「回合」＝某一個標的從 0 股開始買，到全部賣光為止；中間分批加碼或減碼都算同一回合。報酬＝這回合賺賠 ÷ 這回合總共買進的金額，已扣手續費。</div></div>
    <div class="card" style="margin-top:12px"><h3>這段期間 00631L 的訊號，你有沒有照做</h3>${sig ? `<div class="tw"><table class="tbl small"><tr><th>訊號日</th><th>部位</th><th class="r">當天收盤</th><th>應該</th><th>你的紀錄</th></tr>${sig}</table></div>` : `<div class="muted small">從 ${esc(start)} 到現在沒有 00631L 訊號。</div>`}
      <div class="muted small">找訊號後 4 天內同方向的 00631L 買賣紀錄。黃金、台積電、QQQ 長抱，只有月初調比例才動。</div></div>
    <div class="card" style="margin-top:12px"><h3>每個部位現在有多少錢、還能下單多少</h3><div class="small">看「<a href="#cap">資金</a>」頁：每個部位該有、現在有、偏離幾 %，以及「對帳」可以把數字改成跟元大帳戶一樣。交易紀錄記錯了，到「<a href="#tmg">穩金組合</a>」頁的交易紀錄按「編輯」修改。</div></div>` + whatIfCard();
  el.innerHTML = h; bindWhatIf(renderReal);
  $("#rs").addEventListener("change", e => { LS.set("realstart", e.target.value || null); renderReal(); });
  $("#rs-reset").addEventListener("click", () => { LS.set("realstart", null); renderReal(); });
  if (!window.Chart) return;
  const b0 = E[0]; const paper = []; if (b0 && B.eq) { const base = [...B.eq].reverse().find(x => x[0] <= b0.d) || B.eq[0]; for (const x of E) { const q = [...B.eq].reverse().find(y => y[0] <= x.d); if (q) paper.push({ x: x.d, y: x.dep * (q[1] / base[1]) - x.dep }); } }
  lineChart("c-real", [{ label: "你的累積賺賠", data: E.map(x => ({ x: x.d, y: x.pl })), color: cssVar("--gold") }, { label: "照規則（紙上）", data: paper, color: cssVar("--us") }], false, "");
  if (charts["c-rounds"]) charts["c-rounds"].destroy();
  const rr = [...RD].reverse(); const val = r => r.open ? r.real + r.un : r.real;
  charts["c-rounds"] = new Chart($("#c-rounds"), { type: "bar", data: { labels: rr.map(r => `${r.s} ${r.in.slice(5)}`), datasets: [{ data: rr.map(val), backgroundColor: rr.map(r => val(r) >= 0 ? cssVar("--pos") : cssVar("--neg")) }] },
    options: { responsive: true, maintainAspectRatio: false, animation: false, plugins: { legend: { display: false }, tooltip: { callbacks: { label: c => `${wan(c.raw)}（${spct(rr[c.dataIndex].pct)}）${rr[c.dataIndex].open ? " 還抱著" : ""}` } } },
      scales: { x: { ticks: { color: cssVar("--muted") }, grid: { display: false } }, y: { ticks: { color: cssVar("--muted"), callback: v => wan(v) }, grid: { color: cssVar("--line") } } } } });
}

/* ---------------- 空間：GitHub 免費額度還剩多少 ---------------- */
async function renderUse() {
  const el = $("#p-use"); el.innerHTML = `<h2>GitHub 空間和額度</h2><div class="muted">讀取中…</div>`;
  let U = {}; try { U = await (await fetch("data/usage.json?t=" + Date.now())).json(); } catch (e) {}
  let live = null; try { const r = await fetch("https://api.github.com/repos/" + (U.repo || "venus52mom-lab/News-learn")); if (r.ok) live = await r.json(); } catch (e) {}
  const kb = (live && live.size) || U.repo_kb || null; const mb = kb ? kb / 1024 : null;
  const H = (U.hist || []).filter(x => x.kb); let grow = null;
  if (H.length >= 2) { const a = H[0], b = H.at(-1); const d = daysBetween(a.d, b.d); if (d >= 3) grow = (b.kb - a.kb) / 1024 / d; }
  const growEst = grow != null ? grow : 0.35;                 // 還沒累積夠時，用每天約 0.35 MB 估（實測資料檔歷史）
  const yrs = mb != null ? (1024 - mb) / Math.max(growEst, 0.01) / 365 : null;
  const F = U.files || {}; const visitKb = ["index.html", "app.js", "app.css", "live.json", "static.json", "obs.json"].reduce((a, k) => a + ((F[k] || {}).gz_kb || 0), 0);
  const realKb = visitKb + ((F["px.json"] || {}).gz_kb || 0);
  const lsUse = (() => { try { let n = 0; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); n += (k.length + (localStorage.getItem(k) || "").length) * 2; } return n; } catch (e) { return null; } })();
  const nJ = journal().length;
  const bar = (v, max) => `<div class="meter" style="margin:6px 0"><b style="left:0;width:${Math.min(100, v / max * 100).toFixed(1)}%;background:${v / max > .8 ? "var(--neg)" : "var(--pos)"};opacity:.7"></b></div>`;
  el.innerHTML = `<h2>GitHub 空間和額度</h2>
    <div class="muted small">更新：${esc(U.made || "還沒有（下一次自動更新後才有）")}；儲存庫 ${esc(U.repo || "")}（${live ? (live.private ? "私人" : "公開") : U.public ? "公開" : "—"}）</div>
    <div class="grid g2" style="margin-top:12px">
      <div class="card"><h3>儲存庫空間</h3><div class="big-n num">${mb != null ? fmt(mb, 1) + " MB" : "—"}</div><div class="small">建議上限 1 GB（GitHub 建議儲存庫小於 1 GB，超過 5 GB 會被要求縮小）</div>${mb != null ? bar(mb, 1024) : ""}
        <div class="small">每天自動更新大約增加 <b>${fmt(growEst, 2)} MB</b>${grow != null ? "（照最近實際量測）" : "（估計；累積幾天後改用實測）"} → 照這個速度，到 1 GB 還可以用約 <b>${yrs != null ? fmt(yrs, 0) : "—"} 年</b>。</div>
        <div class="muted small">這個儲存庫也放了 News-learn 其他的東西，所以起始就有幾十 MB。快到上限時，可以把舊的歷史壓縮或搬到新的儲存庫，資料不會不見。</div></div>
      <div class="card"><h3>你的交易紀錄放在哪裡</h3><div class="big-n num">${nJ} 筆</div><div class="small"><b>不佔 GitHub 空間</b>：交易紀錄、對帳、持股、每日資產快照都只存在這支手機的瀏覽器裡。</div>
        ${lsUse != null ? `<div class="small">目前用了約 ${fmt(lsUse / 1024, 0)} KB／瀏覽器上限約 5 MB</div>${bar(lsUse / 1024, 5120)}<div class="small">一筆交易約 0.1 KB，一天的資產快照約 0.05 KB → 每年記 200 筆交易＋365 天快照也才約 40 KB，<b>可以記 100 年以上</b>。</div>` : ""}
        <div class="muted small">風險是換手機或清除瀏覽器資料會不見，記得定期到「主角」頁按「備份」，把文字存到記事本或傳給自己。</div></div>
      <div class="card"><h3>自動更新（GitHub Actions）</h3><div class="big-n num">${U.runs != null ? U.runs + " 次" : "—"}</div><div class="small">${esc(U.month || "")} 這個月整個儲存庫跑了 ${U.runs ?? "—"} 次、約 ${U.minutes != null ? fmt(U.minutes, 0) : "—"} 分鐘${U.fail ? `，失敗 ${U.fail} 次` : ""}。</div>
        <div class="small"><b>公開儲存庫完全免費、不限分鐘</b>，不用擔心用完。（私人儲存庫才有每月 2,000 分鐘的限制。）</div>
        <div class="small">快取（存比特幣 5 分 K 用）：${U.cache_mb != null ? fmt(U.cache_mb, 0) + " MB／上限 10 GB" : "—"}${U.cache_mb != null ? bar(U.cache_mb, 10240) : ""}</div></div>
      <div class="card"><h3>網站流量（GitHub Pages）</h3><div class="big-n num">${fmt(visitKb, 0)} KB／次</div><div class="small">打開一次控制台大約下載 ${fmt(visitKb, 0)} KB（看「實戰紀錄」會再多 ${fmt((F["px.json"] || {}).gz_kb || 0, 0)} KB）。</div>
        <div class="small">免費額度：每月約 <b>100 GB</b> 流量、網站本身 1 GB。照這個大小，每個月可以打開約 <b>${visitKb ? fmt(100 * 1024 * 1024 / realKb, 0) : "—"} 次</b>，一天開 50 次也只用掉不到 1%。</div>
        <div class="muted small">GitHub 不提供網站流量的即時數字，這裡是用檔案大小估的；目前網站檔案約 ${fmt(Object.values(F).reduce((a, x) => a + x.kb, 0) / 1024, 1)} MB／上限 1 GB。</div></div></div>
    <div class="card" style="margin-top:12px"><h3>結論</h3><div class="small">照現在的用法：儲存庫空間可以用 <b>${yrs != null ? fmt(yrs, 0) : "很多"} 年</b>以上；自動更新免費不限；網站流量用不到 1%；交易紀錄放在手機裡，不佔 GitHub。唯一要注意的是<b>定期備份交易紀錄</b>。</div></div>`;
}


// 下一個交易日要下的單：每個部位買／賣／不動、金額、股數、帳戶（總覽最上面）
function firstBizOfMonth(d) { const x = new Date(d.slice(0, 8) + "01T12:00:00"); while (!x.getDay() || x.getDay() === 6) x.setDate(x.getDate() + 1); return x.toISOString().slice(0, 10) === d; }
function nextOrdersCard(sls, C, H, sig) {
  const T = nextTradeDay(), monthly = firstBizOfMonth(T);
  const sigKeys = new Map(sig.map(s => [s.sl.key, s]));
  let RP = null; try { RP = H ? rebalPlan(sls, C, H) : null; } catch (e) { RP = null; }
  const rows = []; let twBuy = 0, usBuy = 0, twSell = 0, usSell = 0;
  for (const sl of sls) {
    const P = priceOf(sl), us = ACCT[sl.key] === "us";
    const tgt = slMoney(sl, C.total, C) * sl.stateNow, cur = H ? (H.v[sl.key] || 0) : null;
    const band = sl.band ?? (sl.kind === "hold" ? 0.15 : 0.08);
    const s = sigKeys.get(sl.key);
    let d = 0, why = "";
    if (s && !s.acked) {
      d = H ? slMoney(sl, C.total, C) * s.ch.to - cur : slMoney(sl, C.total, C) * (s.ch.to - s.ch.from);
      why = `訊號：${stateName(s.ch.from)} → ${stateName(s.ch.to)}`;
    } else if (RP && RP.out.find(o => o.sl.key === sl.key && o.hit)) {
      const o = RP.out.find(o => o.sl.key === sl.key);
      if (monthly) { d = RP.trades.filter(x => x.key === sl.key && !x.cashOnly).reduce((a, x) => a + x.amt, 0); why = `每月檢查：偏離 ${spct(o.dev)}，超出容許範圍`; }
      else why = `偏離 ${spct(o.dev)}，等每月第一個交易日再調`;
    } else if (H && sl.stateNow === 0 && cur > 3000) { d = -cur; why = "訊號是空手，但你還有持股"; }
    else why = sl.kind === "hold" ? "長抱，照原本持有" : `${stateName(sl.stateNow)}，沒有新訊號`;
    if (Math.abs(d) < Math.max(3000, tgt * 0.02)) d = 0;
    const sh = d ? Math.floor(Math.abs(toShares(sl, Math.abs(d)) || 0)) : 0;
    if (d > 0) { if (us) usBuy += d; else twBuy += d; } else if (d < 0) { if (us) usSell -= d; else twSell -= d; }
    const shTxt = !sh ? "" : us ? `${fmt(sh)} 股` : sh >= 1000 ? `${Math.floor(sh / 1000)} 張${sh % 1000 ? ` ＋ 零股 ${sh % 1000} 股` : ""}` : `零股 ${sh} 股`;
    rows.push(`<tr><td><b>${esc(SHORT[sl.key] || sl.name)}</b><div class="muted small">${esc(why)}</div></td>
      <td><span class="chip ${d > 0 ? "long" : d < 0 ? "flat" : ""}" style="white-space:nowrap">${d > 0 ? "買進" : d < 0 ? "賣出" : "不動"}</span></td>
      <td class="num r" style="white-space:nowrap">${d ? `<b>${wan(Math.abs(d))}</b>` : "—"}</td>
      <td class="num small">${shTxt ? `${shTxt}<div class="muted">@ ${fmt(P.p, 2)}${P.ccy === "美元" ? " 美元" : ""}</div>` : "—"}</td>
      <td class="small">${d ? (us ? `元大複委託，${md(T)} 白天預約、晚上成交` : `元大證券，${md(T)} 9:00 開盤`) : ""}</td></tr>`);
  }
  const any = twBuy + usBuy + twSell + usSell > 0;
  const money = [];
  if (twBuy) money.push(`台股要買 <b class="num">${wan(twBuy)}</b>：下單前元大交割帳戶要有這筆錢（T+2 扣款）`);
  if (usBuy) money.push(`複委託要買 <b class="num">${wan(usBuy)}</b>：台幣扣款，帳戶多留 1%（約 <b class="num">${wan(usBuy * 1.01)}</b>）`);
  if (H && twBuy > (H.v.cash || 0) * 1.02 + twSell) money.push(`<span class="neg">⚠ 你記錄的台幣現金只有 ${wan(H.v.cash || 0)}，不夠買 ${wan(twBuy)}；先買得起的部分，詳細看下面「今天要做什麼」</span>`);
  if (twSell || usSell) money.push(`賣出約 <b class="num">${wan(twSell + usSell)}</b>：台股 T+2、複委託約 T+2～T+3 錢才進帳`);
  return `<div class="card" style="margin-top:12px;border:2px solid ${any ? "var(--neg, #c33)" : "var(--line)"}">
    <h3>📋 下一個交易日 ${md(T)} 要下的單</h3>
    <div class="small">${any ? "照下面金額下單。股數是用最新收盤價估的，開盤價不同時以<b>金額</b>為準。" : "<b>全部不用動。</b>"}${monthly ? " 這天是<b>每月第一個交易日</b>，有做偏離檢查。" : ""}</div>
    <div class="tw" style="margin-top:8px"><table class="tbl small"><tr><th>部位</th><th>動作</th><th class="r">金額（台幣）</th><th class="r">約幾股</th><th>在哪下單</th></tr>${rows.join("")}</table></div>
    ${money.length ? `<div class="small" style="margin-top:8px">${money.join("<br>")}</div>` : ""}
    <div class="muted small" style="margin-top:6px">金額依據：${esc(C.from)}，總資金 ${wan(C.total)}${C.init && pnl631() ? `；00631L 這個部位已實現 ${pnl631() > 0 ? "+" : "−"}${wan(Math.abs(pnl631()))}，所以 00631L 用 ${wan(slMoney(sls.find(x => x.key === "TW50h") || { key: "", w: 0 }, C.total, C))} 算` : ""}。${H ? "" : "還沒填持股，所以只算「訊號要變動的部分」；到「主角」頁填持股，就會改成「目標 − 你現在有的」。"}下完單到總覽的訊號橫幅按「我已經下單了」。</div></div>`;
}

// 總覽最上面：初始投入總金額（所有部位、下單金額、計劃書、提領頁的本金都跟它）
function capCard(sls, C, H) {
  const v = +LS.get("cap", 0) || 6_000_000, force = LS.get("cap_force", true) !== false, pl = pnl631();
  const CI = { init: C ? !!C.init : true }, m = sl => slMoney(sl, v, CI);
  const rows = sls.map(sl => `<tr><td>${esc(SHORT[sl.key] || sl.name)}</td><td class="r num">${Math.round(sl.w * 100)}%</td><td class="r num"><b>${wan(m(sl))}</b>${sl.key === "TW50h" && CI.init && pl ? `<div class="muted">${wan(v * sl.w)} ${pl > 0 ? "+" : "−"} ${wan(Math.abs(pl))}</div>` : ""}</td><td class="r num">${wan(m(sl) * sl.stateNow)}</td><td class="small">${sl.kind === "hold" ? "長抱" : stateName(sl.stateNow) + (sl.stateNow < 1 ? `，其餘 ${wan(m(sl) * (1 - sl.stateNow))} 留現金等訊號` : "")}</td></tr>`).join("");
  return `<div class="card" style="margin-top:12px"><h3>💰 初始投入總金額</h3>
    <form id="cap-home" class="row" style="gap:8px;align-items:flex-end;flex-wrap:wrap">
      <label class="f" style="min-width:0">台幣<input name="cap" type="number" inputmode="numeric" step="10000" min="0" value="${v}" style="max-width:12em"></label>
      <label class="f" style="min-width:0">00631L 已實現賺賠（賠填負數）<input name="pnl" type="number" inputmode="numeric" step="1000" value="${pl || 0}" style="max-width:10em"></label>
      <button class="btn sm" type="submit">套用</button><span class="muted small">＝ ${wan(v)}${pl ? `；00631L 部位 ${wan(m(sls.find(x => x.key === "TW50h") || { key: "", w: 0 }))}` : ""}</span></form>
    <div class="muted small" style="margin-top:4px">00631L 已實現賺賠：從上次「月初調比例」到現在，00631L 進出場<b>已經賣掉的</b>賺賠加起來（例如前兩次共賠 17 萬就填 -170000）。下單金額會用「分到的錢 ＋ 這個數字」算：賠了下次就少下一點、賺了就多下一點。每個月第一個交易日調完比例後，改回 0。</div>
    <div class="tw" style="margin-top:8px"><table class="tbl small"><tr><th>部位</th><th class="r">比例</th><th class="r">分到的錢</th><th class="r">現在該投入</th><th>狀態</th></tr>${rows}</table></div>
    <div class="muted small" style="margin-top:6px">改了按「套用」：下面的下單金額、「主角」頁、計劃書、提領頁的本金都會跟著變。
      ${H ? (force ? `目前用這個金額算。<a href="#" id="cap-use-hold">改用你填的持股市值（${wan(H.v.total)}）算</a>` : `目前用你填的持股市值 ${wan(H.v.total)} 算。<a href="#" id="cap-use-init">改回用初始投入總金額算</a>`) : ""}</div></div>`;
}
function bindCapCard() {
  const f = $("#cap-home"); if (!f) return;
  f.addEventListener("submit", e => { e.preventDefault(); const v = Math.round(+new FormData(f).get("cap") || 0); if (!(v > 0)) return;
    LS.set("pnl631", Math.round(+new FormData(f).get("pnl") || 0)); LS.set("cap", v); LS.set("cap_force", true); LS.set("pk_cap", v); LS.set("wd2", { ...(LS.get("wd2", {}) || {}), cap: v }); LS.set("calc", { ...(LS.get("calc", {}) || {}), cap: v }); renderHome(); });
  const a = $("#cap-use-hold"); if (a) a.addEventListener("click", e => { e.preventDefault(); LS.set("cap_force", false); renderHome(); });
  const b = $("#cap-use-init"); if (b) b.addEventListener("click", e => { e.preventDefault(); LS.set("cap_force", true); renderHome(); });
}
/* ---------------- 總覽 ---------------- */
function renderHome() {
  const el = $("#p-home");
  if (!B || B.error) { el.innerHTML = `<div class="banner bad big"><div class="t">${esc(MAIN)}算不出來</div>${esc(B && B.error)}。請先到元大 App 看收盤價，對照「說明」頁的規則。</div>`; return; }
  const sls = sleevesNow();
  const C = capital(); const H = holdings();
  const sig = newSignals(sls);
  const st = staleList();
  let h = fallbackBanner() + signalCard(sls);
  h += wd7Banner();
  h += capCard(sls, C, H) + nextOrdersCard(sls, C, H, sig);
  // 1) 新訊號：大橫幅（依持股算要買賣多少）
  for (const s of sig) {
    const a = actionText(s.sl, s.ch.from, s.ch.to, C.total);
    if (H) {                                   // 有持股／交易紀錄：用「目標 − 你現在已有的」算還要買賣多少（分批買過的會扣掉）
      const tgt = slMoney(s.sl, C.total, C) * s.ch.to, cur = H.v[s.sl.key] || 0, d = tgt - cur;
      a.amt = Math.abs(d); a.sh = toShares(s.sl, Math.abs(d)); a.rem = { tgt, cur, d };
      if (Math.abs(d) < Math.max(3000, tgt * 0.02)) a.what = `已經到位，不用再${d > 0 ? "買" : "賣"}`;
      else a.what = `${d > 0 ? "買進" : "賣出"} ${a.P.sym}`;
    }
    h += `<div class="banner ${s.acked ? "info" : "bad"} big">
      <div class="t">${s.acked ? "✓ 已處理：" : "🔔 進出場訊號："}${esc(SHORT[s.sl.key])} ${esc(stateName(s.ch.from))} → ${esc(stateName(s.ch.to))}</div>
      <div>${esc(s.ch.date)} 收盤${s.ch.manual ? "（用你手動輸入的價格算的）" : ""}：${esc(whyNow(s.sl))}</div>
      <div class="order" style="margin-top:8px">${esc(a.when)}：${esc(a.what)}</div>
      ${a.rem ? `<div>目標 <b class="num">${wan(a.rem.tgt)}</b>，你現在有 <b class="num">${wan(a.rem.cur)}</b>（照你的紀錄）→ 還要${a.rem.d >= 0 ? "買" : "賣"}：</div>` : ""}
      <div>金額約 <b class="num">${wan(a.amt)}</b> 台幣${a.sh ? `，約 <b class="num">${fmt(a.sh)}</b> 股（以 ${esc(a.P.sym)} ${fmt(a.P.p, 2)} ${a.P.ccy} 估）` : ""}，帳戶：${esc(s.sl.acct)}。依據：${esc(C.from)}。</div>
      <div class="row" style="margin-top:10px"><a class="btn sm" href="#tmg">看細節和計算</a>${s.acked ? "" : `<button class="btn sm ghost" data-ack="${esc(s.id)}">我已經下單了</button>`}</div></div>`;
  }
  // 2) 資料抓不到
  if (st.list.length || st.missed >= 2) {
    h += `<div class="banner warn"><b>⚠ 資料有缺</b>：${st.list.map(x => `${esc(SYMN[x.k] || x.k)}（${x.miss.length ? `漏 ${x.miss.join("、")}` : x.behind ? "落後一天" : `最後 ${esc(x.last || "無")}`}）`).join("、")}${st.missed >= 2 ? `${st.list.length ? "；" : ""}自動更新已經 ${fmt(st.runAge)} 小時沒跑了（漏了 ${st.missed} 次排程）` : ""}。
      訊號可能不準。請到元大 App 查收盤價，到「主角」頁最下面的「手動補資料」填上，網頁會幫你重算。</div>`;
  }
  // 2b) 偵測到分割
  for (const k of ["00631L", "0050"]) {
    const sp = ((LIVE.status[k] || {}).splits || []).filter(x => daysBetween(x.date, today()) <= 14);
    for (const x of sp) h += `<div class="banner info">✂️ <b>${esc(k)} 在 ${esc(x.date)} 分割（約 1 拆 ${fmt(x.ratio, 1)}）</b>：網頁已經自動把以前的價格調成新基準，訊號不受影響。你手上的股數會變多、價格變低，總金額不變；之後下單照網頁的新股數。</div>`;
  }
  // 3) 接近觸發
  const near = sls.map(s => ({ s, t: nearInfo(s) })).filter(x => x.t);
  for (const x of near) h += `<div class="banner warn">⏳ <b>接近訊號</b>：${esc(x.t)}。今天收盤後再來看。</div>`;
  // 4) 月初調整、一月提領
  const t = today(); const mo = +t.slice(5, 7); const dd = +t.slice(8, 10);
  const oo = orders(sls, C.total, H);
  const bandHit = H ? oo.filter(o => !o.ph && o.sl.stateNow > 0 && o.tgt > 0 && Math.abs(o.cur / o.tgt - 1) > (o.sl.band || 0.1)) : [];
  void bandHit;
  if (mo === 1) h += `<div class="banner info">💰 <b>一月是領錢月</b>：到「提領」頁看今年可以領多少、從哪一腳拿。</div>`;
  h += planCard(sls, C, H, sig, "home");
  { const mp = LS.get("myplan", null); if (mp && PLANS[mp]) { const { y } = planYear(); const stg = PLANS[mp].stages.find(x => y >= x[1] && y <= x[2] && x[1] > 0);
    h += `<div class="banner info small" style="margin-top:12px">📘 你的計劃：<b>${PLANS[mp].star ? "⭐ " : ""}${mp === "PK" ? "" : esc(mp) + " "}${esc(PLANS[mp].title)}</b>，現在是第 ${y || 0} 年${stg ? `：<b>${esc(stg[3])}</b>` : "（還沒開始）"}。到「<a href="#plan">計劃書</a>」看這個階段要做什麼。</div>`; } }

  // 最新價格
  const PX = [["00631L", "00631L", "元"], ["GLDM", "GLDM 黃金", "美元"], ["2330", "台積電", "元"], ["QQQ", "QQQ", "美元"]];
  h += `<div class="card" style="margin-bottom:12px"><div class="row small" style="gap:6px 18px">${PX.filter(x => LIVE.px[x[0]]).map(([k, n, u]) => { const q = LIVE.px[k]; const man = lastFill(k, q.d); return `<span>${esc(n)} <b class="num">${fmt(px(k), 2)}</b> ${man ? "" : `<span class="num ${q.chg >= 0 ? "pos" : "neg"}">${spct(q.chg)}</span> `}<span class="muted">${esc(man ? man.d.slice(5) + " 你補的" : q.d.slice(5))}</span></span>`; }).join("")}<span>美元 <b class="num">${fmt(fx(), 2)}</b></span></div></div>`;
  // 狀態卡
  h += `<div class="grid g4">` + sls.map(sl => {
    const P = priceOf(sl);
    return `<a class="card sl ${sl.key}" href="#tmg" style="text-decoration:none;color:inherit">
      <div class="row"><b>${esc(SHORT[sl.key])}</b><span class="muted small">${pct(sl.w, 0)}</span><span class="sp"></span><span class="chip ${stateCls(sl.stateNow)}">${stateName(sl.stateNow)}</span></div>
      <div class="muted small" style="margin-top:6px">${esc(sl.name)}</div>
      <div style="margin-top:6px">${esc(P.sym)} <b class="num">${fmt(P.p, 2)}</b> ${P.ccy}</div>
      <div class="small" style="margin-top:6px">${esc(sl.kind === "hold" ? "長抱，不看訊號" : whyNow(sl).split("→")[1] || "")}</div></a>`;
  }).join("") + `</div>`;

  // 紙上模擬摘要
  const yr = mainYears()[+t.slice(0, 4)] ?? (B.years.find(y => y[0] === +t.slice(0, 4)) || [0, null])[1];
  h += `<div class="grid g4" style="margin-top:12px">
    <div class="card kpi"><div class="l">計算用的資金</div><div class="v num">${wan(C.total)}</div><div class="muted small">${esc(C.from)}</div></div>
    <div class="card kpi"><div class="l">照規則今年報酬</div><div class="v num ${yr >= 0 ? "pos" : "neg"}">${spct(yr)}</div><div class="muted small">1/1 起（回測接紙上模擬）；紙上模擬從 ${esc(B.start)} 起 ${spct(B.eq.at(-1)[1] / B.eq[0][1] - 1)}</div></div>
    <div class="card kpi"><div class="l">離高點回撤（紙上）</div><div class="v num ${B.dd > 0.15 ? "neg" : ""}">${pct(-B.dd)}</div><div class="muted small">20 年回測最大 ${pct(-(pool(MAIN_POOL) || pool("jg") || { stats: { full: {} } }).stats.full.mdd)}</div></div>
    <div class="card kpi"><div class="l">美元匯率</div><div class="v num">${fmt(fx(), 2)}</div><div class="muted small">${esc(LIVE.status.FX ? LIVE.status.FX.last : "")}</div></div></div>`;
  h += compareCard("home");
  el.innerHTML = h;
  bindWd7Banner();
  el.querySelectorAll("[data-ack]").forEach(b => b.addEventListener("click", () => { const a = LS.get("ack", {}); a[b.dataset.ack] = 1; LS.set("ack", a); renderHome(); }));
  bindCapCard();
  bindPlan(renderHome);
  $("#b-home").hidden = !sig.some(s => !s.acked);
  drawCompare("home");
}

/* ---------------- 主角（主頁）：現在是積電穩金進取 ---------------- */
function renderTmg() {
  const el = $("#p-tmg");
  if (!B || B.error) { el.innerHTML = `<div class="banner bad">資料不足，算不出來。</div>`; return; }
  const sls = sleevesNow(); const C = capital(); const H = holdings();
  const st = staleList();
  const hv = LS.get("hold", {}) || {};
  let h = fallbackBanner() + `<h2>主角：${esc(MAIN)}</h2><div class="muted small" style="margin:-6px 0 10px">${esc(B.desc)}${B.key === MAIN_KEY && pool(MAIN_POOL) ? `｜20 年回測年化 ${pct(pool(MAIN_POOL).stats.full.cagr)}、最大回撤 ${pct(pool(MAIN_POOL).stats.full.mdd)}｜排行榜第 3 名、五關 10 分` : ""}</div>`;
  h += planCard(sls, C, H, newSignals(sls), "tmg");
  if (st.list.length) h += `<div class="banner warn"><b>⚠ 資料有缺：</b>${st.list.map(x => `${esc(SYMN[x.k] || x.k)}（${x.miss.length ? `漏 ${x.miss.join("、")}` : x.behind ? "落後一天" : `最後 ${esc(x.last || "無")}`}）`).join("、")}。
    自動更新還會再試；急的話請到元大 App 查收盤價，填在下面「<a href="#tmg" onclick="setTimeout(()=>document.getElementById('data-card').scrollIntoView(),50)">手動補資料</a>」，網頁會用一樣的規則幫你算。</div>`;
  h += systemCard(sls, C);
  // 子策略卡
  h += `<div class="grid g2">` + sls.map(sl => sleeveCard(sl, C, H)).join("") + `</div>`;
  h += switchCard(sls, C, H);
  h += opsCard(sls);
  // 下單清單
  const oo = orders(sls, C.total, H);
  h += `<div class="card" style="margin-top:12px"><h3>照現在的訊號，每一腳應該放多少</h3>
    <div class="muted small">資金：<b>${wan(C.total)}</b>（${esc(C.from)}）。目標＝資金 × 權重 × 部位（持有 1、半倉 0.5、空手 0）；空手那份放現金（台幣活存或美元）。</div>
    <div class="tw"><table class="tbl" style="margin-top:8px"><tr><th>標的</th><th class="r">目標</th><th class="r">你現在</th><th class="r">差額</th><th>要做的事</th></tr>
    ${oo.map(o => {
      const sl = o.sl; const P = o.ph ? { p: px("0050"), ccy: "元", sym: "0050" } : priceOf(sl);
      const sh = o.diff != null && P.p ? Math.abs(o.diff) / (P.p * (P.ccy === "美元" ? fx() : 1)) : null;
      const band = sl.band || 0.1;
      let todo = "—";
      if (o.diff != null) {
        const big = o.tgt === 0 ? o.cur > 1000 : Math.abs(o.diff) > band * o.tgt || (o.cur < 1000 && o.tgt > 0);
        todo = !big ? "不用動（在門檻內）" : `${o.diff > 0 ? "買" : "賣"} 約 ${fmt(sh)} 股 ${esc(P.sym)}（${wan(Math.abs(o.diff))}）`;
      }
      return `<tr><td>${esc(o.ph ? "0050 暫放" : SHORT[sl.key])}</td><td class="r num">${wan(o.tgt)}</td><td class="r num">${o.cur == null ? "—" : wan(o.cur)}</td><td class="r num">${o.diff == null ? "—" : wan(o.diff)}</td><td>${todo}</td></tr>`;
    }).join("")}
    <tr><td>現金（台幣＋美元）</td><td class="r num">${wan(C.total - oo.reduce((a, o) => a + o.tgt, 0))}</td><td class="r num">${H ? wan(H.v.cash) : "—"}</td><td></td><td class="muted small">00631L 空手／半倉時沒買的錢</td></tr></table></div>
    <div class="note muted small">平常只有 00631L <b>訊號改變</b>才動；比例偏離只在<b>每月第一個交易日</b>檢查，00631L 偏離超過 8%、黃金／台積電／QQQ 超過 15% 才調。00631L 空手或半倉時，沒買的那份留現金，不要拿去補其他部位。</div></div>`;

  // 我的持股
  h += `<div class="card" style="margin-top:12px"><h3>我的持股（只存在這台裝置）</h3>${journal().length ? `<div class="banner info small">你已經有交易紀錄，持股和現金改用<b>下面的交易紀錄</b>自動算，這裡填的不會用到。</div>` : ""}
    <div class="muted small">填股數就好，市值用最新收盤價和匯率算。填了以後，總覽的下單金額會照你的真實資金算。</div>
    <form id="hold-f" class="grid g3" style="margin-top:8px">
      <label class="f">00631L 股數<input name="tw" type="number" inputmode="decimal" value="${hv.tw ?? ""}"></label>
      <label class="f">GLDM 股數<input name="gd" type="number" inputmode="decimal" value="${hv.gd ?? ""}"></label>
      <label class="f">QQQ（或 QQQM 換算成 QQQ）股數<input name="qq" type="number" inputmode="decimal" value="${hv.qq ?? ""}"></label>
      <label class="f">台積電 2330 股數（零股也算）<input name="ts" type="number" inputmode="decimal" value="${hv.ts ?? ""}"></label>
      <label class="f">0050 股數（舊的穩金組合還沒賣完才填）<input name="t50" type="number" inputmode="decimal" value="${hv.t50 ?? hv.ph ?? ""}"></label>
      <label class="f">台幣現金（給這個組合用的）<input name="twd" type="number" inputmode="decimal" value="${hv.twd ?? ""}"></label>
      <label class="f">美元現金<input name="usd" type="number" inputmode="decimal" value="${hv.usd ?? ""}"></label>
      <label class="f">TQQQ 股數（舊的台美金三腳還沒賣完才填）<input name="tq" type="number" inputmode="decimal" value="${hv.tq ?? ""}"></label>
      <div class="row"><button type="submit">存起來</button><button type="button" class="btn ghost" id="hold-clear">清除</button></div>
    </form>
    ${H ? `<div class="small" style="margin-top:6px">目前市值：${[["TW50h", "00631L"], ["GOLD", "黃金"], ["TSMCh", "台積電"], ["QQQh", "QQQ"], ["T50h", "0050"], ["TQQQ200", "TQQQ"]].filter(([k]) => KEYS.includes(k) || (H.v[k] || 0) > 0).map(([k, n]) => `${n} ${wan(H.v[k])}`).join("、")}、現金 ${wan(H.v.cash)}，合計 <b>${wan(H.v.total)}</b></div>` : ""}${H && H.v.TQQQ200 > 1000 ? `<div class="banner warn small" style="margin-top:6px">你還有 TQQQ ${wan(H.v.TQQQ200)}：${esc(MAIN)}沒有 TQQQ。換過來時賣掉 TQQQ，錢拿去補 QQQ 和其他部位的差額（看上面的表）。它已經算進總資產。</div>` : ""}</div>`;

  h += journalCard(sls, C, H);
  h += emergencyCard(C);
  h += dataCard();

  // 圖和歷史
  h += compareCard("tmg");
  h += `<div class="card" style="margin-top:12px"><h3>紙上模擬（${esc(B.start)} 起，每 1 元；每天收盤後自動更新）</h3><div class="chart"><canvas id="c-tmg"></canvas></div>
    <div class="row small muted"><span>年化 ${pct(B.cagr)}</span><span>最大回撤 ${pct(B.mdd)}</span><span>年度：${B.years.map(y => `${y[0]} ${spct(y[1], 0)}`).join("、")}</span></div></div>`;
  h += `<div class="card" style="margin-top:12px"><h3>最近的進出場紀錄（紙上）</h3><div class="tw"><table class="tbl"><tr><th>日期（收盤）</th><th>哪一腳</th><th>變化</th></tr>
    ${B.moves.slice().reverse().slice(0, 30).map(m => `<tr><td class="num">${esc(m.d)}</td><td>${esc(m.j === "ALL" ? "全部" : SHORT[m.j] || m.j)}</td><td>${m.t ? esc(m.t) : `${stateName(m.from)} → ${stateName(m.to)}`}</td></tr>`).join("")}</table></div>
    <div class="muted small">訊號用當天收盤價算，<b>下一個交易日開盤</b>才下單。</div></div>`;
  el.innerHTML = h;
  $("#hold-f").addEventListener("submit", e => { e.preventDefault(); const f = new FormData(e.target); const o = {}; for (const [k, v] of f) o[k] = v === "" ? 0 : +v; LS.set("hold", o); renderTmg(); });
  $("#hold-clear").addEventListener("click", () => { LS.set("hold", null); renderTmg(); });
  bindDataCard(renderTmg);
  bindJournal();
  bindPlan(renderTmg);
  { const b = $("#sw-done"); if (b) b.addEventListener("click", () => { LS.set("switched_" + MAIN_KEY, today()); renderTmg(); }); }
  lineChart("c-tmg", [{ label: MAIN + "（紙上）", data: B.eq.map(x => ({ x: x[0], y: x[1] })), color: cssVar("--gold") }].concat(OLD && !OLD.error && OLD !== B ? [{ label: "穩金組合（紙上）", data: OLD.eq.map(x => ({ x: x[0], y: x[1] })), color: cssVar("--pos") }] : []).concat(TMG && !TMG.error ? [{ label: "台美金三腳（紙上）", data: TMG.eq.map(x => ({ x: x[0], y: x[1] })), color: cssVar("--us") }] : []), false);
  drawCompare("tmg");
}

function fallbackBanner() {
  const K = LIVE.combos.find(c => c.key === MAIN_KEY);
  return B && B.key !== MAIN_KEY ? `<div class="banner warn"><b>⚠ 主角「積電穩金進取」今天的資料不夠，算不出來</b>（${esc(K && K.error || "沒有資料")}），這一頁暫時顯示原本的穩金組合。00631L 的訊號兩個組合一樣，照常看；台積電、黃金、QQQ 是長抱，不受影響。自動更新抓到資料後就會恢復。</div>` : "";
}
// 交易系統一頁看懂：主角的全部規則（哪個部位看訊號、00631L 全倉／半倉／空手怎麼轉換、現在在哪一格、下一步、每月和一月做什麼）
function systemCard(sls, C) {
  const T = C.total > 0 ? C.total : 0, M = v => (T ? wan(T * v) : "—");
  const tw = sls.find(x => x.key === "TW50h"); if (!tw) return "";
  const w = tw.w, lv = tw.lvNow, e = tw.stateNow, hold = sls.filter(x => x.key !== "TW50h");
  const rows = sls.map(sl => `<tr><td><b>${esc(SHORT[sl.key])}</b></td><td class="r num">${pct(sl.w, 0)}</td><td class="r num">${M(sl.w)}</td>
    <td>${sl.key === "TW50h" ? `<b>唯一看訊號的</b>：全倉／半倉／空手（下面那張表）` : `買了一直抱著，不看訊號；月初比例跑出 ${pct(sl.w * (1 - sl.band), 1)}–${pct(sl.w * (1 + sl.band), 1)} 才調回 ${pct(sl.w, 0)}`}</td></tr>`).join("");
  const st = (name, cls, cond, act, v) => `<tr><td style="white-space:nowrap"><span class="chip ${cls}">${name}</span></td><td>${cond}</td><td><b>${act}</b></td><td class="r num">${v === 0 ? "0" : pct(w * v, 1)}<br><span class="muted">${M(w * v)}</span></td></tr>`;
  // 現在在哪一格、下一步
  let now = "";
  if (lv) {
    const dd = lv.dd, ddTxt = `離 60 日高點 <b class="num ${dd <= -0.15 ? "neg" : ""}">${spct(dd)}</b>`, maTxt = `20 日線 <b class="num">${fmt(lv.ma20, 2)}</b>（收盤 ${fmt(lv.c, 2)}，${lv.gap20 >= 0 ? "在線上" : "在線下"} ${spct(lv.gap20)}）`;
    const next = e >= 1 ? `收盤跌到 <b class="num">${fmt(lv.stop, 2)}</b> 以下（60 日高 −15%）：還在 20 日線上 → <b>減成半倉</b>，同時跌破 20 日線 → <b>全出</b>。只是跌破 20 日線不會動。`
      : e > 0 ? `收盤<b>跌破 20 日線</b>（約 <b class="num">${fmt(lv.ma20, 2)}</b>）→ <b>全出</b>；離高點回到 −15% 以內（收盤高於 <b class="num">${fmt(lv.stop, 2)}</b>）→ <b>補成全倉</b>。`
      : `收盤<b>站上 20 日線</b>（約 <b class="num">${fmt(lv.ma20, 2)}</b>）→ 隔天開盤買進：${dd < -0.15 ? `現在離高點還在 −15% 以下，所以先買<b>半倉</b>，等回到 −15% 以內再補滿` : `離高點在 −15% 以內，所以買<b>全倉</b>`}。`;
    now = `<div class="banner info small" style="margin-top:10px"><b>現在：00631L ${stateName(e)}</b>｜${ddTxt}｜${maTxt}<br>下一步：${next}</div>`;
  }
  const ex = `<ol class="rules small">
    <li><b>全倉</b>（${M(w)}）。大跌一段，收盤離 60 日高點超過 −15%，但還在 20 日線上 → 隔天開盤<b>賣一半</b>（約 ${M(w / 2)}），錢留在台幣交割帳戶。</li>
    <li><b>半倉</b>。繼續跌、收盤跌破 20 日線 → 隔天開盤<b>全賣</b>（再賣約 ${M(w / 2)}），整個部位（${M(w)}）都是現金，空手。</li>
    <li><b>空手</b>。反彈、收盤站上 20 日線，但離高點還在 −15% 以下 → 隔天開盤<b>先買半倉</b>（約 ${M(w / 2)}）。</li>
    <li><b>半倉</b>。回升到離高點 −15% 以內 → 隔天開盤<b>補成全倉</b>（再買約 ${M(w / 2)}）。回到第 1 步。</li></ol>`;
  return `<div class="card" style="margin-top:12px"><h3>交易系統：一頁看懂（${esc(MAIN)}）</h3>
    <div class="small">${hold.map(x => esc(SHORT[x.key])).join("、")} <b>買了就一直抱著</b>；只有 <b>00631L（${pct(w, 0)}）</b>看訊號，而且它有<b>三種狀態</b>：全倉、半倉、空手。半倉不是「分批買」，是規則的一部分：跌太深但還沒轉弱，先減一半；走強但還沒收復，先買一半。</div>
    <div class="tw"><table class="tbl small" style="margin-top:8px"><tr><th>部位</th><th class="r">比例</th><th class="r" style="white-space:nowrap">${T ? "目標金額" : ""}</th><th>怎麼做</th></tr>${rows}</table></div>
    <h4 style="margin:12px 0 4px">00631L 的全倉／半倉／空手</h4>
    <div class="muted small">兩個條件：<b>回撤</b>＝收盤 ÷ 最近 60 個交易日最高收盤 − 1（跌超過 15% 叫「深回撤」）；<b>20 日線</b>＝最近 20 天收盤平均。都用還原價，收盤後（14:30 以後）判斷，隔天開盤才下單。</div>
    <div class="tw"><table class="tbl small" style="margin-top:6px"><tr><th>現在</th><th>收盤時的狀況</th><th>做什麼</th><th class="r">00631L 占總資金</th></tr>
      ${st("空手", "flat", "站上 20 日線，離 60 日高點跌幅在 15% 以內", "買進全倉", 1)}
      ${st("空手", "flat", "站上 20 日線，但離高點仍跌超過 15%", "買進半倉", .5)}
      ${st("空手", "flat", "沒站上 20 日線", "不動，繼續空手", 0)}
      ${st("全倉", "long", "沒有跌超過 15%", "不動（只跌破 20 日線<b>不會</b>出場）", 1)}
      ${st("全倉", "long", "離高點跌超過 15%，還在 20 日線上", "賣一半 → 半倉", .5)}
      ${st("全倉", "long", "離高點跌超過 15%，且跌破 20 日線", "全賣 → 空手", 0)}
      ${st("半倉", "half", "還在 20 日線上，離高點仍跌超過 15%", "不動，維持半倉", .5)}
      ${st("半倉", "half", "離高點回到 15% 以內", "買到全倉", 1)}
      ${st("半倉", "half", "跌破 20 日線", "全賣 → 空手", 0)}</table></div>
    ${now}
    <h4 style="margin:12px 0 4px">一輪大跌通常這樣走（金額照你現在的總資金算）</h4>${ex}
    <ul class="rules small"><li><b>賣出和買進的錢</b>：賣掉的錢留在台幣交割帳戶，只用來等 00631L 再進場，<b>不要拿去買其他部位</b>。</li>
      <li><b>每月第一個交易日</b>：只檢查比例。哪個部位跑出上表的範圍（00631L 容許 ±${pct(tw.band, 0)}、其他容許 ±${pct(hold[0] ? hold[0].band : .15, 0)}，都是相對目標），就只調那個回目標；都在範圍內就什麼都不做。</li>
      <li><b>每年一月</b>：領錢月，照「提領」頁的規則；領錢時優先從超出比例最多的部位拿，不要動 00631L 等進場的現金。</li>
      <li><b>其他日子</b>：什麼都不用做。總覽出現紅色橫幅（只有 00631L 會有）才動。</li>
      <li class="muted">邊界情況：半倉時，如果同一天「離高點回到 −15% 以內」又「跌破 20 日線」，結果可能是全出或全倉，要看前一天的內部狀態（很少發生）。回測和網頁用同一套程式，以總覽顯示的狀態為準。</li></ul></div>`;
}
// 怎麼操作：每個部位怎麼在元大下單（依組合的部位自動產生，換主角不用改）
function opsCard(sls, title = "怎麼操作（元大證券 App）") {
  const tsPx = px("2330");
  const box = sl => {
    const w = sl.w, lo = pct(w * (1 - sl.band), 1), hi = pct(w * (1 + sl.band), 1), W = pct(w, 0);
    if (sl.key === "TW50h") return `<div><b style="color:var(--tw)">00631L ${W}（台股帳戶）— 唯一要看訊號的</b><ol class="rules small">
      <li>訊號在<b>台股收盤後</b>（14:30）才確定，總覽出現紅色橫幅才動。</li>
      <li>隔天開盤前（8:30–9:00）下單：「下單 → 證券 → 00631L」，價格選<b>市價</b>或略高（買）／略低（賣）於前一天收盤的限價。</li>
      <li>股數照總覽寫的；不足 1 張（1,000 股）的部分用<b>盤中零股</b>下單。</li>
      <li>賣出的錢<b>留在台幣交割帳戶</b>，算是這個部位的現金，等下次進場訊號再買回 00631L，<b>不要拿去買其他部位</b>。</li>
      <li>月初檢查：00631L＋它等進場的現金，偏離 ${W} 超過 8% 才調。</li></ol></div>`;
    if (sl.key === "GOLD") return `<div><b style="color:var(--gold)">GLDM 黃金 ${W}（複委託）</b><ol class="rules small">
      <li>買進後一直抱著，不看訊號。</li>
      <li>只在<b>每月第一個交易日</b>檢查：偏離 ${W} 超過 15%（低於 ${lo} 或高於 ${hi}）才買賣回 ${W}。</li>
      <li>白天在 App「複委託」下<b>預約單</b>，晚上美股開盤成交；用台幣扣款就不用自己換美元。</li>
      <li>GLDM 費用 0.10%，比 GLD（0.40%）便宜，效果一樣。</li></ol></div>`;
    if (sl.key === "TSMCh") return `<div><b style="color:var(--ts)">台積電 2330 ${W}（台股帳戶）</b><ol class="rules small">
      <li>買進後<b>一直抱著</b>，不看均線、不看訊號；大跌時也不賣（大跌時月初調比例反而會補一點）。</li>
      <li>用台幣直接買，<b>T+2</b> 從交割帳戶扣款，不用換匯。</li>
      <li>1 張＝1,000 股${tsPx ? `（現在約 ${wan(tsPx * 1000)}）` : ""}；不足 1 張的部分用<b>盤中零股</b>（9:00–13:30，限價單，每分鐘撮合一次），價格掛前一天收盤或略高。</li>
      <li>每月第一個交易日檢查：偏離 ${W} 超過 15%（低於 ${lo} 或高於 ${hi}）才調回 ${W}。</li>
      <li>配息會進交割帳戶，算現金，月初調比例時一起用。</li>
      <li>00631L 裡面大約一半也是台積電；00631L 持有時，你實際押在台積電上約 5 成，<b>不要再額外加買台積電</b>。</li></ol></div>`;
    if (sl.key === "QQQh") return `<div><b style="color:var(--us)">QQQ ${W}（複委託）</b><ol class="rules small">
      <li>買進後一直抱著，不看 200 日線、不看訊號。</li>
      <li>也可以買 <b>QQQM</b>（同一個指數、費用較低），網頁用 QQQ 的價格算，金額照抄就好。</li>
      <li>每月第一個交易日檢查：偏離 ${W} 超過 15%（低於 ${lo} 或高於 ${hi}）才調。金額小，可以用複委託的「零股／定額」買。</li>
      <li>白天下<b>預約單</b>，晚上美股開盤成交。</li></ol></div>`;
    if (sl.key === "T50h") return `<div><b style="color:var(--pos)">0050 ${W}（台股帳戶）</b><ol class="rules small">
      <li>買進後一直抱著。</li>
      <li>每月第一個交易日檢查：偏離 ${W} 超過 15%（低於 ${lo} 或高於 ${hi}）才調。金額小，用零股買就好。</li></ol></div>`;
    if (sl.key === "TQQQ200") return `<div><b style="color:var(--us)">TQQQ ${W}（複委託）</b><ol class="rules small">
      <li>看 QQQ：收盤站上 200 日線 → 隔天美股開盤買 TQQQ；跌破 → 隔天全賣，換美元現金。</li></ol></div>`;
    return "";
  };
  return `<div class="card" style="margin-top:12px"><h3>${esc(title)}</h3><div class="grid g2">${sls.map(box).join("")}</div>
    <div class="muted small">一般日子什麼都不用做。只有三種時候要動：① 總覽紅色訊號橫幅（只有 00631L 會有）② 每月第一個交易日偏離超過門檻 ③ 一月領錢。</div></div>`;
}
// 第一次換主角：把現在的持股一次調成主角的比例（不看門檻）
function switchCard(sls, C, H) {
  if (!H || !(C.total > 0)) return `<div class="card" style="margin-top:12px"><h3>第一次換成${esc(MAIN)}（一步一步）</h3><div class="small">先在下面「我的持股」填股數，或記交易紀錄，網頁就會算出要賣哪些、買哪些。</div></div>`;
  const T = C.total, trades = []; let off = 0;
  for (const sl of sls) {
    const P = priceOf(sl);
    if (sl.key === "TW50h") {
      const want = T * sl.w * sl.stateNow, d = want - (H.v.TW50h || 0);
      if (Math.abs(d) > Math.max(3000, T * .005)) trades.push({ key: "TW50h", sym: "00631L", amt: d, sh: toShares(sl, d) });
      off = Math.max(off, Math.abs((H.v.TW50h || 0) - want) / T);
    } else {
      const d = T * sl.w - (H.v[sl.key] || 0);
      if (Math.abs(d) > Math.max(3000, T * .005)) trades.push({ key: sl.key, sym: P.sym, amt: d, sh: toShares(sl, d) });
      off = Math.max(off, Math.abs(d) / T);
    }
  }
  for (const [k, sym, hk] of [["TQQQ200", "TQQQ", "tq"], ["T50h", "0050", "t50"], ["TSMCh", "2330", "ts"], ["QQQh", "QQQ", "qq"], ["GOLD", "GLDM", "gd"]])
    if (!sls.find(x => x.key === k) && (H.v[k] || 0) > 1000) { trades.push({ key: k, sym: `${sym}（不在${MAIN}裡，全部賣掉）`, amt: -H.v[k], sh: -(H.h[hk] || 0) }); off = 1; }
  const done = LS.get("switched_" + MAIN_KEY, null);
  if (!trades.length || off < .03) return `<div class="banner ok small" style="margin-top:12px">✓ 你的持股已經接近${esc(MAIN)}的比例，不用再一次調整；之後照「今天要做什麼」做就好。</div>`;
  const tw = sls.find(x => x.key === "TW50h");
  return `<details class="card" style="margin-top:12px" ${done ? "" : "open"}><summary><b>第一次換成${esc(MAIN)}：一步一步</b>${done ? `（你在 ${esc(done)} 按過已完成）` : ""}</summary>
    <div class="small" style="margin-top:6px">照現在總資產 <b>${wan(T)}</b>，一次調成目標比例（${sls.map(x => `${esc(SHORT[x.key])} ${pct(x.w, 0)}`).join("、")}）。${tw && tw.stateNow < 1 ? `00631L 現在是<b>${stateName(tw.stateNow)}</b>，所以它那份${tw.stateNow === 0 ? "全部" : "一半"}先留台幣現金，等進場訊號再買。` : ""}</div>
    <div class="tw"><table class="tbl small" style="margin-top:6px"><tr><th>標的</th><th class="r">要買（＋）／賣（−）</th><th class="r">約幾股</th></tr>${trades.map(t => `<tr><td>${esc(t.sym)}</td><td class="r num ${t.amt > 0 ? "pos" : "neg"}">${t.amt > 0 ? "+" : "−"}${wan(Math.abs(t.amt))}</td><td class="r num">${t.sh != null ? fmt(Math.abs(t.sh)) : "—"}</td></tr>`).join("")}</table></div>
    <b class="small">照這個順序做：</b>${tradeSteps(trades, "先賣、等錢進帳，再買。台積電和 00631L 用台幣、T+2；GLDM、QQQ 用複委託台幣扣款、T+1。不急：可以分 2–3 天做完，每做完一筆就記進交易紀錄。")}
    <div class="row" style="margin-top:8px"><button type="button" class="btn sm ghost" id="sw-done">我已經換完了</button></div></details>`;
}
function sleeveCard(sl, C, H) {
  const lv = sl.lvNow; const P = priceOf(sl);
  const tgt = slMoney(sl, C.total, C) * sl.stateNow;
  let rules = "", meter = "";
  if (sl.key === "TW50h") {
    rules = `<ul class="rules">
      <li><b>進場</b>：空手時，00631L 收盤<b>站上 20 日均線</b> → 隔天開盤買。離 60 日高點在 −15% 以內買<b>全倉</b>（${pct(sl.w, 0)} 的錢）；還比高點低超過 15%，先買<b>半倉</b>（${pct(sl.w / 2, 1)}），回到 −15% 以內再補滿。</li>
      <li>算法：<b>回撤</b> ＝ 收盤 ÷ 最近 60 個交易日最高收盤 − 1；<b>20 日線</b> ＝ 最近 20 天收盤平均。都用還原價。</li>
      <li><b>減半</b>：收盤比<b>最近 60 天最高收盤低超過 15%</b>，但還在 20 日線上 → 只留一半。</li>
      <li><b>出場</b>：收盤比 60 日高低超過 15%，<b>而且</b>跌破 20 日線 → 隔天開盤全賣。</li>
      <li>只是跌破 20 日線、沒有離高點 −15% → <b>不賣</b>。</li>
      <li><b>分割不影響訊號</b>：網頁用的是「還原價」（分割、配息都已經調整過，像 1 拆 22 之後，以前的價格也會一起除以 22），所以 20 日線、60 日高點都是同一個基準。萬一某個資料來源沒有調整，網頁會拿加權指數比對：00631L 某天跟加權指數×2 差超過 40%（漲跌停只有 ±20%，不可能），就判定是分割，自動把以前的價格調成新的基準，並在總覽提醒你。</li>
      <li>分割後你手上的股數會變多、價格變低，<b>總金額不變</b>。下單股數照網頁用最新價格算的就對了；手動補資料時，填 App 上看到的（分割後的）收盤價。</li>
      <li>為什麼不直接看加權指數？用台美金三腳回測比過：用 00631L 還原價年化 20.9%、最大回撤 28.5%；改用加權指數 2 倍走勢 19.7%、28.9%。00631L 追的是台灣 50，跟加權指數不完全一樣，所以訊號還是看 00631L 還原價最準，加權指數當參考。</li></ul>`;
    const lo = Math.min(lv.c, lv.ma20, lv.stop) * 0.97, hi = Math.max(lv.c, lv.ma20, lv.hi60) * 1.01;
    const X = v => ((v - lo) / (hi - lo) * 100).toFixed(1) + "%";
    meter = `<div class="meter"><b style="left:0;width:${X(lv.stop)};background:var(--neg)"></b><i style="left:${X(lv.ma20)};background:var(--us)" title="20 日線"></i><i style="left:${X(lv.stop)};background:var(--neg)" title="−15%"></i><i style="left:${X(lv.c)};background:var(--fg)" title="收盤"></i></div>
      <div class="small muted">黑＝收盤 ${fmt(lv.c, 2)}　藍＝20 日線 ${fmt(lv.ma20, 2)}　紅＝高點 −15% ${fmt(lv.stop, 2)}（60 日高 ${fmt(lv.hi60, 2)}）</div>
      ${sl.lv.twii ? `<div class="small" style="margin-top:4px">用<b>加權指數</b>看（參考）：加權指數 ${esc(sl.lv.twii.date.slice(5))} 收 <b class="num">${fmt(sl.lv.twii.c)}</b> 點。${sl.stateNow === 0.5 ? `明天收盤約低於 <b class="num">${fmt(sl.lv.twii.ma20)}</b> 點 → 00631L 會跌破 20 日線（＝全部出場）` : sl.stateNow >= 1 ? `明天收盤約低於 <b class="num">${fmt(sl.lv.twii.stop)}</b> 點 → 00631L 離高點 −15%（再跌破 20 日線約 ${fmt(sl.lv.twii.ma20)} 點就出場，沒跌破就減半）` : `明天收盤約高於 <b class="num">${fmt(sl.lv.twii.ma20)}</b> 點 → 00631L 會站上 20 日線（＝進場）`}。<span class="muted">00631L 每天約是台灣 50 的 2 倍漲跌，加權指數只是近似，最後以網頁算的 00631L 為準。</span></div>` : ""}`;
  } else if (sl.key === "TQQQ200") {
    rules = `<ul class="rules">
      <li><b>看 QQQ，不看 TQQQ</b>：QQQ 收盤<b>站上 200 日均線</b> → 隔天美股開盤買 TQQQ（25% 的錢）。</li>
      <li>QQQ 收盤<b>跌破 200 日均線</b> → 隔天開盤全賣，換成美元現金放著。</li>
      <li>美股夜盤、盤前盤後都不看，只看正式收盤。</li></ul>`;
    meter = `<div class="small">QQQ 收 <b class="num">${fmt(lv.c, 2)}</b>，200 日線 <b class="num">${fmt(lv.ma, 2)}</b>，差 <b class="num ${lv.gap >= 0 ? "pos" : "neg"}">${spct(lv.gap)}</b></div>`;
  } else {
    const lo_ = sl.w * (1 - sl.band), hi_ = sl.w * (1 + sl.band);
    const what = { GOLD: "買 <b>GLDM</b>（費用 0.10%，比 GLD 便宜）", QQQh: "買 <b>QQQ</b> 或 <b>QQQM</b>（同一個指數，QQQM 費用較低）", T50h: "買 <b>0050</b>（金額小，用零股）", TSMCh: "買 <b>台積電 2330</b>（台股帳戶，台幣 T+2；不足 1 張用盤中零股）" }[sl.key] || "";
    rules = `<ul class="rules"><li><b>一直抱著</b>，不看訊號。${what}。</li>
      <li>每月第一個交易日檢查：比例偏離目標 ${pct(sl.w, 0)} 超過 ${pct(sl.band, 0)}（低於 ${pct(lo_, 1)} 或高於 ${pct(hi_, 1)}）才調回 ${pct(sl.w, 0)}。</li><li>需要用錢時（一月提領）優先從超出比例最多的部位拿。</li></ul>`;
    if (H && C.total > 0) { const cw = (H.v[sl.key] || 0) / C.total; meter = `<div class="small">你現在占 <b class="num">${pct(cw, 1)}</b>（目標 ${pct(sl.w, 0)}，範圍 ${pct(lo_, 1)}–${pct(hi_, 1)}）${cw < lo_ || cw > hi_ ? ' <b class="neg">超出範圍，月初要調</b>' : " ✓"}</div>`; }
  }
  const qty = toShares(sl, tgt);
  return `<div class="card sl ${sl.key}">
    <div class="row"><h3 style="margin:0">${esc(SHORT[sl.key])}</h3><span class="muted small">權重 ${pct(sl.w, 0)}</span><span class="sp"></span><span class="chip ${stateCls(sl.stateNow)}">${stateName(sl.stateNow)}</span></div>
    <div class="muted small">${esc(sl.name)}｜${esc(sl.acct)}${sl.manual != null ? `｜含你補的 ${sl.manual.join("、")}` : ""}</div>
    ${meter}
    <div class="small" style="margin-top:6px">${esc(sl.kind === "hold" ? "長期持有" : whyNow(sl))}</div>
    <div class="small muted" style="margin-top:4px">資料：${dataItems(sl.key).filter(it => it.sym !== "GLD" && !(sl.key === "TW50h" && it.sym === "0050")).map(it => { const t = issueText(it, itemIssue(it)); return `${esc(SYMN[it.sym] || it.sym)} ${esc(it.src || "—")}・到 ${esc((it.last || "—").slice(5))} ${t.length ? '<b class="neg">有缺</b>' : "✓"}`; }).join("；") || "—"}</div>
    <div style="margin-top:8px">目標部位：<b class="num">${wan(tgt)}</b>${qty ? `（約 ${fmt(qty)} 股 ${esc(P.sym)} @ ${fmt(P.p, 2)} ${P.ccy}）` : ""}</div>
    ${sl.last_change ? `<div class="muted small">上次訊號：${esc(sl.last_change.date)} ${stateName(sl.last_change.from)} → ${stateName(sl.last_change.to)}</div>` : ""}
    <details><summary>進出場規則</summary>${rules}</details></div>`;
}

/* ---------------- 交易紀錄（分批進場） ---------------- */
const TNAME = { buy: "買進", sell: "賣出", dep: "存入資金", wd: "提領資金", adj: "對帳調整（現金）", fix: "對帳調整（股數）" };
function journalCard(sls, C, H) {
  const J = journal(); const L = H && H.L;
  const last = LS.get("jlast", { t: "buy", s: "00631L" });
  let sum = "", prog = "";
  if (L) {
    const rows = Object.keys(JSYM).map(sym => {
      const P = L.pos[sym]; if (!P.n) return "";
      const f = JSYM[sym].ccy === "USD" ? fx() : 1, p = sym === "GLDM" ? (px("GLDM") || px("GLD") / 5) : px(sym);
      const mv = P.sh * (p || 0) * f, avg = P.sh > 0 ? P.cost / P.sh : 0, un = mv - P.cost;
      const avgNat = P.sh > 0 ? avg / f : 0;
      return `<tr><td><b>${esc(sym)}</b></td><td class="r num">${fmt(P.sh)}</td><td class="r num">${fmt(avgNat, 2)}${JSYM[sym].ccy === "USD" ? " 美元" : ""}</td><td class="r num">${fmt(p, 2)}</td><td class="r num">${wan(mv)}</td>
        <td class="r num ${un >= 0 ? "pos" : "neg"}">${wan(un)}<br><span class="small">${P.cost > 0 ? spct(un / P.cost) : ""}</span></td><td class="r num ${P.real >= 0 ? "pos" : "neg"}">${P.real ? wan(P.real) : "—"}</td></tr>`;
    }).join("");
    const tot = H.v.total, gain = tot - L.dep;
    const snaps = LS.get("jsnap", {}) || {}; const prevD = Object.keys(snaps).filter(d => d < today()).sort().pop(); const prevSnap = prevD ? [prevD, snaps[prevD]] : null;
    snaps[today()] = tot; const keep = Object.keys(snaps).sort().slice(-420);   // 留 14 個月：明年一月才算得出「去年賺多少」
    LS.set("jsnap", Object.fromEntries(keep.map(k => [k, snaps[k]])));
    sum = `<div class="tw"><table class="tbl small" style="margin-top:8px"><tr><th>標的</th><th class="r">股數</th><th class="r">平均成本</th><th class="r">現價</th><th class="r">市值（台幣）</th><th class="r">未實現損益</th><th class="r">已實現</th></tr>${rows}
      <tr><td colspan="4">現金（存入 − 買進 ＋ 賣出）</td><td class="r num">${wan(L.cash)}</td><td colspan="2" class="small ${L.cash < 0 ? "neg" : "muted"}">${L.cash < 0 ? "負的：買進的錢比存入的多，請補一筆「存入資金」" : ""}</td></tr></table></div>
      <div class="grid g4" style="margin-top:8px">
        <div class="kpi"><div class="l">總資產</div><div class="v num">${wan(tot)}</div></div>
        <div class="kpi"><div class="l">投入本金（存入 − 提領）</div><div class="v num">${wan(L.dep)}</div></div>
        <div class="kpi"><div class="l">總損益</div><div class="v num ${gain >= 0 ? "pos" : "neg"}">${wan(gain)}</div><div class="small muted">${L.dep > 0 ? spct(gain / L.dep) : ""}</div></div>
        <div class="kpi"><div class="l">總資產跟上次比</div><div class="v num">${prevSnap ? `<span class="${tot >= prevSnap[1] ? "pos" : "neg"}">${spct(tot / prevSnap[1] - 1)}</span>` : "—"}</div><div class="small muted">${prevSnap ? `跟 ${esc(prevSnap[0])}（${wan(prevSnap[1])}）比` : "之後每天打開都會記一次"}</div></div></div>`;
    // 分批進度
    const oo = orders(sls, C.total, H);
    prog = `<h3 style="margin-top:14px">分批進度：照現在的訊號，每一腳還差多少</h3><div class="stack">` + oo.map(o => {
      const P = o.ph ? { p: px("0050"), ccy: "元", sym: "0050" } : priceOf(o.sl);
      const pct_ = o.tgt > 0 ? Math.min(1, Math.max(0, o.cur / o.tgt)) : (o.cur > 1000 ? 0 : 1);
      const d = o.tgt - o.cur; const sh = P.p ? Math.abs(d) / (P.p * (P.ccy === "美元" ? fx() : 1)) : null;
      const done = Math.abs(d) < Math.max(3000, o.tgt * 0.02);
      const band = o.sl.band || 0.1, inBand = o.tgt > 0 && Math.abs(o.cur / o.tgt - 1) <= band;
      const msg = o.tgt === 0 && o.cur < 1000 ? "現在不用持有" : done ? "✓ 已到位"
        : d > 0 ? `還要買 <b>${fmt(sh)}</b> 股（約 ${wan(d)}）${inBand ? `<span class="muted">；差距在 ±${pct(band, 0)} 內，不補也可以</span>` : ""}`
        : inBand ? `比目標多 ${wan(-d)}，在 ±${pct(band, 0)} 門檻內，<b>不用賣</b>` : `要賣 <b>${fmt(sh)}</b> 股（約 ${wan(-d)}）`;
      return `<div><div class="row small"><b>${esc(o.ph ? "0050 暫放" : SHORT[o.sl.key])}</b><span class="muted">目標 ${wan(o.tgt)}｜已有 ${wan(o.cur)}</span><span class="sp"></span><span>${msg}</span></div>
        <div class="meter" style="margin:4px 0 0"><b style="left:0;width:${(pct_ * 100).toFixed(1)}%;background:var(--pos);opacity:.6"></b></div></div>`;
    }).join("") + `</div><div class="muted small">目標＝總資產 × 權重 × 現在的部位（持有 1、半倉 0.5、空手 0）。分批買：每買一批就記一筆，這裡會自動扣掉已經買的；總覽的訊號橫幅也會只顯示「還要買」的數量。</div>`;
  }
  const list = J.map((e, i) => ({ ...e, i })).sort((a, b) => a.d < b.d ? 1 : -1).slice(0, 60).map(e => `<tr><td class="num">${esc(e.d)}</td><td>${esc(TNAME[e.t])}</td><td>${esc(e.s || "")}</td>
    <td class="r num">${e.t === "dep" || e.t === "wd" || e.t === "adj" ? (e.t === "adj" && +e.amt > 0 ? "+" : "") + wan(+e.amt) : e.t === "fix" ? `${+e.sh > 0 ? "+" : ""}${fmt(+e.sh)} 股` : `${fmt(+e.sh)} 股 @ ${fmt(+e.px, 2)}${JSYM[e.s] && JSYM[e.s].ccy === "USD" ? ` 美元（匯率 ${fmt(+e.fx, 2)}）` : ""}`}</td><td style="white-space:nowrap"><a href="#" data-jedit="${e.i}">編輯</a>　<a href="#" data-jdel="${e.i}">刪除</a></td></tr>`).join("");
  return `<div class="card" style="margin-top:12px" id="journal-card"><h3>交易紀錄（分批買賣都記在這裡）</h3>
    <div class="muted small">每次存錢、買進、賣出都記一筆，網頁會算出你現在的股數、平均成本、損益、剩下的現金，下單數量也改用你的真實部位算。只存在這台裝置；換手機前先按「備份」。</div>
    <form id="j-f" class="grid g4" style="margin-top:8px">
      <label class="f">日期<input name="d" type="date" value="${today()}"></label>
      <label class="f">類型<select name="t">${Object.entries(TNAME).map(([k, v]) => `<option value="${k}" ${last.t === k ? "selected" : ""}>${v}</option>`).join("")}</select></label>
      <label class="f">標的<select name="s">${Object.keys(JSYM).map(k => `<option ${last.s === k ? "selected" : ""}>${k}</option>`).join("")}</select></label>
      <label class="f">成交價（美股填美元）<input name="px" type="number" step="0.0001" inputmode="decimal"></label>
      <label class="f">股數<input name="sh" type="number" step="0.0001" inputmode="decimal"></label>
      <label class="f">手續費＋稅（台幣，可空白）<input name="fee" type="number" inputmode="decimal"></label>
      <label class="f">匯率（美股用，預設今天）<input name="fx" type="number" step="0.001" value="${fmt(fx(), 2).replace(/,/g, "")}"></label>
      <label class="f">金額（存入／提領資金用）<input name="amt" type="number" inputmode="decimal"></label>
      <div class="row"><button type="submit">記一筆</button></div></form>
    <div class="muted small">第一次用：先記一筆「存入資金」（例如 5,000,000），再把你已經買的每一批記成「買進」。</div>
    ${sum}${prog}
    ${J.length ? `<details style="margin-top:10px"><summary>全部紀錄（${J.length} 筆）</summary><div class="tw"><table class="tbl small">${list}</table></div></details>` : ""}
    <details style="margin-top:6px"><summary>備份／還原</summary><div class="small muted">按「複製備份」把紀錄存到記事本；換裝置時貼回來按「還原」。</div>
      <textarea id="j-bk" rows="3" style="width:100%;font-size:12px;margin-top:6px">${esc(JSON.stringify(J))}</textarea>
      <div class="row" style="margin-top:4px"><button type="button" class="btn sm" id="j-copy">複製備份</button><button type="button" class="btn sm ghost" id="j-restore">還原</button><span id="j-msg" class="small muted"></span></div></details></div>`;
}
function bindJournal() {
  const f = $("#j-f"); if (!f) return;
  const sync = () => { const t = f.t.value; const trade = t === "buy" || t === "sell"; [f.s, f.px, f.sh, f.fee, f.fx].forEach(x => x.closest("label").hidden = !trade); f.amt.closest("label").hidden = trade; f.fx.closest("label").hidden = !trade || !(JSYM[f.s.value] && JSYM[f.s.value].ccy === "USD");
    if (trade && !f.px.value) { const p = f.s.value === "GLDM" ? (px("GLDM") || "") : px(f.s.value); f.px.placeholder = p ? `今天收盤 ${fmt(p, 2)}` : ""; } };
  f.t.addEventListener("change", sync); f.s.addEventListener("change", sync); sync();
  f.addEventListener("submit", e => {
    e.preventDefault(); const t = f.t.value, x = { d: f.d.value || today(), t };
    if (t === "buy" || t === "sell") { x.s = f.s.value; x.px = +f.px.value; x.sh = +f.sh.value; x.fee = +f.fee.value || 0; if (JSYM[x.s].ccy === "USD") x.fx = +f.fx.value || fx(); if (!(x.px > 0 && x.sh > 0)) return; }
    else { x.amt = +f.amt.value; if (!(x.amt > 0)) return; }
    const J = journal(); const ei = f.dataset.edit; if (ei !== undefined && ei !== "" && J[+ei]) J[+ei] = x; else J.push(x); LS.set("journal", J); LS.set("jlast", { t, s: f.s.value }); delete f.dataset.edit; renderTmg();
    setTimeout(() => { const c = document.getElementById("journal-card"); if (c) c.scrollIntoView(); }, 30);
  });
  document.querySelectorAll("[data-jdel]").forEach(a => a.addEventListener("click", e => { e.preventDefault(); const J = journal(); J.splice(+a.dataset.jdel, 1); LS.set("journal", J); renderTmg(); }));
  document.querySelectorAll("[data-jedit]").forEach(a => a.addEventListener("click", e => {
    e.preventDefault(); const x = journal()[+a.dataset.jedit]; if (!x) return;
    if (x.t === "adj" || x.t === "fix") { alertMsg("對帳調整不能在這裡改，刪掉後到「資金」頁重新對帳。"); return; }
    f.d.value = x.d; f.t.value = x.t; if (x.s) f.s.value = x.s; f.px.value = x.px ?? ""; f.sh.value = x.sh ?? ""; f.fee.value = x.fee ?? ""; f.fx.value = x.fx ?? ""; f.amt.value = x.amt ?? "";
    f.dataset.edit = a.dataset.jedit; sync(); f.querySelector("button[type=submit]").textContent = "儲存修改"; f.scrollIntoView({ block: "center" });
  }));
  $("#j-copy").addEventListener("click", async () => { const v = $("#j-bk").value; try { await navigator.clipboard.writeText(v); $("#j-msg").textContent = "已複製"; } catch (e) { $("#j-bk").select(); $("#j-msg").textContent = "請手動複製上面的文字"; } });
  $("#j-restore").addEventListener("click", () => { try { const J = JSON.parse($("#j-bk").value); if (!Array.isArray(J)) throw 0; LS.set("journal", J); renderTmg(); } catch (e) { $("#j-msg").textContent = "格式不對，還原失敗"; } });
}

/* ---------------- 緊急備案：00631L／QQQ／GLDM 下市或停止交易 ---------------- */
function emergencyCard(C) {
  const cap = C.total, fxr = fx();
  const twii = px("TWII"), qqq = px("QQQ");
  const tw = B.sleeves.find(x => x.key === "TW50h");
  const tww = tw ? tw.w : 0.25; const qw = (B.sleeves.find(x => x.key === "QQQh") || { w: 0.05 }).w;
  const twExp = cap * tww * 2;           // 00631L 那個部位「全倉」時要的台股曝險（台幣）；半倉就減半
  const mtx = twii ? twExp / (twii * 50) : null, tmf = twii ? twExp / (twii * 10) : null;
  return `<div class="card" style="margin-top:12px"><h3>🚨 緊急備案：00631L、QQQ 或 GLDM 下市、停止交易時怎麼辦</h3>
  <div class="small">機率很低，但先把做法寫好。原則：<b>訊號規則完全不變</b>，只是把「用什麼商品做到一樣的曝險」換掉。</div>
  <details open><summary>先了解：會怎麼發生</summary><ul class="rules small">
    <li><b>美股單日暴跌</b>：美股有熔斷，S&amp;P 500 跌 20% 就整天停止交易，所以 QQQ 一天跌超過 33%、讓 TQQQ 直接歸零的機會非常小。比較可能的是：連續大跌讓 TQQQ 淨值剩很少，發行商（ProShares）宣布<b>清算下市</b>。</li>
    <li><b>00631L</b>：台股單日漲跌停 10%（00631L 約 20%），不會一天歸零。可能的情況是規模太小或淨值太低，元大投信公告<b>終止上市</b>。</li>
    <li>ETF 下市時，錢<b>不會不見</b>：會照最後的淨值退還現金（通常公告後還有幾週可以在市場上賣）。損失的是「在低點被迫出場」，以及沒有曝險的那段時間錯過反彈。</li>
    <li>網頁沒辦法自動偵測下市公告。看到新聞、App 公告、或某天突然不能交易，就照下面做。</li></ul></details>
  <details><summary>QQQ 不能用時（美股 ${pct(qw, 0)}）</summary><ul class="rules small">
    <li>QQQ 是全世界最大的 ETF 之一，下市機率極低。真的不能買時，換成 <b>QQQM</b>（同一家、同一個指數）或其他追蹤那斯達克 100 的 ETF，金額一樣，規則不變（長抱、月初檢查比例）。</li></ul></details>
  <details open><summary>00631L 不能用時（台股 ${pct(tww, 0)}）</summary><ol class="rules small">
    <li><b>先賣掉／領回 00631L 的錢</b>，錢留在台幣。</li>
    <li><b>訊號改看加權指數的 2 倍走勢</b>（上面卡片「用加權指數看」那一行的點數）：用台美金三腳回測過，改看加權指數 2 倍走勢，年化 19.7%、最大回撤 28.9%，跟原版差不多。</li>
    <li><b>要持有時，三選一</b>（目標：這個部位 ${pct(tww, 0)} 的錢，全倉時做到約 2 倍＝資金 ${pct(tww * 2, 0)} 的台股曝險，約 <b>${wan(twExp)}</b> 台幣，半倉就一半；現在訊號：${tw ? stateName(tw.state) : "—"}）：
      <ul>
        <li><b>A. 換成其他台股 2 倍 ETF（最簡單）</b>：例如 00663L（國泰臺灣加權正2）、00675L（富邦臺灣加權正2），在同一個證券帳戶買，金額跟原本 00631L 一樣。下單前在 App 確認還在交易、成交量夠。</li>
        <li><b>B. 小型台指期 MTX 或微型台指期 TMF</b>：要開元大期貨帳戶。小台一口 ＝ 加權指數 × 50 元（現在約 ${twii ? wan(twii * 50) : "—"}），要 ≈ <b>${mtx ? fmt(mtx, 1) : "—"} 口</b>；微台一口 ＝ 加權指數 × 10 元，要 ≈ <b>${tmf ? fmt(tmf, 0) : "—"} 口</b>（微台可以調得比較準）。${mtx != null && mtx < 1 ? "資金不到一口小台，用微台。" : ""}帳戶放這個部位全部 ${pct(tww, 0)} 的錢當保證金，不要另外借錢。每個月第三個星期三結算，前幾天換到下個月。期貨拿不到配息，每年大約少 2～3%，是正常的。</li>
        <li><b>C. 0050 加倍買</b>：不建議。要放 ${pct(tww * 2, 0)} 的資金才有一樣的曝險，會吃掉黃金和 QQQ 的錢。</li></ul></li>
    <li>半倉、全倉、出場都照原本規則，只是改用新商品的數量（半倉＝上面口數的一半）。</li></ol></details>
  <details><summary>黃金 GLDM 不能用時</summary><ul class="rules small"><li>直接換 GLD 或 IAU（都是實體黃金 ETF，複委託可以買），金額一樣，規則不變。</li></ul></details>
  <details><summary>台積電 2330 暫停交易時</summary><ul class="rules small"><li>台積電因重大訊息暫停交易，通常幾天內恢復：<b>什麼都不用做</b>，等恢復後照月初規則檢查比例。</li><li>真的長期不能交易（機率極低）：把這份錢改買 0050 或 006208（台灣 50，裡面約一半是台積電），金額一樣，月初規則不變。</li></ul></details>
  <details><summary>0050 不能用時</summary><ul class="rules small"><li>換成 006208（富邦台 50，追同一個指數、費用更低），金額一樣。</li></ul></details>
  <div class="muted small">期貨有槓桿，<b>只放原本那一腳的錢、不要多下口數</b>，跟 ETF 的風險就一樣。口數是用今天收盤價估的，下單前用 App 上的即時點數再算一次。第一次用期貨前，先跟元大營業員確認保證金和換月方式。</div></div>`;
}

/* ---------------- 提領 ---------------- */
function renderWd() {
  const el = $("#p-wd"); const W = STAT.wd;
  const cfg = Object.assign({ cap: capInit(), start: today(), delay: 60, pick: "cons" }, LS.get("wd2", {}));
  const scen = W.scen.reduce((a, s) => (a[s.delay] = s, a), {});
  const cap = +cfg.cap || 0;
  const S = scen[cfg.delay];
  // 現在的資產：有輸入持股就用持股；否則本金 × 紙上模擬從開始日到現在的漲跌
  const H = holdings();
  let now = cap, nowFrom = "本金（還沒開始，或沒填持股）";
  if (H && H.v.total > 0) { now = H.v.total; nowFrom = "你在「主角」頁填的持股或交易紀錄，用最新收盤價算"; }
  else if (cfg.start < today()) {
    const e0 = B.eq.find(x => x[0] >= cfg.start); const e1 = B.eq[B.eq.length - 1];
    if (e0) { now = cap * e1[1] / e0[1]; nowFrom = `本金 × 紙上模擬從 ${cfg.start} 到 ${e1[0]} 的漲跌（${spct(e1[1] / e0[1] - 1)}）`; }
  }
  const months = Math.max(0, Math.floor(daysBetween(cfg.start, today()) / 30.44));
  const started = months >= cfg.delay;
  const base = cap * S.safe.w;
  // 「最安全每月」的三種算法：樂觀（照歷史洗牌）、保守（逐年翻牌誤差修正，建議）、悲觀（報酬砍半）
  const KH = STAT.planK && STAT.planK.worlds.hist, KS = STAT.planK && STAT.planK.worlds.slow;
  const r60 = KH ? PK_CONS.safe[0] / 6e6 / KH.d60.safe : .64, s60 = KH && KS ? KS.d60.safe / KH.d60.safe : .23;
  const consW = cfg.delay == 60 ? PK_CONS.safe[0] / 6e6 : S.safe.w * r60;          // 第 6 年起有直接算；其他用同樣比例換算（約）
  const consLo = cfg.delay == 60 ? PK_CONS.safe[1] / 6e6 : consW * PK_CONS.safe[1] / PK_CONS.safe[0], consHi = cfg.delay == 60 ? PK_CONS.safe[2] / 6e6 : consW * PK_CONS.safe[2] / PK_CONS.safe[0];
  const slowW = S.safe.w * s60;
  const ar = (() => { const d = lastYearData(cap, H); return d ? arCalc(d, cap) : null; })();
  const vS = S.v_start ? S.v_start.med : 1;                                         // 開始領的時候資產大約是本金的幾倍（照歷史中位數）
  const opts = [
    { id: "cons", lab: "保守估計的最安全額（建議用這個規劃）", v: cap * consW, cls: "ok", note: `一半機會落在 ${fmt(cap * consLo)}～${fmt(cap * consHi)}。用逐年翻牌研究的誤差修正過「照歷史」太樂觀的部分${cfg.delay == 60 ? "" : "（這個開始時間是用同樣比例換算的，約略值）"}` },
    { id: "ar", lab: "看實績提領：用你現在的資產算", v: ar ? ar.flexM : cap * .05 / 12, cls: ar ? ar.k.cls : "ok", note: ar ? `今年初資產 ${wan(ar.A)} × ${pct(ar.k.r, 2)} ÷ 12；${ar.k.t}。資產變大，以後領的跟著變多` : `資產 × 5% ÷ 12` },
    { id: "safe", lab: "樂觀：照歷史洗牌的最安全額", v: base, cls: "warn", note: `假設未來 20 年跟過去 20 年（台積電最好的 20 年）一樣好；開始領時資產中位數約本金的 ${fmt(vS, 1)} 倍，所以算出來很多。只當上限參考` },
    { id: "slow", lab: "悲觀：未來報酬砍半時的最安全額", v: cap * slowW, cls: "ok", note: "未來比過去差很多時，固定領這麼多也撐得住" },
    { id: "med", lab: "中位數（高風險上限）", v: cap * S.uni.med, cls: "bad", note: "照歷史算，一半的宇宙撐得住、另一半會領光；只當「這個月最多別超過」的參考" },
  ];
  const pick = opts.find(o => o.id === cfg.pick) || opts[0];
  const cell = x => `<td class="r num">${fmt(cap * x)}</td>`;
  const lbRow = (lab, s, yrs) => { const L = s["lb" + yrs]; return `<tr><td>${lab}</td>${cell(L.p10)}<td class="r num"><b>${fmt(cap * L.med)}</b></td>${cell(L.p90)}</tr>`; };
  const scenCard = (title, s) => `<div class="card">
    <h3>${title}</h3>
    <div class="grid" style="grid-template-columns:1fr 1fr;gap:8px">
      <div class="kpi"><div class="l">最安全每月</div><div class="v num pos">${fmt(cap * s.safe.w)}</div><div class="muted small">20 年後 ${pct(s.safe.keep, 0)} 宇宙還保本</div></div>
      <div class="kpi"><div class="l">中位數每月</div><div class="v num">${fmt(cap * s.uni.med)}</div><div class="muted small neg">約 ${pct(1 - s.med.keep + 0, 0)} 宇宙 20 年後不保本</div></div></div>
    ${s.v_start ? `<div class="small" style="margin-top:6px">開始領的時候資產大約：差的 10% ${wan(cap * s.v_start.p10)}、中位數 <b>${wan(cap * s.v_start.med)}</b>、好的 10% ${wan(cap * s.v_start.p90)}</div>` : ""}
    <div class="tw"><table class="tbl small" style="margin-top:6px"><tr><th>回頭看：平均每月賺（含已領出的錢）</th><th class="r">差的 10%</th><th class="r">中位數</th><th class="r">好的 10%</th></tr>
      ${lbRow("照最安全額領，第 10 年回看", s.safe, 10)}${lbRow("照最安全額領，第 20 年回看", s.safe, 20)}
      ${lbRow("照中位數領，第 10 年回看", s.med, 10)}</table></div></div>`;
  let h = `<h2>提領：${esc(MAIN)}每月可以領多少</h2>
  <div class="card"><form id="wd-f" class="grid g4">
    <label class="f">本金（台幣）<input name="cap" type="number" inputmode="numeric" value="${cap}"></label>
    <label class="f">開始投入的日期<input name="start" type="date" value="${esc(cfg.start)}"></label>
    <label class="f">什麼時候開始領<select name="delay"><option value="0" ${cfg.delay == 0 ? "selected" : ""}>馬上開始領</option><option value="12" ${cfg.delay == 12 ? "selected" : ""}>第 1 年不領，第 2 年年初開始領</option><option value="60" ${cfg.delay == 60 ? "selected" : ""}>前 5 年不領，第 6 年開始領</option></select></label>
  </form><div class="muted small">現在資產：<b>${wan(now)}</b>（${esc(nowFrom)}）。價格每天收盤後自動更新，這頁的數字會跟著變。</div></div>`;
  h += yearTypeCard(cap, H);
  h += actualCard(cfg, cap, H);
  // 這個月的提醒
  h += `<div class="banner ${started ? pick.cls : "info"} big" style="margin-top:12px">
    <div class="t">${started ? `這個月建議領：${fmt(pick.v)} 元（${esc(pick.lab)}）` : `還在累積期：第一次領在 ${esc(firstJan(addMonths(cfg.start, cfg.delay)).replace("-", " 年 ").replace("01", "1"))} 月（再約 ${Math.max(0, Math.round(daysBetween(today(), firstJan(addMonths(cfg.start, cfg.delay)) + "-01") / 30.44))} 個月），之後每年 1 月領一次`}</div>
    <div>${started ? `${esc(pick.note)}。一年 ${fmt(pick.v * 12)} 元，建議<b>每年一月一次領出來</b>放活存，每月轉給自己。` : `到時候保守估計的最安全額約每月 <b>${fmt(cap * consW)}</b> 元（範圍見下面）；下面可以先看各種領法的差別。`}</div></div>`;
  h += `<div class="card"><h3>${started ? "各種領法，現在每月可以領多少" : `到第 ${Math.round(cfg.delay / 12) + 1} 年開始領時，每月可以領多少：一個範圍`}（點一下選你要的）</h3>
    <div class="banner info small">這些數字是<b>「到開始領的那一年」</b>的金額，不是今天。${cfg.delay > 0 ? `前 ${Math.round(cfg.delay / 12)} 年不領，錢先滾大（照歷史中位數，開始領時資產約 ${wan(cap * vS)}），所以能領的比你今天想像的多。` : ""}<b>同一件事有三種算法</b>：樂觀（照歷史）、保守（建議）、悲觀（報酬砍半），實際大概會落在悲觀和樂觀之間。<b>規劃生活用保守估計</b>；樂觀和中位數只當「最多不要超過」的上限。</div><div class="stack">
    ${opts.map(o => `<div data-pick="${o.id}" class="row" style="cursor:pointer;padding:10px;border-radius:10px;border:1px solid ${o.id === pick.id ? "var(--gold)" : "var(--line)"}${o.id === pick.id ? ";background:var(--chip)" : ""}">
      <span>${o.id === pick.id ? "●" : "○"}</span><span class="chip ${o.cls === "bad" ? "flat" : o.cls === "warn" ? "half" : "long"}">${esc(o.lab)}</span><span class="sp"></span>
      <span style="text-align:right"><b class="num" style="font-size:18px">${fmt(o.v)}</b><span class="muted small"> /月</span><br><span class="muted small num">一年 ${fmt(o.v * 12)}</span></span>
      <div class="small muted" style="flex-basis:100%">${esc(o.note)}</div></div>`).join("")}</div><div class="muted small">綠色＝安全範圍、黃色＝要看情況、紅色＝高風險。某個月要多花，就看看會落在哪一格，心裡有數就好；長期平均最好不要超過「保守估計的最安全額」。</div></div>`;
  // 一眼看懂：四種情況
  const nw = W.nw20, nw10 = W.nw10;
  h += `<div class="card" style="margin-top:12px"><h3>一眼看懂：${wan(cap)} 放進${esc(MAIN)}，每月可以領多少</h3><div class="tw"><table class="tbl">
    <tr><th>情況</th><th class="r">最安全每月</th><th class="r">中位數每月（高風險上限）</th></tr>
    <tr><td>第 1 年就開始領</td><td class="r num pos"><b>${fmt(cap * scen[0].safe.w)}</b></td><td class="r num">${fmt(cap * scen[0].uni.med)}</td></tr>
    <tr><td>第 1 年不領，第 2 年年初才開始領</td><td class="r num pos"><b>${fmt(cap * scen[12].safe.w)}</b></td><td class="r num">${fmt(cap * scen[12].uni.med)}</td></tr>
    <tr><td>前 5 年不領，第 6 年才開始領</td><td class="r num pos"><b>${fmt(cap * scen[60].safe.w)}</b></td><td class="r num">${fmt(cap * scen[60].uni.med)}</td></tr>
    <tr><td>都不領：前 10 年平均每月賺</td><td class="r num" colspan="2">中位數 <b>${fmt(cap * nw10.med)}</b>（差的 10% ${fmt(cap * nw10.p10)}、好的 10% ${fmt(cap * nw10.p90)}）</td></tr>
    <tr><td>都不領：20 年平均每月賺</td><td class="r num" colspan="2">中位數 <b>${fmt(cap * nw.med)}</b>（差的 10% ${fmt(cap * nw.p10)}、好的 10% ${fmt(cap * nw.p90)}）</td></tr></table></div>
    <div class="muted small">「最安全」＝2000 個平行宇宙裡，照這個金額每月領 20 年，至少 90% 的宇宙最後還保本、領光的不超過 1%。晚點開始領，本金先長大，所以能領比較多。${(STAT.wd_J || STAT.wd_B) ? `對照${STAT.wd_J ? "穩金組合（原本的主角）" : "台美金三腳"}：最安全每月 ${fmt(cap * (STAT.wd_J || STAT.wd_B).scen[0].safe.w)}／${fmt(cap * (STAT.wd_J || STAT.wd_B).scen[1].safe.w)}／${fmt(cap * (STAT.wd_J || STAT.wd_B).scen[2].safe.w)}（同樣三種情況，洗牌法）。` : ""}</div></div>`;
  // 三種情境
  h += `<h3 style="margin-top:16px">${wan(cap)} 本金的三種情境（20 年、2000 個平行宇宙）</h3><div class="grid g3">
    ${scenCard("馬上開始領", scen[0])}${scenCard("第 1 年不領，第 2 年年初開始領", scen[12])}${scenCard("前 5 年不領，第 6 年開始領", scen[60])}</div>
    <ul class="rules small">
      <li><b>最安全</b>＝2000 個平行宇宙裡，至少 90% 的宇宙 20 年後還有本金、而且領光的不超過 1%。</li>
      <li><b>中位數</b>＝每個宇宙「能領多少還保本」排起來的中間值：一半的宇宙領得到，另一半會不夠。只能當「運氣普通」的參考。</li>
      <li><b>回頭看平均每月賺</b>＝（那一年的資產 − 本金 ＋ 已經領出來的錢）÷ 月數。</li>
      <li>平行宇宙＝把${esc(MAIN)} 20 年（2006–2026）的回測月報酬，一段一段（平均 12 個月，長度隨機）打散重組成 2000 種未來（洗牌法，Politis-Romano stationary bootstrap）。</li>
      <li><b>照歷史洗牌的數字偏樂觀</b>：${esc(MAIN)}過去 20 年剛好碰上台積電最好的 20 年。用逐年翻牌的誤差去修正，600 萬第 6 年起最安全每月比較合理的估計是 <b>約 4.9 萬（一半機會落在 2.9–6.7 萬）</b>；保守的規劃數字請看「<a href="#plan">計劃書</a>」的積電穩金進取計劃書。</li></ul>
    <details class="card" style="margin-top:8px"><summary>公式和計算細節（用 ${wan(cap)} 代入）</summary><ol class="rules small">
      <li><b>最安全每月</b> ＝ 本金 × 安全比例。安全比例是用二分法在 2000 個宇宙裡試出來的：馬上領 ${pct(scen[0].safe.w, 3)}、第 2 年起 ${pct(scen[12].safe.w, 3)}、第 6 年起 ${pct(scen[60].safe.w, 3)}。<br>例：${wan(cap)} × ${pct(S.safe.w, 3)} ＝ <b>${fmt(cap * S.safe.w)}</b>。</li>
      <li><b>中位數每月</b> ＝ 本金 × 中位比例（每個宇宙各自能領多少，取中間值）：馬上領 ${pct(scen[0].uni.med, 3)}、第 2 年起 ${pct(scen[12].uni.med, 3)}、第 6 年起 ${pct(scen[60].uni.med, 3)}。</li>
      <li><b>回頭看平均每月賺</b> ＝（第 N 年底資產 − 本金 ＋ 已領出的錢）÷（N × 12）。每個宇宙各算一次，再取差的 10%／中位數／好的 10%。</li>
      <li><b>都不領平均每月賺</b> ＝（本金 × 第 N 年的倍數 − 本金）÷（N × 12）。中位數倍數：10 年 ${fmt(W.nw10.v_med, 2)} 倍、20 年 ${fmt(W.nw20.v_med, 2)} 倍。<br>例：（${wan(cap)} × ${fmt(W.nw10.v_med, 2)} − ${wan(cap)}）÷ 120 ≈ <b>${fmt(cap * (W.nw10.v_med - 1) / 120)}</b>。</li>
      <li>想換數字自己算 → 下面「自己帶數字算」。</li></ol></details>`;
  h += calcCard();
  // 不領
  h += `<div class="card" style="margin-top:12px"><h3>都不領的話（${wan(cap)}）</h3><div class="tw"><table class="tbl">
    <tr><th></th><th class="r">差的 10%</th><th class="r">中位數</th><th class="r">好的 10%</th></tr>
    <tr><td>10 年後資產</td><td class="r num">${wan(cap * W.nw10.v_p10)}</td><td class="r num">${wan(cap * W.nw10.v_med)}</td><td class="r num">${wan(cap * W.nw10.v_p90)}</td></tr>
    <tr><td>10 年平均每月賺</td><td class="r num">${fmt(cap * W.nw10.p10)}</td><td class="r num"><b>${fmt(cap * W.nw10.med)}</b></td><td class="r num">${fmt(cap * W.nw10.p90)}</td></tr>
    <tr><td>20 年後資產</td><td class="r num">${wan(cap * W.nw20.v_p10)}</td><td class="r num">${wan(cap * W.nw20.v_med)}</td><td class="r num">${wan(cap * W.nw20.v_p90)}</td></tr>
    <tr><td>20 年平均每月賺</td><td class="r num">${fmt(cap * W.nw20.p10)}</td><td class="r num"><b>${fmt(cap * W.nw20.med)}</b></td><td class="r num">${fmt(cap * W.nw20.p90)}</td></tr></table></div>
    <div class="muted small">因為有複利，後面幾年賺得比前面多很多，平均是整段攤平的。</div></div>`;
  // 教學
  const sls = sleevesNow(); const oo = orders(sls, now, H);
  const over = H ? oo.filter(o => !o.ph && o.cur != null).sort((a, b) => (b.cur - b.tgt) - (a.cur - a.tgt)) : [];
  h += `<div class="card" style="margin-top:12px"><h3>怎麼領（每年一月做一次）</h3><ol class="rules">
    <li><b>決定今年領多少</b>：一月第一個交易日（剛好也是月初調比例的日子），用上面的表選一種領法，今年金額＝每月 × 12。</li>
    <li><b>現金先不要拿</b>：00631L 空手或半倉時留著的台幣現金，是它等進場訊號要買回來的錢，不能當生活費；照比例算得出多的才拿（「一月怎麼領」那張表會算好）。</li>
    <li><b>不夠再賣，從超出目標最多的那個部位賣</b>：看「主角」頁的表，哪個部位比目標多就先賣它；都差不多就照比例（${B.sleeves.map(x => `${SHORT[x.key]} ${pct(x.w, 0)}`).join("、")}）。${over.length ? `<br>你現在超出最多的是 <b>${esc(SHORT[over[0].sl.key])}</b>（${over[0].cur - over[0].tgt >= 0 ? "多" : "少"} ${wan(Math.abs(over[0].cur - over[0].tgt))}）。` : ""}</li>
    <li><b>賣完照剩下的總資產把各部位調回比例</b>，跟月初調整一起做，一次做完省手續費。</li>
    <li>領出來的錢放<b>台幣活存或定存</b>，每個月轉一次給自己。這樣盤中大跌也不影響這一年的生活費。</li>
    <li><b>另外放 6–12 個月生活費的預備金</b>，壞年停領或少領時用。</li>
    <li>GLDM、QQQ 賣掉後：${usdMode() === "twd" ? "你用台幣扣款，元大會自動換回台幣，約 T+2～T+3 進交割帳戶" : "是美元，在元大複委託「換匯」換回台幣再轉出"}。</li>
    <li>一年中間臨時要用錢：先用預備金，不要為了一筆小錢在年中賣股票。</li></ol></div>`;
  el.innerHTML = h;
  $("#wd-f").addEventListener("change", () => { const f = new FormData($("#wd-f")); LS.set("wd2", { ...cfg, cap: +f.get("cap"), start: f.get("start") || today(), delay: +f.get("delay") }); renderWd(); });
  el.querySelectorAll("[data-pick]").forEach(r => r.addEventListener("click", () => { LS.set("wd2", { ...cfg, pick: r.dataset.pick }); renderWd(); }));
  bindCalc();
  const yf = $("#yrec-f");
  if (yf) { yf.addEventListener("submit", e => { e.preventDefault(); const f = new FormData(yf); LS.set("yrec", { y: +today().slice(0, 4) - 1, v0: +f.get("v0"), v1: +f.get("v1"), dep: +f.get("dep") || 0, wd: +f.get("wd") || 0 }); renderWd(); });
    $("#yrec-clear").addEventListener("click", () => { LS.set("yrec", null); renderWd(); }); }
  el.querySelectorAll("[data-arv]").forEach(b => b.addEventListener("click", () => { LS.set("arv", b.dataset.arv); renderWd(); }));
}
/* ---------------- 照去年實際賺多少，算今年每月可以領多少（不用平行宇宙） ---------------- */
const AR = { base: 0.05, good: 1.25, bad: 0.75, vbad: 0.5 };      // 一年領「今年初資產」的 5%；好年 ×1.25、小虧 ×0.75、大虧 ×0.5；低於本金 8 成停領
function arRate(g, A, cap) {
  if (A < 0.8 * cap) return { r: 0, t: "資產低於本金 8 成：停領", cls: "bad" };
  if (g == null) return { r: AR.base, t: "沒有去年的報酬：照基本比例", cls: "ok" };
  if (g >= 0.20) return { r: AR.base * AR.good, t: "好年（去年賺 ≥ 20%）", cls: "ok" };
  if (g >= 0) return { r: AR.base, t: "普通年（去年賺 0～20%）", cls: "ok" };
  if (g >= -0.15) return { r: AR.base * AR.bad, t: "壞年（去年虧 0～15%）", cls: "warn" };
  return { r: AR.base * AR.vbad, t: "很差的年（去年虧超過 15%）", cls: "bad" };
}
function lastYearData(cap, H) {
  const Y = +today().slice(0, 4) - 1;
  const man = LS.get("yrec", null);
  if (man && man.y === Y && man.v0 > 0 && man.v1 > 0) return { Y, v0: man.v0, v1: man.v1, dep: man.dep || 0, wd: man.wd || 0, from: "你手動填的" };
  const snaps = LS.get("jsnap", {}) || {}; const ds = Object.keys(snaps).sort();
  const at = lim => { const d = ds.filter(x => x <= lim).pop(); return d && daysBetween(d, lim) <= 20 ? snaps[d] : null; };
  const v1 = at(`${Y}-12-31`), v0 = at(`${Y - 1}-12-31`);
  const J = journal().filter(e => e.d.startsWith(String(Y)));
  const dep = J.filter(e => e.t === "dep").reduce((a, e) => a + +e.amt, 0), wd = J.filter(e => e.t === "wd").reduce((a, e) => a + +e.amt, 0);
  if (v0 && v1) return { Y, v0, v1, dep, wd, from: "你的交易紀錄（網頁每天自動記的總資產）" };
  // 還沒有自己的紀錄：用主角紙上模擬的去年報酬，套在你現在的資產上估
  const g = mainYears()[Y] ?? null;
  const A = H && H.v.total > 0 ? H.v.total : cap;
  if (g == null) return null;
  return { Y, v0: A / (1 + g), v1: A, dep: 0, wd: 0, est: true, from: `還沒有你自己去年的紀錄，先用${esc(MAIN)}照規則的去年報酬（回測＋紙上模擬，${spct(g)}）倒推估計` };
}
function arCalc(d, cap) {
  const P = d.v1 - d.v0 - d.dep + d.wd;                 // 去年賺＝年底 − 年初 − 去年新存進去的 ＋ 去年已經領出去的
  const g = P / (d.v0 + d.dep / 2);                      // 報酬率：存入的錢平均只放了半年
  const A = d.v1;                                        // 今年初資產＝去年底資產
  const k = arRate(g, A, cap);
  return { P, g, A, k, fixedM: A * AR.base / 12, flexM: A * k.r / 12 };
}
function arSteps(d, c, cap) {
  return `<ol class="rules small">
    <li><b>去年賺多少</b> ＝ 去年底資產 − 去年初資產 − 去年新存入 ＋ 去年已領出 ＝ ${wan(d.v1)} − ${wan(d.v0)} − ${wan(d.dep)} ＋ ${wan(d.wd)} ＝ <b>${wan(c.P)}</b></li>
    <li><b>去年報酬率</b> ＝ 去年賺 ÷（去年初資產 ＋ 新存入的一半）＝ ${wan(c.P)} ÷ ${wan(d.v0 + d.dep / 2)} ＝ <b>${spct(c.g)}</b></li>
    <li><b>今年初資產</b> ＝ 去年底資產 ＝ <b>${wan(c.A)}</b></li>
    <li><b>穩定版</b>：每年領今年初資產的 ${pct(AR.base, 0)} → ${wan(c.A)} × ${pct(AR.base, 0)} ÷ 12 ＝ <b>${fmt(c.fixedM)} 元／月</b></li>
    <li><b>好年多領、壞年少領版</b>：去年 ${spct(c.g)} → ${esc(c.k.t)} → 今年比例 ${pct(c.k.r, 2)}${c.A < 0.8 * cap ? `（今年初資產 ${wan(c.A)} 低於本金 ${wan(cap)} 的 8 成）` : ""} → ${wan(c.A)} × ${pct(c.k.r, 2)} ÷ 12 ＝ <b>${fmt(c.flexM)} 元／月</b></li>
    <li>今年要領的錢（一年 ${wan(c.flexM * 12)}）占去年賺的 ${c.P > 0 ? pct(c.flexM * 12 / c.P, 0) : "—（去年沒賺）"}。</li></ol>`;
}
function arHistory() {                                   // 用主角 20 年真實月報酬（不洗牌），從不同年份開始照規則領 10 年
  const r = STAT.bm.nc_K || STAT.bm.nc_J; if (!r) return "";
  const M = STAT.months.slice(1); const yret = Y => { const ix = M.map((m, i) => m.startsWith(Y + "-") ? i : -1).filter(i => i >= 0); return ix.length === 12 ? ix.reduce((a, i) => a * (1 + r[i]), 1) - 1 : null; };
  const run = (Y0, flex) => { let i0 = M.indexOf(Y0 + "-01"); if (i0 < 0 || i0 + 120 > r.length) return null; let v = 1, W = 0, got = 0, mn = 1;
    for (let k = 0; k < 120; k++) { const i = i0 + k; if (k % 12 === 0) { const g = yret(+M[i].slice(0, 4) - 1); W = v * (flex ? arRate(g, v, 1).r : AR.base) / 12; } v = v * (1 + r[i]) - W; got += W; mn = Math.min(mn, v); } return { v, got: got / 120, mn }; };
  const rows = []; for (let Y = 2007; Y <= 2016; Y++) { const a = run(Y, false), b = run(Y, true); if (a && b) rows.push([Y, a, b]); }
  return `<details style="margin-top:8px"><summary>用真實歷史檢查這個規則（不洗牌）</summary>
    <div class="muted small">把${esc(MAIN)} 2006–2026 的真實月報酬照原本順序走，假設在不同年份的一月放 1 元進去、馬上照規則每月領，看 10 年後剩多少。</div>
    <div class="tw"><table class="tbl small" style="margin-top:6px"><tr><th>哪一年開始</th><th class="r">穩定版 10 年後</th><th class="r">好壞年版 10 年後</th><th class="r">好壞年版 平均每月領（每 100 萬）</th><th class="r">過程中最低</th></tr>
    ${rows.map(([Y, a, b]) => `<tr><td>${Y}</td><td class="r num">${fmt(a.v, 2)} 倍</td><td class="r num">${fmt(b.v, 2)} 倍</td><td class="r num">${fmt(b.got * 1e6)}</td><td class="r num ${b.mn < 0.8 ? "neg" : ""}">${fmt(b.mn, 2)} 倍</td></tr>`).join("")}</table></div>
    <div class="muted small">結果：每一個開始年份 10 年後都還保本（最差是 2007 年開始，剛好碰上金融海嘯）。照歷史，最多領到 7% 也還保本；我訂 5% 是因為過去 20 年報酬偏高（後 7 年年化 27%），未來不一定這麼好，留安全空間。</div></details>`;
}
// 一月提領：照你現在的持股，算「賣哪個、賣多少」
function arPlan(yearAmt, H) {
  const sls = sleevesNow();
  const ex = !(H && H.v.total > 0);
  const tot = ex ? 5_000_000 : H.v.total;
  const cur = k => ex ? tot * (sls.find(x => x.key === k) || { w: 0 }).w * ((sls.find(x => x.key === k) || {}).stateNow ?? 1) : (H.v[k] || 0);
  const cash = ex ? tot - sls.reduce((a, sl) => a + cur(sl.key), 0) : H.v.cash;
  const left = tot - yearAmt;
  const rows = sls.map(sl => { const tgt = left * sl.w * sl.stateNow; const c = cur(sl.key); const P = priceOf(sl); const d = c - tgt;
    const sh = P.p ? Math.abs(d) / (P.p * (P.ccy === "美元" ? fx() : 1)) : null; return { sl, c, tgt, d, sh, P }; });
  const cashTgt = left - rows.reduce((a, r) => a + r.tgt, 0);
  return { ex, tot, cash, left, rows, cashTgt, extra: !ex ? (H.v.TQQQ200 || 0) : 0 };
}
function arHow(c, cap, H) {
  const v = LS.get("arv", "flex"); const m = v === "flex" ? c.flexM : c.fixedM; const yearAmt = m * 12;
  const P = arPlan(yearAmt, H); const Y = +today().slice(0, 4);
  const sells = P.rows.filter(r => r.d > Math.max(3000, r.tgt * 0.02)), buys = P.rows.filter(r => -r.d > Math.max(3000, r.tgt * 0.02));
  const seg = `<span class="seg">${[["flex", "好年多領壞年少領版"], ["fixed", "穩定版"]].map(([k, lab]) => `<button type="button" class="${v === k ? "on" : ""}" data-arv="${k}">${lab}</button>`).join("")}</span>`;
  return `<div class="card" style="margin-top:12px;background:var(--bg)"><h3>一月怎麼領：一步一步</h3>
    <div class="row small" style="margin-bottom:6px">用哪一版：${seg}</div>
    <div>今年每月 <b class="num">${fmt(m)}</b> 元 → <b>今年要領的總額 ${fmt(yearAmt)} 元</b>（一次領出一整年）。${P.ex ? `<span class="muted small">下面的股數是用「500 萬、照目標比例持有」的範例算的；你記了交易紀錄或填了持股，就會換成你的。</span>` : ""}</div>
    <ol class="rules" style="margin-top:8px">
      <li><b>12 月最後一個交易日收盤後：記下年底資產。</b>
        ${journal().length ? "你有記交易紀錄，網頁每天會自動記總資產，這天打開控制台一次就好。" : "打開元大 App，把「台股庫存市值＋複委託庫存市值（換成台幣）＋兩個帳戶的現金」加起來，填到上面「自己填去年的數字」的「去年底資產」；也填去年初資產、去年存入和領出。"}</li>
      <li><b>元旦假期（1 月 1 日～第一個交易日前）：決定今年領多少。</b>打開這一頁，看上面的金額。去年是好年還是壞年，網頁已經幫你判斷好了；照表選一版，今年總額＝每月 × 12。</li>
      <li><b>1 月第一個交易日（${Y + 1} 年起每年這天；也是月初調比例的日子）：賣股票湊出今年的錢。</b>
        <ul>
          <li><b>現金不能全拿</b>：帳戶裡現在約 ${wan(P.cash)} 現金，大部分是 00631L 半倉或空手時留著、等進場訊號要買回來的錢；照比例可以拿的只有 <b>${wan(Math.max(0, P.cash - P.cashTgt))}</b>（下表「現金」那列的差額）。</li>
          <li>其他的錢從各部位賣，<b>超出目標多的賣多一點</b>。網頁用「領完以後的總資產 ${wan(P.left)}」重新算每個部位的目標，賣多的、補少的，一次做完，同時就是今年的再平衡：
            <div class="tw"><table class="tbl small" style="margin-top:4px"><tr><th>部位</th><th class="r">現在</th><th class="r">領完後目標</th><th>要做的事</th></tr>
            ${P.rows.map(r => `<tr><td>${esc(SHORT[r.sl.key])}${r.sl.stateNow < 1 ? `（${stateName(r.sl.stateNow)}）` : ""}</td><td class="r num">${wan(r.c)}</td><td class="r num">${wan(r.tgt)}</td><td>${Math.abs(r.d) < Math.max(3000, r.tgt * 0.02) ? "不用動" : `${r.d > 0 ? "賣" : "買"} 約 <b>${fmt(r.sh)}</b> 股（${wan(Math.abs(r.d))}）`}</td></tr>`).join("")}
            <tr><td>現金</td><td class="r num">${wan(P.cash)}</td><td class="r num">${wan(P.cashTgt)}</td><td class="muted">00631L 沒買的那份</td></tr>
            <tr><td><b>領出</b></td><td></td><td class="r num"><b>${wan(yearAmt)}</b></td><td class="muted">轉去生活費帳戶</td></tr></table></div>
            ${P.extra > 1000 ? `<div class="small neg">你還有 TQQQ ${wan(P.extra)}，也一起賣掉，算在現金裡。</div>` : ""}
            <div class="small muted">只想領錢、不想順便調比例的話：照表只做「賣」的那幾列、跳過「買」也可以，但比例會慢慢跑掉。</div></li>
          <li><b>台股（00631L、台積電 2330）</b>：9:00 開盤在元大 App「下單 → 證券」賣出，價格選市價或略低於前一天收盤；不足 1 張的用盤中零股。<b>T+2</b>（第三個交易日）錢才進交割帳戶。</li>
          <li><b>美股（GLDM、QQQ）</b>：白天在「複委託」下預約賣單，晚上美股開盤成交；${usdMode() === "twd" ? "你用台幣扣款，元大會自動把美元換回台幣，<b>約 T+2～T+3</b> 進交割帳戶（以元大的入帳通知為準）。" : "<b>T+1</b> 美元進複委託帳戶 →「複委託 → 換匯」換成台幣 →「出金」轉回台幣交割帳戶（通常再 1–2 個工作天）。"}</li></ul></li>
      <li><b>錢都到齊後（大約 1 月第一週結束）：整筆轉到生活費帳戶。</b>開一個跟交割帳戶分開的活存或定存，把今年總額 ${wan(yearAmt)} 一次轉過去。這樣年中股市怎麼跌，都不影響今年的生活費。</li>
      <li><b>在交易紀錄記帳。</b>到「主角」頁的交易紀錄：每一筆賣出記成「賣出」，再記一筆「提領資金」${fmt(yearAmt)} 元。明年一月網頁才算得出去年真正賺多少（領出的錢會自動加回去，不會被算成虧損）。</li>
      <li><b>之後每個月（例如每月 5 號）：從生活費帳戶轉 ${fmt(m)} 元給自己。</b>可以在網銀設定每月自動轉帳，之後就不用管。</li>
      <li><b>年中都不再賣股票領錢。</b>臨時要用錢，先用<b>預備金</b>（另外放 6–12 個月生活費的活存，不算在這 ${wan(cap)} 裡）。年中大跌也不改今年的金額，明年一月再依去年的結果調整。</li>
      <li><b>停領的年（資產低於本金 8 成）：</b>1 月不賣股票、不領錢，用預備金過這一年；之後遇到好年，多領的部分先把預備金補滿。</li></ol>
    <div class="muted small">稅和費用：賣台股 ETF 證交稅 0.1%＋手續費；複委託有手續費和換匯價差。美股賣出的價差對台灣人不課美國稅，但屬於海外所得，一年超過 100 萬要在 5 月報稅時申報最低稅負（基本所得額有幾百萬的免稅額，一般不用繳，但要申報）；金額大的那年，可以問一下會計師或國稅局確認。</div></div>`;
}
// 好年／壞年：照「看實績提領」規則判斷，網頁和手機通知用同一套
function mainYears() {                                   // 主角每年報酬：2006 起回測月線接上每天的紙上模擬（跟手機通知同一套）
  const r = cmpSeries(MAIN_POOL) || cmpSeries("jg"); if (!r) return {};
  const ye = {}; for (const q of r.pts) ye[+String(q.x).slice(0, 4)] = q.y;
  const ys = Object.keys(ye).map(Number).sort(), o = {}; ys.forEach((y, i) => { if (i) o[y] = ye[y] / ye[ys[i - 1]] - 1; }); return o;
}
function yearTypeCard(cap, H) {
  const Y = +today().slice(0, 4);
  const d = lastYearData(cap, H); const c = d ? arCalc(d, cap) : null;
  const ytd = mainYears()[Y] ?? null;
  const pre = ytd == null ? null : arRate(ytd, 1e9, 1);
  const gap = g => g >= .2 ? `比好年門檻（+20%）多 ${spct(g - .2)}` : g >= 0 ? `再多賺 ${spct(.2 - g)} 就是好年；跌 ${spct(-g)} 以上會變壞年` : g >= -.15 ? `回到 0% 以上就是普通年；再跌 ${spct(g + .15)} 會變很差的年` : `回到 −15% 以上就只是壞年`;
  return `<div class="card" style="margin-top:12px;border:2px solid var(--gold)"><h3>今年是好年還是壞年？</h3>
    ${c ? `<div class="banner ${c.k.cls} big"><div class="t">${Y} 年：${esc(c.k.t)} → 今年領「今年初資產」的 ${pct(c.k.r, 2)}</div>
      <div>${d.Y} 年報酬 <b>${spct(c.g)}</b>；今年初資產 ${wan(c.A)} → 每月 <b class="num">${fmt(c.flexM)}</b> 元（一年 ${fmt(c.flexM * 12)}）。${d.est ? "（還沒有你自己去年的紀錄，先用主角照規則的報酬估）" : ""}</div></div>` : `<div class="muted small">還沒有去年的報酬資料。</div>`}
    ${pre ? `<div class="banner info" style="margin-top:8px"><b>年底預告：</b>${Y} 年到目前（${esc(B.end)}）${esc(MAIN)}照規則（回測＋紙上模擬）<b>${spct(ytd)}</b>。如果年底還是這樣，${Y + 1} 年 1 月會是<b>${esc(pre.t.replace(/（.*）/, ""))}</b>（${gap(ytd)}）。</div>` : ""}
    <div class="tw"><table class="tbl small" style="margin-top:8px"><tr><th>去年（1/1～12/31）的報酬</th><th>今年是</th><th class="r">今年領「今年初資產」的</th><th class="r">例：年初 1,000 萬，每月</th></tr>
      <tr><td>賺 20% 以上</td><td class="pos"><b>好年</b></td><td class="r num">5% × 1.25 ＝ 6.25%</td><td class="r num">${fmt(1e7 * .0625 / 12)}</td></tr>
      <tr><td>賺 0%～20%</td><td><b>普通年</b></td><td class="r num">5%</td><td class="r num">${fmt(1e7 * .05 / 12)}</td></tr>
      <tr><td>虧 0%～15%</td><td class="neg"><b>壞年</b></td><td class="r num">5% × 0.75 ＝ 3.75%</td><td class="r num">${fmt(1e7 * .0375 / 12)}</td></tr>
      <tr><td>虧超過 15%</td><td class="neg"><b>很差的年</b></td><td class="r num">5% × 0.5 ＝ 2.5%</td><td class="r num">${fmt(1e7 * .025 / 12)}</td></tr>
      <tr><td colspan="2">不管去年怎樣，<b>今年初資產低於本金 80%</b></td><td class="r num">0（停領）</td><td class="r num">用預備金過</td></tr></table></div>
    <ul class="rules small"><li><b>「去年報酬」怎麼算</b>：（去年底資產 − 去年初資產 − 去年新存入 ＋ 去年已領出）÷（去年初資產 ＋ 新存入的一半）。下面「照去年實際賺多少」那張卡會一步一步算給你看。</li>
      <li><b>只在每年 1 月決定一次</b>，一整年照這個金額領；年中漲跌都不改。開始領的第一年不看去年，直接領 5%。</li>
      <li><b>手機會自動通知你</b>（跟 00631L 訊號同一個通知）：① 每年 1 月第一個交易日：「今年是好年／普通年／壞年」和每 1,000 萬每月領多少；② 12 月初：年底預告；③ 9 月以後，今年報酬跨過好年／壞年的門檻時也會通知。通知用的是主角照規則的報酬（2006 起回測接上每天的紙上模擬）；你自己的帳戶如果有記交易紀錄，這一頁算的更準。</li></ul></div>`;
}
function actualCard(cfg, cap, H) {
  const d = lastYearData(cap, H); const man = LS.get("yrec", null) || {};
  const ex = [["好年", 5_000_000, 6_500_000], ["普通年", 5_000_000, 5_800_000], ["壞年", 5_000_000, 4_500_000]];
  let body = `<div class="muted small">還沒有資料，等紙上模擬有去年的報酬，或在下面自己填。</div>`, top = "";
  if (d) {
    const c = arCalc(d, cap);
    top = `<div class="banner ${c.k.cls} big" style="margin-top:8px"><div class="t">今年每月可以領：穩定版 ${fmt(c.fixedM)} 元／好年多領壞年少領版 ${fmt(c.flexM)} 元</div>
      <div>${d.Y} 年賺 <b class="num">${wan(c.P)}</b>（${spct(c.g)}）→ ${esc(c.k.t)}。今年初資產 ${wan(c.A)}。${d.est ? "<b>這是估計</b>：" : "資料來源："}${esc(d.from)}。</div></div>`;
    body = arSteps(d, c, cap) + arHow(c, cap, H);
  }
  return `<div class="card" style="margin-top:12px"><h3>照去年實際賺多少，算今年每月可以領多少</h3>
    <div class="muted small">這個算法<b>不用平行宇宙</b>：每年一月看「去年底的資產」和「去年賺多少」決定今年領多少。資產漲了就多領、跌了就少領，所以不容易領光。本金用上面填的 ${wan(cap)}。</div>
    ${top}${body}
    <div class="tw"><table class="tbl small" style="margin-top:6px"><tr><th>去年的報酬</th><th class="r">今年領「今年初資產」的</th></tr>
      <tr><td>賺 20% 以上（好年）</td><td class="r num">${pct(AR.base * AR.good, 2)}</td></tr><tr><td>賺 0～20%（普通年）</td><td class="r num">${pct(AR.base, 0)}</td></tr>
      <tr><td>虧 0～15%（壞年）</td><td class="r num">${pct(AR.base * AR.bad, 2)}</td></tr><tr><td>虧超過 15%（很差的年）</td><td class="r num">${pct(AR.base * AR.vbad, 1)}</td></tr>
      <tr><td>今年初資產低於本金 8 成</td><td class="r num">0（停領，用預備金）</td></tr></table>
      <div class="muted small">穩定版不管好壞年都領 ${pct(AR.base, 0)}；金額還是會跟著資產變，只是不額外加減。</div></div>
    <details style="margin-top:8px"><summary>範例：看算法對不對（本金 500 萬，去年沒有存入、沒有領出）</summary>${ex.map(([lab, v0, v1]) => { const dd = { Y: 0, v0, v1, dep: 0, wd: 0 }; return `<div style="margin-top:8px"><b>${lab}：去年初 ${wan(v0)} → 去年底 ${wan(v1)}</b>${arSteps(dd, arCalc(dd, 5_000_000), 5_000_000)}</div>`; }).join("")}
      <div class="small" style="margin-top:8px"><b>有存入、有領出的例子</b>：去年初 500 萬，6 月又存入 100 萬，去年領出 30 萬，去年底 660 萬${(() => { const dd = { Y: 0, v0: 5e6, v1: 6.6e6, dep: 1e6, wd: 3e5 }; return arSteps(dd, arCalc(dd, 5_000_000), 5_000_000); })()}</div></details>
    <details style="margin-top:8px"><summary>自己填去年的數字（填了就用你填的）</summary>
      <form id="yrec-f" class="grid g4" style="margin-top:8px">
        <label class="f">去年初資產<input name="v0" type="number" inputmode="numeric" value="${man.v0 || ""}"></label>
        <label class="f">去年底資產<input name="v1" type="number" inputmode="numeric" value="${man.v1 || ""}"></label>
        <label class="f">去年新存入<input name="dep" type="number" inputmode="numeric" value="${man.dep || ""}"></label>
        <label class="f">去年已領出<input name="wd" type="number" inputmode="numeric" value="${man.wd || ""}"></label>
        <div class="row"><button type="submit">用我填的算</button><button type="button" class="btn ghost" id="yrec-clear">清除</button></div></form>
      <div class="muted small">不填的話：有交易紀錄的人，網頁每天會記一次總資產，明年一月就會自動算出去年賺多少；去年有存錢或領錢，記成交易紀錄的「存入資金」「提領資金」就會自動扣。</div></details>
    ${arHistory()}</div>`;
}
function firstJan(d) { const y = +d.slice(0, 4), mo = +d.slice(5, 7); return `${mo === 1 && +d.slice(8, 10) <= 7 ? y : y + 1}-01`; }   // 那天之後的第一個 1 月（1 月第一週內也算）
function stageCal(st, a, b) {                               // 第 a～b 年對應的年月；第 a 年起（b≥99）再加上「第一次 1 月領」
  const ym = d => d.slice(0, 7).replace("-", "/"), s0 = addMonths(st, 12 * (a - 1));
  return b < 99 ? `（${ym(s0)}–${ym(addMonths(st, 12 * b - 1))}）` : `（${ym(s0)} 起；第一次在 ${firstJan(s0).slice(0, 4)} 年 1 月領）`;
}
function addMonths(d, m) { const x = new Date(d); x.setMonth(x.getMonth() + m); return x.toISOString().slice(0, 10); }

/* ---------------- 自己帶數字算：在瀏覽器裡跑平行宇宙 ---------------- */
function mulberry(a) { return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
function makeUni(R, N, M, blk, seed) {
  const r = mulberry(seed); const L = R.length; const Z = new Float64Array(N * M);
  for (let i = 0; i < N; i++) { let c = 0; for (let j = 0; j < M; j++) { c = (j === 0 || r() < 1 / blk) ? Math.floor(r() * L) : (c + 1) % L; Z[i * M + j] = R[c]; } }
  return Z;
}
function runW(Z, N, M, cap, W, delay, months) {
  const v = new Float64Array(N), got = new Float64Array(N); let ruin = 0, keep = 0;
  for (let i = 0; i < N; i++) {
    let x = cap, g = 0, dead = false;
    for (let j = 0; j < months; j++) {
      if (dead) break;
      x *= 1 + Z[i * M + j];
      if (j >= delay) { const t = Math.min(W, Math.max(x, 0)); x -= t; g += t; }
      if (x <= 1) { dead = true; x = 0; }
    }
    v[i] = x; got[i] = g; if (dead) ruin++; if (x >= cap) keep++;
  }
  return { v, got, keep: keep / N, ruin: ruin / N };
}
function qtl(a, p) { const s = Float64Array.from(a).sort(); return s[Math.min(s.length - 1, Math.max(0, Math.round(p / 100 * (s.length - 1))))]; }
function calcRun(o) {
  const R = STAT.bm.nc_K || STAT.bm.nc_J || STAT.bm.nc_B; const M = 240;
  const Z = makeUni(R, o.N, M, o.blk, 1);
  // 1) 最安全：二分搜尋，找「保本機率 ≥ 門檻、領光 ≤ 上限」的最大每月金額
  let lo = 0, hi = o.cap * 0.1;
  for (let k = 0; k < 22; k++) { const m = (lo + hi) / 2; const r = runW(Z, o.N, M, o.cap, m, o.delay, M); if (r.keep >= o.keepP && r.ruin <= o.ruinP) lo = m; else hi = m; }
  const safe = lo;
  // 2) 中位數：每個宇宙各自找「領到第 20 年還保本」的最大金額，再取中間那個
  const per = new Float64Array(o.N);
  for (let i = 0; i < o.N; i++) {
    let a = 0, b = o.cap * 0.15;
    for (let k = 0; k < 20; k++) {
      const m = (a + b) / 2; let x = o.cap, dead = false;
      for (let j = 0; j < M; j++) { x *= 1 + Z[i * M + j]; if (j >= o.delay) x -= m; if (x <= 1) { dead = true; break; } }
      if (!dead && x >= o.cap) a = m; else b = m;
    }
    per[i] = a;
  }
  const med = qtl(per, 50);
  const look = W => { const r = runW(Z, o.N, M, o.cap, W, o.delay, o.yrs * 12); const p = Array.from(r.v, (x, i) => (x - o.cap + r.got[i]) / (o.yrs * 12)); return { p10: qtl(p, 10), med: qtl(p, 50), p90: qtl(p, 90), v: qtl(r.v, 50), v10: qtl(r.v, 10), got: qtl(r.got, 50), below: Array.from(r.v).filter(x => x < o.cap).length / o.N }; };
  const mine = o.W ? (() => { const r = runW(Z, o.N, M, o.cap, o.W, o.delay, M); return { keep: r.keep, ruin: r.ruin, lb: look(o.W) }; })() : null;
  const nw = look(0);
  return { safe, med, lbSafe: look(safe), lbMed: look(med), nw, mine };
}
function calcCard() {
  const c = Object.assign({ cap: capInit(), delay: 60, yrs: 10, W: "", N: 2000, blk: 12, keepP: 90, ruinP: 1 }, LS.get("calc", {}));
  return `<div class="card" style="margin-top:12px" id="calc-card"><h3>自己帶數字算（在你的手機／電腦上跑平行宇宙）</h3>
    <div class="muted small">用${esc(MAIN)} 20 年（${(STAT.bm.nc_K || STAT.bm.nc_J || STAT.bm.nc_B).length} 個月）的回測月報酬，照下面的設定重組出平行宇宙，算法跟上面的表一樣。改數字後按「計算」，大約 1–5 秒。</div>
    <form id="calc-f" class="grid g4" style="margin-top:8px">
      <label class="f">本金<input name="cap" type="number" value="${c.cap}"></label>
      <label class="f">第幾個月開始領（0＝馬上）<input name="delay" type="number" min="0" max="120" value="${c.delay}"></label>
      <label class="f">回頭看第幾年<input name="yrs" type="number" min="1" max="20" value="${c.yrs}"></label>
      <label class="f">我想每月領（可空白）<input name="W" type="number" value="${c.W}"></label>
      <label class="f">平行宇宙數<select name="N">${[500, 1000, 2000].map(n => `<option ${+c.N === n ? "selected" : ""}>${n}</option>`).join("")}</select></label>
      <label class="f">每段平均幾個月<input name="blk" type="number" min="1" max="60" value="${c.blk}"></label>
      <label class="f">「安全」＝ 20 年後保本機率 ≥（%）<input name="keepP" type="number" min="50" max="99" value="${c.keepP}"></label>
      <label class="f">「安全」＝ 領光機率 ≤（%）<input name="ruinP" type="number" min="0" max="20" step="0.5" value="${c.ruinP}"></label>
      <div class="row"><button type="submit">計算</button></div></form>
    <div id="calc-out" style="margin-top:8px"></div></div>`;
}
function bindCalc() {
  const f = $("#calc-f"); if (!f) return;
  f.addEventListener("submit", e => {
    e.preventDefault(); const fd = new FormData(f); const c = Object.fromEntries([...fd].map(([k, v]) => [k, v === "" ? "" : +v])); LS.set("calc", c);
    $("#calc-out").innerHTML = `<div class="muted">計算中…</div>`;
    setTimeout(() => {
      const o = { cap: c.cap, delay: c.delay | 0, yrs: c.yrs | 0, W: c.W || 0, N: c.N, blk: c.blk, keepP: c.keepP / 100, ruinP: c.ruinP / 100 };
      const t0 = performance.now(); const r = calcRun(o); const ms = performance.now() - t0;
      const m = o.yrs * 12;
      const lbRow = (lab, L) => `<tr><td>${lab}</td><td class="r num">${fmt(L.p10)}</td><td class="r num"><b>${fmt(L.med)}</b></td><td class="r num">${fmt(L.p90)}</td></tr>`;
      $("#calc-out").innerHTML = `
        <div class="grid g3">
          <div class="card kpi"><div class="l">最安全每月</div><div class="v num pos">${fmt(r.safe)}</div><div class="small muted">＝ 本金 × ${pct(r.safe / o.cap, 3)}</div></div>
          <div class="card kpi"><div class="l">中位數每月</div><div class="v num">${fmt(r.med)}</div><div class="small muted">＝ 本金 × ${pct(r.med / o.cap, 3)}</div></div>
          ${r.mine ? `<div class="card kpi"><div class="l">你想領的 ${fmt(o.W)}</div><div class="v num ${r.mine.keep >= o.keepP && r.mine.ruin <= o.ruinP ? "pos" : "neg"}">${pct(r.mine.keep, 0)} 保本</div><div class="small muted">領光機率 ${pct(r.mine.ruin, 1)}；${r.mine.keep >= o.keepP && r.mine.ruin <= o.ruinP ? "在安全範圍內" : "超過安全範圍"}</div></div>` : ""}</div>
        <div class="tw"><table class="tbl small" style="margin-top:8px"><tr><th>第 ${o.yrs} 年回頭看：平均每月賺（含已領）</th><th class="r">差的 10%</th><th class="r">中位數</th><th class="r">好的 10%</th></tr>
          ${lbRow("照最安全額領", r.lbSafe)}${lbRow("照中位數領", r.lbMed)}${r.mine ? lbRow(`照你想領的 ${fmt(o.W)}`, r.mine.lb) : ""}${lbRow("都不領", r.nw)}</table></div>
        <details open><summary>計算細節（公式）</summary><ol class="rules small">
          <li><b>平行宇宙</b>：從 ${(STAT.bm.nc_K || STAT.bm.nc_J || STAT.bm.nc_B).length} 個月的回測月報酬裡隨機挑一個月開始，接著照順序往下取；每個月有 1/${o.blk} 的機率跳到另一個隨機月份。重複 240 個月（20 年），做 ${o.N} 次。</li>
          <li><b>每個月</b>：資產 ＝ 上月資產 ×（1 ＋ 當月報酬）；第 ${o.delay + 1} 個月起再減掉每月提領額。資產 ≤ 0 就算「領光」。</li>
          <li><b>最安全每月</b>：用二分法試不同金額，找出「第 20 年底資產 ≥ 本金的宇宙 ≥ ${pct(o.keepP, 0)}、領光的宇宙 ≤ ${pct(o.ruinP, 1)}」的最大金額 ＝ <b>${fmt(r.safe)}</b>。</li>
          <li><b>中位數每月</b>：每個宇宙各自找出「領到第 20 年還保本」的最大金額，${o.N} 個金額排好取中間那個 ＝ <b>${fmt(r.med)}</b>（一半宇宙撐得住、一半撐不住）。</li>
          <li><b>回頭看平均每月賺</b>：每個宇宙算 （第 ${o.yrs} 年底資產 − 本金 ＋ 已領出的錢）÷ ${m} 個月，再取差的 10%／中位數／好的 10%。<br>例：照最安全額領，中位數宇宙第 ${o.yrs} 年底資產約 ${wan(r.lbSafe.v)}、已領約 ${wan(r.lbSafe.got)} → （${wan(r.lbSafe.v)} − ${wan(o.cap)} ＋ ${wan(r.lbSafe.got)}）÷ ${m} ≈ ${fmt((r.lbSafe.v - o.cap + r.lbSafe.got) / m)}（每一欄是各宇宙分別算完再排序，所以跟這個例子會有一點差）。</li>
          <li><b>都不領</b>：（第 ${o.yrs} 年底資產 − 本金）÷ ${m}；中位數宇宙第 ${o.yrs} 年底約 ${wan(r.nw.v)}。</li></ol>
          <div class="muted small">算了 ${fmt(ms / 1000, 1)} 秒。宇宙數或每段月數改了，結果會小幅變動，這是正常的抽樣差異。</div></details>`;
    }, 30);
  });
}

/* ---------------- 觀察區 ---------------- */
function renderObs() {
  const el = $("#p-obs");
  const P = STAT.pools;
  const sel = LS.get("obs_sel3", ["jk", "jg", "nc_B", "ref_0050"]);
  const live = Object.fromEntries(LIVE.combos.map(c => [c.key === "J" ? "jg" : c.key === "K" ? "jk" : "nc_" + c.key, c]));
  const grp = { core: "主角", old: "原本的主角（穩金組合）",  main: "原本的主力（含幣）", bk: "備用觀察區 第一組（含幣）", nc: "備用觀察區 第二組（只用元大）", ref: "對照：長抱 ETF（股息再投入）" };
  let h = `<h2>觀察區</h2>
   ${oldCard()}
   ${obsCard()}
   <div class="banner info small">第一組（含幣）只顯示 20 年回測，沒有每天追蹤。</div>
   <div class="card"><h3>20 年累積（log 尺度，每 1 元）</h3><div class="row small" id="obs-pick" style="margin-bottom:6px">${P.map(p => `<label><input type="checkbox" value="${p.key}" ${sel.includes(p.key) ? "checked" : ""}> ${esc(p.name)}</label>`).join("")}</div><div class="chart" style="height:320px"><canvas id="c-obs"></canvas></div></div>`;
  for (const g of ["core", "old", "nc", "main", "bk", "ref"]) {
    h += `<h3 style="margin-top:18px">${grp[g]}</h3><div class="grid g3">` + P.filter(p => p.grp === g).map(p => {
        const s = p.stats.full, u = p.uni, L = live[p.key];
        const now = L && !L.error ? L.sleeves.map(x => `<div class="row small"><span>${esc(x.name.split("（")[0])}</span><span class="sp"></span><span class="chip ${stateCls(x.state)}">${stateName(x.state)}</span></div>`).join("") : (OBS && OBS.pools[p.key] ? `<div class="small">每天紙上追蹤：${esc(OBS.from)} 起 <b class="num ${OBS.pools[p.key].eq.at(-1) >= 1 ? "pos" : "neg"}">${spct(OBS.pools[p.key].eq.at(-1) - 1)}</b>（看上面的比較圖）</div>` : `<div class="muted small">${p.crypto ? "含幣策略：只有 20 年回測，沒有每天追蹤" : "—"}</div>`);
        const kv = (l, v) => `<div><div class="muted small">${l}</div><b class="num">${v}</b></div>`;
        return `<div class="card${p.key === MAIN_POOL ? " sl GOLD" : ""}"><div class="row"><h3 style="margin:0">${esc(p.name)}</h3>${p.key === MAIN_POOL ? `<span class="chip long">主角</span>` : p.key === "jg" ? `<span class="chip half">原本的主角</span>` : ""}</div><div class="muted small">${esc(p.desc)}</div>
          <div class="grid" style="grid-template-columns:repeat(3,1fr);margin:8px 0;gap:6px">${kv("年化 20 年", pct(s.cagr))}${kv("最大回撤", pct(s.mdd))}${kv("2017 起", pct(p.stats.c17 && p.stats.c17.cagr))}${kv("宇宙中位數", u ? fmt(u.med, 0) + " 倍" : "—")}${kv("宇宙最差 5%", u ? fmt(u.p5, 0) + " 倍" : "—")}${kv("碰到 45% 回撤", u ? pct(u.stop, 1) : "—")}</div>
          ${L && !L.error ? `<div class="muted small">現在（紙上，${esc(L.end)}）：年化 ${pct(L.cagr)}、回撤 ${pct(-L.dd)}</div>` : ""}${now}
          <details><summary>逐年報酬、近 5 年</summary>
            <div class="small" style="margin:6px 0">近 5 年年化 ${pct(p.stats.y5 && p.stats.y5.cagr)}、回撤 ${pct(p.stats.y5 && p.stats.y5.mdd)}${u ? `；20 年宇宙：最常見 ${fmt(u.med, 0)} 倍、最差 5% ${fmt(u.p5, 0)} 倍、碰到 45% 回撤 ${pct(u.stop, 1)}` : ""}</div>
            <div class="row small" style="gap:4px 12px">${p.years.map(y => `<span class="num">${y[0]} <span class="${y[1] >= 0 ? "pos" : "neg"}">${spct(y[1], 0)}</span></span>`).join("")}</div>
          </details></div>`;
      }).join("") + `</div>`;
  }
  h += `<div class="muted small" style="margin-top:8px">回測期間 ${esc(STAT.start)}～${esc(STAT.end)}。第二組「現在」欄是用真實收盤價每天算的訊號（紙上），不會下單。</div>`;
  el.innerHTML = h;
  const draw = () => {
    const ks = [...el.querySelectorAll("#obs-pick input:checked")].map(i => i.value); LS.set("obs_sel3", ks);
    const pal = ["--gold", "--us", "--tw", "--pos", "--muted", "--fg"];
    lineChart("c-obs", ks.map((k, i) => { const p = P.find(x => x.key === k); return { label: p.name, data: p.eq.map((v, j) => ({ x: STAT.months[j], y: v })).filter(d => d.y != null), color: cssVar(pal[i % pal.length]) }; }), true);
  };
  el.querySelectorAll("#obs-pick input").forEach(i => i.addEventListener("change", draw));
  if (OBS) lineChart("c-obs-live", Object.entries(OBS.pools).map(([k, p], i) => ({ label: p.name, data: p.d.map((d, j) => ({ x: d, y: p.eq[j] })), color: cssVar(["--us", "--tw", "--gold"][i % 3]) })), false);
  draw();
}

// 原本的主角「穩金組合」：每天的訊號、紙上模擬、下單方法都還在這裡看得到
function oldCard() {
  if (!OLD || OLD.error || OLD === B) return "";
  const sls = sleevesNow(OLD); const p = pool("jg");
  return `<details class="card" style="margin-bottom:12px"><summary><b>原本的主角：穩金組合</b>（00631L 回撤出場 37／黃金 37／QQQ 21／0050 5）${p ? `　20 年年化 ${pct(p.stats.full.cagr)}、回撤 ${pct(p.stats.full.mdd)}` : ""}</summary>
    <div class="banner info small" style="margin-top:8px">2026-12 起主角換成<b>${esc(MAIN)}</b>。穩金組合每天照樣紙上追蹤，訊號和下單方法都留在這裡給你對照；它的 00631L 訊號跟主角一樣，只是比例不同（37% 對 25%）。</div>
    ${signalCard(sls)}
    <div class="grid g4" style="margin-top:12px">${sls.map(sl => `<div class="card sl ${sl.key}"><div class="row"><b>${esc(SHORT[sl.key])}</b><span class="muted small">${pct(sl.w, 0)}</span><span class="sp"></span><span class="chip ${stateCls(sl.stateNow)}">${stateName(sl.stateNow)}</span></div><div class="small muted">${esc(sl.name)}</div></div>`).join("")}</div>
    <div class="small" style="margin-top:8px">紙上模擬：${esc(OLD.start)} 起年化 ${pct(OLD.cagr)}、離高點 ${pct(-OLD.dd)}。最近的進出場：${OLD.moves.slice(-3).reverse().map(m => `${esc(m.d)} ${esc(SHORT[m.j] || m.j)} ${m.t ? esc(m.t) : `${stateName(m.from)} → ${stateName(m.to)}`}`).join("；") || "—"}</div>
    ${opsCard(sls, "穩金組合怎麼操作（舊的做法，留著對照）")}
    <div class="muted small">提領數字（洗牌法，${wan(6e6)}）：${STAT.wd_J ? `馬上領 ${fmt(6e6 * STAT.wd_J.scen[0].safe.w)}、第 2 年起 ${fmt(6e6 * STAT.wd_J.scen[1].safe.w)}、第 6 年起 ${fmt(6e6 * STAT.wd_J.scen[2].safe.w)} 元／月` : "—"}。原本的五個計劃書（P1–P5）也還在「<a href="#plan">計劃書</a>」頁。</div></details>`;
}
function obsCard() {
  if (!OBS) return `<div class="banner warn">RB-4、AX-10b 的每日追蹤資料還沒產生，等下一次自動更新。</div>`;
  const P = OBS.pools; const ks = Object.keys(P);
  const ret = (p, from) => { const i = p.d.findIndex(d => d >= from); return i < 0 ? null : p.eq.at(-1) / p.eq[i] - 1; };
  const mdd = p => { let hi = -1e9, m = 0; for (const v of p.eq) { hi = Math.max(hi, v); m = Math.max(m, 1 - v / hi); } return m; };
  const m1 = addMonths(today(), -1), m3 = addMonths(today(), -3);
  const st = OBS.state; const C = st.crypto || {};
  const cpos = k => Object.values(C[k] || {}).map(v => v > 0 ? `多 ${fmt(v * 100)}%` : v < 0 ? `空 ${fmt(-v * 100)}%` : "空手").join("／");
  const stale = !OBS.need_key && (!OBS.crypto_ok || daysBetween(OBS.crypto_last.slice(0, 10), today()) > 2);
  return `<div class="card"><h3>每天紙上追蹤：RB-4、AX-10b vs 台美金三腳（${esc(OBS.from)} 起，每 1 元）</h3>
    ${OBS.need_key ? `<div class="banner bad small"><b>還沒設定 RB_KEY</b>：幣策略是加密放的，要到 GitHub 設定鑰匙才會每天更新（步驟在「說明」頁）。下面是 ${esc(OBS.crypto_last || "")} 之前的結果。</div>` : ""}
    ${stale ? `<div class="banner warn small">幣安資料這次沒抓到或太舊（最新到 ${esc(OBS.crypto_last)}），RB-4、AX-10b 的幣部分是舊的；自動更新會再試。</div>` : ""}
    <div class="chart"><canvas id="c-obs-live"></canvas></div>
    <div class="tw"><table class="tbl small" style="margin-top:6px"><tr><th>組合</th><th class="r">${esc(OBS.from.slice(5))} 起</th><th class="r">近 3 個月</th><th class="r">近 1 個月</th><th class="r">期間最大回撤</th></tr>
      ${ks.map(k => `<tr><td><b>${esc(P[k].name)}</b></td>${[ret(P[k], OBS.from), ret(P[k], m3), ret(P[k], m1)].map(x => `<td class="r num ${x >= 0 ? "pos" : "neg"}">${spct(x)}</td>`).join("")}<td class="r num">${pct(-mdd(P[k]))}</td></tr>`).join("")}</table></div>
    <details><summary>現在的部位（紙上）</summary><div class="small" style="margin-top:6px">
      幣策略（BTC／ETH，以子策略資金為 1）：S1 ${cpos("S1")}；S2 ${cpos("S2")}；S3 ${cpos("S3")}；S4 ${cpos("S4")}；S5 ${cpos("S5")}<br>
      00631L 回撤出場：${stateName(st.TW50h)}；UDOW：${st.UDOW ? "UDOW" : "半倉 DIA"}；0050 波動調整：${fmt(st.VM * 100)}%；QQQ 拉回買：${st.PB ? "持有 QLD" : "空手"}；TQQQ 趨勢：${stateName(st.TQQQ200)}<br>
      BTC ${fmt(OBS.btc)} 美元，幣資料到 ${esc(OBS.crypto_last)}；更新 ${esc(OBS.made)}<br>
      幣價來源順序：幣安 API → 幣安檔案庫 → OKX → Coinbase。這次：${Object.entries(OBS.crypto_status || {}).map(([k, v]) => `${esc(k.replace("USDT", ""))} ${esc((v.used || []).join("＋") || (v.ok ? "已是最新" : "沒抓到"))}`).join("；")}</div></details>
    <div class="muted small">每天收盤後用公開價格自動算（幣：幣安公開 5 分 K，用跟機器人同一套幣策略；股票、黃金：跟台美金三腳同一份資料）。不下單、不用帳號。訊號用收盤價、隔天起持有，跟回測（隔天開盤換倉）會有一點差。三個組合都用同一套方法算，所以這裡的台美金三腳跟總覽的紙上模擬會略有不同。</div></div>`;
}

/* ---------------- 歷史：20 年進出場標記、每次賺賠 ---------------- */
const HC = [["jk", "積電穩金進取（主角）", "--gold", ["TW50h"]], ["jg", "穩金組合", "--pos", ["TW50h"]], ["nc_B", "台美金三腳", "--us", ["TW50h", "TQQQ200"]], ["rb4", "RB-4", "--tw", ["TW50h"]], ["ref_631", "00631L 長抱", "--warn-fg", []], ["ref_0050", "0050 長抱", "--pos", []]];
const SIGN = { TW50h: "00631L 回撤出場", TQQQ200: "TQQQ 趨勢（QQQ 200 日線）" };
function histOpt() { return Object.assign({ sel: ["jk", "jg"], mk: true, log: true, per: "all", sig: ["TW50h"], tm: "amt" }, LS.get("hopt2", {})); }
const PER = { all: ["全部", "2006-01-01", "2099-12-31"], a: ["2006–2012", "2006-01-01", "2012-12-31"], b: ["2013–2019", "2013-01-01", "2019-12-31"], c: ["2020 至今", "2020-01-01", "2099-12-31"] };
function histScale(Hs) {          // 舊的 Yahoo 歷史是分割前的價格尺度 → 換成現在 00631L 的價格（跟元大 App 看到的一樣）
  const L = (LIVE.bench || {})["00631L"]; if (!L) return 1;
  const x = [...L].reverse().find(q => q[0] <= STAT.end); const h = Hs.px.TW50h.at(-1);
  return x && h ? x[1] / h : 1;
}
function renderHist() {
  const el = $("#p-hist"); const Hs0 = STAT.hist;
  if (!Hs0) { el.innerHTML = `<div class="banner warn">歷史資料還沒產生。</div>`; return; }
  const f6 = histScale(Hs0);
  const Hs = { ...Hs0, ev: { ...Hs0.ev, TW50h: Hs0.ev.TW50h.map(e => ({ ...e, px: e.px * f6 })) }, tr: { ...Hs0.tr, TW50h: Hs0.tr.TW50h.map(t => ({ ...t, pin: t.pin * f6, pout: t.pout * f6 })) } };
  const o = histOpt(); const [, p0, p1] = PER[o.per];
  const chk = (name, val, on, lab) => `<label style="white-space:nowrap"><input type="checkbox" data-h="${name}" value="${val}" ${on ? "checked" : ""}> ${lab}</label>`;
  const seg = (key, opts) => `<span class="seg">${opts.map(([v, lab]) => `<button type="button" class="${o[key] === v ? "on" : ""}" data-hs="${key}" data-v="${v}">${lab}</button>`).join("")}</span>`;
  // 每次交易統計
  const statRow = k => { const T = Hs.tr[k].filter(t => t.in >= p0 && t.in <= p1); if (!T.length) return ""; const r = T.map(t => t.ret); const w = r.filter(x => x > 0), l = r.filter(x => x <= 0);
    const avg = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : null;
    return `<tr><td><b>${esc(SIGN[k])}</b></td><td class="r num">${T.length}</td><td class="r num">${pct(w.length / T.length, 0)}</td><td class="r num pos">${spct(avg(w), 1)}</td><td class="r num neg">${spct(avg(l), 1)}</td><td class="r num pos">${spct(Math.max(...r), 0)}</td><td class="r num neg">${spct(Math.min(...r), 1)}</td><td class="r num">${fmt(avg(T.map(t => t.days)), 0)} 天</td></tr>`; };
  const tlist = o.sig.flatMap(k => Hs.tr[k].filter(t => t.in >= p0 && t.in <= p1).map(t => ({ ...t, k }))).sort((a, b) => a.in < b.in ? 1 : -1);
  const live = sleevesNow().find(x => x.key === "TW50h");
  // 每次下單金額：組合在期間開始時是 600 萬。照規則＝進場那週的組合總資產 × 00631L 比例（每月調比例，所以賺了部位變大、賠了變小）
  const START = 6e6, WT = { jk: .25, jg: .37 };
  const ixS = Hs.d.findIndex(d => d >= p0);
  const wkAt = d => { let lo = ixS, hi = Hs.d.length - 1, r = ixS; while (lo <= hi) { const m = (lo + hi) >> 1; if (Hs.d[m] <= d) { r = m; lo = m + 1; } else hi = m - 1; } return r; };
  const MON = {};  // MON[key] = { rule: Map(in→{amt,pl}), own, fix, sumRule, sumOwn, sumFix, n }
  { const T6 = Hs.tr.TW50h.filter(t => t.in >= p0 && t.in <= p1).slice().sort((a, b) => a.in < b.in ? -1 : 1);
    for (const k of Object.keys(WT)) { if (!Hs.eq[k] || ixS < 0) continue; const w = WT[k], base = Hs.eq[k][ixS]; let own = START * w; const R = { rule: new Map(), sumRule: 0, sumOwn: 0, sumFix: 0, n: T6.length, own0: START * w };
      for (const t of T6) { const amt = START * Hs.eq[k][wkAt(t.in)] / base * w; R.rule.set(t.in, { amt, pl: amt * t.ret, own, plOwn: own * t.ret }); R.sumRule += amt * t.ret; R.sumOwn += own * t.ret; own *= 1 + t.ret; R.sumFix += START * w * t.ret; }
      { let st = 0, c = 1; R.mxL = 0; R.worst = 1; R.worstN = 0; for (const t of T6) { if (t.ret <= 0) { st++; c *= 1 + t.ret; R.mxL = Math.max(R.mxL, st); if (c < R.worst) { R.worst = c; R.worstN = st; } } else { st = 0; c = 1; } } }
      R.ownEnd = own; R.last = T6.length ? R.rule.get(T6[T6.length - 1].in).amt : null; MON[k] = R; } }
  const monCell = (k, t) => { const m = MON[k] && MON[k].rule.get(t.in); if (!m) return `<td class="r muted">—</td>`; const c = m.pl > 0 ? "pos" : "neg";
    return `<td class="r num">下 ${wan(m.amt)}<br><b class="${c}">${m.pl > 0 ? "+" : "−"}${wan(Math.abs(m.pl))}</b></td>`; };
  const sumCard = MON.jk ? (() => { const J = MON.jk, G = MON.jg; const sg = v => `<b class="${v >= 0 ? "pos" : "neg"}">${v >= 0 ? "+" : "−"}${wan(Math.abs(v))}</b>`;
    return `<div class="banner info small" style="margin-top:8px"><b>賠了下次就下少一點、賺了下次就下多一點</b>（${esc(PER[o.per][0])}，組合一開始 600 萬，${J.n} 次進場）：
      <div class="tw"><table class="tbl small" style="margin-top:6px"><tr><th>下單方式</th><th class="r">積電穩金進取<br><span class="muted">（00631L 一開始 ${wan(J.own0)}）</span></th>${G ? `<th class="r">穩金組合<br><span class="muted">（一開始 ${wan(G.own0)}）</span></th>` : ""}</tr>
        <tr><td><b>照規則</b>：每次用「當時總資產 × 比例」下單（控制台就是這樣算）</td><td class="r num">00631L 累計 ${sg(J.sumRule)}<br><span class="muted">最後一次下 ${wan(J.last)}</span></td>${G ? `<td class="r num">${sg(G.sumRule)}<br><span class="muted">最後一次下 ${wan(G.last)}</span></td>` : ""}</tr>
        <tr><td>只用 00631L 這份剩下的錢（不從別的部位補）</td><td class="r num">${sg(J.sumOwn)}<br><span class="muted">${wan(J.own0)} → ${wan(J.ownEnd)}</span></td>${G ? `<td class="r num">${sg(G.sumOwn)}<br><span class="muted">${wan(G.own0)} → ${wan(G.ownEnd)}</span></td>` : ""}</tr>
        <tr><td>每次都固定下一樣多（不管之前賺賠）</td><td class="r num">${sg(J.sumFix)}</td>${G ? `<td class="r num">${sg(G.sumFix)}</td>` : ""}</tr></table></div>
      <div style="margin-top:4px">賠的時候每次只賠一點點（這段期間最長連賠 ${J.mxL} 次；連賠最慘的一段是 ${J.worstN} 次，部位縮到原本的 ${pct(J.worst, 0)}），賺的時候一次賺很多，而且賺完下次是用變大的錢去賺，所以<b>「賠了就下少一點」不會讓你 cover 不回來，反而比固定金額多賺很多</b>。逐筆明細的金額就是照規則算的。</div></div>`; })() : "";
  let h = `<h2>20 年歷史：什麼時候進場、出場，每次賺多少</h2>
    <div class="card"><div class="row small" style="gap:6px 14px"><b>要比較的組合：</b>${HC.map(([k, n]) => chk("sel", k, o.sel.includes(k), n)).join("")}</div>
      <div class="row small" style="gap:8px;margin-top:8px">${seg("per", Object.entries(PER).map(([k, v]) => [k, v[0]]))}${seg("log", [[true, "對數"], [false, "一般"]])}${seg("mk", [[true, "顯示進出場"], [false, "不顯示"]])}</div>
      <div class="chart" style="height:360px;margin-top:8px"><canvas id="c-hist"></canvas></div>
      <div class="small muted">▲ 綠＝進場（買滿）　◆ 橘＝減半或從減半加回　▼ 紅＝全部出場。標記畫在那個組合自己的線上：積電穩金進取、穩金組合和 RB-4 只標 00631L（台積電、黃金、QQQ 都是長抱，沒有進出場）（RB-4 的幣策略交易太多、這裡不畫），台美金三腳另外標 TQQQ（藍色邊框）。長抱的組合沒有進出場。每週一個點，標記在訊號那天所在的那一週。</div></div>
    <div class="card" style="margin-top:12px"><h3>每一次進場，賺還是賠</h3>
      <div class="row small" style="gap:6px 14px">${Object.keys(SIGN).map(k => chk("sig", k, o.sig.includes(k), SIGN[k] + (k === "TW50h" ? "（每個組合都有）" : "（只有台美金三腳）"))).join("")}</div>
      <div class="row small" style="gap:8px;margin-top:8px">長條圖顯示：${seg("tm", [["amt", "每次賺賠金額（積電穩金進取，照規則）"], ["pct", "每次報酬 %"]])}</div>
      <div class="chart" style="height:280px;margin-top:8px"><canvas id="c-trade"></canvas></div>
      <div class="tw"><table class="tbl small" style="margin-top:8px"><tr><th>訊號</th><th class="r">進場次數</th><th class="r">賺錢的比例</th><th class="r">賺的平均</th><th class="r">賠的平均</th><th class="r">最多賺</th><th class="r">最多賠</th><th class="r">平均抱多久</th></tr>${Object.keys(SIGN).map(statRow).join("")}</table></div>
      ${sumCard}
      <div class="banner info small" style="margin-top:8px"><b>怎麼看</b>：趨勢策略<b>賺錢的次數少（大約 2～3 成），但賺的時候賺很多、賠的時候賠很少</b>。大部分進場會在幾天到幾週內小賠出場（被洗掉），真正賺錢的是少數幾次大行情，一次就把好幾次小賠賺回來。所以連續小賠好幾次是正常的，<b>不要因為連賠就不照訊號做</b>，下一次大行情可能就在後面。</div>
      <details open><summary>逐筆明細（${PER[o.per][0]}，${tlist.length} 筆，最新在上）</summary><div class="tw"><table class="tbl small"><tr><th>訊號</th><th>進場（收盤）</th><th>出場（收盤）</th><th class="r">天數</th><th class="r">進場價</th><th class="r">出場價</th><th class="r">這次報酬</th><th class="r">積電穩金進取<br><span class="muted">這次下多少／賺賠</span></th><th class="r">穩金組合<br><span class="muted">這次下多少／賺賠</span></th></tr>
        ${tlist.map(t => `<tr><td>${t.k === "TW50h" ? "00631L" : "TQQQ"}</td><td class="num">${esc(t.in)}</td><td class="num">${t.open ? "<b>還抱著</b>" : esc(t.out)}</td><td class="r num">${t.days}</td><td class="r num">${fmt(t.pin, 2)}</td><td class="r num">${fmt(t.pout, 2)}</td><td class="r num ${t.ret > 0 ? "pos" : "neg"}"><b>${spct(t.ret)}</b>${t.half ? `<span class="muted">（中間減半 ${t.half} 次）</span>` : ""}</td>${t.k === "TW50h" ? monCell("jk", t) + monCell("jg", t) : `<td class="r muted">—</td><td class="r muted">—</td>`}</tr>`).join("")}</table></div>
        <div class="muted small">報酬＝那一段持有期間「這個部位」的報酬：有減半的話，減半那段只算一半，空出來的錢算銀行利息；已經扣買賣成本。「這次下多少」＝組合在這段期間一開始是 600 萬，照組合的歷史走勢算到進場那一週的總資產，再乘以放在 00631L 的比例（積電穩金進取 25%、穩金組合 37%）；之前賺了，這次就下得比較多，之前賠了，這次就下得比較少，跟控制台叫你下單的算法一樣（總資產 × 比例，每月調一次）。「賺賠」＝這次下的錢 × 這次報酬。總資產用每週的數字，跟實際每天的會差一點點。兩個組合的 00631L 進出場日期完全一樣，只是比例不同。價格是還原價，已經換成跟現在元大 App 一樣的尺度（分割、配息都調整過，所以早年的價格會很小；00631L 2014 年 10 月上市前是用 2 倍 0050 模擬的）；TQQQ 的價格欄是 QQQ（看訊號用的），報酬是 TQQQ 的（2010 年上市前用 3 倍 QQQ 模擬）。資料到 ${esc(STAT.end)}${live ? `；之後 00631L 現在是 <b>${stateName(live.stateNow)}</b>${live.last_change ? `（${esc(live.last_change.date)} ${stateName(live.last_change.from)} → ${stateName(live.last_change.to)}）` : ""}，看「主角」頁` : ""}。</div></details></div>`;
  { const PK = pool(MAIN_POOL), PJ = pool("jg"), P0 = pool("ref_0050");
    if (PK) { const yrs = PK.years.map(y => y[0]); const gy = (P, Y) => { const y = P && P.years.find(q => q[0] === Y); return y ? y[1] : null; };
      const cell = v => v == null ? `<td class="r muted">—</td>` : `<td class="r num ${v >= 0 ? "pos" : "neg"}">${spct(v, 0)}</td>`;
      h += `<div class="card" style="margin-top:12px"><h3>每一年：積電穩金進取 vs 穩金組合</h3>
        <div class="tw"><table class="tbl small"><tr><th>年</th><th class="r">積電穩金進取</th><th class="r">穩金組合</th><th class="r">0050 長抱</th><th class="r">差（積電 − 穩金）</th></tr>
        ${yrs.slice().reverse().map(Y => { const a = gy(PK, Y), b = gy(PJ, Y); return `<tr><td class="num">${Y}</td>${cell(a)}${cell(b)}${cell(gy(P0, Y))}<td class="r num ${a - b >= 0 ? "pos" : "neg"}">${a != null && b != null ? spct(a - b, 1) : "—"}</td></tr>`; }).join("")}</table></div>
        <div class="muted small">20 年合計：積電穩金進取年化 ${pct(PK.stats.full.cagr)}、最大回撤 ${pct(PK.stats.full.mdd)}；穩金組合 ${PJ ? `${pct(PJ.stats.full.cagr)}、${pct(PJ.stats.full.mdd)}` : "—"}。00631L 的進出場兩個組合一樣，差別來自台積電（積電 30%）和 QQQ、0050（穩金 21%、5%）、黃金比例。2026 年是到 ${esc(STAT.end)}。</div></div>`; } }
  el.innerHTML = h;
  el.querySelectorAll("[data-h]").forEach(c => c.addEventListener("change", () => { const n = histOpt(); n[c.dataset.h] = [...el.querySelectorAll(`[data-h="${c.dataset.h}"]:checked`)].map(x => x.value); LS.set("hopt2", n); renderHist(); }));
  el.querySelectorAll("[data-hs]").forEach(b => b.addEventListener("click", () => { const n = histOpt(); const v = b.dataset.v; n[b.dataset.hs] = v === "true" ? true : v === "false" ? false : v; LS.set("hopt2", n); renderHist(); }));
  if (!window.Chart) return;
  // 圖 1：組合曲線＋進出場標記
  const ix = Hs.d.map((d, i) => d >= p0 && d <= p1 ? i : -1).filter(i => i >= 0); const labels = ix.map(i => Hs.d[i]);
  const wk = d => { let lo = 0, hi = ix.length - 1; while (lo < hi) { const m = (lo + hi) >> 1; if (labels[m] < d) lo = m + 1; else hi = m; } return lo; };
  const sets = [];
  for (const [k, n, c, sig] of HC) {
    if (!o.sel.includes(k)) continue; const col = cssVar(c); const base = Hs.eq[k][ix[0]];
    const ys = ix.map(i => Hs.eq[k][i] / base);
    sets.push({ type: "line", label: n, data: ys, borderColor: col, backgroundColor: col, pointRadius: 0, borderWidth: 2, order: 2 });
    if (!o.mk) continue;
    for (const sg of sig) {
      const evs = Hs.ev[sg].filter(e => e.d >= p0 && e.d <= p1);
      const mk = (f, lab, color, style, rot) => { const pts = evs.filter(f).map(e => { const j = wk(e.d); return { x: labels[j], y: ys[j], e }; });
        if (pts.length) sets.push({ type: "scatter", label: `${n}・${sg === "TW50h" ? "00631L" : "TQQQ"}${lab}`, data: pts, pointStyle: style, rotation: rot, pointRadius: 6, pointHoverRadius: 8, backgroundColor: color, borderColor: sg === "TQQQ200" ? cssVar("--us") : color, borderWidth: sg === "TQQQ200" ? 2 : 1, order: 1, mk: true }); };
      mk(e => e.t > e.f && e.t === 1 && e.f === 0, "進場", cssVar("--pos"), "triangle", 0);
      mk(e => (e.t === 0.5 || (e.f === 0.5 && e.t === 1)) || (e.f === 0 && e.t === 0.5), "減半／加回", cssVar("--warn-fg"), "rectRot", 0);
      mk(e => e.t === 0, "出場", cssVar("--neg"), "triangle", 180);
    }
  }
  if (charts["c-hist"]) charts["c-hist"].destroy();
  charts["c-hist"] = new Chart($("#c-hist"), { data: { labels, datasets: sets },
    options: { responsive: true, maintainAspectRatio: false, animation: false, interaction: { mode: "nearest", intersect: true },
      scales: { x: { type: "category", ticks: { maxTicksLimit: 6, color: cssVar("--muted") }, grid: { display: false } },
        y: { type: o.log ? "logarithmic" : "linear", ticks: { color: cssVar("--muted"), callback: v => o.log ? (Number.isInteger(Math.log10(v)) || [2, 5].includes(+String(v)[0]) ? v + "x" : "") : v.toFixed(1) + "x" }, grid: { color: cssVar("--line") } } },
      plugins: { legend: { labels: { color: cssVar("--fg"), boxWidth: 12, filter: it => !sets[it.datasetIndex].mk } },
        tooltip: { callbacks: { label: c => { const e = c.raw && c.raw.e; return e ? `${c.dataset.label}：${e.d} 收 ${fmt(e.px, 2)}（${stateName(e.f)} → ${stateName(e.t)}）` : `${c.dataset.label}: ${(+c.parsed.y).toFixed(2)}x`; } } } } } });
  // 圖 2：每次賺賠
  if (charts["c-trade"]) charts["c-trade"].destroy();
  const amtMode = o.tm === "amt" && MON.jk;
  const tl = [...tlist].reverse().filter(t => !amtMode || t.k === "TW50h");
  const yv = t => amtMode ? MON.jk.rule.get(t.in).pl / 1e4 : t.ret * 100;
  charts["c-trade"] = new Chart($("#c-trade"), { type: "bar", data: { labels: tl.map(t => t.in), datasets: [{ label: amtMode ? "每次賺賠（萬）" : "每次報酬", data: tl.map(yv),
      backgroundColor: tl.map(t => t.ret > 0 ? cssVar("--pos") : cssVar("--neg")), borderColor: tl.map(t => t.k === "TQQQ200" ? cssVar("--us") : "transparent"), borderWidth: tl.map(t => t.k === "TQQQ200" ? 2 : 0) }] },
    options: { responsive: true, maintainAspectRatio: false, animation: false,
      scales: { x: { ticks: { maxTicksLimit: 6, color: cssVar("--muted") }, grid: { display: false } }, y: { ticks: { color: cssVar("--muted"), callback: v => amtMode ? fmt(v) + " 萬" : v + "%" }, grid: { color: cssVar("--line") } } },
      plugins: { legend: { display: false }, tooltip: { callbacks: { title: c => { const t = tl[c[0].dataIndex]; return `${t.k === "TW50h" ? "00631L" : "TQQQ"} ${t.in} → ${t.open ? "還抱著" : t.out}（${t.days} 天）`; }, label: c => { const t = tl[c.dataIndex]; const m = MON.jk && t.k === "TW50h" && MON.jk.rule.get(t.in); return m ? [`報酬 ${spct(t.ret)}`, `積電穩金進取：下 ${wan(m.amt)}，${m.pl >= 0 ? "賺" : "賠"} ${wan(Math.abs(m.pl))}`] : `報酬 ${spct(t.ret)}`; } } } } } });
}

/* ---------------- 說明 ---------------- */
function renderHelp() {
  const s = LIVE.status;
  $("#p-help").innerHTML = `<h2>說明</h2>
  <div class="grid g2">
  <div class="card"><h3>每天怎麼用（手動交易）</h3><ol class="rules">
    <li><b>台股收盤後（14:30 以後）</b>打開總覽：有紅色大橫幅＝00631L 有訊號，<b>下一個台股交易日開盤</b>照上面寫的股數下單。</li>
    <li>${esc(MAIN)}只有 00631L 有訊號；黃金、台積電、QQQ 長抱，不用每天看。</li>
    <li>下完單按「我已經下單了」，橫幅會變藍色。</li>
    <li>黃色「接近訊號」只是提醒，不用動。</li>
    <li><b>每月第一個交易日</b>：看「主角」頁的表，只有超過門檻的才調。</li>
    <li><b>每年一月</b>：到「提領」頁照步驟領一整年的錢。</li></ol>
    <div class="muted small">美股 23 小時交易、盤前盤後的價格都不用管，訊號只用正式收盤價。</div></div>
  ${B && !B.error ? opsCard(B.sleeves, `主角「${MAIN}」每個部位怎麼下單`) : ""}
  <div class="card"><h3>資料從哪裡來</h3><ul class="rules small">
    <li>GitHub Actions 每天自動跑：台灣時間 14:40、15:40（台股收盤後）、早上 5:30、6:30、9:30（美股收盤後，9:30 是補抓）。GitHub 的排程常會晚 1–2 小時。</li>
    <li>每一支至少 3 個來源：美股 Yahoo → Stooq → Nasdaq → FinMind → CNBC；台股 Yahoo → 證交所 → FinMind → 證交所即時；加權指數 Yahoo → 證交所 → FinMind；匯率 Yahoo → Stooq → FinMind → 台銀 → 兩個匯率 API。幣價（觀察區）：幣安 API → 幣安檔案庫 → OKX → Coinbase。全部都抓不到才沿用上次的價格，並在總覽和穩金組合頁顯示黃色警告。</li>
    <li>如果警告一直在：到元大 App 看收盤價，填在「主角」頁最下面，網頁會幫你重算。</li></ul>
    ${LIVE.health ? `<div class="small" style="margin:6px 0"><b>每個來源現在還活著嗎</b>（每次更新都會測一下）：<div class="row" style="gap:4px 8px;margin-top:4px">${Object.entries(LIVE.health).map(([k, v]) => `<span class="chip ${v.ok ? "long" : "flat"}">${v.ok ? "✓" : "✗"} ${esc(k)}</span>`).join("")}</div><div class="muted">✗ 只代表那個來源這次不通；只要同一支資料還有別的來源是 ✓，就不影響。</div></div>` : ""}
    <div class="tw"><table class="tbl small"><tr><th>代號</th><th>最後日期</th><th>來源</th></tr>${Object.entries(s).map(([k, v]) => `<tr><td>${esc(k)}</td><td class="num">${esc(v.last || "—")}</td><td>${v.ok ? esc(v.src) : `<span class="neg">沒抓到</span>`}</td></tr>`).join("")}</table></div></div>
  <div class="card"><h3>手機通知（Telegram，可選）</h3><div class="small">有新訊號、接近訊號、資料抓不到、月初、一月領錢時，自動傳 Telegram 給你（同一件事只傳一次）。目前狀態：${LIVE.tg ? "<b class='pos'>已開啟</b>" : "<b>還沒設定</b>"}。設定一次就好：</div><ol class="rules small">
    <li>用原本機器人的 Telegram Bot Token（或在 Telegram 找 @BotFather 輸入 /newbot 開一個新的），再傳一句話給你的機器人。</li>
    <li>到 GitHub 的 News-learn 倉庫 → Settings → Secrets and variables → Actions → New repository secret。</li>
    <li>新增 <code>TG_TOKEN</code>（Bot Token）和 <code>TG_CHAT</code>（你的 chat id，跟原本機器人用的一樣）。</li>
    <li>下次自動更新就會開始傳。</li></ol></div>
  <div class="card"><h3>RB-4、AX-10b 每日追蹤的鑰匙（RB_KEY）</h3><div class="small">幣策略的程式是加密後才放上 GitHub 的，別人看不到內容。GitHub 每天要用鑰匙解開才能算。目前狀態：${OBS && !OBS.need_key ? "<b class='pos'>正常</b>" : "<b class='neg'>還沒設定</b>"}。</div><ol class="rules small">
    <li>到 GitHub 的 News-learn → Settings → Secrets and variables → Actions → New repository secret。</li>
    <li>Name 填 <code>RB_KEY</code>，Secret 貼上 Claude 給你的那一串鑰匙（不要放在這個網站或其他公開的地方）。</li>
    <li>鑰匙弄丟了也沒關係：請 Claude 重新加密、給你新的一串。</li></ol></div>
  <div class="card"><h3>隱私</h3><ul class="rules small">
    <li>密碼頁只是擋路人：這個網站放在公開的 GitHub，懂程式的人還是看得到價格資料和程式碼（裡面沒有你的帳號、持股或金額）。</li>
    <li>你輸入的持股、本金、提領設定只存在<b>這台裝置的瀏覽器</b>裡，換手機要重填。</li>
    <li>不要在這裡輸入帳號、密碼或身分證字號。</li></ul></div>
  <div class="card"><h3>主角「${esc(MAIN)}」的來源</h3><div class="small">積電穩金進取＝原本的穩金組合，把大部分 QQQ 和 0050 換成<b>台積電長抱</b>、黃金拉高到 40%：00631L 回撤出場 25%／黃金 40%／台積電 30%／QQQ 5%。排行榜第 3 名，五關驗證 10 分（第 1 名是它再加「用賺來的錢買比特幣趨勢」）。
    ${pool(MAIN_POOL) ? `20 年回測（2006–2026）：年化 ${pct(pool(MAIN_POOL).stats.full.cagr)}、最大回撤 ${pct(pool(MAIN_POOL).stats.full.mdd)}、夏普 ${fmt(pool(MAIN_POOL).stats.full.sharpe, 2)}。` : ""}
    （這裡的年化用日曆年算；排行榜寫的 17.3% 是同一條回測線，用「一年 252 個交易日」算，所以看起來少一點。）
    五關（10 年、每種 2000 個宇宙）：照歷史洗牌賠錢機率約 0.4%；未來報酬砍半（降速）約 11.6%；造價打折約 11.8%；網路泡沫、金融海嘯、2022、日本化最大跌 37%／27%／23%／42%。
    為什麼換：台積電不用換匯、2011、2012、2015、2018 這些大盤不好的年份還是正報酬，剛好補到穩金組合賠錢的年份，所以三種變差宇宙的賠錢機率都比較低。
    要注意：00631L 持有時，加上它裡面的台積電，實際押在台積電上約 5 成；台積電或台海出事時會比穩金組合痛。原本的穩金組合還在「<a href="#obs">觀察區</a>」可以看。這些都是回測和模擬，不保證未來。</div></div>
  </div>`;
}

/* ---------------- 累積獲利比較（20 年回測 ＋ 之後每天收盤自動接上） ---------------- */
function pool(k) { return (STAT.pools || []).find(p => p.key === k); }
const CMP = [["jk", "積電穩金進取", "--gold"], ["jg", "穩金組合", "--fg"], ["nc_B", "台美金三腳", "--us"], ["rb4", "RB-4", "--tw"], ["ref_631", "00631L 長抱", "--warn-fg"], ["ref_0050", "0050 長抱", "--pos"], ["ref_0056", "0056 長抱", "--muted"], ["ref_qqq", "那斯達克 100", "--c1"], ["ref_spx", "標普 500", "--c2"], ["ref_tqqq", "TQQQ 長抱", "--c3"], ["ref_khh", "高雄房地產（5 倍）", "--c4"], ["ref_khh1", "高雄房地產（不貸款）", "--c5"]];
const BENCH = { ref_631: "00631L", ref_0050: "0050", ref_0056: "0056", ref_qqq: "QQQ", ref_tqqq: "TQQQ" };
function liveDaily(k) {                     // 回測結束之後的每日價值（同一個組合的紙上模擬，或還原價）
  if (k === "jk") return B && !B.error && B.key === MAIN_KEY ? B.eq : null;
  if (k === "jg") return OLD && !OLD.error ? OLD.eq : null;
  if (k === "nc_B") return TMG && !TMG.error ? TMG.eq : null;
  if (k === "rb4") return OBS && OBS.pools.rb4 ? OBS.pools.rb4.d.map((d, i) => [d, OBS.pools.rb4.eq[i]]) : null;
  return (LIVE.bench && LIVE.bench[BENCH[k]]) || null;
}
const CPER = { 20: "2006-01", 40: "1986-01", 60: "1966-01", 100: "1928-01" };
function cmpSeries(k, per = 20) {
  const p = pool(k); if (!p) return null;
  let pts = p.eq.map((v, j) => ({ x: STAT.months[j], y: v })).filter(d => d.y != null);
  const L = liveDaily(k); let last = STAT.end, ext = 0;
  if (L && L.length && pts.length) {
    const base = [...L].reverse().find(x => x[0] <= STAT.end);
    if (base) {
      const end = pts[pts.length - 1].y; const byM = new Map();
      for (const [d, v] of L) if (d > STAT.end) byM.set(d.slice(0, 7), [d, v]);
      for (const [m, [d, v]] of byM) { const y = end * v / base[1]; const i = pts.findIndex(q => q.x === m); if (i >= 0) pts[i].y = y; else pts.push({ x: m, y }); last = d; ext++; }
    }
  }
  // 更長的期間：2006 年以前接上模擬推估的月資料（STAT.long，2005-12＝1），再從選的那一年重新算成 1 元
  let sim = false, dead = null, start = pts[0].x, under = 0;
  const KL = per > 20 && STAT.long && (k === "ref_khh" ? STAT.long.khh && STAT.long.khh[per] : k === "ref_khh1" ? STAT.long.khh1 && STAT.long.khh1[per] : null);
  if (KL) {                                                  // 房地產：在那一年用 1 元自備款買進、一直抱到現在（嚴格版，含買賣成本，所以一開始約 0.65）
    const [y0, m0] = CPER[per].split("-").map(Number);
    pts = KL.map((v, i) => { const t = y0 * 12 + m0 - 1 + i; if (v <= 0) under++; return { x: `${Math.floor(t / 12)}-${String(t % 12 + 1).padStart(2, "0")}`, y: Math.max(v, .01) }; });
    sim = true; start = pts[0].x; ext = 0; last = STAT.end;
  } else if (per > 20) {
    const Lg = STAT.long && STAT.long.s[k];
    if (Lg && pts[0].x === STAT.months[0]) { const f = pts[0].y; pts = STAT.long.months.map((m, i) => ({ x: m, y: Lg[i] * f })).concat(pts); sim = true; }
    pts = pts.filter(q => q.x >= CPER[per]); if (!pts.length) return null;
    start = pts[0].x; const b = pts[0].y; pts = pts.map(q => ({ x: q.x, y: q.y / b }));
    const j = pts.findIndex(q => q.y < 1e-3);                  // 跌掉 99.9%：真實的基金早就清算了，當作歸零，線停在這裡
    if (j >= 0) { dead = pts[j].x; pts = pts.slice(0, j + 1).map((q, i) => i === j ? { x: q.x, y: 1e-3 } : q); }
  }
  // 年化、最大回撤、夏普：20 年用回測的數字；更長的期間用月資料自己算
  let stats = p.stats.full;
  if (per > 20) { const n = pts.length, yrs = (n - 1) / 12; let pk = 0, mdd = 0; const mr = [];
    for (let i = 0; i < n; i++) { pk = Math.max(pk, pts[i].y); mdd = Math.max(mdd, 1 - pts[i].y / pk); if (i) mr.push(pts[i].y / pts[i - 1].y - 1); }
    const mu = mr.reduce((a, b) => a + b, 0) / mr.length, sd = Math.sqrt(mr.reduce((a, b) => a + (b - mu) ** 2, 0) / mr.length);
    stats = { cagr: dead ? -1 : Math.pow(pts.at(-1).y, 1 / yrs) - 1, mdd, sharpe: sd ? mu / sd * Math.sqrt(12) : 0 }; }
  // 不複利：每個月都只用最初的 1 元，賺的拿出來放旁邊 → 1 ＋ 每月報酬加總
  const simple = [{ x: pts[0].x, y: 1 }]; let acc = 1;
  for (let i = 1; i < pts.length; i++) { acc += pts[i].y / pts[i - 1].y - 1; simple.push({ x: pts[i].x, y: acc }); }
  return { p, pts, simple, last, ext, sim, dead, start, stats, under };
}
function cmpOpt() { return Object.assign({ log: true, comp: true, per: 20, sel: ["jk", "jg", "nc_B", "ref_0050", "ref_qqq", "ref_spx", "ref_khh"] }, LS.get("cmp2", {})); }
function compareCard(id) {
  const o = cmpOpt(); const yrs = (STAT.pools.find(p => p.key === MAIN_POOL) || STAT.pools.find(p => p.key === "jg") || { years: [] }).years.slice(-3).map(y => y[0]);
  const rows = CMP.filter(([k]) => o.sel.includes(k)).map(([k, n]) => { const r = cmpSeries(k, o.per); if (!r) return ""; const s = r.stats;
    const v = (o.comp ? r.pts : r.simple).at(-1).y;
    const ye = {}; for (const q of r.pts) ye[+String(q.x).slice(0, 4)] = q.y;
    const ys = yrs.map(Y => { const v = ye[Y] != null && ye[Y - 1] != null ? ye[Y] / ye[Y - 1] - 1 : null; return v != null ? `<span class="${v >= 0 ? "pos" : "neg"}">${spct(v, 0)}</span>` : "—"; }).join("<br>");
    return `<tr${k === MAIN_POOL ? ' style="background:var(--chip)"' : ""}><td><b>${esc(n)}</b>${r.ext ? "" : ["ref_spx", "ref_khh", "ref_khh1"].includes(k) ? `<br><span class="muted small">只到 ${esc(STAT.end)}（${["ref_khh", "ref_khh1"].includes(k) ? "房價沒有每天的報價" : "沒有每天自動接"}）</span>` : '<br><span class="neg small">沒接上</span>'}${r.start > CPER[o.per] ? `<br><span class="muted small">${esc(r.start)} 才開始（之前沒有資料）</span>` : ""}${r.dead ? `<br><span class="neg small">${esc(r.dead.slice(0, 4))} 年跌掉 99.9%，當作歸零</span>` : ""}${r.under ? `<br><span class="neg small">有 ${r.under} 個月房子賣掉也還不清貸款（資不抵債，圖上畫在 0.01）</span>` : ""}</td><td class="r num">${r.dead ? '<span class="neg">歸零</span>' : pct(s.cagr)}</td><td class="r num">${pct(s.mdd, 0)}</td><td class="r num">${fmt(s.sharpe, 2)}</td><td class="r num">${o.comp ? fmt(v, 1) + "x" : "+" + fmt(v - 1, 1)}</td><td class="r num small">${ys}</td></tr>`; }).join("");
  const seg = (key, a, b) => `<span class="seg">${[[true, a], [false, b]].map(([val, lab]) => `<button type="button" class="${o[key] === val ? "on" : ""}" data-cmp="${key}" data-v="${val}">${lab}</button>`).join("")}</span>`;
  return `<div class="card" style="margin-top:12px" id="cmp-${id}"><h3 style="margin:0">累積獲利比較（每 1 元）</h3>
    <div class="muted small">${o.per > 20 ? `${CPER[o.per].slice(0, 4)}–2005 年是<b>模擬推估</b>、2006 年起回測，` : "2006 年起回測，"}${esc(STAT.end)} 之後每天收盤自動接上（最新 ${esc((cmpSeries(MAIN_POOL) || cmpSeries("jg") || {}).last || "")}）</div>
    <div class="row small" style="margin:8px 0;gap:8px">${seg("comp", "複利（賺的再投入）", "不複利（賺的拿出來）")}${seg("log", "對數尺度", "一般尺度")}<span class="seg">${[20, 40, 60, 100].map(n => `<button type="button" class="${o.per === n ? "on" : ""}" data-per="${n}">${n === 20 ? "近 20 年" : n === 100 ? "近 100 年" : `近 ${n} 年`}</button>`).join("")}</span></div>
    <div class="row small" style="gap:6px;margin-bottom:6px;flex-wrap:wrap">${CMP.filter(([k]) => pool(k)).map(([k, n, c]) => `<label class="chk" style="border-left:4px solid var(${c});padding-left:6px"><input type="checkbox" data-csel="${k}" ${o.sel.includes(k) ? "checked" : ""}> ${esc(n)}</label>`).join("")}</div>
    <div class="chart" style="height:320px"><canvas id="c-cmp-${id}"></canvas></div>
    ${o.per > 20 ? `<div class="banner warn small" style="margin-top:8px"><b>⚠ 注意：${CPER[o.per].slice(0, 4)}–2005 年這段是模擬推估的資料，不是真的發生過的價格。</b>這些組合大多在 2006 年以後才有真實（或可靠回測）的資料，更早的部分是用年度歷史資料加上推估的每日路徑接起來的，只能看「大方向」，不能當成精準數字：
      <ul class="rules" style="margin:4px 0 0">
        <li>美股：每年含息報酬照 Damodaran 的歷史資料（1928 起），1970 起用真實每日價格；那斯達克 100 在 1985 年以前不存在，用「標普 1.25 倍的漲跌」代替。</li>
        <li>台股：1967–1996 年用加權指數年底的大約數字、1997 起用真實資料；<b>1967 年以前台灣沒有股市</b>，用「美股＋台股的波動」代替。台積電 2000 年以前用台股 1.2 倍代替（不加它自己的超額報酬）。00631L、TQQQ 這些槓桿 ETF 以前都不存在，是用 2 倍、3 倍去算的。</li>
        <li>黃金：1934–1967 年是官方固定價（美國人那時候甚至不能合法持有），幾乎沒有報酬。匯率 1972 年以前當作固定。</li>
        <li><b>高雄房地產 2006 年以前完全是模擬</b>（沒有可用的房價資料）：假設房價平常每年約漲 4.5%、跟著股市景氣一起起伏、1944–45 年戰爭轟炸大跌、1986–1990 大漲、1991–2003 緩跌；2006 起接真實的高雄平均單價。每個期間都假設「在那一年用 1 元自備款買進一直住」，算法跟 20 年那條一樣嚴格。</li>
        <li>每天的漲跌路徑是用 40 種推估裡選中間那一種；換一種路徑，結果可能差很多。跌掉 99.9% 的（槓桿長抱）當作歸零。</li></ul></div>` : ""}
    <div class="tw"><table class="tbl small" style="margin-top:6px"><tr><th>組合</th><th class="r">年化</th><th class="r">最大回撤</th><th class="r">夏普</th><th class="r">${o.comp ? "累積倍數" : "累積賺（元）"}</th><th class="r">${yrs.join("<br>")}</th></tr>${rows}</table></div>
    <details><summary>這兩個切換是什麼意思</summary><ul class="rules small">
      <li><b>複利</b>：賺的錢留在裡面繼續投資，1 元會滾成「累積倍數」。真實投資（不領錢）就是這樣。</li>
      <li><b>不複利</b>：每個月都只用最初的 1 元投資，賺的錢拿出來放旁邊不再投入；線上的數字＝1 ＋ 每月報酬加總。比較像「每月把賺的領出來」，看得出每段時間各賺了多少，不會被最近幾年的大數字蓋過去。</li>
      <li><b>對數尺度</b>只是畫法：縱軸上同樣的高度代表同樣的百分比（1→2 倍和 10→20 倍一樣高），早期的漲跌看得清楚。<b>一般尺度</b>就是照金額畫，最近幾年會看起來特別陡。</li>
      <li>年化、最大回撤、夏普都是複利算的，不受切換影響。00631L 長抱 2014 年上市前是用 2 倍 0050 扣成本模擬的，2008 年那段回撤 91% 就是槓桿長抱的風險；0056 從 2007 年底上市才開始畫。積電穩金進取、穩金組合都用五關的正式引擎算；台美金三腳用比較簡化的算法，大約多算 1 個百分點。</li>
      <li><b>那斯達克 100、標普 500、TQQQ</b>：都是買了一直抱著、換成台幣算（含配息、扣費用）。TQQQ 2010 年上市前是用 3 倍那斯達克扣成本模擬的，2008 年那段幾乎歸零（最大跌 95%），這就是 3 倍槓桿長抱的風險。</li>
      <li><b>高雄房地產（5 倍，嚴格版）</b>：自備 2 成、向銀行貸 8 成，房價漲跌對你的自備款是 5 倍。每 1 元自備款：房子值 5、貸款 4（<b>30 年本息平均攤還</b>，房貸利率 2006–08 年 2.7%、2009–21 年 2.0%、之後 2.4%）。加上自己住<b>省下的房租</b>（房子現值 2%／年），扣掉<b>利息</b>和<b>房屋稅、地價稅、修繕、管理費</b>（0.8%／年）；自己的房子<b>每年折舊 1%</b>（平均單價裡有很多新房子）；線上每一點都是「<b>今天賣掉、扣仲介和稅 4%、還清貸款、扣當初買房稅費 3%</b>」實際拿得到的錢，所以一開始只有約 0.65。省下來的現金不再拿去投資。房價用高雄平均每坪單價的年度資料連起來，<b>線還是比真實平滑</b>，真實的回撤會更大。</li>
      <li><b>高雄房地產（不貸款）</b>：同一套房價和成本，但<b>全額現金買、不貸款</b>（1 倍）：每 1 元現金扣掉買房稅費 3% 後買房，一樣算省下的房租（2%／年）、扣持有成本（0.8%／年）、每年折舊 1%、今天賣掉扣 4%，所以一開始約 0.93。沒有房貸利息，也不會資不抵債，但房價漲跌不會被放大。</li></ul></details></div>`;
}
function drawCompare(id) {
  const o = cmpOpt();
  document.querySelectorAll(`#cmp-${id} [data-csel]`).forEach(b => b.onchange = () => {
    const c = cmpOpt(); c.sel = [...document.querySelectorAll(`#cmp-${id} [data-csel]`)].filter(x => x.checked).map(x => x.dataset.csel); LS.set("cmp2", c);
    const el = document.getElementById("cmp-" + id); el.outerHTML = compareCard(id); drawCompare(id);
  });
  document.querySelectorAll(`#cmp-${id} [data-per]`).forEach(b => b.onclick = () => {
    const c = cmpOpt(); c.per = +b.dataset.per; LS.set("cmp2", c);
    const el = document.getElementById("cmp-" + id); el.outerHTML = compareCard(id); drawCompare(id);
  });
  lineChart("c-cmp-" + id, CMP.filter(([k]) => o.sel.includes(k)).map(([k, n, c]) => { const r = cmpSeries(k, o.per); return r ? { label: n, data: o.comp ? r.pts : r.simple, color: cssVar(c) } : null; }).filter(Boolean), o.log, o.comp ? "x" : "");
  document.querySelectorAll(`#cmp-${id} [data-cmp]`).forEach(b => b.onclick = () => {
    const c = cmpOpt(); c[b.dataset.cmp] = b.dataset.v === "true"; LS.set("cmp2", c);
    const el = document.getElementById("cmp-" + id); el.outerHTML = compareCard(id); drawCompare(id);
  });
}

/* ---------------- 圖 ---------------- */
function cssVar(n) { return getComputedStyle(document.documentElement).getPropertyValue(n).trim() || "#888"; }
function lineChart(id, sets, log, unit = "x") {
  if (!window.Chart) return;
  if (charts[id]) charts[id].destroy();
  const cv = document.getElementById(id); if (!cv) return;
  charts[id] = new Chart(cv, {
    type: "line",
    data: { datasets: sets.map(s => ({ label: s.label, data: s.data, borderColor: s.color, backgroundColor: s.color, pointRadius: 0, borderWidth: 2, tension: 0 })) },
    options: {
      responsive: true, maintainAspectRatio: false, parsing: true, animation: false, interaction: { mode: "index", intersect: false },
      scales: { x: { type: "category", labels: [...new Set(sets.flatMap(s => s.data.map(d => d.x)))].sort(), ticks: { maxTicksLimit: 6, color: cssVar("--muted") }, grid: { display: false } },
        y: { type: log ? "logarithmic" : "linear", ticks: { color: cssVar("--muted"), callback: v => log ? (Number.isInteger(Math.log10(v)) || [2, 5].includes(+String(v)[0]) ? v + unit : "") : (Math.abs(v) >= 10 ? fmt(v) : v.toFixed(2)) + (unit && !log && v >= 2 ? unit : "") }, grid: { color: cssVar("--line") } } },
      plugins: { legend: { display: sets.length > 1, labels: { color: cssVar("--fg"), boxWidth: 12 } }, tooltip: { callbacks: { label: c => `${c.dataset.label}: ${c.parsed.y.toFixed(2)}` } } },
    },
  });
}

gate();
