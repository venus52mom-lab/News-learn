/* 台美金三腳控制台（GitHub Pages 靜態網頁）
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
  set(k, v) { try { localStorage.setItem("tmg_" + k, JSON.stringify(v)); } catch (e) { } },
};
const COLORS = { TW50h: "var(--tw)", TQQQ200: "var(--us)", GOLD: "var(--gold)" };
const SHORT = { TW50h: "00631L", TQQQ200: "TQQQ", GOLD: "黃金 GLDM" };
let LIVE = null, STAT = null, B = null;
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
    const [a, b] = await Promise.all([fetch("data/live.json?" + Date.now()).then(r => r.json()), fetch("data/static.json?v=1").then(r => r.json())]);
    LIVE = a; STAT = b; B = LIVE.combos.find(c => c.key === "B");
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
  const pages = ["home", "tmg", "wd", "obs", "help"];
  const cur = pages.includes(p) ? p : "home";
  pages.forEach(x => { $("#p-" + x).hidden = x !== cur; });
  document.querySelectorAll("nav a").forEach(a => a.classList.toggle("on", a.dataset.p === cur));
  ({ home: renderHome, tmg: renderTmg, wd: renderWd, obs: renderObs, help: renderHelp })[cur]();
  window.scrollTo(0, 0);
}

/* ---------------- 共用計算 ---------------- */
const today = () => new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10);   // 台灣日期
const daysBetween = (a, b) => Math.round((new Date(b) - new Date(a)) / 864e5);
function stateName(e) { return e >= 1 ? "持有" : e > 0 ? "半倉" : "空手"; }
function stateCls(e) { return e >= 1 ? "long" : e > 0 ? "half" : "flat"; }
function px(k) { return LIVE.px[k] ? LIVE.px[k].c : null; }
function fx() { return LIVE.fx || 32; }

// 抓不到或太舊的價格
function staleList() {
  const out = [];
  const t = today();
  for (const [k, s] of Object.entries(LIVE.status)) {
    if (!["00631L", "QQQ", "TQQQ", "GLDM", "GLD", "FX"].includes(k)) continue;
    const age = s.last ? daysBetween(s.last, t) : 99;
    if (!s.ok || age > 4) out.push({ k, last: s.last, age, ok: s.ok, err: (s.err || []).join("；") });
  }
  const runAge = (Date.now() / 1000 - LIVE.made_ts) / 3600;
  return { list: out, runAge };
}

// 讓使用者手動輸入今天收盤價時，重算訊號（跟回測同一套規則）
function recompute(sl, manual) {
  const lv = sl.lv;
  if (sl.kind === "hold" || !manual) return { state: sl.state, lv };
  const h = (lv.hist || []).slice();
  if (!h.length) return { state: sl.state, lv };
  h.push(manual);
  const n = h.length, c = manual;
  if (sl.kind === "trend") {
    const ma = h.slice(-sl.n).reduce((a, b) => a + b, 0) / Math.min(sl.n, n);
    return { state: c > ma ? 1 : 0, lv: { c, ma, gap: c / ma - 1 } };
  }
  const ma20 = h.slice(-20).reduce((a, b) => a + b, 0) / Math.min(20, n);
  const hi60 = Math.max(...h.slice(-60));
  const el = c > ma20, xl = c / hi60 - 1 < -0.15;
  let st = sl.state >= 0.5 ? 1 : 0;           // 半倉時內部狀態是「在場內」
  if (st && xl) st = 0; else if (!st && el) st = 1;
  const out = (xl && el) ? 0.5 : st;
  return { state: out, lv: { c, ma20, hi60, stop: hi60 * 0.85, dd: c / hi60 - 1, gap20: c / ma20 - 1 } };
}

// 每個子策略「現在」的狀態（含手動價格）
function sleevesNow() {
  const man = LS.get("manual", {});
  return B.sleeves.map(sl => {
    const m = man[sl.key] && man[sl.key].date === today() ? man[sl.key].px : null;
    const r = recompute(sl, m);
    return { ...sl, stateNow: r.state, lvNow: r.lv, manual: m };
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
function holdings() {
  const h = LS.get("hold", null);
  if (!h) return null;
  const f = fx();
  const v = {
    TW50h: (h.tw || 0) * (px("00631L") || 0),
    PH: (h.ph || 0) * (px("0050") || 0),
    TQQQ200: (h.tq || 0) * (px("TQQQ") || 0) * f,
    GOLD: (h.gd || 0) * (px("GLDM") || (px("GLD") ? px("GLD") / 5.0 : 0)) * f,
    cash: (h.twd || 0) + (h.usd || 0) * f,
  };
  v.total = v.TW50h + v.PH + v.TQQQ200 + v.GOLD + v.cash;
  return { h, v };
}
function capital() {
  const H = holdings();
  if (H && H.v.total > 0) return { total: H.v.total, from: "你輸入的持股" };
  const c = LS.get("cap", null);
  if (c) return { total: c, from: "你輸入的本金" };
  return { total: 1_000_000, from: "範例 100 萬（到「台美金三腳」頁輸入你的持股，數字會變成你的）" };
}
function priceOf(sl) {
  if (sl.key === "TW50h") return { p: px("00631L"), ccy: "元", unit: "股", sym: "00631L" };
  if (sl.key === "TQQQ200") return { p: px("TQQQ"), ccy: "美元", unit: "股", sym: "TQQQ" };
  return { p: px("GLDM") || (px("GLD") ? px("GLD") / 5.0 : null), ccy: "美元", unit: "股", sym: "GLDM" };
}
function toShares(sl, twd) {
  const P = priceOf(sl);
  if (!P.p) return null;
  return twd / (P.p * (P.ccy === "美元" ? fx() : 1));
}

// 下單清單：目標 vs 現在
function orders(sls, cap, H) {
  const usePH = LS.get("ph_on", false);
  const res = [];
  for (const sl of sls) {
    const tgt = cap * sl.w * sl.stateNow;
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
    if (sl.manual != null && sl.stateNow !== sl.state) ch = { date: today(), from: sl.state, to: sl.stateNow, manual: true };
    else if (sl.last_change && daysBetween(sl.last_change.date, today()) <= 4 && sl.last_change.date === sl.sig_date) ch = sl.last_change;
    if (!ch) continue;
    const id = sl.key + ":" + ch.date + ":" + ch.to;
    out.push({ sl, ch, id, acked: !!ack[id] });
  }
  return out;
}
function actionText(sl, from, to, cap) {
  const P = priceOf(sl);
  const amt = cap * sl.w * Math.abs(to - from);
  const sh = toShares(sl, amt);
  const verb = to > from ? "買進" : "賣出";
  const what = to === 0 ? `賣出全部 ${P.sym}` : to === 1 && from === 0 ? `買進 ${P.sym}（全倉）` : to === 0.5 && from === 0 ? `買進 ${P.sym}（半倉）` : to === 0.5 ? `賣掉一半 ${P.sym}` : `加碼到全倉 ${P.sym}`;
  const when = sl.key === "TW50h" ? "下一個台股交易日 9:00 開盤" : "下一個美股交易日開盤（台灣晚上 9:30／冬令 10:30）";
  return { what, verb, amt, sh, when, P };
}

/* ---------------- 總覽 ---------------- */
function renderHome() {
  const el = $("#p-home");
  if (!B || B.error) { el.innerHTML = `<div class="banner bad big"><div class="t">台美金三腳算不出來</div>${esc(B && B.error)}。請先到元大 App 看收盤價，對照「說明」頁的規則。</div>`; return; }
  const sls = sleevesNow();
  const C = capital(); const H = holdings();
  const sig = newSignals(sls);
  const st = staleList();
  let h = "";
  // 1) 新訊號：大橫幅
  for (const s of sig) {
    const a = actionText(s.sl, s.ch.from, s.ch.to, C.total);
    h += `<div class="banner ${s.acked ? "info" : "bad"} big">
      <div class="t">${s.acked ? "✓ 已處理：" : "🔔 進出場訊號："}${esc(SHORT[s.sl.key])} ${esc(stateName(s.ch.from))} → ${esc(stateName(s.ch.to))}</div>
      <div>${esc(s.ch.date)} 收盤${s.ch.manual ? "（用你手動輸入的價格算的）" : ""}：${esc(s.sl.why)}</div>
      <div class="order" style="margin-top:8px">${esc(a.when)}：${esc(a.what)}</div>
      <div>金額約 <b class="num">${wan(a.amt)}</b> 台幣${a.sh ? `，約 <b class="num">${fmt(a.sh)}</b> 股（以 ${esc(a.P.sym)} ${fmt(a.P.p, 2)} ${a.P.ccy} 估）` : ""}，帳戶：${esc(s.sl.acct)}。依據：${esc(C.from)}。</div>
      ${s.sl.key === "TW50h" && s.ch.to === 0 && LS.get("ph_on", false) ? `<div>你有開「0050 暫放另一半」：00631L 全部出場時，<b>0050 也一起賣掉</b>。</div>` : ""}
      <div class="row" style="margin-top:10px"><a class="btn sm" href="#tmg">看細節和計算</a>${s.acked ? "" : `<button class="btn sm ghost" data-ack="${esc(s.id)}">我已經下單了</button>`}</div></div>`;
  }
  // 2) 資料抓不到
  if (st.list.length || st.runAge > 30) {
    h += `<div class="banner warn"><b>⚠ 有價格沒抓到或太舊</b>：${st.list.map(x => `${esc(x.k)}（最後 ${esc(x.last || "無")}）`).join("、") || ""}${st.runAge > 30 ? `　自動更新已經 ${fmt(st.runAge)} 小時沒跑了` : ""}。
      訊號可能是舊的。請打開元大 App 看今天收盤價，到「台美金三腳」頁的「價格抓不到時」輸入，網頁會幫你重算。</div>`;
  }
  // 3) 接近觸發
  const near = sls.map(s => ({ s, t: nearInfo(s) })).filter(x => x.t);
  for (const x of near) h += `<div class="banner warn">⏳ <b>接近訊號</b>：${esc(x.t)}。今天收盤後再來看。</div>`;
  // 4) 月初調整、一月提領
  const t = today(); const mo = +t.slice(5, 7); const dd = +t.slice(8, 10);
  const oo = orders(sls, C.total, H);
  const bandHit = H ? oo.filter(o => !o.ph && o.sl.stateNow > 0 && o.tgt > 0 && Math.abs(o.cur / o.tgt - 1) > (o.sl.band || 0.1)) : [];
  if (dd <= 5 && bandHit.length) h += `<div class="banner info">📅 <b>月初調比例</b>：${bandHit.map(o => `${esc(SHORT[o.sl.key])} 偏離 ${spct(o.cur / o.tgt - 1)}`).join("、")}（超過門檻）。到「台美金三腳」頁看要買賣多少。</div>`;
  if (mo === 1) h += `<div class="banner info">💰 <b>一月是領錢月</b>：到「提領」頁看今年可以領多少、從哪一腳拿。</div>`;
  if (!sig.length && !near.length && !st.list.length) h += `<div class="banner ok">今天沒有新訊號，什麼都不用做。</div>`;

  // 狀態卡
  h += `<div class="grid g3">` + sls.map(sl => {
    const P = priceOf(sl);
    return `<a class="card sl ${sl.key}" href="#tmg" style="text-decoration:none;color:inherit">
      <div class="row"><b>${esc(SHORT[sl.key])}</b><span class="muted small">${pct(sl.w, 0)}</span><span class="sp"></span><span class="chip ${stateCls(sl.stateNow)}">${stateName(sl.stateNow)}</span></div>
      <div class="muted small" style="margin-top:6px">${esc(sl.name)}</div>
      <div style="margin-top:6px">${esc(P.sym)} <b class="num">${fmt(P.p, 2)}</b> ${P.ccy}</div>
      <div class="small" style="margin-top:6px">${esc(sl.kind === "hold" ? "長抱，不看訊號" : sl.why.split("→")[1] || "")}</div></a>`;
  }).join("") + `</div>`;

  // 紙上模擬摘要
  const yr = (B.years.find(y => y[0] === +t.slice(0, 4)) || [0, null])[1];
  h += `<div class="grid g4" style="margin-top:12px">
    <div class="card kpi"><div class="l">計算用的資金</div><div class="v num">${wan(C.total)}</div><div class="muted small">${esc(C.from)}</div></div>
    <div class="card kpi"><div class="l">紙上模擬今年</div><div class="v num ${yr >= 0 ? "pos" : "neg"}">${spct(yr)}</div><div class="muted small">從 ${esc(B.start)} 起年化 ${pct(B.cagr)}</div></div>
    <div class="card kpi"><div class="l">離高點回撤（紙上）</div><div class="v num ${B.dd > 0.15 ? "neg" : ""}">${pct(-B.dd)}</div><div class="muted small">20 年回測最大 ${pct(-0.2846)}</div></div>
    <div class="card kpi"><div class="l">美元匯率</div><div class="v num">${fmt(fx(), 2)}</div><div class="muted small">${esc(LIVE.status.FX ? LIVE.status.FX.last : "")}</div></div></div>`;
  h += `<div class="card" style="margin-top:12px"><div class="row"><h3 style="margin:0">紙上模擬（每 1 元本金）</h3><span class="sp"></span><span class="muted small">用真實收盤價、照規則每天算</span></div><div class="chart"><canvas id="c-home"></canvas></div></div>`;
  el.innerHTML = h;
  el.querySelectorAll("[data-ack]").forEach(b => b.addEventListener("click", () => { const a = LS.get("ack", {}); a[b.dataset.ack] = 1; LS.set("ack", a); renderHome(); }));
  $("#b-home").hidden = !sig.some(s => !s.acked);
  lineChart("c-home", [{ label: "台美金三腳（紙上）", data: B.eq.map(x => ({ x: x[0], y: x[1] })), color: cssVar("--gold") }], false);
}

/* ---------------- 台美金三腳 ---------------- */
function renderTmg() {
  const el = $("#p-tmg");
  if (!B || B.error) { el.innerHTML = `<div class="banner bad">資料不足，算不出來。</div>`; return; }
  const sls = sleevesNow(); const C = capital(); const H = holdings();
  const st = staleList();
  const hv = LS.get("hold", {}) || {};
  let h = `<h2>台美金三腳：00631L 回撤出場 35%／TQQQ 趨勢 25%／黃金 40%</h2>`;
  if (st.list.length) h += `<div class="banner warn"><b>⚠ 這些價格沒抓到或太舊：</b>${st.list.map(x => `${esc(x.k)}（最後 ${esc(x.last || "無")}${x.err ? "，" + esc(x.err.slice(0, 60)) : ""}）`).join("、")}。
    自動更新每天會再試（台股 14:30 後、美股收盤後各一次，失敗一小時後重試，Yahoo → Stooq → Nasdaq／證交所／台銀）。<b>如果到晚上還是這樣</b>，請用元大 App 看收盤價，填在下面「價格抓不到時」，網頁會用一樣的規則幫你算。</div>`;
  // 子策略卡
  h += `<div class="grid g3">` + sls.map(sl => sleeveCard(sl, C, H)).join("") + `</div>`;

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
    <tr><td>現金（台幣＋美元）</td><td class="r num">${wan(C.total - oo.reduce((a, o) => a + o.tgt, 0))}</td><td class="r num">${H ? wan(H.v.cash) : "—"}</td><td></td><td class="muted small">空手的那幾腳的錢</td></tr></table></div>
    <div class="note muted small">平常只有<b>訊號改變</b>才動；比例偏離只在<b>每月第一個交易日</b>檢查，00631L 偏離超過 8%、TQQQ 超過 10%、黃金超過 15% 才調。</div></div>`;

  // 我的持股
  h += `<div class="card" style="margin-top:12px"><h3>我的持股（只存在這台裝置）</h3>
    <div class="muted small">填股數就好，市值用最新收盤價和匯率算。填了以後，總覽的下單金額會照你的真實資金算。</div>
    <form id="hold-f" class="grid g3" style="margin-top:8px">
      <label class="f">00631L 股數<input name="tw" type="number" inputmode="decimal" value="${hv.tw ?? ""}"></label>
      <label class="f">TQQQ 股數<input name="tq" type="number" inputmode="decimal" value="${hv.tq ?? ""}"></label>
      <label class="f">GLDM 股數<input name="gd" type="number" inputmode="decimal" value="${hv.gd ?? ""}"></label>
      <label class="f">台幣現金（給這個組合用的）<input name="twd" type="number" inputmode="decimal" value="${hv.twd ?? ""}"></label>
      <label class="f">美元現金<input name="usd" type="number" inputmode="decimal" value="${hv.usd ?? ""}"></label>
      <label class="f">0050 股數（暫放用，可不填）<input name="ph" type="number" inputmode="decimal" value="${hv.ph ?? ""}"></label>
      <div class="row"><button type="submit">存起來</button><button type="button" class="btn ghost" id="hold-clear">清除</button></div>
    </form>
    <label class="row small" style="margin-top:6px"><input type="checkbox" id="ph-on" ${LS.get("ph_on", false) ? "checked" : ""}> 00631L 半倉時，另一半先放 0050；00631L 全部出場時 0050 一起賣（你之前選的做法）</label>
    ${H ? `<div class="small" style="margin-top:6px">目前市值：00631L ${wan(H.v.TW50h)}、TQQQ ${wan(H.v.TQQQ200)}、黃金 ${wan(H.v.GOLD)}、0050 ${wan(H.v.PH)}、現金 ${wan(H.v.cash)}，合計 <b>${wan(H.v.total)}</b></div>` : ""}</div>`;

  // 手動價格
  const man = LS.get("manual", {});
  h += `<div class="card" style="margin-top:12px"><h3>價格抓不到時：自己輸入今天收盤價</h3>
    <div class="muted small">只有在上面出現「沒抓到」警告時才需要。輸入元大 App 上的<b>今天收盤價</b>，網頁會用跟回測一樣的規則重算；只在今天有效。</div>
    <form id="man-f" class="grid g3" style="margin-top:8px">
      <label class="f">00631L 今天收盤<input name="TW50h" type="number" step="0.01" inputmode="decimal" value="${man.TW50h && man.TW50h.date === today() ? man.TW50h.px : ""}"></label>
      <label class="f">QQQ 今天收盤（美元）<input name="TQQQ200" type="number" step="0.01" inputmode="decimal" value="${man.TQQQ200 && man.TQQQ200.date === today() ? man.TQQQ200.px : ""}"></label>
      <div class="row"><button type="submit">重算</button><button type="button" class="btn ghost" id="man-clear">清除</button></div></form></div>`;

  // 圖和歷史
  h += `<div class="card" style="margin-top:12px"><h3>紙上模擬（${esc(B.start)} 起，每 1 元）</h3><div class="chart"><canvas id="c-tmg"></canvas></div>
    <div class="row small muted"><span>年化 ${pct(B.cagr)}</span><span>最大回撤 ${pct(B.mdd)}</span><span>年度：${B.years.map(y => `${y[0]} ${spct(y[1], 0)}`).join("、")}</span></div></div>`;
  h += `<div class="card" style="margin-top:12px"><h3>最近的進出場紀錄（紙上）</h3><div class="tw"><table class="tbl"><tr><th>日期（收盤）</th><th>哪一腳</th><th>變化</th></tr>
    ${B.moves.slice().reverse().slice(0, 30).map(m => `<tr><td class="num">${esc(m.d)}</td><td>${esc(m.j === "ALL" ? "全部" : SHORT[m.j] || m.j)}</td><td>${m.t ? esc(m.t) : `${stateName(m.from)} → ${stateName(m.to)}`}</td></tr>`).join("")}</table></div>
    <div class="muted small">訊號用當天收盤價算，<b>下一個交易日開盤</b>才下單。</div></div>`;
  el.innerHTML = h;
  $("#hold-f").addEventListener("submit", e => { e.preventDefault(); const f = new FormData(e.target); const o = {}; for (const [k, v] of f) o[k] = v === "" ? 0 : +v; LS.set("hold", o); renderTmg(); });
  $("#hold-clear").addEventListener("click", () => { LS.set("hold", null); renderTmg(); });
  $("#ph-on").addEventListener("change", e => { LS.set("ph_on", e.target.checked); renderTmg(); });
  $("#man-f").addEventListener("submit", e => { e.preventDefault(); const f = new FormData(e.target); const o = {}; for (const [k, v] of f) if (v !== "") o[k] = { date: today(), px: +v }; LS.set("manual", o); renderTmg(); });
  $("#man-clear").addEventListener("click", () => { LS.set("manual", {}); renderTmg(); });
  lineChart("c-tmg", [{ label: "台美金三腳（紙上）", data: B.eq.map(x => ({ x: x[0], y: x[1] })), color: cssVar("--gold") }], false);
}

function sleeveCard(sl, C, H) {
  const lv = sl.lvNow; const P = priceOf(sl);
  const tgt = C.total * sl.w * sl.stateNow;
  let rules = "", meter = "";
  if (sl.key === "TW50h") {
    rules = `<ul class="rules">
      <li><b>進場</b>：空手時，00631L 收盤<b>站上 20 日均線</b> → 隔天開盤買 35% 的錢。</li>
      <li><b>減半</b>：收盤比<b>最近 60 天最高收盤低超過 15%</b>，但還在 20 日線上 → 只留一半。</li>
      <li><b>出場</b>：收盤比 60 日高低超過 15%，<b>而且</b>跌破 20 日線 → 隔天開盤全賣。</li>
      <li>只是跌破 20 日線、沒有離高點 −15% → <b>不賣</b>。</li></ul>`;
    const lo = Math.min(lv.c, lv.ma20, lv.stop) * 0.97, hi = Math.max(lv.c, lv.ma20, lv.hi60) * 1.01;
    const X = v => ((v - lo) / (hi - lo) * 100).toFixed(1) + "%";
    meter = `<div class="meter"><b style="left:0;width:${X(lv.stop)};background:var(--neg)"></b><i style="left:${X(lv.ma20)};background:var(--us)" title="20 日線"></i><i style="left:${X(lv.stop)};background:var(--neg)" title="−15%"></i><i style="left:${X(lv.c)};background:var(--fg)" title="收盤"></i></div>
      <div class="small muted">黑＝收盤 ${fmt(lv.c, 2)}　藍＝20 日線 ${fmt(lv.ma20, 2)}　紅＝高點 −15% ${fmt(lv.stop, 2)}（60 日高 ${fmt(lv.hi60, 2)}）</div>`;
  } else if (sl.key === "TQQQ200") {
    rules = `<ul class="rules">
      <li><b>看 QQQ，不看 TQQQ</b>：QQQ 收盤<b>站上 200 日均線</b> → 隔天美股開盤買 TQQQ（25% 的錢）。</li>
      <li>QQQ 收盤<b>跌破 200 日均線</b> → 隔天開盤全賣，換成美元現金放著。</li>
      <li>美股夜盤、盤前盤後都不看，只看正式收盤。</li></ul>`;
    meter = `<div class="small">QQQ 收 <b class="num">${fmt(lv.c, 2)}</b>，200 日線 <b class="num">${fmt(lv.ma, 2)}</b>，差 <b class="num ${lv.gap >= 0 ? "pos" : "neg"}">${spct(lv.gap)}</b></div>`;
  } else {
    rules = `<ul class="rules"><li><b>一直抱著</b>，不看訊號。買 <b>GLDM</b>（費用 0.10%，比 GLD 便宜）。</li>
      <li>每月第一個交易日檢查：偏離目標 40% 超過 15%（低於 34% 或高於 46%）才調回。</li><li>需要用錢時（一月提領）優先從漲最多、超出比例的那一腳拿。</li></ul>`;
  }
  const qty = toShares(sl, tgt);
  return `<div class="card sl ${sl.key}">
    <div class="row"><h3 style="margin:0">${esc(SHORT[sl.key])}</h3><span class="muted small">權重 ${pct(sl.w, 0)}</span><span class="sp"></span><span class="chip ${stateCls(sl.stateNow)}">${stateName(sl.stateNow)}</span></div>
    <div class="muted small">${esc(sl.name)}｜${esc(sl.acct)}${sl.manual != null ? "｜用你輸入的價格" : ""}</div>
    ${meter}
    <div class="small" style="margin-top:6px">${esc(sl.kind === "hold" ? "長期持有" : sl.why)}</div>
    <div style="margin-top:8px">目標部位：<b class="num">${wan(tgt)}</b>${qty ? `（約 ${fmt(qty)} 股 ${esc(P.sym)} @ ${fmt(P.p, 2)} ${P.ccy}）` : ""}</div>
    ${sl.last_change ? `<div class="muted small">上次訊號：${esc(sl.last_change.date)} ${stateName(sl.last_change.from)} → ${stateName(sl.last_change.to)}</div>` : ""}
    <details><summary>進出場規則</summary>${rules}</details></div>`;
}

/* ---------------- 提領 ---------------- */
function renderWd() {
  const el = $("#p-wd"); const W = STAT.wd;
  const cfg = LS.get("wd", { cap: 5_000_000, start: today(), delay: 0, mode: "fixed" });
  const scen = W.scen.reduce((a, s) => (a[s.delay] = s, a), {});
  const cap = +cfg.cap || 0;
  const S = scen[cfg.delay];
  // 現在的資產：有輸入持股就用持股；否則本金 × 紙上模擬從開始日到現在的漲跌
  const H = holdings();
  let now = cap, nowFrom = "本金（還沒開始或沒輸入持股）";
  if (H && H.v.total > 0) { now = H.v.total; nowFrom = "你輸入的持股市值"; }
  else if (cfg.start < today()) {
    const e0 = B.eq.find(x => x[0] >= cfg.start); const e1 = B.eq[B.eq.length - 1];
    if (e0) { now = cap * e1[1] / e0[1]; nowFrom = `本金 × 紙上模擬從 ${cfg.start} 到現在的漲跌（${spct(e1[1] / e0[1] - 1)}）`; }
  }
  const months = Math.max(0, Math.floor(daysBetween(cfg.start, today()) / 30.44));
  const started = months >= cfg.delay;
  const base = cap * S.safe.w;
  // 好年／壞年：去年報酬
  const ly = (B.years.find(y => y[0] === +today().slice(0, 4) - 1) || [0, null])[1];
  let k = 1, why = "普通年：領基本額";
  if (now < 0.8 * cap) { k = 0; why = "資產低於本金 80%：今年先停領，用活存的預備金過"; }
  else if (now < cap || (ly != null && ly < 0)) { k = 0.5; why = `${now < cap ? "資產低於本金" : `去年虧損 ${spct(ly)}`}：壞年，只領一半`; }
  else if (now >= 1.3 * cap && ly != null && ly >= 0.2) { k = 1.5; why = `資產 ≥ 本金 1.3 倍、去年賺 ${spct(ly)}：好年，可以領 1.5 倍`; }
  const flexBase = cap * W.flex.base;
  const monthly = cfg.mode === "fixed" ? base : flexBase * k;
  const row = (lab, s) => `<tr><td>${lab}</td><td class="r num"><b>${fmt(cap * s.safe.w)}</b></td><td class="r num">${fmt(cap * s.uni.med)}</td>
    <td class="r num">${pct(s.safe.keep, 0)}</td><td class="r num">${fmt(cap * s.safe.end_med / 1e4)} 萬</td></tr>`;
  let h = `<h2>提領：每月可以領多少</h2>
  <div class="card"><form id="wd-f" class="grid g4">
    <label class="f">本金（台幣）<input name="cap" type="number" inputmode="numeric" value="${cap}"></label>
    <label class="f">開始投入的日期<input name="start" type="date" value="${esc(cfg.start)}"></label>
    <label class="f">什麼時候開始領<select name="delay"><option value="0" ${cfg.delay == 0 ? "selected" : ""}>馬上開始領</option><option value="12" ${cfg.delay == 12 ? "selected" : ""}>先放 1 年，第 2 年開始領</option><option value="60" ${cfg.delay == 60 ? "selected" : ""}>先放 5 年，第 6 年開始領</option></select></label>
    <label class="f">領法<select name="mode"><option value="fixed" ${cfg.mode === "fixed" ? "selected" : ""}>固定金額（最安全）</option><option value="flex" ${cfg.mode === "flex" ? "selected" : ""}>好年多領、壞年少領</option></select></label>
  </form></div>`;
  // 現在可以領多少
  h += `<div class="banner ${started ? (k === 0 && cfg.mode === "flex" ? "bad" : "ok") : "info"} big" style="margin-top:12px">
    <div class="t">${started ? `現在每月可以領：${fmt(monthly)} 元` : `還在累積期：再 ${cfg.delay - months} 個月開始領`}</div>
    <div>目前資產約 <b class="num">${wan(now)}</b>（${esc(nowFrom)}）。${started ? `${cfg.mode === "flex" ? esc(why) + "。" : ""}一年 ${fmt(monthly * 12)} 元，建議<b>每年一月一次領出來</b>放活存，每月轉 ${fmt(monthly)} 給自己。` : `到時候每月可以領約 <b>${fmt(base)}</b> 元（固定安全額）。`}</div></div>`;
  // 情境表
  h += `<div class="card"><h3>${wan(cap)} 本金的情境（20 年、2000 個平行宇宙）</h3><div class="tw"><table class="tbl">
    <tr><th>情境</th><th class="r">最安全每月</th><th class="r">中位數每月</th><th class="r">最安全：20 年後還保本的機率</th><th class="r">最安全：20 年後資產中位數</th></tr>
    ${row("馬上開始領", scen[0])}${row("1 年不領，第 2 年起", scen[12])}${row("5 年不領，第 6 年起", scen[60])}</table></div>
    <ul class="rules small">
      <li><b>最安全</b>＝2000 個平行宇宙裡，至少 90% 的宇宙 20 年後還有本金、而且領光的不超過 1%。</li>
      <li><b>中位數</b>＝每個宇宙「能領多少還保本」排起來的中間值：一半的宇宙領得到，<b>另一半會不夠</b>（約 47% 的宇宙 20 年內會領光）。只能當「運氣普通」的參考，不要照這個領。</li>
      <li>平行宇宙＝把台美金三腳 20 年的真實月報酬，一段一段（平均 12 個月）打散重組成 2000 種未來。</li></ul></div>`;
  // 不領
  h += `<div class="card" style="margin-top:12px"><h3>都不領的話（${wan(cap)}）</h3><div class="tw"><table class="tbl">
    <tr><th></th><th class="r">差的 10%</th><th class="r">中位數</th><th class="r">好的 10%</th></tr>
    <tr><td>10 年後資產</td><td class="r num">${wan(cap * W.nw10.v_p10)}</td><td class="r num">${wan(cap * W.nw10.v_med)}</td><td class="r num">${wan(cap * W.nw10.v_p90)}</td></tr>
    <tr><td>10 年平均每月賺</td><td class="r num">${fmt(cap * W.nw10.p10)}</td><td class="r num"><b>${fmt(cap * W.nw10.med)}</b></td><td class="r num">${fmt(cap * W.nw10.p90)}</td></tr>
    <tr><td>20 年後資產</td><td class="r num">${wan(cap * W.nw20.v_p10)}</td><td class="r num">${wan(cap * W.nw20.v_med)}</td><td class="r num">${wan(cap * W.nw20.v_p90)}</td></tr>
    <tr><td>20 年平均每月賺</td><td class="r num">${fmt(cap * W.nw20.p10)}</td><td class="r num"><b>${fmt(cap * W.nw20.med)}</b></td><td class="r num">${fmt(cap * W.nw20.p90)}</td></tr></table></div>
    <div class="muted small">平均每月賺＝（期末資產 − 本金）÷ 月數。因為有複利，後面幾年賺得比前面多很多。</div></div>`;
  // 好年壞年
  h += `<div class="card" style="margin-top:12px"><h3>另一種領法：好年多領、壞年少領</h3>
    <div>基本額每月 <b class="num">${fmt(flexBase)}</b>（比固定的 ${fmt(base)} 高），每年一月看兩件事決定今年領幾倍：</div>
    <div class="tw"><table class="tbl" style="margin-top:6px"><tr><th>情況</th><th class="r">今年每月</th></tr>
      <tr><td>資產 ≥ 本金 1.3 倍，而且去年賺 ≥ 20%（好年）</td><td class="r num">${fmt(flexBase * 1.5)}（1.5 倍）</td></tr>
      <tr><td>資產在本金以上，去年沒虧（普通年）</td><td class="r num">${fmt(flexBase)}</td></tr>
      <tr><td>資產低於本金，或去年虧錢（壞年）</td><td class="r num">${fmt(flexBase * 0.5)}（一半）</td></tr>
      <tr><td>資產低於本金 80%</td><td class="r num">0（停領，用預備金）</td></tr></table></div>
    <div class="small" style="margin-top:6px">平行宇宙結果：20 年平均每月領到中位數 <b>${fmt(cap * W.flex.avg_med)}</b>、差的 10% 也有 ${fmt(cap * W.flex.avg_p10)}；${pct(W.flex.keep, 0)} 的宇宙 20 年後還保本；最差的 10% 宇宙會遇到 ${fmt(W.flex.stop_p90)} 年停領。<b>適合有其他收入、壞年可以少花的人。</b>
    固定領法適合每月一定要這筆錢的人。</div>
    <div class="muted small">今年情況（用${esc(nowFrom.startsWith("你") ? "你的持股" : "紙上模擬")}算）：${esc(why)}。去年報酬 ${spct(ly)}。台美金三腳一年報酬：差的 10% ${spct(W.yr.p10)}、中位數 ${spct(W.yr.med)}、好的 10% ${spct(W.yr.p90)}，大約每 6 年有 1 年虧錢。</div></div>`;
  // 教學
  const sls = sleevesNow(); const oo = orders(sls, now, H);
  h += `<div class="card" style="margin-top:12px"><h3>怎麼領（每年一月做一次）</h3><ol class="rules">
    <li><b>一月第一個交易日</b>（剛好也是調比例的日子）：算今年要領多少＝每月金額 × 12${cfg.mode === "flex" ? "（照上面好年／壞年表決定倍數）" : ""}。</li>
    <li><b>從超出目標最多的那一腳賣</b>：先看「台美金三腳」頁的「你現在 vs 目標」，哪一腳比目標多就從那裡賣；都差不多就照比例（00631L 35%、TQQQ 25%、黃金 40%）。空手那幾腳的現金也可以直接拿。</li>
    <li>賣完照新的總資產把三腳調回比例（一次做完，省手續費）。</li>
    <li>領出來的錢放<b>台幣活存或定存</b>，每月轉一次給自己。這樣盤中大跌也不影響這一年的生活費。</li>
    <li><b>另外放 6–12 個月生活費的預備金</b>：遇到壞年停領或少領時用。</li>
    <li>美元那兩腳（TQQQ、GLDM）賣掉後是美元：要用時再換回台幣；不急的話可以留美元，等下次買回。</li></ol>
    ${H ? `<div class="small">你現在偏離目標最多的是：<b>${esc((() => { const x = oo.filter(o => !o.ph && o.cur != null).sort((a, b) => (b.cur - b.tgt) - (a.cur - a.tgt))[0]; return x ? `${SHORT[x.sl.key]}（多 ${wan(x.cur - x.tgt)}）` : "—"; })())}</b></div>` : ""}</div>`;
  el.innerHTML = h;
  $("#wd-f").addEventListener("change", e => { const f = new FormData($("#wd-f")); LS.set("wd", { cap: +f.get("cap"), start: f.get("start") || today(), delay: +f.get("delay"), mode: f.get("mode") }); renderWd(); });
}

/* ---------------- 觀察區 ---------------- */
function renderObs() {
  const el = $("#p-obs");
  const P = STAT.pools;
  const sel = LS.get("obs_sel", ["nc_B", "rb4", "nc_E"]);
  const live = Object.fromEntries(LIVE.combos.map(c => ["nc_" + c.key, c]));
  const grp = { main: "原本的主力（含幣，要機器人）", bk: "備用觀察區 第一組（含幣）", nc: "備用觀察區 第二組（只用元大）" };
  let h = `<h2>觀察區</h2>
   <div class="banner warn"><b>RB-4、AX-10b、第一組都含幣安的幣策略</b>：要伺服器上的機器人才能每天算，伺服器關掉後這裡<b>沒辦法即時追蹤</b>，只顯示 20 年回測。${LIVE.crypto && LIVE.crypto.ok ? `（幣價抓得到：BTC ${fmt(LIVE.crypto.btc)} 美元）` : "（自動更新這邊也抓不到幣價。）"}想再追蹤，要重新開機器人或改用別的方法。</div>
   <div class="card"><h3>20 年累積（log 尺度，每 1 元）</h3><div class="row small" id="obs-pick" style="margin-bottom:6px">${P.map(p => `<label><input type="checkbox" value="${p.key}" ${sel.includes(p.key) ? "checked" : ""}> ${esc(p.name)}</label>`).join("")}</div><div class="chart" style="height:320px"><canvas id="c-obs"></canvas></div></div>`;
  for (const g of ["nc", "main", "bk"]) {
    h += `<h3 style="margin-top:18px">${grp[g]}</h3><div class="grid g3">` + P.filter(p => p.grp === g).map(p => {
        const s = p.stats.full, u = p.uni, L = live[p.key];
        const now = L && !L.error ? L.sleeves.map(x => `<div class="row small"><span>${esc(x.name.split("（")[0])}</span><span class="sp"></span><span class="chip ${stateCls(x.state)}">${stateName(x.state)}</span></div>`).join("") : `<div class="muted small">${p.crypto ? "⚠ 含幣策略，伺服器關掉後無法即時追蹤" : "—"}</div>`;
        const kv = (l, v) => `<div><div class="muted small">${l}</div><b class="num">${v}</b></div>`;
        return `<div class="card${p.key === "nc_B" ? " sl GOLD" : ""}"><div class="row"><h3 style="margin:0">${esc(p.name)}</h3>${p.key === "nc_B" ? `<span class="chip long">主角</span>` : ""}</div><div class="muted small">${esc(p.desc)}</div>
          <div class="grid" style="grid-template-columns:repeat(3,1fr);margin:8px 0;gap:6px">${kv("年化 20 年", pct(s.cagr))}${kv("最大回撤", pct(s.mdd))}${kv("2017 起", pct(p.stats.c17 && p.stats.c17.cagr))}${kv("宇宙中位數", u ? fmt(u.med, 0) + " 倍" : "—")}${kv("宇宙最差 5%", u ? fmt(u.p5, 0) + " 倍" : "—")}${kv("碰到 45% 回撤", u ? pct(u.stop, 1) : "—")}</div>
          ${L && !L.error ? `<div class="muted small">現在（紙上，${esc(L.end)}）：年化 ${pct(L.cagr)}、回撤 ${pct(-L.dd)}</div>` : ""}${now}</div>`;
      }).join("") + `</div>`;
  }
  h += `<div class="muted small" style="margin-top:8px">回測期間 ${esc(STAT.start)}～${esc(STAT.end)}。第二組「現在」欄是用真實收盤價每天算的訊號（紙上），不會下單。</div>`;
  el.innerHTML = h;
  const draw = () => {
    const ks = [...el.querySelectorAll("#obs-pick input:checked")].map(i => i.value); LS.set("obs_sel", ks);
    const pal = ["--gold", "--us", "--tw", "--pos", "--muted", "--fg"];
    lineChart("c-obs", ks.map((k, i) => { const p = P.find(x => x.key === k); return { label: p.name, data: p.eq.map((v, j) => ({ x: STAT.months[j], y: v })), color: cssVar(pal[i % pal.length]) }; }), true);
  };
  el.querySelectorAll("#obs-pick input").forEach(i => i.addEventListener("change", draw));
  draw();
}

/* ---------------- 說明 ---------------- */
function renderHelp() {
  const s = LIVE.status;
  $("#p-help").innerHTML = `<h2>說明</h2>
  <div class="grid g2">
  <div class="card"><h3>每天怎麼用（手動交易）</h3><ol class="rules">
    <li><b>台股收盤後（14:30 以後）</b>打開總覽：有紅色大橫幅＝00631L 有訊號，<b>下一個台股交易日開盤</b>照上面寫的股數下單。</li>
    <li><b>早上起床（美股收盤後）</b>再看一次：TQQQ 的訊號看 QQQ 的正式收盤，<b>當天晚上美股開盤</b>下單（元大複委託可以預約）。</li>
    <li>下完單按「我已經下單了」，橫幅會變藍色。</li>
    <li>黃色「接近訊號」只是提醒，不用動。</li>
    <li><b>每月第一個交易日</b>：看「台美金三腳」頁的表，只有超過門檻的才調。</li>
    <li><b>每年一月</b>：到「提領」頁照步驟領一整年的錢。</li></ol>
    <div class="muted small">美股 23 小時交易、盤前盤後的價格都不用管，訊號只用正式收盤價。</div></div>
  <div class="card"><h3>資料從哪裡來</h3><ul class="rules small">
    <li>GitHub Actions 每天自動跑：台灣時間 14:40、15:40（台股收盤後）、早上 5:30、6:30（美股收盤後），週末不跑。</li>
    <li>來源順序：Yahoo Finance → Stooq → Nasdaq（美股）／證交所（台股、加權指數）／台灣銀行（匯率）。抓不到就沿用上次的價格，並在總覽和台美金三腳頁顯示黃色警告。</li>
    <li>如果警告一直在：到元大 App 看收盤價，填在「台美金三腳」頁最下面，網頁會幫你重算。</li></ul>
    <div class="tw"><table class="tbl small"><tr><th>代號</th><th>最後日期</th><th>來源</th></tr>${Object.entries(s).map(([k, v]) => `<tr><td>${esc(k)}</td><td class="num">${esc(v.last || "—")}</td><td>${v.ok ? esc(v.src) : `<span class="neg">沒抓到</span>`}</td></tr>`).join("")}</table></div></div>
  <div class="card"><h3>隱私</h3><ul class="rules small">
    <li>密碼頁只是擋路人：這個網站放在公開的 GitHub，懂程式的人還是看得到價格資料和程式碼（裡面沒有你的帳號、持股或金額）。</li>
    <li>你輸入的持股、本金、提領設定只存在<b>這台裝置的瀏覽器</b>裡，換手機要重填。</li>
    <li>不要在這裡輸入帳號、密碼或身分證字號。</li></ul></div>
  <div class="card"><h3>這個組合的來源</h3><div class="small">20 年回測（2006–2026）：年化 ${pct(0.209)}、最大回撤 ${pct(0.2846)}、夏普 1.01；2000 個平行宇宙最常見的結果是 20 年 38 倍、最差 5% 是 10 倍，碰到 45% 回撤的機率 3%。這是過去的資料重組，不保證未來。</div></div>
  </div>`;
}

/* ---------------- 圖 ---------------- */
function cssVar(n) { return getComputedStyle(document.documentElement).getPropertyValue(n).trim() || "#888"; }
function lineChart(id, sets, log) {
  if (!window.Chart) return;
  if (charts[id]) charts[id].destroy();
  const cv = document.getElementById(id); if (!cv) return;
  charts[id] = new Chart(cv, {
    type: "line",
    data: { datasets: sets.map(s => ({ label: s.label, data: s.data, borderColor: s.color, backgroundColor: s.color, pointRadius: 0, borderWidth: 2, tension: 0 })) },
    options: {
      responsive: true, maintainAspectRatio: false, parsing: true, animation: false, interaction: { mode: "index", intersect: false },
      scales: { x: { type: "category", labels: [...new Set(sets.flatMap(s => s.data.map(d => d.x)))].sort(), ticks: { maxTicksLimit: 6, color: cssVar("--muted") }, grid: { display: false } },
        y: { type: log ? "logarithmic" : "linear", ticks: { color: cssVar("--muted"), callback: v => log ? (Number.isInteger(Math.log10(v)) || [2, 5].includes(+String(v)[0]) ? v + "x" : "") : v.toFixed(2) }, grid: { color: cssVar("--line") } } },
      plugins: { legend: { display: sets.length > 1, labels: { color: cssVar("--fg"), boxWidth: 12 } }, tooltip: { callbacks: { label: c => `${c.dataset.label}: ${c.parsed.y.toFixed(2)}` } } },
    },
  });
}

gate();
