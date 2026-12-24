"use strict";
/* 隨手記：所有內容只存在這支手機的 localStorage，不會上傳到 GitHub 或任何地方。 */
const KEY = "suishouji.items", CFG = "suishouji.cfg", SC = "隨手記提醒";
const $ = s => document.querySelector(s);
const sheet = $("#sheet"), toastEl = $("#toast");
const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
let items = load(KEY, []);
let cfg = Object.assign({via: null, lead: 10, auto: true}, load(CFG, {}));
let picked = null, plain = false, showDone = false, lastCheck = Date.now(), toastT;

function save() {
  try { localStorage.setItem(KEY, JSON.stringify(items)); localStorage.setItem(CFG, JSON.stringify(cfg)); return true; }
  catch { toast("手機空間不足，這次沒有存到"); return false; }
}
function el(tag, props = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k.startsWith("on")) n.addEventListener(k.slice(2), v);
    else if (k in n && k !== "list") n[k] = v; else n.setAttribute(k, v);
  }
  n.append(...kids.flat().filter(x => x != null && x !== false));
  return n;
}
const svg = d => { const t = document.createElement("template"); t.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`; return t.content.firstChild; };
const CHECK = '<path d="M5 12.5l4.5 4.5L19 7.5"/>', BELL = '<path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15zM10 21h4"/>';

/* ---------- 時間文字 ---------- */
const p2 = n => String(n).padStart(2, "0");
const day0 = t => { const d = new Date(t); return +new Date(d.getFullYear(), d.getMonth(), d.getDate()); };
const dayDiff = t => Math.round((day0(t) - day0(Date.now())) / 864e5);
function dayWord(t) {
  const d = new Date(t), n = dayDiff(t);
  if (n >= -1 && n <= 2) return ["昨天", "今天", "明天", "後天"][n + 1];
  return `${d.getFullYear() !== new Date().getFullYear() ? d.getFullYear() + "/" : ""}${d.getMonth() + 1}/${d.getDate()}（${"日一二三四五六"[d.getDay()]}）`;
}
const hm = t => `${new Date(t).getHours()}:${p2(new Date(t).getMinutes())}`;
const whenText = i => dayWord(i.due) + (i.allDay ? "" : " " + hm(i.due));
const local = t => { const d = new Date(t); return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}T${p2(d.getHours())}:${p2(d.getMinutes())}`; };
const isLate = i => i.due && !i.done && (i.allDay ? dayDiff(i.due) < 0 : i.due < Date.now());
function leftText(i) {
  if (i.allDay) { const n = dayDiff(i.due); return n === 0 ? "就是今天" : `還有 ${n} 天`; }
  const s = Math.max(0, Math.floor((i.due - Date.now()) / 1000)), n = dayDiff(i.due);
  if (s < 3600) return `還有 ${Math.floor(s / 60)}:${p2(s % 60)}`;
  if (s < 86400) return `還有 ${Math.floor(s / 3600)} 小時 ${Math.floor(s % 3600 / 60)} 分`;
  return `還有 ${n} 天`;
}

/* ---------- 新增 ---------- */
const input = $("#text");
function reading() {
  if (plain) return {title: input.value.trim(), due: null, allDay: false};
  const r = parseNote(input.value);
  return picked ? {title: r.title, due: picked, allDay: false} : r;
}
function preview() {
  const r = reading(), w = $("#when");
  w.hidden = !r.due;
  if (r.due) { w.textContent = whenText(r) + "　✕"; w.setAttribute("aria-label", `時間 ${whenText(r)}，按一下拿掉`); }
}
input.addEventListener("input", () => { if (!input.value) { plain = false; } preview(); });
$("#when").addEventListener("click", () => { if (picked) picked = null; else plain = true; preview(); });
$("#chips").addEventListener("pointerdown", e => { if (e.target.closest("button")) e.preventDefault(); });  // 鍵盤不要收起來
$("#chips").addEventListener("click", e => {
  const t = e.target.dataset.t; if (!t) return;
  plain = false; picked = parseNote(t).due; preview(); input.focus(); $("#chips").scrollLeft = 0;
});
$("#pick").addEventListener("click", e => { if (!e.target.value) e.target.value = local(Math.ceil((Date.now() + 6e5) / 3e5) * 3e5); try { e.target.showPicker(); } catch {} });
$("#pick").addEventListener("change", e => { const t = +new Date(e.target.value); if (t) { picked = t; plain = false; preview(); } });
$("#composer").addEventListener("submit", e => {
  e.preventDefault();
  const r = reading();
  if (!input.value.trim()) { input.focus(); return; }
  const it = {id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), text: r.title, due: r.due, allDay: r.allDay, done: null, created: Date.now(), sent: null};
  items.unshift(it);
  if (!save()) { items.shift(); return; }
  input.value = ""; picked = null; plain = false; $("#pick").value = ""; preview(); render();
  if (navigator.storage?.persist) navigator.storage.persist().catch(() => {});
  if (!it.due || isLate(it)) { toast(it.due ? "記好了，不過這個時間已經過了" : "記好了"); return; }
  if (cfg.via === "shortcut" && cfg.auto) return send(it);
  toast(`記好了，${whenText(it)}`, "設提醒", () => send(it));
});

/* ---------- 送去會響的地方 ---------- */
function alarmAt(i) {
  if (i.allDay) return Math.max(i.due, Date.now() + 6e4);
  const t = i.due - cfg.lead * 6e4;
  return t > Date.now() + 3e4 ? t : i.due;
}
function send(i) {
  if (!cfg.via) return openSetup(i);
  let url;
  if (cfg.via === "shortcut") {
    const at = local(alarmAt(i)).replace("T", " ");
    const title = i.text.replace(/\s+/g, " ") + (i.allDay ? "" : `（${hm(i.due)}）`);
    url = shortcutURL(title, at);
  } else {
    const g = t => local(t).replace(/[-:]/g, "") + "00", d = t => local(t).slice(0, 10).replace(/-/g, "");
    const dt = new Date(i.due), dates = i.allDay ? `${d(i.due)}/${d(+new Date(dt.getFullYear(), dt.getMonth(), dt.getDate() + 1))}` : `${g(i.due)}/${g(i.due + 18e5)}`;
    url = "https://calendar.google.com/calendar/render?action=TEMPLATE&text=" + encodeURIComponent(i.text) + "&dates=" + dates + "&ctz=" + encodeURIComponent(Intl.DateTimeFormat().resolvedOptions().timeZone);
  }
  i.sent = {due: i.due, via: cfg.via}; save(); render(); closeSheet();
  go(url);
}
const shortcutURL = (title, time) => `shortcuts://run-shortcut?name=${encodeURIComponent(SC)}&input=text&text=${encodeURIComponent(JSON.stringify({title, time}))}`;
function go(url) { el("a", {href: url, target: url.startsWith("http") ? "_blank" : "_self", rel: "noopener"}).click(); }
const isSent = i => i.sent && i.sent.due === i.due;

/* ---------- 畫面 ---------- */
function render() {
  const open = items.filter(i => !i.done), timed = open.filter(i => i.due).sort((a, b) => a.due - b.due);
  const late = timed.filter(isLate), up = timed.filter(i => !isLate(i)), next = up[0];
  const rest = up.slice(1), notes = open.filter(i => !i.due), done = items.filter(i => i.done).sort((a, b) => b.done - a.done);
  const m = $("#main"); m.replaceChildren();
  if (next) m.append(hero(next));
  const group = (name, list, cls = "") => { if (list.length) m.append(el("h2", {className: cls}, name), el("ul", {}, list.map(row))); };
  group("過了時間還沒做", late, "late");
  group("今天", rest.filter(i => dayDiff(i.due) === 0));
  group("明天", rest.filter(i => dayDiff(i.due) === 1));
  group("之後", rest.filter(i => dayDiff(i.due) > 1));
  group("筆記", notes);
  if (!open.length) m.append(el("p", {className: "empty"}, el("b", {}, done.length ? "都做完了" : "還沒有記任何事"), "直接打字就好。句子裡有日期或時間，會自動排進去，例如「12/28 下午3點 剪頭髮」。"));
  if (done.length) {
    m.append(el("button", {className: "fold", ariaExpanded: String(showDone), onclick: () => { showDone = !showDone; render(); }}, `${showDone ? "收起" : "看"}已完成 ${done.length} 件`));
    if (showDone) m.append(el("ul", {}, done.slice(0, 100).map(row)), el("button", {className: "fold", onclick: clearDone}, "清掉已完成"));
  }
}
function hero(i) {
  return el("section", {className: "next", ariaLabel: "下一件事"},
    el("button", {className: "t", onclick: () => edit(i)}, i.text),
    el("div", {className: "left", id: "left"}, leftText(i)),
    el("button", {className: "slab", onclick: () => edit(i)}, el("small", {}, dayWord(i.due)), el("b", {}, i.allDay ? "整天" : hm(i.due))),
    el("div", {className: "row2"},
      el("button", {className: "btn", onclick: () => finish(i)}, "完成"),
      el("button", {className: "btn", onclick: () => isSent(i) ? edit(i) : send(i)}, isSent(i) ? "已送出提醒" : "設提醒")));
}
function row(i) {
  return el("li", {className: i.done ? "done" : isLate(i) ? "late" : ""},
    el("button", {className: "tick", ariaLabel: (i.done ? "改回未完成：" : "完成：") + i.text, onclick: () => finish(i)}, el("i", {}, i.done ? svg(CHECK) : "")),
    el("button", {className: "body", onclick: () => edit(i)}, el("span", {className: "tx"}, i.text), i.due ? el("span", {className: "mt"}, whenText(i)) : null),
    i.due && !i.done && !isLate(i) ? el("button", {className: "bell" + (isSent(i) ? " on" : ""), ariaLabel: isSent(i) ? "提醒已送出" : "設提醒", onclick: () => isSent(i) ? edit(i) : send(i)}, svg(BELL)) : null);
}
function finish(i) {
  const was = i.done; i.done = was ? null : Date.now(); save(); render();
  if (!was) toast("完成了", "復原", () => { i.done = null; save(); render(); });
}
function clearDone() {
  const old = items; items = items.filter(i => !i.done); save(); render();
  toast(`清掉 ${old.length - items.length} 件`, "復原", () => { items = old.concat(items.filter(i => !old.includes(i))); save(); render(); });
}
function toast(msg, act, fn) {
  const t = toastEl; clearTimeout(toastT);
  (sheet.open ? sheet : document.body).append(t);   // 面板開著時要放進面板，不然會被蓋住
  t.replaceChildren(el("span", {}, msg), act ? el("button", {onclick: () => { t.hidden = true; fn(); }}, act) : "");
  t.hidden = false; toastT = setTimeout(() => t.hidden = true, act ? 7000 : 2500);
}

/* ---------- 下方面板 ---------- */
sheet.addEventListener("close", () => document.body.append(toastEl));
const closeSheet = () => { if (sheet.open) sheet.close(); };
function openSheet(...kids) { sheet.replaceChildren(...kids.flat().filter(Boolean)); if (!sheet.open) sheet.showModal(); sheet.scrollTop = 0; }
sheet.addEventListener("click", e => { if (e.target === sheet && e.clientY < sheet.getBoundingClientRect().top) closeSheet(); });

function edit(i) {
  const tx = el("textarea", {value: i.text, ariaLabel: "內容"});
  const d = el("input", {className: "in", type: "date", value: i.due ? local(i.due).slice(0, 10) : ""});
  const t = el("input", {className: "in", type: "time", value: i.due && !i.allDay ? local(i.due).slice(11) : ""});
  const keep = () => {
    i.text = tx.value.trim() || i.text;
    const day = d.value || (t.value ? local(Date.now()).slice(0, 10) : "");
    i.due = day ? +new Date(`${day}T${t.value || "09:00"}`) : null; i.allDay = !!day && !t.value;
    save(); render();
  };
  openSheet(el("h3", {tabIndex: -1, autofocus: true}, "修改"), tx,
    el("label", {className: "f"}, "日期", d), el("label", {className: "f"}, "時間", t),
    i.due && i.sent ? el("p", {style: "margin:14px 0 0"}, isSent(i) ? "提醒已經送出。改了時間要再設一次，舊的請到原本的 App 刪掉。" : "時間改過了，要再設一次提醒。") : null,
    el("div", {className: "stack"},
      el("button", {className: "btn main", onclick: () => { keep(); closeSheet(); }}, "存好"),
      el("button", {className: "btn", onclick: () => { keep(); if (!i.due) return toast("先選日期或時間"), closeSheet(); if (isLate(i)) return toast("這個時間已經過了"), closeSheet(); send(i); }}, "存好並設提醒"),
      i.due ? el("button", {className: "btn", onclick: () => { d.value = t.value = ""; keep(); closeSheet(); }}, "拿掉時間，當筆記") : null,
      el("button", {className: "btn bad", onclick: () => { const k = items.indexOf(i); items.splice(k, 1); save(); render(); closeSheet(); toast("刪掉了", "復原", () => { items.splice(k, 0, i); save(); render(); }); }}, "刪除"),
      el("button", {className: "btn", onclick: closeSheet}, "取消")));
}

function openSetup(i) {
  openSheet(el("h3", {}, "提醒要從哪裡跳出來？"),
    el("p", {}, "iPhone 不讓網頁 App 在關著的時候自己響，所以交給手機裡會響的 App。"),
    el("div", {className: "stack"},
      el("button", {className: "btn main", onclick: () => setupShortcut(i)}, "iPhone 提醒事項（先設定一次）"),
      el("button", {className: "btn", onclick: () => { cfg.via = "google"; save(); if (i) send(i); else settings(); }}, "Google 日曆（不用設定）"),
      el("button", {className: "btn", onclick: closeSheet}, "先不要")));
}
function setupShortcut(i) {
  const li = (...k) => el("li", {}, ...k), c = s => el("code", {}, s);
  openSheet(el("h3", {}, "設定一次就好"),
    el("ol", {},
      li("打開 iPhone 的「捷徑」App，按右上角的 ＋。"),
      li("按最上面的名稱，改名為 ", c(SC), "，一個字都不能差。"),
      li("搜尋並加入「取得辭典值」。鍵值填 ", c("title"), "，「辭典」那格選「捷徑輸入」。"),
      li("再加入一個「取得辭典值」。鍵值填 ", c("time"), "，「辭典」那格也選「捷徑輸入」。"),
      li("搜尋並加入「加入新的提醒事項」。提醒事項那格選第一個「辭典值」。"),
      li("把同一個動作的「提醒」打開，時間那格選第二個「辭典值」。"),
      li("按完成，回來這裡按「試一次」。第一次會問權限，選允許。")),
    el("div", {className: "stack"},
      el("button", {className: "btn", onclick: () => navigator.clipboard.writeText(SC).then(() => toast("名稱複製好了"), () => toast("沒複製成功，請長按名稱複製"))}, "複製捷徑名稱"),
      el("button", {className: "btn", onclick: () => go("shortcuts://create-shortcut")}, "打開捷徑 App"),
      el("button", {className: "btn main", onclick: () => go(shortcutURL("隨手記測試", local(Date.now() + 12e4).replace("T", " ")))}, "試一次（約 2 分鐘後會跳）"),
      el("button", {className: "btn", onclick: () => { cfg.via = "shortcut"; save(); if (i) send(i); else settings(); }}, "測試有跳，開始使用"),
      el("button", {className: "btn", onclick: () => openSetup(i)}, "回上一頁")));
}
function settings() {
  const lead = el("select", {className: "in", onchange: e => { cfg.lead = +e.target.value; save(); }}, [[0, "準時"], [5, "5 分鐘前"], [10, "10 分鐘前"], [30, "30 分鐘前"], [60, "1 小時前"], [1440, "1 天前"]].map(([v, t]) => el("option", {value: v, selected: v === cfg.lead}, t)));
  const auto = el("select", {className: "in", onchange: e => { cfg.auto = e.target.value === "1"; save(); }}, el("option", {value: "1", selected: cfg.auto}, "記完自動送出提醒"), el("option", {value: "0", selected: !cfg.auto}, "我自己按「設提醒」"));
  openSheet(el("h3", {}, "設定"),
    el("p", {}, "提醒送到：" + ({shortcut: "iPhone 提醒事項", google: "Google 日曆"}[cfg.via] || "還沒設定")),
    cfg.via !== "google" ? el("label", {className: "f"}, "什麼時候提醒", lead) : el("p", {}, "提前多久通知，請在 Google 日曆裡設定。"),
    cfg.via === "shortcut" ? el("label", {className: "f"}, "記下有時間的事", auto) : null,
    el("div", {className: "stack"}, el("button", {className: "btn", onclick: () => openSetup()}, cfg.via ? "換提醒方式" : "設定提醒")),
    el("hr"),
    el("p", {}, `${items.length} 件事都只存在這支手機。刪掉主畫面的圖示，資料也會一起不見，換手機或刪除前請先備份。`),
    el("div", {className: "stack"},
      el("button", {className: "btn", onclick: backup}, "備份"),
      el("button", {className: "btn", onclick: restore}, "還原備份"),
      el("button", {className: "btn main", onclick: closeSheet}, "關閉")));
}
async function backup() {
  const text = JSON.stringify({app: "suishouji", items});
  try {
    const f = new File([text], `隨手記備份-${local(Date.now()).slice(0, 10)}.txt`, {type: "text/plain"});
    if (navigator.canShare?.({files: [f]})) return await navigator.share({files: [f]});
    await navigator.clipboard.writeText(text); closeSheet(); toast("備份複製好了，貼到備忘錄保存");
  } catch (e) { if (e.name !== "AbortError") { closeSheet(); toast("備份沒有成功，請再試一次"); } }
}
function restore() {
  const merge = text => {
    try {
      const got = JSON.parse(text).items.filter(i => i && typeof i.id === "string" && typeof i.text === "string");
      const have = new Set(items.map(i => i.id)), add = got.filter(i => !have.has(i.id)).map(i => ({id: i.id, text: i.text, due: Number.isFinite(i.due) ? i.due : null, allDay: !!i.allDay, done: i.done || null, created: i.created || 0, sent: i.sent || null}));
      items = items.concat(add); save(); render(); closeSheet(); toast(`還原了 ${add.length} 件`);
    } catch { toast("這不是隨手記的備份"); err.hidden = false; }
  };
  const err = el("p", {hidden: true, style: "color:var(--late);margin-top:12px"}, "讀不到內容，請確認是隨手記的備份。");
  const file = el("input", {className: "in", type: "file", accept: ".txt,.json,text/plain", ariaLabel: "選備份檔", onchange: async e => { if (e.target.files[0]) merge(await e.target.files[0].text()); }});
  const tx = el("textarea", {placeholder: "或把備份文字貼在這裡", ariaLabel: "備份文字"});
  openSheet(el("h3", {}, "還原備份"), el("p", {}, "現在的內容會留著，只補上沒有的。"), file, tx, err,
    el("div", {className: "stack"}, el("button", {className: "btn main", onclick: () => merge(tx.value)}, "還原貼上的內容"), el("button", {className: "btn", onclick: settings}, "取消")));
}
$("#btnSet").addEventListener("click", settings);

/* ---------- App 開著時，時間到直接跳 ---------- */
let audio;
addEventListener("pointerdown", () => { try { audio ||= new (window.AudioContext || window.webkitAudioContext)(); audio.resume(); } catch {} }, {passive: true});
function beep() {
  if (!audio) return;
  [0, .25, .5].forEach(s => { const o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime + s; o.frequency.value = 880; g.gain.setValueAtTime(.25, t); g.gain.exponentialRampToValueAtTime(.001, t + .2); o.connect(g).connect(audio.destination); o.start(t); o.stop(t + .2); });
}
function ring(i) {
  beep();
  openSheet(el("h3", {}, i.text), el("p", {}, i.allDay || i.due <= Date.now() ? "時間到了，" + whenText(i) : `${whenText(i)}，${leftText(i)}`),
    el("div", {className: "stack"}, el("button", {className: "btn main", onclick: () => { closeSheet(); finish(i); }}, "完成"), el("button", {className: "btn", onclick: closeSheet}, "知道了")));
}
let lastDay = dayDiff(0), lateN = 0;
function tick() {
  const now = Date.now(), open = items.filter(i => i.due && !i.done);
  const hit = open.find(i => [i.allDay ? i.due : i.due - cfg.lead * 6e4, i.due].some(t => t > lastCheck && t <= now && i.created < t));
  if (hit && !sheet.open) ring(hit);
  if (!hit || sheet.open) lastCheck = now;
  const n = open.filter(isLate).length;
  if (n !== lateN || dayDiff(0) !== lastDay) { lateN = n; lastDay = dayDiff(0); render(); }
  else { const l = $("#left"), next = open.filter(i => !isLate(i)).sort((a, b) => a.due - b.due)[0]; if (l && next) l.textContent = leftText(next); }
}
setInterval(tick, 1000);
document.addEventListener("visibilitychange", () => { if (!document.hidden) { tick(); render(); } });
addEventListener("storage", e => { if (e.key === KEY) { items = load(KEY, []); render(); } });

/* ---------- 加到主畫面 ---------- */
const standalone = navigator.standalone || matchMedia("(display-mode: standalone)").matches;
if (!standalone && /iPhone|iPad|Macintosh/.test(navigator.userAgent)) $("#install").hidden = false;
$("#howInstall").addEventListener("click", () => openSheet(el("h3", {}, "加到主畫面"),
  el("ol", {}, el("li", {}, "用 Safari 打開這一頁。"), el("li", {}, "按「分享」圖示（方框加向上箭頭）。沒看到就先按「⋯」。"), el("li", {}, "往下找「加入主畫面」，沒有就按「更多」或「檢視更多」。"), el("li", {}, "「以網頁 App 打開」保持開啟，按「加入」。"), el("li", {}, "之後都從主畫面的「隨手記」打開。")),
  el("button", {className: "btn main", style: "width:100%", onclick: closeSheet}, "知道了")));
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
lateN = items.filter(isLate).length; render(); preview();
