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
    frames: { name: '拆出來的照片', icon: '🖼️' },
  };
  const orgKey = id => 'org_' + id;

  /* 選很多照片時：iPhone 按 ✓ 之後要先把照片複製、轉檔好才交給網頁（這段網頁看不到、也沒辦法加快），
     所以先在後面放一個「iPhone 正在準備照片」的畫面，照片選擇器一關掉就看得到，照片到了就換成真正的進度條。 */
  function pickWait(input) {
    input.value = '';
    input.click();                       // iPhone 規定：要在點擊當下打開
    const t0 = Date.now();
    openSheet(`<h4>📲 iPhone 正在準備你選的照片…</h4>
      <div class="org-spin"></div>
      <p style="text-align:center;font-size:20px;font-weight:800;margin:4px 0" id="pwT">0 秒</p>
      <p class="hint" style="padding:0 20px">按 ✓ 之後，iPhone 要先把每張照片複製、轉成網頁能讀的格式，才會交給 myTube。<b>選很多張時要等一下（幾百張約 1～3 分鐘）</b>，這段時間 iPhone 不會顯示進度，請不要重按。照片一到就會出現進度條。</p>
      <p class="hint" style="padding:0 20px">💡 一次選 300～500 張會比較快，可以用「➕ 再加照片」分幾次加進同一次整理。</p>
      <button class="sheet-item" data-a="no">取消</button>`);
    const tick = setInterval(() => {
      const e = $('#pwT'); if (!e) return clearInterval(tick);
      const sec = Math.round((Date.now() - t0) / 1000);
      e.textContent = sec < 60 ? `${sec} 秒` : `${Math.floor(sec / 60)} 分 ${sec % 60} 秒`;
    }, 1000);
    const stop = () => { clearInterval(tick); input.removeEventListener('cancel', onCancel); };
    const onCancel = () => { stop(); if ($('#pwT')) { $('#sheet').hidden = true; $('#sheetBackdrop').hidden = true; } };
    input.addEventListener('cancel', onCancel);
    input.addEventListener('change', stop, { once: true });
  }
  window.pickWait = pickWait;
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
          ${g === 'frames' ? `<button class="org-b main" data-a="save" data-o="${o.id}" data-g="${g}" ${n ? '' : 'disabled'}>💾 存到手機</button>` : `<button class="org-b main" data-a="make" data-o="${o.id}" data-g="${g}" ${n ? '' : 'disabled'}>🎬 做成影片</button>`}</div>`;
      }).join('');
      return `<div class="org-card"><div class="org-h"><b>${esc(o.name)}</b><span>${o.src === 'video' ? '' : `<button class="org-b" data-a="add" data-o="${o.id}">➕ 再加照片</button>`}<button class="more-btn" data-a="more" data-o="${o.id}">${ICON.more}</button></span></div>${rows}</div>`;
    }).join('');
  }
  window.renderOrgHome = renderOrgHome;
  $('#orgVidSeg').onclick = e => { const b = e.target.closest('[data-v]'); if (!b) return; LS.set('orgVid', b.dataset.v); renderOrgHome(); };
  $('#orgGo').onclick = () => { O.addTo = null; pickWait($('#orgFile')); };
  $('#orgFile').onchange = async e => {
    const fs = [...e.target.files]; e.target.value = ''; if (!fs.length) return;
    const base = O.addTo ? await DB.get('kv', orgKey(O.addTo)) : null; O.addTo = null;
    runOrganize(fs, base);
  };
  $('#orgList').onclick = async e => {
    const b = e.target.closest('[data-a]'); if (!b) return;
    const o = O.list.find(x => x.id === b.dataset.o); if (!o) return;
    if (b.dataset.a === 'add') { O.addTo = o.id; return pickWait($('#orgFile')); }
    if (b.dataset.a === 'rev') return review(o, b.dataset.g);
    if (b.dataset.a === 'save') { const p = await DB.get('kv', projKey(o.groups[b.dataset.g])); if (p) saveSheet(p, p.slides.map(x => x.id)); return; }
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
  async function runOrganize(files, base) {
    const n = files.length, t0 = Date.now(), vidMode = LS.get('orgVid') || 'with';
    const d = new Date();
    // base：「➕ 再加照片」時加進原本那次整理，各組接在後面
    const o = base || { id: uid(), name: `整理 ${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`, created: Date.now(), groups: {}, total: 0 };
    o.total = (o.total || 0) + n;
    const hasVid = files.some(isVideo);
    const P = {};
    if (base) for (const [g, pid] of Object.entries(base.groups)) { const p = await DB.get('kv', projKey(pid)); if (p) P[g] = p; }
    for (const g of ['people', 'text', 'sens', 'maybe', ...(hasVid && vidMode === 'own' ? ['video'] : [])]) {
      const kind = hasVid && (g === 'video' || g === 'sens' || g === 'maybe' || (g === 'people' && vidMode === 'with')) ? 'mix' : 'photo';
      if (P[g]) { if (kind === 'mix') P[g].kind = 'mix'; continue; }
      P[g] = newGroupProject(o, g, kind); o.groups[g] = P[g].id;
    }
    const cnt = Object.fromEntries(Object.keys(P).map(g => [g, 0]));
    const startLen = Object.fromEntries(Object.entries(P).map(([g, p]) => [g, p.slides.length]));
    let done = 0, fail = 0, stop = false, quota = false, next = 0;
    try { await navigator.storage?.persist?.(); } catch {}
    let room = '';
    try { const est = await navigator.storage?.estimate?.(); if (est?.quota && est.quota - (est.usage || 0) < n * 330e3) room = `⚠️ 手機給 myTube 的空間可能不夠放全部（大約夠 ${Math.max(0, Math.floor((est.quota - (est.usage || 0)) / 330e3))} 張），放不下時會自動停下來。`; } catch {}
    let wake = null; try { wake = await navigator.wakeLock?.request('screen'); } catch {}
    openSheet(`<h4>🗂 ${base ? `加進「${esc(o.name)}」中…` : '整理中…'}</h4>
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
    summary(o, cnt, { fail, stop, quota, base: !!base });
  }
  function closeSheetNow() { $('#sheet').hidden = true; $('#sheetBackdrop').hidden = true; }

  function summary(o, cnt, st) {
    const lines = Object.keys(o.groups).map(g => `<div class="org-sum"><span>${GROUPS[g].icon} ${GROUPS[g].name}</span><b>${cnt[g]}</b></div>`).join('');
    const has = g => o.groups[g] && cnt[g];
    openSheet(`<h4>${st.quota ? '⚠️ 手機空間不夠，先整理到這裡' : st.stop ? '⏹ 已停止，整理好的如下' : st.base ? '✅ 這次加進來的分好了！' : '✅ 整理好了！'}</h4>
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
    $('#orgSave').textContent = n ? `💾 存 ${n} 張到手機` : '💾 全部存到手機';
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
  $('#orgSave').onclick = () => { const ids = R.sel.size ? R.p.slides.filter(s => R.sel.has(s.id)).map(s => s.id) : R.p.slides.map(s => s.id); if (ids.length) saveSheet(R.p, ids); };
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
    const opts = ['people', 'text', 'sens', 'video', 'frames'].filter(g => g !== R.g && ((g !== 'video' && g !== 'frames') || R.o.groups[g]));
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

  /* ---------------- 存到手機相簿 ----------------
     iPhone：分享選單的「儲存影像」→ 照片 App（一次一批，iPhone 規定每批都要你按一下）
     Android／電腦：下載成 ZIP，或一批一批分享到相簿 */
  async function filesOf(p, ids) {
    const out = [], base = safeName(p.name).replace(/[・·]/g, '_');
    let k = 0;
    for (const id of ids) {
      const s = p.slides.find(x => x.id === id); if (!s) continue;
      const b = await DB.get('blobs', photoKey(p.id, id)); if (!b) continue;
      k++;
      const ext = s.kind === 'video' ? ((b.name || '').match(/\.(\w{2,4})$/)?.[1] || 'mp4') : 'jpg';
      out.push(new File([b], `${base}_${String(k).padStart(4, '0')}.${ext}`, { type: b.type || (ext === 'jpg' ? 'image/jpeg' : 'video/mp4') }));
    }
    return out;
  }
  async function saveSheet(p, ids) {
    const files = await filesOf(p, ids);
    if (!files.length) return toast('沒有可以存的照片');
    const BATCH = isIOS() ? 20 : 40, batches = [];
    for (let i = 0; i < files.length; i += BATCH) batches.push(files.slice(i, i + BATCH));
    const canShare = navigator.canShare?.({ files: batches[0] });
    const mb = (files.reduce((a, f) => a + f.size, 0) / 1048576).toFixed(0);
    const done = new Set();
    const draw = () => openSheet(`<h4>💾 把 ${files.length} 張存到手機（${mb}MB）</h4>
      ${isIOS() ? `<p class="hint" style="padding:0 20px">按下面每一批的按鈕 → 選「<b>儲存 ${Math.min(BATCH, files.length)} 張影像</b>」→ 就會存進「照片」App。<br>（iPhone 規定每一批都要你自己按一下，所以分成 ${batches.length} 批）</p>`
        : `<p class="hint" style="padding:0 20px">電腦或 Android：按「下載 ZIP」最快，解壓縮後就是一張一張的照片。也可以一批一批分享到相簿 App。</p>
           <button class="sheet-item ph-big" data-a="zip" data-keep>📦 全部下載成 ZIP</button>`}
      ${canShare ? batches.map((b, i) => `<button class="sheet-item btnlike${done.has(i) ? ' org-done' : ''}" data-a="b${i}" data-keep>${done.has(i) ? '✅' : '📤'} 第 ${i * BATCH + 1}–${i * BATCH + b.length} 張${isIOS() ? '：存到照片' : '：分享到相簿'}</button>`).join('') : ''}
      <p class="hint" id="orgSaveSt" style="padding:0 20px;font-weight:700"></p>
      <button class="sheet-item" data-a="no">完成</button>`, async (a, btn) => {
      const st = t => { const e = $('#orgSaveSt'); if (e) e.textContent = t; };
      if (a === 'zip') {
        st('打包中…');
        try {
          await loadScript('vendor/photo/jszip.min.js');
          const z = new JSZip(); files.forEach(f => z.file(f.name, f));
          const blob = await z.generateAsync({ type: 'blob', compression: 'STORE' });
          anchorDownload(new File([blob], `${safeName(p.name)}.zip`, { type: 'application/zip' }));
          st('✅ 已開始下載，在「下載」資料夾。');
        } catch (e) { st('打包失敗：' + (e.message || e)); }
      }
      if (a[0] === 'b') {
        const i = +a.slice(1);
        try { await navigator.share({ files: batches[i] }); done.add(i); btn.classList.add('org-done'); btn.textContent = `✅ 第 ${i * BATCH + 1}–${i * BATCH + batches[i].length} 張：已交給手機`; st(i + 1 < batches.length ? `好了！再按下一批（第 ${i + 2} 批）` : '🎉 全部批次都按過了'); }
        catch (e) { if (e.name !== 'AbortError') st('沒有成功：' + e.message + '。可以再按一次。'); }
      }
    });
    draw();
  }
  window.orgSaveSheet = saveSheet;

  /* ---------------- 影片拆回照片 ----------------
     找出影片裡每一張不同的照片（慢慢放大、淡入淡出不算新照片），
     每張取正中間最清楚的一格，原尺寸存下來；照片工作室做的影片會自動切掉旁邊的模糊背景。 */
  $('#orgUnGo').onclick = () => pickWait($('#orgVidFile'));
  $('#orgVidFile').onchange = e => { const f = e.target.files[0]; e.target.value = ''; if (f) unpackVideo(f); };
  const seekTo = (v, t) => new Promise(res => {
    let ok = false; const done = () => { if (ok) return; ok = true; v.removeEventListener('seeked', done); res(); };
    v.addEventListener('seeked', done); v.currentTime = t; setTimeout(done, 3000);
  });
  function tiny(v, c, x) {
    x.drawImage(v, 0, 0, c.width, c.height);
    const d = x.getImageData(0, 0, c.width, c.height).data, a = new Uint8Array(c.width * c.height * 3);
    for (let i = 0, j = 0; i < d.length; i += 4) { a[j++] = d[i]; a[j++] = d[i + 1]; a[j++] = d[i + 2]; }
    return a;
  }
  const diff = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += Math.abs(a[i] - b[i]); return s / a.length; };
  // 找照片真正的範圍：照片在畫面正中間，上下（或左右）邊緣是一條橫跨整個畫面的直線
  //（模糊背景、黑邊跟照片的交界）。找「整排幾乎每一點都有變化」的那條線，而且上下要對稱。
  function photoBox(c) {
    const W = c.width, H = c.height;
    const k = Math.min(1, 400 / Math.max(W, H)), w = Math.round(W * k), h = Math.round(H * k);
    const t = document.createElement('canvas'); t.width = w; t.height = h;
    const tx = t.getContext('2d', { willReadFrequently: true }); tx.drawImage(c, 0, 0, w, h);
    const d = tx.getImageData(0, 0, w, h).data, g = new Float32Array(w * h);
    for (let i = 0, j = 0; i < d.length; i += 4, j++) g[j] = d[i] * .299 + d[i + 1] * .587 + d[i + 2] * .114;
    t.width = t.height = 1;
    const med = a => { const b = Float32Array.from(a).sort(); return b[b.length >> 1]; };
    // 每一排（或每一行）跟隔兩格的差，取中位數：真的直線邊界才會整排都很大
    const lineScore = (n, m, at) => {
      const sc = new Float32Array(n), tmp = new Float32Array(m);
      for (let y = 2; y < n - 2; y++) { for (let x = 0; x < m; x++) tmp[x] = Math.abs(at(y + 1, x) - at(y - 2, x)); sc[y] = med(tmp); }
      return sc;
    };
    // 細節量：模糊背景、黑邊幾乎沒有細節，照片有
    const detail = (n, m, at) => { const r = new Float32Array(n); for (let y = 0; y < n; y++) { let s = 0; for (let x = 0; x < m - 1; x++) s += Math.abs(at(y, x + 1) - at(y, x)); r[y] = s / (m - 1); } return r; };
    const mean = (a, i0, i1) => { let s = 0, c = 0; for (let i = Math.max(0, i0); i < Math.min(a.length, i1); i++) { s += a[i]; c++; } return c ? s / c : 0; };
    const find = (sc, det, n) => {
      const base = med(sc.subarray(2, n - 2)) + 1;
      // 從最外面往裡面找第一組：兩條對稱的直線、外面模糊、裡面清楚
      for (let a = 3; a < n * 0.4; a++) {
        if (sc[a] < Math.max(4, base * 2.5)) continue;
        const b0 = n - 1 - a, tol = Math.round(n * 0.02);
        for (let b = b0 - tol; b <= b0 + tol; b++) {
          if (b <= a || b >= n - 2 || sc[b] < Math.max(4, base * 2.5)) continue;
          const out = (mean(det, 0, a - 1) * (a - 1) + mean(det, b + 2, n) * (n - b - 2)) / Math.max(1, n - b - 2 + a - 1);
          const inn = mean(det, a + 2, b - 1);
          if (inn > 1.5 && out < 3 && out < inn * 0.45) return [a + 1, b];   // 外面要真的很模糊（或是黑邊）
        }
      }
      return null;
    };
    const rows = find(lineScore(h, w, (y, x) => g[y * w + x]), detail(h, w, (y, x) => g[y * w + x]), h);
    const cols = find(lineScore(w, h, (x, y) => g[y * w + x]), detail(w, h, (x, y) => g[y * w + x]), w);
    const box = { x: 0, y: 0, w: W, h: H };
    if (rows) { box.y = Math.round(rows[0] / k) + 2; box.h = Math.round((rows[1] - rows[0]) / k) - 4; }
    if (cols) { box.x = Math.round(cols[0] / k) + 2; box.w = Math.round((cols[1] - cols[0]) / k) - 4; }
    return box;
  }
  async function unpackVideo(file) {
    const v = document.createElement('video');
    v.muted = true; v.playsInline = true; v.preload = 'auto';
    const url = URL.createObjectURL(file); v.src = url;
    try { await new Promise((res, rej) => { v.onloadeddata = res; v.onerror = () => rej(new Error('讀不到這個影片')); setTimeout(() => rej(new Error('影片載入逾時')), 30000); }); }
    catch (e) { URL.revokeObjectURL(url); return toast(e.message, 4000); }
    const dur = v.duration, VW = v.videoWidth, VH = v.videoHeight;
    if (!dur || !VW) { URL.revokeObjectURL(url); return toast('讀不到這個影片'); }
    const stepT = Math.max(0.33, dur / 9000), N = Math.floor(dur / stepT);
    const crop = LS.get('orgCrop') !== '0';
    const d = new Date(), name = `拆解 ${(file.name || '影片').replace(/\.\w+$/, '').slice(0, 30)}`;
    const o = { id: uid(), name, created: Date.now(), groups: {}, total: 0, src: 'video' };
    const p = newGroupProject(o, 'frames', 'photo'); p.name = name; o.groups.frames = p.id;
    let stop = false, wake = null; try { wake = await navigator.wakeLock?.request('screen'); } catch {}
    openSheet(`<h4>🔄 從影片拆出照片…</h4>
      <p style="text-align:center;font-size:20px;font-weight:800;margin:6px 0" id="unN">找照片中</p>
      <div class="ph-imp-bar"><div id="unBar"></div></div>
      <p class="hint" style="text-align:center;margin:6px 20px" id="unEta">影片長 ${fmtS(dur)}，${VW}×${VH}</p>
      <p class="hint" style="padding:0 20px">請留在這個畫面、不要鎖螢幕。</p>
      <button class="sheet-item btnlike" data-a="stop" data-keep>⏹ 停止（保留已經拆好的）</button>`, a => { if (a === 'stop') stop = true; });
    $('#sheetBackdrop').onclick = null;
    const prog = (f, t, eta) => { if (!$('#unN')) return; $('#unN').textContent = t; $('#unBar').style.width = (f * 100).toFixed(1) + '%'; if (eta) $('#unEta').textContent = eta; };
    // ① 掃過整支影片，找出每張照片「停住」的時間段
    const sc = document.createElement('canvas'); sc.width = 24; sc.height = Math.max(8, Math.round(24 * VH / VW));
    const sx = sc.getContext('2d', { willReadFrequently: true });
    const samples = [], t0 = Date.now();
    for (let i = 0; i <= N && !stop; i++) {
      const t = Math.min(dur - 0.05, i * stepT);
      await seekTo(v, t);
      samples.push({ t, a: tiny(v, sc, sx) });
      if (i % 10 === 0) {
        const left = Math.round((Date.now() - t0) / (i + 1) * (N - i) / 1000);
        prog(i / N * 0.6, `找照片中 ${Math.round(i / N * 100)}%`, i > 5 ? `大約還要 ${left > 60 ? Math.ceil(left / 60) + ' 分鐘' : left + ' 秒'}（找照片）` : '');
      }
    }
    // 穩定 = 跟前後都很像；新照片 = 跟這段的第一格差很多
    // 跟「上一個停住的畫面」比：慢慢放大是一點一點變，不會被當成新照片；換照片是一下子變很多
    const segs = [];
    let cur = null, last = null;
    for (let i = 0; i < samples.length; i++) {
      const s = samples[i], dp = i ? diff(s.a, samples[i - 1].a) : 0, dn = i < samples.length - 1 ? diff(s.a, samples[i + 1].a) : 0;
      const stable = dp < 7 && dn < 7;
      if (!stable) continue;
      if (!cur || diff(s.a, last.a) > 14) { cur = { ts: [] }; segs.push(cur); }
      cur.ts.push(s.t); last = s;
    }
    // ② 每張照片取中間那一格，原尺寸存下來
    const big = document.createElement('canvas'); big.width = VW; big.height = VH;
    const bx = big.getContext('2d', { willReadFrequently: true });
    let k = 0;
    for (const sg of segs) {
      if (stop) break;
      const t = sg.ts[Math.floor(sg.ts.length / 2)];
      await seekTo(v, t);
      bx.drawImage(v, 0, 0, VW, VH);
      let src = big, w = VW, h = VH;
      if (crop) {
        const r = photoBox(big);
        if (r.w < VW || r.h < VH) { const c2 = document.createElement('canvas'); c2.width = r.w; c2.height = r.h; c2.getContext('2d').drawImage(big, r.x, r.y, r.w, r.h, 0, 0, r.w, r.h); src = c2; w = r.w; h = r.h; }
      }
      const blob = await new Promise(res => src.toBlob(res, 'image/jpeg', 0.93));
      const tc = document.createElement('canvas'), tk = 160 / Math.max(w, h); tc.width = Math.round(w * tk); tc.height = Math.round(h * tk);
      tc.getContext('2d').drawImage(src, 0, 0, tc.width, tc.height);
      const sl = { id: uid(), d: 3, thumb: tc.toDataURL('image/jpeg', 0.7), w, h, text: null, at: +t.toFixed(2) };
      await DB.put('blobs', blob, photoKey(p.id, sl.id)); p.slides.push(sl); k++;
      if (src !== big) src.width = src.height = 1;
      prog(0.6 + 0.4 * k / segs.length, `已拆出 ${k} / ${segs.length} 張`);
      if (k % 20 === 0) await DB.put('kv', p, projKey(p.id));
    }
    big.width = big.height = 1; URL.revokeObjectURL(url); v.removeAttribute('src'); v.load();
    try { await wake?.release(); } catch {}
    closeSheetNow();
    if (!p.slides.length) return toast('沒有找到照片（這支影片可能一直在動，沒有停住的畫面）', 4500);
    o.total = p.slides.length;
    await DB.put('kv', p, projKey(p.id)); await DB.put('kv', o, orgKey(o.id));
    await renderOrgHome();
    toast(`✅ 拆出 ${p.slides.length} 張照片${stop ? '（中途停止）' : ''}`, 3500);
    review(o, 'frames');
  }
  window.orgUnpack = unpackVideo;
  $('#orgCrop').checked = LS.get('orgCrop') !== '0';
  $('#orgCrop').onchange = e => LS.set('orgCrop', e.target.checked ? '1' : '0');
})();
