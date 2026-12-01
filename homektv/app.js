/* =========================================================
   居家KTV：歌庫（存在手機）→ 點歌進「待播」→ 一首接一首唱
   唱歌畫面（大字報、音高線、耳返、去人聲、升降 Key）用 karaoke.js
   ========================================================= */
'use strict';
// 下載工具（a-Shell）：搬到別的 GitHub 時，只要改這一行
const KTV_PY = new URL('tools/ktv.py', location.href).href.includes('github.io')
  ? 'https://raw.githubusercontent.com/venus52mom-lab/News-learn/main/homektv/tools/ktv.py'
  : new URL('tools/ktv.py', location.href).href;
window.KTV_PY = KTV_PY;

const HK = {
  songs: [], q: [], cur: null, tab: 'lib', find: '',
  song(id) { return this.songs.find(s => s.id === id); },
};
try { HK.q = JSON.parse(LS.get('queue') || '[]'); } catch { HK.q = []; }
const saveQ = () => LS.set('queue', JSON.stringify(HK.q));

/* ---------- 分頁 ---------- */
function showTab(t) {
  HK.tab = t; LS.set('tab', t);
  $$('.tabs button').forEach(b => b.classList.toggle('active', b.dataset.t === t));
  $$('.page').forEach(p => p.hidden = p.id !== 'p-' + t);
  if (t === 'lib') renderLib();
  if (t === 'queue') renderQueue();
}
$('.tabs').onclick = e => { const b = e.target.closest('[data-t]'); if (b) showTab(b.dataset.t); };
function updBadge() { const b = $('#qCount'); b.textContent = HK.q.length; b.hidden = !HK.q.length; }

/* ---------- 歌庫 ---------- */
async function loadSongs() {
  HK.songs = (await DB.all('songs')).sort((a, b) => (a.title || '').localeCompare(b.title || '', 'zh-Hant'));
  HK.q = HK.q.filter(id => HK.song(id)); saveQ(); updBadge();
}
async function renderLib() {
  const box = $('#libList'), q = HK.find.trim().toLowerCase();
  const list = HK.songs.filter(s => !q || (s.title + ' ' + (s.artist || '')).toLowerCase().includes(q));
  $('#libCount').textContent = `${HK.songs.length} 首歌`;
  if (!HK.songs.length) {
    box.innerHTML = `<div class="empty">🎤<br>歌庫還是空的<br><small>到「＋ 加歌」匯入手機裡的歌，或用 a-Shell 下載</small></div>`;
    return;
  }
  if (!list.length) { box.innerHTML = '<div class="empty">找不到這首歌</div>'; return; }
  box.innerHTML = list.map(s => {
    const n = HK.q.indexOf(s.id);
    return `<div class="song" data-id="${s.id}">
      <div class="s-txt"><b>${s.type === 'yt' ? '<i class="yt-tag">▶ YouTube</i> ' : ''}${esc(s.title)}</b><small>${esc(s.artist || '')}${s.artist ? ' · ' : ''}${s.duration ? fmtTime(s.duration) : (s.type === 'yt' ? '要網路' : '')}${s.lyr === true ? ` · 📝 ${esc(s.lyrName || '有歌詞')}` : s.lyr === false ? ' · 沒找到歌詞' : ''}</small></div>
      ${n >= 0 ? `<span class="s-inq">已點 #${n + 1}</span>` : ''}
      <button class="s-add" data-a="add">＋點歌</button>
      <button class="s-more" data-a="more">⋯</button></div>`;
  }).join('');
}
$('#libSearch').oninput = e => { HK.find = e.target.value; renderLib(); };
$('#libList').onclick = e => {
  const row = e.target.closest('.song'); if (!row) return;
  const s = HK.song(row.dataset.id), a = e.target.closest('[data-a]')?.dataset.a;
  if (a === 'add') { addToQueue(s.id); return; }
  if (a === 'more') return songMenu(s);
  songMenu(s);
};
function addToQueue(id, top) {
  const s = HK.song(id); if (!s) return;
  HK.q = HK.q.filter(x => x !== id);
  if (top) HK.q.splice(HK.cur && HK.q[0] === HK.cur ? 1 : 0, 0, id); else HK.q.push(id);
  saveQ(); updBadge(); renderLib();
  toast(top ? `⏫ 插播「${s.title}」` : `✅ 已點「${s.title}」（第 ${HK.q.indexOf(id) + 1} 首）`);
}
function songMenu(s) {
  openSheet(`<h4>${esc(s.title)}</h4><p class="hint" style="padding:0 20px;margin:0">${esc(s.artist || '')} ${fmtTime(s.duration)}</p>
    <button class="sheet-item" data-a="sing">🎤 現在就唱這首</button>
    <button class="sheet-item" data-a="add">＋ 點歌（排到最後）</button>
    <button class="sheet-item" data-a="top">⏫ 插播（下一首就唱）</button>
    ${s.type === 'yt' ? '<button class="sheet-item" data-a="ytp">🎼 做音高線（用 a-Shell 下載這首一次）</button>' : ''}
    <button class="sheet-item" data-a="ren">🔤 改歌名／歌手</button>
    <button class="sheet-item" data-a="lyr">📝 換歌詞（歌詞不對時：上網搜尋自己挑／貼上／從檔案）</button>
    <button class="sheet-item danger" data-a="del">🗑 從歌庫刪除</button>`, async a => {
    if (a === 'sing') { addToQueue(s.id, true); startQueue(s.id); }
    if (a === 'add') addToQueue(s.id);
    if (a === 'top') addToQueue(s.id, true);
    if (a === 'ytp') return ytPitchSheet(s);
    if (a === 'ren') promptSheet('歌名（可以寫成「歌手 - 歌名」）', s.artist ? `${s.artist} - ${s.title}` : s.title, async v => {
      const p = splitName(v); if (!p.title) return;
      s.title = p.title; s.artist = p.artist; await DB.put('songs', s, s.id);
      await DB.del('kv', lyrKey(s.id)); s.lyr = undefined; await DB.put('songs', s, s.id);
      renderLib(); lyricsWorker();
    });
    if (a === 'lyr') songLyrics(s);
    if (a === 'del') openSheet(`<h4>刪除「${esc(s.title)}」？</h4><p class="hint" style="padding:0 20px">${s.type === 'yt' ? '只是把這個 YouTube 連結從歌庫拿掉。' : '只會從居家KTV 刪除，手機「檔案」App 裡的原始檔不會被刪。'}</p>
      <button class="sheet-item danger" data-a="y">刪除</button><button class="sheet-item" data-a="n">取消</button>`, async x => {
      if (x !== 'y') return;
      for (const [st, k] of [['songs', s.id], ['blobs', s.id], ['kv', lyrKey(s.id)], ['kv', 'kpitch2_' + s.id]]) await DB.del(st, k).catch(() => {});
      await loadSongs(); renderLib(); toast('已刪除');
    });
  });
}

// 換歌詞：上網搜尋自己挑、從檔案、貼上
async function songLyrics(s) {
  const cur = await DB.get('kv', lyrKey(s.id)).catch(() => null);
  const save = async (rec, msg) => {
    await DB.put('kv', rec, lyrKey(s.id)); await onLyricsChanged(s.id);
    if (K.m && K.m.id === s.id && !$('#karaoke').hidden) window.kLoadLyrics(K.m);
    toast(msg, 3000);
  };
  const fromText = (txt, src) => {
    txt = String(txt || '').replace(/^﻿/, ''); if (!txt.trim()) return toast('沒有歌詞內容');
    const timed = /\[\d{1,3}:\d{1,2}/.test(txt);
    save({ src, synced: timed ? txt : '', plain: timed ? '' : txt, name: src, at: Date.now() }, '✅ 已載入歌詞');
  };
  lyricsPicker({
    title: s.artist ? `${s.artist} ${s.title}` : s.title, dur: s.duration, cur: cur && !cur.none ? cur.name : '',
    onUse: rec => save(rec, '✅ 已換成：' + rec.name),
    onFile: () => {
      const i = $('#libLyFile'); i.value = '';
      i.onchange = async () => { const f = i.files[0]; if (!f) return; let t = await f.text(); if (/�/.test(t)) { try { t = new TextDecoder('big5').decode(await f.arrayBuffer()); } catch {} } fromText(t, f.name); };
      i.click();
    },
    onPaste: () => openSheet(`<h4>📋 貼上「${esc(s.title)}」的歌詞</h4><p class="hint" style="padding:0 20px">一行一句；有 [00:12.30] 時間的歌詞會跟著亮。</p><div class="sheet-input"><textarea id="libPaste" rows="8" placeholder="在這裡貼上歌詞"></textarea></div><button class="sheet-item" data-a="ok">✅ 使用</button><button class="sheet-item" data-a="no">取消</button>`,
      x => { if (x === 'ok') fromText($('#libPaste').value, '自己貼上的'); }),
  });
}
// 歌詞換了：更新歌庫上顯示的歌詞名稱
window.onLyricsChanged = async id => {
  const s = HK.song(id); if (!s) return;
  const r = await DB.get('kv', lyrKey(id)).catch(() => null);
  s.lyr = !!(r && !r.none); s.lyrName = s.lyr ? (r.name || r.src || '') : ''; await DB.put('songs', s, s.id); renderLib();
};

/* ---------- 待播 ---------- */
function renderQueue() {
  const box = $('#qList');
  $('#qStart').disabled = !HK.q.length;
  if (!HK.q.length) { box.innerHTML = '<div class="empty">還沒有點歌<br><small>到「歌庫」按「＋點歌」</small></div>'; return; }
  box.innerHTML = HK.q.map((id, i) => { const s = HK.song(id); return `<div class="song q" data-i="${i}">
    <span class="q-n">${i === 0 ? '▶' : i + 1}</span>
    <div class="s-txt"><b>${s.type === 'yt' ? '<i class="yt-tag">▶ YT</i> ' : ''}${esc(s.title)}</b><small>${esc(s.artist || '')} ${s.duration ? fmtTime(s.duration) : ''}</small></div>
    <button data-a="top" title="插播">⏫</button><button data-a="up">↑</button><button data-a="down">↓</button><button data-a="rm">✕</button></div>`; }).join('');
}
$('#qList').onclick = e => {
  const b = e.target.closest('[data-a]'), row = e.target.closest('.song'); if (!row) return;
  // 點歌名那一行（不是右邊的按鈕）：問要不要現在唱這首
  if (!b) {
    const id = HK.q[+row.dataset.i], s = HK.song(id); if (!s) return;
    return openSheet(`<h4>🎤 現在唱這首嗎？</h4>
      <p style="text-align:center;font-size:19px;font-weight:800;margin:4px 20px 2px">${s.type === 'yt' ? '<i class="yt-tag">▶ YT</i> ' : ''}${esc(s.title)}</p>
      ${s.artist ? `<p class="hint" style="text-align:center;margin:0">${esc(s.artist)}</p>` : ''}
      <button class="sheet-item ph-big" data-a="go">▶ 確定，馬上唱</button>
      <button class="sheet-item" data-a="no">取消</button>`, x => {
      if (x !== 'go') return;
      HK.q.unshift(...HK.q.splice(HK.q.indexOf(id), 1));   // 移到第一首，唱完再接原本的順序
      saveQ(); updBadge(); renderQueue();
      startQueue(id, true);
    });
  }
  const i = +row.dataset.i, q = HK.q, a = b.dataset.a;
  if (a === 'up' && i > 0) [q[i - 1], q[i]] = [q[i], q[i - 1]];
  if (a === 'down' && i < q.length - 1) [q[i + 1], q[i]] = [q[i], q[i + 1]];
  if (a === 'top') q.unshift(...q.splice(i, 1));
  if (a === 'rm') q.splice(i, 1);
  saveQ(); updBadge(); renderQueue();
};
$('#qStart').onclick = () => startQueue();
$('#qClear').onclick = () => openSheet('<h4>清空待播歌單？</h4><button class="sheet-item danger" data-a="y">清空</button><button class="sheet-item" data-a="n">取消</button>', a => { if (a === 'y') { HK.q = []; saveQ(); updBadge(); renderQueue(); } });

/* ---------- 唱歌：一首接一首 ---------- */
let wake = null;
async function keepAwake(on) {
  try { if (on && !wake && navigator.wakeLock) { wake = await navigator.wakeLock.request('screen'); wake.addEventListener('release', () => { wake = null; }); } if (!on && wake) { await wake.release(); wake = null; } } catch {}
}
document.addEventListener('visibilitychange', () => { if (!document.hidden && !$('#karaoke').hidden) keepAwake(true); });
async function startQueue(id, auto) {
  id = id || HK.q[0]; if (!id) return toast('待播歌單是空的');
  HK.cur = id;
  await openKaraoke(id);
  keepAwake(true); updNext();
  if (auto) { try { await K.el.play(); } catch { toast('按中間的 ▶ 開始唱', 3000); } }
  else toast('按中間的 ▶ 開始唱（第一次會問能不能用麥克風）', 3500);
}
function nextId() { const i = HK.q.indexOf(HK.cur); return HK.q[i >= 0 ? i + 1 : 0] || null; }
function updNext() {
  const n = nextId(), s = n && HK.song(n), el = $('#kNext');
  el.hidden = !s; if (s) el.innerHTML = `下一首：<b>${esc(s.title)}</b>`;
}
function finishCurrent() { HK.q = HK.q.filter(x => x !== HK.cur); saveQ(); updBadge(); }
// 唱完：顯示分數，5 秒後自動唱下一首
window.onKtvEnded = () => {
  const sc = K.tot ? Math.round(K.hit / K.tot * 100) : 0;
  const nid = nextId(); finishCurrent();
  if (!nid) { HK.cur = null; if (K.yt && !K.tot) { toast('🎉 待播的歌都唱完了！', 3500); closeKaraoke(); } else kShowResult(); return; }
  const ns = HK.song(nid); let left = 6;
  const sh = openSheet(`<h4>🎤 唱完了！${K.yt && !K.tot ? '' : `${sc} 分`}${K.best ? `　🔥 最高連續 ${K.best}` : ''}</h4>
    <p style="text-align:center;font-size:17px;margin:6px 20px">下一首：<b>${esc(ns.title)}</b></p>
    <p class="hint" style="text-align:center" id="nextLeft">${left} 秒後開始</p>
    <button class="sheet-item ph-big" data-a="go">▶ 現在就唱</button>
    <button class="sheet-item" data-a="stop">⏸ 先暫停（等一下再唱）</button>`, a => {
    clearInterval(tm);
    if (a === 'go') startQueue(nid, true);
  });
  const tm = setInterval(() => {
    left--; const el = $('#nextLeft'); if (el) el.textContent = `${left} 秒後開始`;
    if (left <= 0) { clearInterval(tm); sh.close(); startQueue(nid, true); }
    if ($('#sheet').hidden) clearInterval(tm);
  }, 1000);
};
// 按「結束」：切歌或結束
window.onKtvSkip = () => {
  const nid = nextId(), ns = nid && HK.song(nid);
  openSheet(`<h4>要怎麼做？</h4>
    ${ns ? `<button class="sheet-item ph-big" data-a="next">⏭ 切歌：唱下一首「${esc(ns.title)}」</button>` : ''}
    <button class="sheet-item" data-a="result">🏁 看這首的分數</button>
    <button class="sheet-item danger" data-a="quit">⏹ 結束唱歌，回到歌庫</button>
    <button class="sheet-item" data-a="no">繼續唱</button>`, a => {
    if (a === 'next') { finishCurrent(); startQueue(nid, true); }
    if (a === 'result') kShowResult();
    if (a === 'quit') { finishCurrent(); HK.cur = null; closeKaraoke(); }
  });
};
window.onKtvClosed = () => { keepAwake(false); HK.cur = null; renderLib(); renderQueue(); };

/* ---------- 加歌：匯入手機裡的歌 ---------- */
function splitName(name) {
  const c = cleanTitle(name).replace(/_/g, ' ').trim();
  const m = c.split(/\s+[-–—－]\s+/);
  return m.length >= 2 ? { artist: m[0].trim(), title: m.slice(1).join(' - ').trim() } : { artist: '', title: c };
}
function probeDur(blob) {
  return new Promise(res => {
    const a = new Audio(), u = URL.createObjectURL(blob);
    const done = d => { URL.revokeObjectURL(u); res(d || 0); };
    a.preload = 'metadata'; a.onloadedmetadata = () => done(isFinite(a.duration) ? a.duration : 0); a.onerror = () => done(0);
    setTimeout(() => done(0), 8000); a.src = u;
  });
}
$('#addFiles').onclick = () => $('#fileIn').click();
$('#fileIn').onchange = async e => {
  const files = [...e.target.files]; e.target.value = '';
  if (!files.length) return;
  let ok = 0;
  for (let i = 0; i < files.length; i++) {
    const f = files[i];
    toast(`匯入中 ${i + 1} / ${files.length}：${f.name}`, 60000);
    if (!/^(audio|video)\//.test(f.type) && !/\.(mp3|m4a|aac|wav|flac|mp4|mov|webm|ogg)$/i.test(f.name)) continue;
    const { artist, title } = splitName(f.name);
    const s = { id: uid(), title: title || f.name, artist, filename: f.name, size: f.size, created: Date.now(), duration: await probeDur(f) };
    await DB.put('blobs', f, s.id); await DB.put('songs', s, s.id); ok++;
  }
  await loadSongs();
  toast(ok ? `✅ 匯入 ${ok} 首歌，歌詞會自動在背景找` : '沒有可以匯入的歌（要 mp3／m4a／mp4…）', 3500);
  showTab('lib'); lyricsWorker();
};
// 背景自動找歌詞（一首一首來，不會卡住畫面）
let lyrBusy = false;
async function lyricsWorker(force) {
  if (lyrBusy || !navigator.onLine) return; lyrBusy = true;
  try {
    for (const s of HK.songs) {
      if (s.lyr !== undefined && !force) continue;
      const have = await DB.get('kv', lyrKey(s.id)).catch(() => null);
      if (have) { s.lyr = !have.none; s.lyrName = have.none ? '' : (have.name || have.src || ''); await DB.put('songs', s, s.id); continue; }
      const f = await findLyrics(s.artist ? `${s.artist} - ${s.title}` : s.title, s.duration).catch(() => null);
      await DB.put('kv', f ? { ...f, at: Date.now() } : { none: true, at: Date.now() }, lyrKey(s.id));
      s.lyr = !!f; s.lyrName = f ? f.name : ''; await DB.put('songs', s, s.id);
      if (HK.tab === 'lib') renderLib();
      await sleep(300);
    }
  } finally { lyrBusy = false; }
}

/* ---------- 加歌：用 a-Shell 下載 YouTube 的歌 ---------- */

/* ---------- YouTube 連結：不用下載，直接用 YouTube 播放器唱 ---------- */
const ytIds = txt => [...new Set((String(txt).match(/(?:v=|youtu\.be\/|shorts\/|embed\/|live\/)([\w-]{11})/g) || []).map(x => x.slice(-11)))];
async function ytTitle(vid) {
  const u = 'https://www.youtube.com/watch?v=' + vid;
  for (const api of ['https://www.youtube.com/oembed?format=json&url=', 'https://noembed.com/embed?url=']) {
    try {
      const ac = new AbortController(); const to = setTimeout(() => ac.abort(), 7000);
      const r = await fetch(api + encodeURIComponent(u), { signal: ac.signal }); clearTimeout(to);
      if (!r.ok) continue; const j = await r.json(); if (j && j.title) return j.title;
    } catch {}
  }
  return '';
}
async function addYouTube(txt, queue) {
  const ids = ytIds(txt);
  if (!ids.length) { toast('沒看到 YouTube 連結，請貼上像 https://youtu.be/xxxx 的網址', 3500); return 0; }
  toast(`加入 ${ids.length} 首中…`, 2000);
  let n = 0;
  for (const vid of ids) {
    const id = 'yt_' + vid;
    let s = HK.song(id);
    if (!s) {
      const t = await ytTitle(vid);
      const nm = t ? splitName(t) : { title: 'YouTube 影片 ' + vid, artist: '' };
      s = { id, type: 'yt', vid, title: nm.title, artist: nm.artist, ytNoTitle: !t, added: Date.now() };
      await DB.put('songs', s, id); n++;
    }
    if (queue) { await loadSongs(); HK.q = HK.q.filter(x => x !== id); HK.q.push(id); saveQ(); }
  }
  await loadSongs(); updBadge(); renderLib(); renderQueue(); lyricsWorker();
  toast(queue ? `✅ 已點 ${ids.length} 首 YouTube 歌，到「待播」按開始唱` : `✅ 加入 ${n || ids.length} 首 YouTube 歌到歌庫`, 3500);
  return ids.length;
}
window.onSongInfo = () => { loadSongs().then(() => { renderLib(); renderQueue(); updNext(); }); };
$('#ytAdd').onclick = async () => { if (await addYouTube($('#ytUrls').value, false)) $('#ytUrls').value = ''; };
$('#ytQueue').onclick = async () => { if (await addYouTube($('#ytUrls').value, true)) { $('#ytUrls').value = ''; showTab('queue'); } };
$('#ytPaste').onclick = async () => {
  let t = '';
  try { t = await navigator.clipboard.readText(); } catch {}
  if (!ytIds(t).length) return toast('剪貼簿裡沒有 YouTube 連結。先在 YouTube 按「分享 → 複製連結」', 3500);
  if (await addYouTube(t, true)) showTab('queue');
};

$('#dlGo').onclick = () => {
  const ids = [...new Set(($('#dlUrls').value.match(/(?:v=|youtu\.be\/|shorts\/|embed\/|live\/)([\w-]{11})/g) || []).map(x => x.slice(-11)))];
  if (!ids.length) return toast('請先貼上 YouTube 網址（可以一次貼很多個）');
  const cmd = `python3 -c "import urllib.request as u;exec(u.urlopen('${KTV_PY}').read())" mp3 ${ids.map(i => 'v:' + i).join(' ')}`;
  copyText(cmd); LS.set('ashellPending', String(Date.now()));
  toast(`✅ 已複製 ${ids.length} 首的下載指令，到 a-Shell 長按 → 貼上 → 換行`, 4000);
  openAShell();
};
document.addEventListener('visibilitychange', () => {
  if (document.hidden) return;
  // 從 a-Shell 回來：做 YouTube 歌的音高線
  const yp = LS.get('ytPitchFor');
  if (yp) {
    let o = null; try { o = JSON.parse(yp); } catch {}
    if (!o || Date.now() - o.at > 30 * 60 * 1000) { LS.del('ytPitchFor'); return; }
    const s = HK.song(o.id); if (!s) { LS.del('ytPitchFor'); return; }
    setTimeout(() => openSheet(`<h4>🎼 a-Shell 下載好了嗎？</h4>
      <p class="hint" style="padding:0 20px">a-Shell 顯示完成後，按下面按鈕，選 <b>我的 iPhone › a-Shell › 居家KTV › 音樂</b> 裡的「${esc(s.title)}」。</p>
      <button class="sheet-item ph-big" data-a="pick">📂 選剛下載的檔案，做音高線</button>
      <button class="sheet-item" data-a="later">還沒好，等一下</button>
      <button class="sheet-item" data-a="no">不做了</button>`, x => {
      if (x === 'pick') ytPitchPick(o.id);
      if (x === 'no') LS.del('ytPitchFor');
    }), 500);
    return;
  }
  if (!LS.get('ashellPending')) return;
  if (Date.now() - +LS.get('ashellPending') > 30 * 60 * 1000) return LS.del('ashellPending');
  LS.del('ashellPending');
  setTimeout(() => openSheet(`<h4>📥 a-Shell 下載好了嗎？</h4>
    <p class="hint" style="padding:0 20px">a-Shell 顯示完成後，按下面按鈕，選：<br><b>我的 iPhone › a-Shell › 居家KTV › 音樂</b>（可以一次選很多首）</p>
    <button class="sheet-item ph-big" data-a="imp">📥 匯入下載好的歌</button>
    <button class="sheet-item" data-a="no">還沒好，等一下</button>`, a => { if (a === 'imp') $('#fileIn').click(); }), 500);
});

/* ---------- 連接電視：選好用法，耳返和回音自動設定好 ---------- */
const OUT = {
  hdmi: { mon: 'echo', t: '📺 HDMI 線接電視（推薦）' },
  airplay: { mon: 'echo', t: '📡 AirPlay 鏡像到電視' },
  phone: { mon: 'off', t: '📱 只用手機（戴耳機）' },
};
function renderSetup() {
  const cur = LS.get('out') || '';
  $$('#outSeg button').forEach(b => b.classList.toggle('active', b.dataset.v === cur));
}
$('#outSeg').onclick = e => {
  const b = e.target.closest('[data-v]'); if (!b) return;
  const o = OUT[b.dataset.v]; LS.set('out', b.dataset.v); LS.set('kMon', o.mon);
  K.mon = o.mon;
  renderSetup();
  toast(o.mon === 'off' ? '已設定：只從耳機聽，自己的聲音不放出來' : '已設定：唱歌時你的聲音（加 KTV 回音）會從電視喇叭出來', 3500);
};

/* ---------- 開始 ---------- */
(async () => {
  await loadSongs();
  showTab(LS.get('tab') || 'lib');
  renderSetup(); updBadge();
  lyricsWorker();
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
})();

// 手機轉橫（接電視）或轉直時，把目前唱的那一行重新捲回畫面中
window.addEventListener('resize', () => setTimeout(() => {
  const box = $('#kLyrics'), el = box && box.querySelector('.k-line.cur');
  if (!el || $('#karaoke').hidden) return;
  const top = el.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop;
  box.scrollTo({ top: top - box.clientHeight * 0.3 });
}, 350));

/* ---------- 有新版本時提示更新（App 一直開著也會知道） ---------- */
let updShown = false;
async function checkUpdate() {
  if (updShown || !navigator.onLine) return;
  try {
    const r = await fetch('index.html?chk=' + Date.now(), { cache: 'no-store' });
    const v = ((await r.text()).match(/core\.js\?v=([\w]+)/) || [])[1];
    if (!v || v === APP_VER) return;
    updShown = true;
    const b = document.createElement('button');
    b.className = 'upd-bar'; b.innerHTML = '🔄 有新版本，<b>點這裡更新</b>';
    b.onclick = () => location.reload();
    document.body.appendChild(b);
    // 沒在唱歌就直接更新
    if ($('#karaoke').hidden) setTimeout(() => { if ($('#karaoke').hidden) location.reload(); }, 1500);
  } catch {}
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) checkUpdate(); });
setTimeout(checkUpdate, 3000);
setInterval(checkUpdate, 5 * 60 * 1000);
$('#verLine') && ($('#verLine').textContent = '版本 ' + APP_VER);
