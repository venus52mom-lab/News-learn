/* 居家KTV 共用小工具：資料存在手機（IndexedDB），不佔 GitHub 空間 */
'use strict';
const APP_VER = '20261201a';
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const fmtTime = s => { s = Math.max(0, Math.floor(s || 0)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const ICON = {
  play: '<svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z" fill="currentColor" stroke="none"/></svg>',
  pause: '<svg viewBox="0 0 24 24"><rect x="6" y="5" width="4" height="14" rx="1" fill="currentColor" stroke="none"/><rect x="14" y="5" width="4" height="14" rx="1" fill="currentColor" stroke="none"/></svg>',
};
// 設定存在這支手機（名字前面加 hktv_，不會跟同網站的其他 App 打架）
const LS = {
  get: k => { try { return localStorage.getItem('hktv_' + k); } catch { return null; } },
  set: (k, v) => { try { localStorage.setItem('hktv_' + k, v); } catch {} },
  del: k => { try { localStorage.removeItem('hktv_' + k); } catch {} },
};
// 歌曲檔案、歌詞、音高線都存在手機的資料庫
const DB = {
  db: null,
  open() {
    if (this.db) return Promise.resolve(this.db);
    return new Promise((res, rej) => {
      const r = indexedDB.open('homektv', 1);
      r.onupgradeneeded = () => { const d = r.result; for (const n of ['songs', 'blobs', 'kv']) if (!d.objectStoreNames.contains(n)) d.createObjectStore(n); };
      r.onsuccess = () => { this.db = r.result; res(this.db); };
      r.onerror = () => rej(r.error);
    });
  },
  async tx(store, mode, fn) {
    const d = await this.open();
    return new Promise((res, rej) => { const t = d.transaction(store, mode), st = t.objectStore(store); const q = fn(st); t.oncomplete = () => res(q?.result); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error); });
  },
  get(store, key) { return this.tx(store, 'readonly', s => s.get(key)); },
  put(store, val, key) { return this.tx(store, 'readwrite', s => s.put(val, key)); },
  del(store, key) { return this.tx(store, 'readwrite', s => s.delete(key)); },
  all(store) { return this.tx(store, 'readonly', s => s.getAll()); },
};
// 小提示
function toast(msg, ms = 2200) {
  const el = $('#toast'); el.textContent = msg; el.classList.add('on');
  clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.remove('on'), ms);
}
// 下方跳出的選單：data-a 是動作，data-keep 按了不要關
function openSheet(html, onAction) {
  const sh = $('#sheet'), bd = $('#sheetBackdrop');
  sh.innerHTML = '<div class="sheet-grip"></div>' + html;
  sh.hidden = false; bd.hidden = false;
  const close = () => { sh.hidden = true; bd.hidden = true; sh.onclick = null; };
  bd.onclick = close;
  sh.onclick = e => {
    const b = e.target.closest('[data-a]'); if (!b || !sh.contains(b)) return;
    if (!b.hasAttribute('data-keep')) close();
    onAction?.(b.dataset.a, b);
  };
  return { close };
}
function promptSheet(title, value, cb) {
  openSheet(`<h4>${esc(title)}</h4><div class="sheet-input"><input id="promptIn" value="${esc(value || '')}"></div>
    <button class="sheet-item" data-a="ok">確定</button><button class="sheet-item" data-a="no">取消</button>`, a => { if (a === 'ok') cb($('#promptIn').value); });
  setTimeout(() => $('#promptIn')?.focus(), 50);
}
function copyText(text) {
  try { navigator.clipboard.writeText(text); return true; } catch {}
  const ta = document.createElement('textarea'); ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
  document.body.appendChild(ta); ta.select(); let ok = false; try { ok = document.execCommand('copy'); } catch {} ta.remove(); return ok;
}
// iPhone 只允許「按下去的當下」切換到別的 App
function openAShell() { setTimeout(() => { location.href = 'ashell://'; }, 150); }
