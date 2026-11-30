/* 換歌詞：自己打歌名上網搜尋 → 列出好幾份歌詞 → 點開預覽 → 選對的那份
   （自動找錯，例如中文歌被配到同名英文歌時用）。myTube 和居家KTV 共用這個檔案。 */
'use strict';
(() => {
  const API = 'https://lrclib.net/api/search';
  const hasCJK = s => /[぀-ヿ㐀-鿿가-힯]/.test(s || '');
  const mmss = s => s ? `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}` : '';
  const H = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  async function get(url) {
    const ac = new AbortController(); const to = setTimeout(() => ac.abort(), 12000);
    try { const r = await fetch(url, { signal: ac.signal }); return r.ok ? await r.json() : []; }
    catch { return []; } finally { clearTimeout(to); }
  }
  const textOf = x => String(x.syncedLyrics || x.plainLyrics || '').replace(/\[[^\]]*\]/g, '').split(/\r?\n/).map(s => s.trim()).filter(Boolean);

  async function search(q, dur) {
    const lists = await Promise.all([
      get(`${API}?q=${encodeURIComponent(q)}`),
      get(`${API}?track_name=${encodeURIComponent(q)}`),
    ]);
    const seen = new Set(), out = [];
    for (const x of lists.flat()) {
      if (!x || seen.has(x.id) || x.instrumental || !(x.syncedLyrics || x.plainLyrics)) continue;
      seen.add(x.id); out.push(x);
    }
    const zh = hasCJK(q);
    const score = x => {
      let s = 0;
      if (dur && x.duration) s += Math.min(60, Math.abs(x.duration - dur));      // 長度越接近越前面
      else s += 20;
      if (!x.syncedLyrics) s += 15;                                               // 有時間軸的優先
      if (zh && !hasCJK(textOf(x).slice(0, 6).join(''))) s += 40;                 // 打中文就把中文歌詞排前面
      return s;
    };
    return out.sort((a, b) => score(a) - score(b)).slice(0, 25);
  }

  /* opts: { title, dur, cur（目前歌詞名稱）, onUse(rec), onFile(), onPaste() } */
  window.lyricsPicker = function (opts) {
    const clean = (typeof cleanTitle === 'function' ? cleanTitle(opts.title) : opts.title || '').replace(/\s*[-–—－]\s*/g, ' ').trim();
    let results = [], seq = 0;
    const sheet = openSheet(`<h4>📝 換歌詞：${H(opts.title)}</h4>
      ${opts.cur ? `<p class="hint" style="padding:0 20px;margin:0 0 4px">目前用的：${H(opts.cur)}</p>` : ''}
      <div class="sheet-input"><input id="lpQ" value="${H(clean)}" placeholder="歌名＋歌手，例如：孫燕姿 第一天" enterkeyhint="search"><button class="pill-btn" data-a="go" data-keep>🔎 搜尋</button></div>
      <p class="hint" style="padding:0 20px;margin:2px 0">找錯了？改成<b>正確語言的歌名</b>再搜尋（中文歌就打中文歌名，加上歌手更準），然後點正確的那一份。</p>
      <div id="lpRes" class="lp-res"></div>
      <button class="sheet-item" data-a="file">📂 從手機檔案載入歌詞（.lrc／.txt）</button>
      <button class="sheet-item" data-a="paste">📋 自己貼上歌詞</button>
      <button class="sheet-item" data-a="no">關閉</button>`, (a, b) => {
      if (a === 'go') run();
      if (a === 'pick') preview(+b.dataset.i);
      if (a === 'back') list();
      if (a === 'use') use(+b.dataset.i);
      if (a === 'file') opts.onFile?.();
      if (a === 'paste') opts.onPaste?.();
    });
    const box = () => document.getElementById('lpRes');
    const q = document.getElementById('lpQ');
    q.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); q.blur(); run(); } };

    async function run() {
      const text = q.value.trim(); if (!text) return;
      if (!navigator.onLine) { box().innerHTML = '<p class="lp-msg">沒有網路，沒辦法上網找。可以用下面的「從檔案載入」或「貼上」。</p>'; return; }
      const my = ++seq;
      box().innerHTML = '<p class="lp-msg">🔎 搜尋中…</p>';
      results = await search(text, opts.dur);
      if (my !== seq || !box()) return;
      list();
    }
    function list() {
      if (!box()) return;
      if (!results.length) { box().innerHTML = '<p class="lp-msg">找不到這個歌名的歌詞 😢<br>換個寫法試試（只打歌名、或歌名＋歌手），或用下面的「貼上」。</p>'; return; }
      box().innerHTML = `<p class="lp-msg" style="text-align:left">找到 ${results.length} 份，點一下先看內容：</p>` + results.map((x, i) => {
        const near = opts.dur && x.duration && Math.abs(x.duration - opts.dur) <= 4;
        const first = textOf(x).slice(0, 2).join('　/　');
        return `<button class="lp-item" data-a="pick" data-i="${i}" data-keep>
          <b>${H(x.trackName)}</b><span>${H(x.artistName)}${x.albumName ? ' · ' + H(x.albumName) : ''}</span>
          <small>${x.duration ? '⏱ ' + mmss(x.duration) : ''}${near ? ' <em>✓ 長度相符</em>' : ''} · ${x.syncedLyrics ? '跟著唱會亮' : '純文字（沒時間軸）'}</small>
          <i>${H(first)}</i></button>`;
      }).join('');
      box().scrollIntoView?.({ block: 'nearest' });
    }
    function preview(i) {
      const x = results[i]; if (!x || !box()) return;
      const lines = textOf(x);
      box().innerHTML = `<div class="lp-pre"><b>${H(x.trackName)}</b> — ${H(x.artistName)}${x.duration ? '　⏱ ' + mmss(x.duration) : ''}
        <div class="lp-text">${lines.slice(0, 40).map(H).join('<br>')}${lines.length > 40 ? '<br>…' : ''}</div></div>
        <button class="sheet-item ph-big" data-a="use" data-i="${i}">✅ 就用這份歌詞</button>
        <button class="sheet-item btnlike" data-a="back" data-keep>← 回到搜尋結果</button>`;
      box().scrollIntoView?.({ block: 'start' });
    }
    function use(i) {
      const x = results[i]; if (!x) return;
      opts.onUse({ src: 'LRCLIB', synced: x.syncedLyrics || '', plain: x.plainLyrics || '', name: `${x.artistName || ''} - ${x.trackName || ''}`, picked: true, at: Date.now() });
    }
    run();
    return sheet;
  };
})();
