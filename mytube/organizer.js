/* 🗂 相簿整理器：一次選幾千張照片／影片 → 自動分成「人物風景」「文字」「敏感」「待確認」（影片可以另外一組）
   每一組就是一個照片／綜合工作室的作品，可以直接做成影片（每張預設 3 秒、可加背景音樂、太長自動分集）。
   辨識全部在手機上做（organizer-ai.js），照片不會上傳。 */
'use strict';
(() => {
  const GROUPS = {
    people: { name: '人物風景', icon: '🏞️' },
    text: { name: '文字', icon: '📝' },
    sens: { name: '敏感', icon: '🔞' },
    maybe: { name: '待確認', icon: '❓' },
    video: { name: '影片', icon: '🎬' },
  };
  const orgKey = id => 'org_' + id;
  const O = { list: [], cur: null };

  /* ---------------- 首頁 ---------------- */
  async function renderOrgHome() {
    O.list = (await DB.allPrefix('kv', 'org_')).sort((a, b) => b.created - a.created);
    const vm = LS.get('orgVid') || 'with';
    $$('#orgVidSeg [data-v]').forEach(b => b.classList.toggle('active', b.dataset.v === vm));
    const box = $('#orgList');
    if (!O.list.length) { box.innerHTML = '<p class="hint" style="text-align:center;padding:20px">還沒有整理過。按上面的按鈕開始 👆</p>'; return; }
    const projs = new Map((await DB.allPrefix('kv', 'phproj_')).map(p => [p.id, p]));
    box.innerHTML = O.list.map(o => {
      const rows = Object.entries(o.groups).map(([g, pid]) => {
        const p = projs.get(pid); if (!p) return '';
        const n = p.slides.length;
        return `<div class="org-g"><span class="org-gi">${GROUPS[g].icon}</span><b>${GROUPS[g].name}</b><small>${n} 個</small>
          <button class="org-b" data-a="rev" data-o="${o.id}" data-g="${g}" ${n ? '' : 'disabled'}>🔎 檢查</button>
          <button class="org-b main" data-a="make" data-o="${o.id}" data-g="${g}" ${n ? '' : 'disabled'}>🎬 做成影片</button></div>`;
      }).join('');
      return `<div class="org-card"><div class="org-h"><b>${esc(o.name)}</b><button class="more-btn" data-a="more" data-o="${o.id}">${ICON.more}</button></div>${rows}</div>`;
    }).join('');
  }
  window.renderOrgHome = renderOrgHome;
  $('#orgVidSeg').onclick = e => { const b = e.target.closest('[data-v]'); if (!b) return; LS.set('orgVid', b.dataset.v); renderOrgHome(); };
  $('#orgGo').onclick = () => { $('#orgFile').value = ''; $('#orgFile').click(); };
  $('#orgFile').onchange = e => { const fs = [...e.target.files]; e.target.value = ''; if (fs.length) runOrganize(fs); };
  $('#orgList').onclick = async e => {
    const b = e.target.closest('[data-a]'); if (!b) return;
    const o = O.list.find(x => x.id === b.dataset.o); if (!o) return;
    if (b.dataset.a === 'rev') return review(o, b.dataset.g);
    if (b.dataset.a === 'make') { const p = await DB.get('kv', projKey(o.groups[b.dataset.g])); if (p) openEditor(p); return; }
    if (b.dataset.a === 'more') openSheet(`<h4>${esc(o.name)}</h4>
      <button class="sheet-item" data-a="ren">🔤 重新命名</button>
      <button class="sheet-item danger" data-a="del">🗑 刪除這次整理（連同各組的照片副本）</button>`, async a => {
      if (a === 'ren') promptSheet('名稱', o.name, async n => { o.name = n.trim() || o.name; await DB.put('kv', o, orgKey(o.id)); renderOrgHome(); });
      if (a === 'del') openSheet(`<h4>刪除「${esc(o.name)}」？</h4><p class="hint" style="padding:0 20px">各組作品和 myTube 裡的照片副本會刪掉。手機「照片」App 裡的原始照片不會被刪。</p>
        <button class="sheet-item danger" data-a="y">刪除</button><button class="sheet-item" data-a="n">取消</button>`, async x => {
        if (x !== 'y') return;
        for (const pid of Object.values(o.groups)) { await DB.delPrefix('blobs', `ph_${pid}_`); await DB.del('blobs', musicKey(pid)); await DB.del('blobs', outKey(pid)); await DB.del('kv', projKey(pid)); }
        await DB.del('kv', orgKey(o.id)); renderOrgHome(); toast('已刪除');
      });
    });
  };

  /* ---------------- 整理 ---------------- */
  const isVideo = f => /^video\//.test(f.type) || /\.(mov|mp4|m4v|webm|3gp)$/i.test(f.name);
  function newGroupProject(o, g, kind) {
    return {
      id: uid(), kind, name: `${o.name}・${GROUPS[g].name}`, target: 'video', ratio: '9:16', fit: 'contain', dur: 3,
      trans: 'fade', tdur: 0.6, kb: true, amix: 'duck', music: null, slides: [], created: Date.now(), updated: Date.now(), org: o.id,
    };
  }
  async function runOrganize(files) {
    const n = files.length, t0 = Date.now(), vidMode = LS.get('orgVid') || 'with';
    const d = new Date();
    const o = { id: uid(), name: `整理 ${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`, created: Date.now(), groups: {}, total: n };
    const hasVid = files.some(isVideo);
    const P = {};
    for (const g of ['people', 'text', 'sens', 'maybe', ...(hasVid && vidMode === 'own' ? ['video'] : [])]) {
      const kind = hasVid && (g === 'video' || g === 'sens' || g === 'maybe' || (g === 'people' && vidMode === 'with')) ? 'mix' : 'photo';
      P[g] = newGroupProject(o, g, kind); o.groups[g] = P[g].id;
    }
    const cnt = Object.fromEntries(Object.keys(P).map(g => [g, 0]));
    let done = 0, fail = 0, stop = false, quota = false, next = 0;
    try { await navigator.storage?.persist?.(); } catch {}
    let room = '';
    try { const est = await navigator.storage?.estimate?.(); if (est?.quota && est.quota - (est.usage || 0) < n * 330e3) room = `⚠️ 手機給 myTube 的空間可能不夠放全部（大約夠 ${Math.max(0, Math.floor((est.quota - (est.usage || 0)) / 330e3))} 張），放不下時會自動停下來。`; } catch {}
    let wake = null; try { wake = await navigator.wakeLock?.request('screen'); } catch {}
    openSheet(`<h4>🗂 整理中…</h4>
      <p style="text-align:center;font-size:22px;font-weight:800;margin:6px 0" id="orgN">0 / ${n}</p>
      <div class="ph-imp-bar"><div id="orgBar"></div></div>
      <p class="hint" style="text-align:center;margin:6px 20px" id="orgEta">準備中…</p>
      <div class="org-cnt" id="orgCnt"></div>
      ${room ? `<p class="hint" style="padding:0 20px;color:#e5243b">${room}</p>` : ''}
      <p class="hint" style="padding:0 20px">全部在手機上辨識，<b>照片不會上傳</b>。照片很多要等一段時間，<b>請留在這個畫面、不要鎖螢幕</b>（接上充電比較好）。</p>
      <button class="sheet-item btnlike" data-a="stop" data-keep>⏹ 停止（保留已經整理好的）</button>`, a => { if (a === 'stop') { stop = true; const b = $('#sheet [data-a=stop]'); if (b) b.textContent = '停止中…'; } });
    $('#sheetBackdrop').onclick = null;
    const ui = msg => {
      if (!$('#orgN')) return;
      $('#orgN').textContent = `${done} / ${n}`;
      $('#orgBar').style.width = (done / n * 100).toFixed(1) + '%';
      const per = (Date.now() - t0) / Math.max(1, done), left = Math.round(per * (n - done) / 1000);
      $('#orgEta').textContent = msg || (done < 3 ? '辨識中…' : left > 60 ? `大約還要 ${Math.ceil(left / 60)} 分鐘` : `大約還要 ${left} 秒`);
      $('#orgCnt').innerHTML = Object.keys(P).map(g => `<span>${GROUPS[g].icon} ${GROUPS[g].name} <b>${cnt[g]}</b></span>`).join('');
    };
    ui();
    try { await OrgAI.loadNSFW(m => ui(m)); }
    catch (e) { console.warn(e); try { await wake?.release(); } catch {} closeSheetNow(); return toast('辨識模型下載失敗，請確認有網路後再試一次', 4000); }
    for (const p of Object.values(P)) await DB.put('kv', p, projKey(p.id));
    await DB.put('kv', o, orgKey(o.id));
    const res = new Array(n); let flushed = 0;
    const flush = async final => {
      while (flushed < n && res[flushed] !== undefined) { const r = res[flushed]; if (r) P[r.g].slides.push(r.s); flushed++; }
      if (final || flushed % 25 === 0) for (const p of Object.values(P)) { p.updated = Date.now(); await DB.put('kv', p, projKey(p.id)); }
    };
    const one = async k => {
      const f = files[k];
      if (isVideo(f)) {
        const s = await videoSlide(f);
        let level = null;
        try { const img = await createImageBitmap(await (await fetch(s.thumb)).blob()); level = (await OrgAI.nsfwCheck(img, img.width, img.height)).level; img.close?.(); } catch {}
        const g = level || (vidMode === 'own' ? 'video' : 'people');
        await DB.put('blobs', f, photoKey(P[g].id, s.id));
        return { g, s };
      }
      const bmp = await createImageBitmap(f);
      try {
        const W = bmp.width, H = bmp.height;
        const { g: gray, W: gw, H: gh } = OrgAI.grayOf(bmp, W, H);
        const isText = OrgAI.textDecision(OrgAI.textFeatures(gray, gw, gh), OrgAI.isScreenshot(f, W, H));
        const { level } = await OrgAI.nsfwCheck(bmp, W, H);
        const g = level || (isText ? 'text' : 'people');
        const { blob, thumb, w, h } = await shrinkPhoto(f, bmp);
        const s = { id: uid(), d: 3, thumb, w, h, text: null };
        await DB.put('blobs', blob, photoKey(P[g].id, s.id));
        return { g, s };
      } finally { bmp.close?.(); }
    };
    const worker = async () => {
      while (!stop && !quota) {
        const k = next++; if (k >= n) return;
        try { res[k] = await one(k); cnt[res[k].g]++; }
        catch (err) {
          console.warn(err); res[k] = null; fail++;
          if (err?.name === 'QuotaExceededError' || /quota|storage/i.test(err?.message || '')) quota = true;
        }
        done++; ui(); await flush(false);
        if (done % 10 === 0) await new Promise(r => setTimeout(r, 0));
      }
    };
    await Promise.all([worker(), worker()]);
    for (let k = 0; k < n; k++) if (res[k] === undefined) res[k] = null;
    await flush(true);
    // 空的組不要留
    for (const [g, p] of Object.entries(P)) if (!p.slides.length) { await DB.del('kv', projKey(p.id)); delete o.groups[g]; }
    o.done = done; await DB.put('kv', o, orgKey(o.id));
    try { await wake?.release(); } catch {}
    closeSheetNow();
    renderOrgHome();
    summary(o, cnt, { fail, stop, quota });
  }
  function closeSheetNow() { $('#sheet').hidden = true; $('#sheetBackdrop').hidden = true; }

  function summary(o, cnt, st) {
    const lines = Object.keys(o.groups).map(g => `<div class="org-sum"><span>${GROUPS[g].icon} ${GROUPS[g].name}</span><b>${cnt[g]}</b></div>`).join('');
    const has = g => o.groups[g] && cnt[g];
    openSheet(`<h4>${st.quota ? '⚠️ 手機空間不夠，先整理到這裡' : st.stop ? '⏹ 已停止，整理好的如下' : '✅ 整理好了！'}</h4>
      ${lines}
      ${st.fail ? `<p class="hint" style="padding:0 20px">${st.fail} 個檔案讀不出來，沒有放進去。</p>` : ''}
      ${has('text') ? `<p style="padding:6px 20px 0;margin:0;font-weight:700">要整理文字照片嗎？可以一張一張或九宮格看，刪掉不要的。</p>
        <button class="sheet-item ph-big" data-a="text">📝 好，整理文字照片（${cnt.text} 張）</button>` : ''}
      ${has('maybe') ? `<button class="sheet-item btnlike" data-a="maybe">❓ 看「待確認」${cnt.maybe} 張（可能是敏感照片，請你決定）</button>` : ''}
      <button class="sheet-item" data-a="no">${has('text') ? '先不用，之後再說' : '完成'}</button>
      <p class="hint" style="padding:0 20px">之後在「工作室 › 相簿整理器」可以隨時檢查各組，或按「🎬 做成影片」。</p>`, a => {
      if (a === 'text') review(o, 'text');
      if (a === 'maybe') review(o, 'maybe');
    });
  }

  /* ---------------- 檢查：九宮格／一張一張 ---------------- */
  const R = { o: null, g: null, p: null, sel: new Set(), i: 0, url: null };
  async function review(o, g) {
    const p = await DB.get('kv', projKey(o.groups[g])); if (!p) return toast('找不到這一組');
    Object.assign(R, { o, g, p, sel: new Set(), i: 0 });
    $('#orgReview').hidden = false; $('#orgViewer').hidden = true;
    history.pushState({ orgReview: 1 }, '');
    renderGrid();
  }
  function renderGrid() {
    const { p, g } = R;
    $('#orgRvTitle').textContent = `${GROUPS[g].icon} ${GROUPS[g].name}（${p.slides.length}）`;
    $('#orgGrid').innerHTML = p.slides.map((s, i) => `<div class="og-cell${R.sel.has(s.id) ? ' sel' : ''}" data-i="${i}">
      <img src="${s.thumb}" alt="" loading="lazy" decoding="async">${s.kind === 'video' ? '<i class="og-v">▶</i>' : ''}<span class="og-chk"></span></div>`).join('')
      || '<p class="hint" style="grid-column:1/-1;text-align:center;padding:40px">這一組已經沒有照片了</p>';
    updBar();
  }
  function updBar() {
    const n = R.sel.size;
    $('#orgSelN').textContent = n ? `已選 ${n} 張` : '點照片來選取';
    $('#orgDel').disabled = $('#orgMove').disabled = !n;
    $('#orgAll').textContent = n && n === R.p.slides.length ? '取消全選' : '全選';
  }
  $('#orgGrid').onclick = e => {
    const c = e.target.closest('.og-cell'); if (!c) return;
    const s = R.p.slides[+c.dataset.i];
    if (R.sel.has(s.id)) R.sel.delete(s.id); else R.sel.add(s.id);
    c.classList.toggle('sel'); updBar();
  };
  // 長按：放大看這一張
  let pressT = 0;
  $('#orgGrid').addEventListener('touchstart', e => { const c = e.target.closest('.og-cell'); if (!c) return; pressT = setTimeout(() => { pressT = -1; openViewer(+c.dataset.i); }, 450); }, { passive: true });
  ['touchend', 'touchmove', 'touchcancel'].forEach(ev => $('#orgGrid').addEventListener(ev, e => { if (pressT === -1 && ev === 'touchend') e.preventDefault(); clearTimeout(pressT); }));
  $('#orgAll').onclick = () => { if (R.sel.size === R.p.slides.length) R.sel.clear(); else R.p.slides.forEach(s => R.sel.add(s.id)); renderGrid(); };
  $('#orgOne').onclick = () => openViewer(0);
  $('#orgRvClose').onclick = () => closeReview();
  function closeReview() { $('#orgReview').hidden = true; $('#orgViewer').hidden = true; if (R.url) URL.revokeObjectURL(R.url); renderOrgHome(); }
  window.addEventListener('popstate', () => { if (!$('#orgReview').hidden) closeReview(); });
  $('#orgDel').onclick = () => {
    const n = R.sel.size; if (!n) return;
    openSheet(`<h4>刪掉這 ${n} 張？</h4><p class="hint" style="padding:0 20px">只刪 myTube 裡的副本，手機「照片」App 的原始照片不會被刪。</p>
      <button class="sheet-item danger" data-a="y">🗑 刪除 ${n} 張</button><button class="sheet-item" data-a="n">取消</button>`, async a => {
      if (a !== 'y') return;
      await removeIds([...R.sel]); R.sel.clear(); renderGrid(); toast(`已刪除 ${n} 張`);
    });
  };
  $('#orgMove').onclick = () => moveSheet([...R.sel], () => { R.sel.clear(); renderGrid(); });
  function moveSheet(ids, after) {
    const opts = ['people', 'text', 'sens', 'video'].filter(g => g !== R.g && (g !== 'video' || R.o.groups.video));
    openSheet(`<h4>把 ${ids.length} 張移到…</h4>${opts.map(g => `<button class="sheet-item" data-a="${g}">${GROUPS[g].icon} ${GROUPS[g].name}</button>`).join('')}<button class="sheet-item" data-a="no">取消</button>`, async g => {
      if (!GROUPS[g]) return;
      await moveIds(ids, g); after?.(); toast(`✅ 已移到「${GROUPS[g].name}」`);
    });
  }
  async function targetProject(g) {
    const o = R.o;
    if (o.groups[g]) { const p = await DB.get('kv', projKey(o.groups[g])); if (p) return p; }
    const p = newGroupProject(o, g, R.p.kind === 'mix' || g === 'video' ? 'mix' : 'photo');
    o.groups[g] = p.id; await DB.put('kv', o, orgKey(o.id)); await DB.put('kv', p, projKey(p.id));
    return p;
  }
  async function moveIds(ids, g) {
    const dst = await targetProject(g), set = new Set(ids);
    if (R.p.slides.some(s => set.has(s.id) && s.kind === 'video')) dst.kind = 'mix';
    for (const s of R.p.slides.filter(s => set.has(s.id))) {
      const b = await DB.get('blobs', photoKey(R.p.id, s.id));
      if (b) { await DB.put('blobs', b, photoKey(dst.id, s.id)); await DB.del('blobs', photoKey(R.p.id, s.id)); }
      dst.slides.push(s);
    }
    R.p.slides = R.p.slides.filter(s => !set.has(s.id));
    dst.updated = R.p.updated = Date.now();
    await DB.put('kv', dst, projKey(dst.id)); await DB.put('kv', R.p, projKey(R.p.id));
  }
  async function removeIds(ids) {
    const set = new Set(ids);
    for (const id of ids) await DB.del('blobs', photoKey(R.p.id, id));
    R.p.slides = R.p.slides.filter(s => !set.has(s.id)); R.p.updated = Date.now();
    await DB.put('kv', R.p, projKey(R.p.id));
  }

  // 一張一張看：左右滑或按箭頭，刪除／保留／移到
  async function openViewer(i) {
    if (!R.p.slides.length) return;
    R.i = Math.max(0, Math.min(R.p.slides.length - 1, i));
    $('#orgViewer').hidden = false;
    await showOne();
  }
  async function showOne() {
    const s = R.p.slides[R.i]; if (!s) { $('#orgViewer').hidden = true; renderGrid(); return; }
    $('#orgVN').textContent = `${R.i + 1} / ${R.p.slides.length}`;
    const img = $('#orgVImg'), vid = $('#orgVVid');
    if (R.url) URL.revokeObjectURL(R.url);
    img.src = s.thumb; vid.hidden = true; img.hidden = false;
    const b = await DB.get('blobs', photoKey(R.p.id, s.id));
    if (!b || R.p.slides[R.i] !== s) return;
    R.url = URL.createObjectURL(b);
    if (s.kind === 'video') { img.hidden = true; vid.hidden = false; vid.src = R.url; }
    else img.src = R.url;
  }
  const step = d => { R.i = Math.max(0, Math.min(R.p.slides.length - 1, R.i + d)); showOne(); };
  $('#orgVPrev').onclick = () => step(-1);
  $('#orgVNext').onclick = () => step(1);
  $('#orgVKeep').onclick = () => { if (R.i < R.p.slides.length - 1) step(1); else toast('已經是最後一張'); };
  $('#orgVDel').onclick = async () => { const s = R.p.slides[R.i]; if (!s) return; await removeIds([s.id]); toast('🗑 已刪除', 900); if (R.i >= R.p.slides.length) R.i = R.p.slides.length - 1; showOne(); };
  $('#orgVMove').onclick = () => { const s = R.p.slides[R.i]; if (!s) return; moveSheet([s.id], () => { if (R.i >= R.p.slides.length) R.i = R.p.slides.length - 1; showOne(); }); };
  $('#orgVBack').onclick = () => { $('#orgViewer').hidden = true; $('#orgVVid').pause(); renderGrid(); };
  let sx = 0;
  $('#orgVStage').addEventListener('touchstart', e => { sx = e.touches[0].clientX; }, { passive: true });
  $('#orgVStage').addEventListener('touchend', e => { const dx = e.changedTouches[0].clientX - sx; if (Math.abs(dx) > 50) step(dx < 0 ? 1 : -1); });
})();
