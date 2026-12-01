/* =========================================================
   居家KTV 唱歌畫面（從 myTube 歌唱工作室來的）：歌詞大字報＋音高線＋你的聲音（麥克風）小點點＋分數，
   「去人聲」用左右聲道相減的方式把在正中間的人聲拿掉，只留伴奏（加回低音）
   ========================================================= */
'use strict';
// 整個包起來：裡面的名字（updPlay、loop…）不會跟其他檔案打架
(() => {

const K = {
  m: null, el: null, url: '', ctx: null, nodes: null, vocalOff: false, mono: false,
  notes: [], lo: 48, hi: 72, lines: [], timed: false, cur: -1,
  mic: null, an: null, buf: null, user: [], raf: 0, lastMic: 0, curMidi: null,
  hit: 0, tot: 0, lastT: 0,
  key: 0, ps: null, wl: null, pairs: [], sugAt: 0, sugKey: null,
};
const NOTE = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const noteName = m => NOTE[((Math.round(m) % 12) + 12) % 12] + (Math.floor(Math.round(m) / 12) - 1);
const keyLabel = k => k === 0 ? '原調' : (k > 0 ? `升 ${k}` : `降 ${-k}`) + ' Key';
const kCv = $('#kPitch'), kCx = kCv.getContext('2d');
const kPitchKey = id => 'kpitch2_' + id;     // 2：新的人聲分析方法（舊的存檔會自動重新分析）
const midiOf = f => 69 + 12 * Math.log2(f / 440);

/* ---------- 歌曲清單 ---------- */
async function renderKHome() {
  if (typeof S === 'undefined') { window.onKtvClosed?.(); return; }      // 居家KTV 用自己的歌庫畫面
  const box = $('#kList'); if (!box) return;
  const list = S.media.filter(m => m.type === 'audio' || m.type === 'video').sort((a, b) => (a.type === 'audio' ? 0 : 1) - (b.type === 'audio' ? 0 : 1) || b.created - a.created);
  if (!list.length) { box.innerHTML = '<div class="empty"><div>還沒有歌<br><small>先到「音樂」匯入或下載</small></div></div>'; return; }
  const lyr = {};
  await Promise.all(list.map(async m => { const r = await DB.get('kv', lyrKey(m.id)).catch(() => null); lyr[m.id] = r && !r.none; }));
  box.innerHTML = list.map(m => `<div class="mrow" data-id="${m.id}">
    <img class="mart" src="${thumbURL(m)}" alt="">
    <div class="mtext"><div class="mtitle">${esc(m.title)}</div>
      <div class="msub">${m.type === 'audio' ? '🎵' : '🎬'} ${fmtTime(m.duration)}${lyr[m.id] ? ' · 📝 有歌詞' : ''}</div></div>
    <button class="pill-btn" data-a="sing">🎤 唱</button></div>`).join('');
}
window.renderKHome = renderKHome;
if ($('#kList')) $('#kList').onclick = e => { const r = e.target.closest('.mrow'); if (r) openKaraoke(r.dataset.id); };

/* ---------- 打開歌唱畫面 ---------- */
async function openKaraoke(id) {
  const m = HK.song(id); if (!m) return;
  if (typeof audioEl !== 'undefined' && !audioEl.paused) audioEl.pause();     // 先停掉一般播放
  closeKaraoke(true);
  $('#kSuggest')?.remove();
  K.m = m; K.notes = []; K.notesAll = null; K.lines = []; K.best = 0; resetCombo(); K.user = []; K.hit = 0; K.tot = 0; K.cur = -1; K.lastT = 0;
  K.key = +(LS.get('kKey_' + m.id) || 0); K.pairs = []; K.sugAt = -1e9; K.sugKey = null;
  $('#karaoke').hidden = false; document.body.style.overflow = 'hidden';
  if (!history.state?.kara) history.pushState({ kara: 1 }, '');
  $('#kTitle').textContent = m.title;
  setStatus('準備中…');
  // 播放器：自己的 <audio>，接到 Web Audio 才能做「去人聲」
  if (!K.ctx) K.ctx = new (window.AudioContext || window.webkitAudioContext)();
  K.ctx.resume?.().catch(() => {});
  // YouTube 歌：用 YouTube 官方嵌入播放器（不用下載）
  K.yt = m.type === 'yt';
  $('#karaoke').classList.toggle('yt', K.yt); $('#kYT').hidden = !K.yt;
  $('#karaoke').classList.toggle('noly', K.yt && LS.get('ytHideLy') === '1');
  if (K.yt) {
    K.key = 0;
    setStatus('▶️ 載入 YouTube…');
    try { await openYT(m); } catch (e) { console.warn(e); setStatus('連不上 YouTube（YouTube 的歌要有網路才能唱）'); return; }
    if (K.m !== m) return;
    setStatus('');
    resize(); updPlay(); updVocal(); updMic(); updKeyBtn();
    loop(); kLoadLyrics(m); ytPitchLoad(m);
    return;
  }
  const blob = await DB.get('blobs', m.id);
  if (!blob) { setStatus('讀不到這首歌'); return; }
  K.url = URL.createObjectURL(blob);
  if (!K.el0) { K.el0 = new Audio(); K.el0.preload = 'auto'; K.el0.playsInline = true; K.el = K.el0; buildGraph(); }
  K.el = K.el0; K.el.src = K.url;
  K.el.onended = () => { updPlay(); if (window.onKtvEnded) window.onKtvEnded(); else showResult(); };
  K.el.onplay = K.el.onpause = updPlay;
  resize(); updPlay(); updVocal(); updMic(); applyKey();
  loop();
  // 歌詞和音高線（第一次要分析，之後存起來）
  kLoadLyrics(m);
  analyse(m, blob);
}

/* ---------- YouTube 播放器（官方 IFrame API）：包成跟 <audio> 一樣的用法，唱歌畫面其他程式不用改 ---------- */
let ytApi = null;
function loadYTApi() {
  if (window.YT && YT.Player) return Promise.resolve();
  if (ytApi) return ytApi;
  ytApi = new Promise((res, rej) => {
    const prev = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => { prev?.(); res(); };
    const sc = document.createElement('script'); sc.src = 'https://www.youtube.com/iframe_api';
    sc.onerror = () => { ytApi = null; rej(new Error('YouTube API 載入失敗')); };
    document.head.appendChild(sc);
    setTimeout(() => { if (!(window.YT && YT.Player)) { ytApi = null; rej(new Error('YouTube API 逾時')); } }, 20000);
  });
  return ytApi;
}
function ytShim(p) {
  // YouTube 回報的時間一跳一跳的，播放中用時鐘補成平滑的，歌詞和音高線才不會卡
  return {
    onended: null, onplay: null, onpause: null, _paused: true, _raw: -1, _at: 0,
    get currentTime() {
      let raw = 0; try { raw = p.getCurrentTime() || 0; } catch {}
      const now = performance.now();
      if (raw !== this._raw) { this._raw = raw; this._at = now; }
      return this._paused ? raw : raw + Math.min(1, (now - this._at) / 1000);
    },
    set currentTime(v) { try { p.seekTo(v, true); } catch {} this._raw = -1; },
    get duration() { try { return p.getDuration() || 0; } catch { return 0; } },
    get paused() { return this._paused; },
    play() { try { p.playVideo(); } catch {} return Promise.resolve(); },
    pause() { try { p.pauseVideo(); } catch {} },
    removeAttribute() {}, load() {},
  };
}
function ytState(e) {
  const el = K.ytEl; if (!el) return;
  if (e.data === 1) {                 // 播放中
    el._paused = false; el._raw = -1; el.onplay?.();
    const m = K.m;
    if (m && m.type === 'yt') {
      let ch = false;
      if (!m.duration && el.duration) { m.duration = el.duration; ch = true; }
      const t = K.ytp.getVideoData?.().title;
      if (t && m.ytNoTitle) { const n = typeof splitName === 'function' ? splitName(t) : { title: t, artist: '' }; m.title = n.title; m.artist = n.artist; m.ytNoTitle = false; $('#kTitle').textContent = m.title; ch = true;
        DB.get('kv', lyrKey(m.id)).then(r => { if (!r || r.none) DB.del('kv', lyrKey(m.id)).then(() => { m.lyr = undefined; kLoadLyrics(m); }); }).catch(() => {}); }
      if (ch) { DB.put('songs', m, m.id).catch(() => {}); window.onSongInfo?.(m); }
    }
  } else if (e.data === 2) { el._paused = true; el.onpause?.(); }
  else if (e.data === 0) { el._paused = true; el.onended?.(); }
}
function ytErr(e) {
  const c = e.data;
  const msg = (c === 101 || c === 150 || c === 153) ? '這部影片的主人不允許在別的地方播放 😢 換一個影片試試（例如搜尋「歌名 KTV」）'
    : c === 100 ? '這部影片已經被刪除或設成私人' : '這部影片播放不了（' + c + '）';
  setStatus(msg); toast(msg, 5000);
}
async function openYT(m) {
  await loadYTApi();
  if (!K.ytp) {
    await new Promise((res, rej) => {
      const to = setTimeout(() => rej(new Error('YouTube 播放器逾時')), 20000);
      K.ytp = new YT.Player('kYTp', {
        width: '100%', height: '100%', videoId: m.vid,
        playerVars: { playsinline: 1, rel: 0, modestbranding: 1, fs: 0, controls: 1, iv_load_policy: 3 },
        events: { onReady: () => { clearTimeout(to); res(); }, onStateChange: ytState, onError: ytErr },
      });
    });
    K.ytEl = ytShim(K.ytp);
  } else K.ytp.cueVideoById(m.vid);
  K.el = K.ytEl; K.el._paused = true; K.el._raw = -1;
  K.el.onended = () => { updPlay(); if (window.onKtvEnded) window.onKtvEnded(); else showResult(); };
  K.el.onplay = K.el.onpause = updPlay;
}

/* ---------- YouTube 歌的音高線：YouTube 不讓網頁聽它的聲音，所以用 a-Shell 把這首的聲音下載一次來分析人聲，分析完就記住 ---------- */
async function ytPitchLoad(m) {
  const c = await DB.get('kv', kPitchKey(m.id)).catch(() => null);
  if (K.m !== m) return;
  if (c?.notes) { setNotes(c.notes); ytPitchUI(true); } else ytPitchUI(false);
}
function ytPitchUI(has) {
  $('#karaoke').classList.toggle('haspitch', !!has);
  let b = $('#kYTPitch');
  if (has) { b?.remove(); return; }
  if (!b) {
    b = document.createElement('button'); b.id = 'kYTPitch'; b.className = 'k-ytpitch';
    b.innerHTML = '🎼 這首還沒有音高線 <b>點我做一條（只要一次）</b>';
    b.onclick = () => ytPitchSheet(K.m);
    $('.k-pitchwrap').appendChild(b);
  }
}
function ytPitchSheet(m) {
  if (!m || m.type !== 'yt') return;
  openSheet(`<h4>🎼 做「${esc(m.title)}」的音高線</h4>
    <p class="hint" style="padding:0 20px">YouTube 不讓網頁聽它的聲音，所以要先用 a-Shell 把<b>這一首的聲音下載一次</b>。App 會把<b>歌手的人聲</b>挑出來分析音高（去掉樂器和伴奏），做好就記住，以後唱這首都有音高線和分數。做完那個下載的檔案可以刪掉。</p>
    <button class="sheet-item ph-big" data-a="dl">⬇️ ① 複製指令並跳到 a-Shell</button>
    <p class="hint" style="padding:0 20px;margin:0">在 a-Shell <b>長按 → 貼上 → 換行</b>，等它說完成，再回來這裡。</p>
    <button class="sheet-item btnlike" data-a="pick">📂 ② 下載好了，選那個檔案</button>
    <p class="hint" style="padding:0 20px">位置：我的 iPhone › a-Shell › 居家KTV › 音樂</p>
    <button class="sheet-item" data-a="no">關閉</button>`, a => {
    if (a === 'dl') {
      const cmd = `python3 -c "import urllib.request as u;exec(u.urlopen('${window.KTV_PY}').read())" mp3 v:${m.vid}`;
      copyText(cmd); LS.set('ytPitchFor', JSON.stringify({ id: m.id, at: Date.now() }));
      toast('✅ 已複製指令，到 a-Shell 長按 → 貼上 → 換行', 4000);
      openAShell();
    }
    if (a === 'pick') ytPitchPick(m.id);
  });
}
function ytPitchPick(id) {
  const i = $('#ytPitchFile'); i.value = '';
  i.onchange = () => { const f = i.files[0]; if (f) ytPitchFromFile(id, f); };
  i.click();
}
async function ytPitchFromFile(id, file) {
  const m = (K.m && K.m.id === id) ? K.m : (window.HK?.song(id));
  if (!m) return;
  LS.del('ytPitchFor');
  toast('🎼 開始分析人聲音高…', 2500);
  await analyse(m, file, {
    dur: m.duration || (K.m === m && K.el?.duration) || 0,
    confirmLen: len => new Promise(res => openSheet(`<h4>這個檔案好像不是這首？</h4>
      <p class="hint" style="padding:0 20px">檔案長 ${fmtTime(len)}，YouTube 影片長 ${fmtTime(m.duration)}。選錯檔案的話音高線會對不上。</p>
      <button class="sheet-item" data-a="y">還是用這個檔案</button><button class="sheet-item ph-big" data-a="n">重選</button>`,
      a => { res(a === 'y'); if (a === 'n') setTimeout(() => ytPitchPick(id), 300); })),
  });
}
window.ytPitchFromFile = ytPitchFromFile; window.ytPitchPick = ytPitchPick; window.ytPitchSheet = ytPitchSheet;
function ytAccompSheet() {
  const q = (K.m?.artist ? K.m.artist + ' ' : '') + (K.m?.title || '') + ' KTV 伴奏';
  openSheet(`<h4>🎼 想要沒有原唱的伴奏版？</h4>
    <p class="hint" style="padding:0 20px">YouTube 的歌沒辦法在 App 裡去掉人聲。很多人有上傳「KTV 伴奏版」，常常連歌詞都有：</p>
    <button class="sheet-item ph-big" data-a="s">🔎 到 YouTube 找「${esc(q)}」</button>
    <p class="hint" style="padding:0 20px">找到後按「分享 → 複製連結」，回到居家KTV「＋ 加歌」貼上就好。<br>（匯入的 mp3 歌才可以在 App 裡去人聲、升降 Key、打分數）</p>
    <button class="sheet-item" data-a="no">關閉</button>`, a => { if (a === 's') window.open('https://www.youtube.com/results?search_query=' + encodeURIComponent(q), '_blank'); });
}
function closeKaraoke(silent) {
  cancelAnimationFrame(K.raf);
  if (K.el && K.el === K.ytEl) { try { K.ytp.stopVideo(); } catch {} K.ytEl._paused = true; }
  else if (K.el) { K.el.pause(); K.el.removeAttribute('src'); K.el.load(); }
  if (K.url) URL.revokeObjectURL(K.url);
  K.el = null; K.url = '';
  if (silent) return;                 // 換下一首：麥克風、耳返都不要關
  stopMic();
  $('#karaoke').hidden = true; document.body.style.overflow = '';
  if (history.state?.kara) history.back();
  renderKHome();
}
$('#kBack').onclick = () => closeKaraoke();
$('#kEnd').onclick = () => { if (window.onKtvSkip) return window.onKtvSkip(); if (K.tot > 20) showResult(true); else closeKaraoke(); };
addEventListener('popstate', () => {
  if ($('#karaoke').hidden || history.state?.kara) return;
  closeKaraoke(true); $('#karaoke').hidden = true; document.body.style.overflow = ''; renderKHome();
});

function setStatus(t) { $('#kStatus').textContent = t || ''; $('#kStatus').hidden = !t; }

/* ---------- 去人聲：原唱／伴奏兩條路，切換時淡入淡出 ---------- */
function buildGraph() {
  const c = K.ctx, src = c.createMediaElementSource(K.el);
  const orig = c.createGain(), kar = c.createGain();
  const sp = c.createChannelSplitter(2), inv = c.createGain(), side = c.createGain();
  inv.gain.value = -1;
  sp.connect(side, 0); sp.connect(inv, 1); inv.connect(side);          // 左 − 右：正中間的人聲會互相抵消
  // 低音（大鼓、貝斯）通常也在中間，用很陡的低通濾波補回來（兩層，不讓人聲漏進來）
  const bass = c.createBiquadFilter(), bass2 = c.createBiquadFilter();
  for (const f of [bass, bass2]) { f.type = 'lowpass'; f.frequency.value = 110; f.Q.value = 0.6; }
  bass.connect(bass2);
  const boost = c.createGain(); boost.gain.value = 1.35;
  src.connect(orig); src.connect(sp); src.connect(bass);
  side.connect(boost); bass2.connect(boost); boost.connect(kar);
  const mix = c.createGain();
  // 最後面：音量（開麥克風時補回來）＋壓縮器（音量拉大也不會爆音）
  const out = c.createGain(), comp = c.createDynamicsCompressor();
  comp.threshold.value = -10; comp.knee.value = 8; comp.ratio.value = 6; comp.attack.value = 0.003; comp.release.value = 0.2;
  out.connect(comp); comp.connect(c.destination);
  orig.connect(mix); kar.connect(mix); mix.connect(out);
  orig.gain.value = K.vocalOff ? 0 : 1; kar.gain.value = K.vocalOff ? 1 : 0;
  K.nodes = { orig, kar, mix, out };
  applyVol();
  // 升降 Key：載入變調模組後接在最後面
  if (!K.wl && c.audioWorklet) K.wl = c.audioWorklet.addModule('pitch-worklet.js').catch(e => { console.warn(e); return 'fail'; });
  Promise.resolve(K.wl).then(r => {
    if (r === 'fail' || !c.audioWorklet || K.nodes?.mix !== mix) return;
    try {
      const ps = new AudioWorkletNode(c, 'mt-pitch-shift', { outputChannelCount: [2] });
      mix.disconnect(); mix.connect(ps); ps.connect(out);
      K.ps = ps; applyKey();
    } catch (e) { console.warn(e); }
  });
}
function applyKey() {
  if (K.ps) K.ps.parameters.get('ratio').setValueAtTime(Math.pow(2, K.key / 12), K.ctx.currentTime);
  $('#kKey').innerHTML = `<span>🎚</span>${K.key === 0 ? 'Key 原調' : (K.key > 0 ? 'Key +' : 'Key ') + K.key}`;
  $('#kKey').classList.toggle('on', K.key !== 0);
}
function setKey(k, quiet) {
  if (K.yt) { K.key = 0; applyKey(); return toast('YouTube 的歌不能升降 Key（從手機匯入的 mp3 歌才可以）', 3500); }
  if (!K.ps && k !== 0) return toast('這台裝置不支援升降 Key（需要較新的 iOS）', 3500);
  K.key = Math.max(-6, Math.min(6, k));
  if (K.m) LS.set('kKey_' + K.m.id, String(K.key));
  K.pairs = []; K.sugKey = null;
  applyKey();
  if (!quiet) toast(`🎚 ${keyLabel(K.key)}`, 1500);
}
function setVocalOff(off) {
  if (off && K.mono) return toast('這首歌是單聲道，沒辦法去人聲', 3000);
  K.vocalOff = off; LS.set('kVocalOff', off ? '1' : '0');
  if (K.nodes) {
    const t = K.ctx.currentTime;
    K.nodes.orig.gain.setTargetAtTime(off ? 0 : 1, t, 0.08);
    K.nodes.kar.gain.setTargetAtTime(off ? 1 : 0, t, 0.08);
  }
  updVocal();
}
K.vocalOff = LS.get('kVocalOff') === '1';
function updVocal() { if (K.yt) { $('#kVocal').innerHTML = '<span>🔎</span>找伴奏版'; $('#kVocal').classList.remove('on'); return; } $('#kVocal').innerHTML = K.vocalOff ? '<span>🎼</span>伴奏（去人聲）' : '<span>🗣</span>原唱'; $('#kVocal').classList.toggle('on', K.vocalOff); }
$('#kVocal').onclick = () => { if (K.yt) return ytAccompSheet(); K.ctx?.resume?.(); setVocalOff(!K.vocalOff); toast(K.vocalOff ? '🎼 已去掉人聲，只留伴奏（效果依歌曲錄音方式不同）' : '🗣 原唱', 2500); };

/* ---------- 播放 ---------- */
function updPlay() { $('#kPlay').innerHTML = K.el && !K.el.paused ? ICON.pause : ICON.play; }
$('#kPlay').onclick = () => {
  if (!K.el) return;
  K.ctx.resume?.();
  if (K.el.paused) { K.el.play().catch(() => {}); if (!K.mic && LS.get('kMicOn') !== '0') startMic(); }
  else K.el.pause();
};
$('#kRestart').onclick = () => { if (!K.el) return; K.el.currentTime = 0; K.best = 0; resetCombo(); K.user = []; K.hit = 0; K.tot = 0; K.lastT = 0; K.el.play().catch(() => {}); };

/* ---------- 麥克風：即時抓你的音高 ---------- */
async function startMic(compat, reuse) {
  // 注意：這裡到第一個 await 之前都要在「按下去的當下」執行（iPhone 才讓聲音處理器開始跑）
  try { if (navigator.audioSession) navigator.audioSession.type = compat ? 'auto' : 'play-and-record'; } catch {}
  // 麥克風用「自己的」聲音處理器：iPhone 開麥克風會改變取樣率，跟播音樂的共用一個時常常只收到靜音
  let mc = reuse && K.micCtx && K.micCtx.state !== 'closed' ? K.micCtx : null;   // 自動切換時沒有手指按，沿用已經在跑的
  if (!mc) {
    try { K.micCtx?.close(); } catch {}
    mc = new (window.AudioContext || window.webkitAudioContext)();
    mc.resume?.().catch(() => {});
  }
  K.micCtx = mc;
  try {
    // 一般模式：關掉回音消除（iPhone 才不會進通話模式把音樂壓小）
    // 相容模式：一般模式收不到聲音時，改回系統預設（音樂可能小聲一點，但收得到）
    const st = await navigator.mediaDevices.getUserMedia({ audio: compat ? { echoCancellation: true } : { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
    if (K.micCtx !== mc) { st.getTracks().forEach(t => t.stop()); return; }
    K.mic = st; K.compat = !!compat;
    K.micInfo = { ...st.getAudioTracks()[0]?.getSettings?.() };
    if (mc.state !== 'running') await mc.resume().catch(() => {});
    const s = mc.createMediaStreamSource(st), pre = mc.createGain(), an = mc.createAnalyser();
    pre.gain.value = compat ? 1.5 : 4;                // 沒有系統的收音增強時，自己放大
    an.fftSize = 2048; s.connect(pre); pre.connect(an);   // 分析用的這條不接到喇叭
    buildMonitor(mc, s);                                  // 耳返：另一條路，依設定送到耳機
    K.an = an; K.buf = new Float32Array(an.fftSize);
    K.micRms = 0; K.noise = 0.002; K.deadSince = 0; K.heard = false;
    LS.set('kMicOn', '1'); updMic(); applyVol();
    K.ctx?.resume?.();
  } catch (e) {
    console.warn(e); try { mc.close(); } catch {} K.micCtx = null;
    toast('沒辦法用麥克風：請在 iPhone「設定」→ Safari →「麥克風」選「允許」，或在網址列左邊「大小」選單允許麥克風', 5000);
    LS.set('kMicOn', '0'); updMic();
  }
}
function stopMic() {
  K.mic?.getTracks().forEach(t => t.stop()); K.mic = null; K.an = null; K.curMidi = null; updMic();
  try { K.micCtx?.close(); } catch {} K.micCtx = null;
  try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch {}
  applyVol();
}
// 伴奏音量：開麥克風時 iPhone 可能還是會壓小一點，自動補回來；也可以自己調
K.vol = +(LS.get('kVol') || 1);
function applyVol() {
  const out = K.nodes?.out; if (!out) return;
  const boost = K.mic && /iPhone|iPad/.test(navigator.userAgent) ? 1.8 : 1;
  out.gain.setTargetAtTime(K.vol * boost, K.ctx.currentTime, 0.05);
}
function updMic() { const on = !!K.mic; $('#kMic').classList.toggle('on', on); $('#kMic').innerHTML = `<span>🎙</span>${on ? '麥克風 開' : '麥克風 關'}`; }
$('#kMic').onclick = () => { K.ctx?.resume?.(); if (K.mic) { stopMic(); LS.set('kMicOn', '0'); } else startMic(); };

// YIN 音高偵測（小而快的版本）
function yin(buf, sr, minF = 75, maxF = 1100, thr = 0.15) {
  const maxT = Math.min(Math.floor(sr / minF), (buf.length >> 1) - 2), minT = Math.max(2, Math.floor(sr / maxF));
  const N = buf.length - maxT - 2; if (N < 32 || maxT <= minT) return null;
  const d = new Float32Array(maxT + 2);
  for (let tau = 1; tau <= maxT + 1; tau++) { let s = 0; for (let i = 0; i < N; i++) { const x = buf[i] - buf[i + tau]; s += x * x; } d[tau] = s; }
  d[0] = 1; let run = 0;
  for (let tau = 1; tau <= maxT + 1; tau++) { run += d[tau]; d[tau] = run ? d[tau] * tau / run : 1; }    // 先把整條曲線算好
  let best = -1, gmin = minT;
  for (let tau = minT; tau <= maxT; tau++) {
    if (d[tau] < d[gmin]) gmin = tau;
    if (best < 0 && d[tau] < thr) { while (tau + 1 <= maxT && d[tau + 1] < d[tau]) tau++; best = tau; break; }   // 第一個夠低的谷，走到谷底
  }
  if (best < 0) { if (d[gmin] > 0.4) return null; best = gmin; }        // 沒有夠低的：用最低的谷（混音的歌常常這樣）
  const a = d[best - 1], b = d[best], c = d[best + 1];
  const den = a + c - 2 * b, shift = den > 0 ? (a - c) / (2 * den) : 0;
  return { f: sr / (best + Math.max(-0.5, Math.min(0.5, shift))), c: 1 - b };
}
function micPitch() {
  if (!K.an) return null;
  K.an.getFloatTimeDomainData(K.buf);
  let rms = 0, peak = 0;
  for (let i = 0; i < K.buf.length; i++) { const v = K.buf[i]; rms += v * v; if (Math.abs(v) > peak) peak = Math.abs(v); }
  rms = Math.sqrt(rms / K.buf.length);
  K.micRms = K.micRms * 0.7 + rms * 0.3;
  // 環境噪音：慢慢往下追最安靜的程度（門檻跟著環境自動調整）
  K.noise = rms < K.noise ? K.noise * 0.8 + rms * 0.2 : K.noise * 0.9995 + rms * 0.0005;
  // 完全沒有訊號（全部是 0）超過 3 秒 → 這支手機在一般模式收不到聲音，自動改相容模式
  if (peak < 1e-7) {
    if (!K.deadSince) K.deadSince = performance.now();
    else if (!K.compat && performance.now() - K.deadSince > 3000 && K.el && !K.el.paused) {
      K.deadSince = 0;
      K.mic?.getTracks().forEach(t => t.stop()); K.mic = null; K.an = null;     // 只換麥克風，不關聲音處理器
      startMic(true, true);
      toast('🎙 改用相容模式收音（如果音樂變小聲，可以在「⋯」調大音量）', 4500);
    }
    return null;
  }
  K.deadSince = 0; K.heard = true;
  if (rms < Math.max(0.003, Math.min(K.noise * 2.2, 0.02))) return null;          // 比環境噪音大才算有在唱（門檻最多 0.02，小聲唱也收得到）
  const sr = (K.micCtx || K.ctx).sampleRate, step = Math.max(1, Math.round(sr / 12000));     // 降到約 12kHz 再算，比較省電
  const n = Math.floor(K.buf.length / step), ds = new Float32Array(n);
  for (let i = 0; i < n; i++) ds[i] = K.buf[i * step];
  const r = yin(ds, sr / step);
  return r && r.c > 0.6 ? midiOf(r.f) : null;
}

/* ---------- 音高線：從歌曲裡自動抓主旋律（第一次約幾秒，之後存起來） ---------- */
async function analyse(m, blob, bg) {
  const cached = bg ? null : await DB.get('kv', kPitchKey(m.id)).catch(() => null);
  if (cached?.notes) { setNotes(cached.notes); K.mono = !!cached.mono; if (K.mono && K.vocalOff) setVocalOff(false); setStatus(''); return; }
  setStatus('🎼 分析旋律中…（第一次需要幾秒）');
  try {
    const ab = await blob.arrayBuffer();
    if (!K.ctx) K.ctx = new (window.AudioContext || window.webkitAudioContext)();
    const dec = await new Promise((res, rej) => { const p = K.ctx.decodeAudioData(ab, res, rej); if (p?.then) p.then(res, rej); });
    if (bg?.dur && Math.abs(dec.duration - bg.dur) > 6 && !(await bg.confirmLen(dec.duration))) { setStatus(''); return; }
    const mono = dec.numberOfChannels < 2;
    if (!bg) { K.mono = mono; if (K.mono && K.vocalOff) setVocalOff(false); }
    // 降到 11025 Hz、保留左右聲道（要靠左右比對把正中間的人聲挑出來）
    const SR = 11025, len = Math.ceil(dec.duration * SR);
    const off = new OfflineAudioContext(mono ? 1 : 2, len, SR);
    const src = off.createBufferSource(); src.buffer = dec; src.connect(off.destination); src.start();
    const rb = await off.startRendering();
    const L = rb.getChannelData(0), Rc = mono ? L : rb.getChannelData(1);
    const notes = await extractMelody(L, Rc, SR, {
      progress: f => setStatus(`🎼 分析${bg ? '這首的人聲' : '旋律'}中… ${Math.round(f * 100)}%`),
      cancel: () => !bg && K.m !== m,
    });
    if (!notes || (!bg && K.m !== m)) return;
    await DB.put('kv', { notes, mono, at: Date.now(), src: bg ? 'yt-audio' : 'file' }, kPitchKey(m.id)).catch(() => {});
    if (K.m && K.m.id === m.id) { K.notes = []; setNotes(notes); setStatus(''); if (K.yt) ytPitchUI(true); }
    else setStatus('');
    if (bg) toast(`✅「${m.title}」的音高線做好了！${K.m && K.m.id === m.id ? '' : '下次唱這首就會出現'}`, 4000);
  } catch (e) { console.warn(e); setStatus(''); toast(bg ? '這個檔案讀不出來，請選 a-Shell 下載的 m4a／mp3' : '這首歌沒辦法分析音高，只顯示歌詞', 3500); }
}
function setNotes(notes) {
  if (notes) K.notesAll = notes;
  notes = K.notesAll || [];
  if (K.timed && K.lines.length > 2) {
    const spans = K.lines.map((l, i) => [l.t - 0.4, Math.min(K.lines[i + 1]?.t ?? l.t + 8, l.t + 10)]);
    const inLyr = n => spans.some(([a, b]) => n[1] > a && n[0] < b);
    const kept = notes.filter(inLyr);
    if (kept.length > notes.length * 0.3) notes = kept;          // 歌詞時間跟歌對不太上時就不要過濾
  }
  K.notes = notes;
  if (notes.length) {
    const ms = notes.map(n => n[2]).sort((a, b) => a - b);
    const lo = ms[Math.floor(ms.length * 0.03)], hi = ms[Math.floor(ms.length * 0.97)];
    const mid = (lo + hi) / 2, span = Math.max(14, hi - lo + 6);
    K.lo = mid - span / 2; K.hi = mid + span / 2;
  }
}
function refAt(t) { for (const n of K.notes) { if (n[0] > t) break; if (t < n[1]) return n[2] + K.key; } return null; }

/* ---------- 歌詞（共用音樂的歌詞：已存的、網路上找、或自己加） ---------- */
async function kLoadLyrics(m, opts = {}) {
  let rec = opts.force ? null : await DB.get('kv', lyrKey(m.id)).catch(() => null);
  if ((!rec || (rec.none && opts.force)) && navigator.onLine) {
    if (!rec) setStatus('📝 找歌詞中…');
    const f = await findLyrics(m.title || m.filename, m.duration, opts.q).catch(() => null);
    rec = f ? { ...f, at: Date.now() } : { none: true, at: Date.now() };
    await DB.put('kv', rec, lyrKey(m.id)).catch(() => {});
    if (opts.force) toast(f ? '✅ 找到歌詞' : '找不到歌詞，可以貼上或從檔案載入', 3000);
  }
  if (K.m !== m) return;
  kLyWho(rec);
  if (!rec || rec.none) { K.lines = []; renderKLyrics(); if (!$('#kStatus').textContent.startsWith('🎼')) setStatus(''); return; }
  const { lines, timed } = toLines(rec, m.duration);
  K.lines = lines.filter(l => l.text); K.timed = timed; K.cur = -1;
  renderKLyrics();
  if (K.notesAll) setNotes();
  if ($('#kStatus').textContent.startsWith('📝')) setStatus('');
}
function renderKLyrics() {
  const box = $('#kLyrics');
  if (!K.lines.length) {
    box.innerHTML = `<div class="k-nolyr">這首歌還沒有歌詞<br><button class="pill-btn" id="kAddLyr">📝 加歌詞</button></div>`;
    $('#kAddLyr').onclick = kLyricsMenu; return;
  }
  box.innerHTML = K.lines.map((l, i) => `<div class="k-line${K.lyMode === 'line' ? ' whole' : ''}" data-i="${i}">${Array.from(l.text).map(c => `<span class="c">${esc(c)}</span>`).join('')}</div>`).join('');
  K.lt = [];
}
function kLyricsMenu() {
  const m = K.m; if (!m) return;
  kLyPicker = lyricsPicker({
    title: m.title || m.filename, dur: m.duration, cur: K.lyName,
    onUse: async rec => { await DB.put('kv', rec, lyrKey(m.id)); if (window.onLyricsChanged) window.onLyricsChanged(m.id, true); kLoadLyrics(m); toast('✅ 已換成：' + rec.name, 3000); },
    onFile: () => { $('#kLyFile').value = ''; $('#kLyFile').click(); },
    onPaste: () => openSheet(`<h4>📋 貼上歌詞</h4><p class="hint" style="padding:0 20px">一行一句；有 [00:12.30] 時間的歌詞會跟著亮。</p><div class="sheet-input"><textarea id="kPaste" rows="8" placeholder="在這裡貼上歌詞"></textarea></div><button class="sheet-item" data-a="ok">✅ 使用</button><button class="sheet-item" data-a="no">取消</button>`,
      x => { if (x === 'ok') kUseText(m, $('#kPaste').value, '自己貼上的'); }),
  });
}
let kLyPicker = null;
function kLyWho(rec) {
  const b = $('#kLyWho'); if (!b) return;
  K.lyName = rec && !rec.none ? (rec.name || rec.src || '') : '';
  b.hidden = false;
  b.innerHTML = K.lyName ? `📝 歌詞：${esc(K.lyName)}　<u>不對？點我換</u>` : '📝 沒有歌詞　<u>點我找／載入</u>';
}
async function kUseText(m, txt, src) {
  if (!String(txt).trim()) return toast('沒有歌詞內容');
  const timed = /\[\d{1,3}:\d{1,2}/.test(txt);
  await DB.put('kv', { src, synced: timed ? txt : '', plain: timed ? '' : txt, name: src, at: Date.now() }, lyrKey(m.id));
  kLoadLyrics(m); if (window.onLyricsChanged) window.onLyricsChanged(m.id, true); toast('✅ 已載入歌詞');
}
// 點一行歌詞：音樂跳到那一行開始的地方
$('#kLyrics').addEventListener('click', e => {
  const r = e.target.closest('.k-line'); if (!r || !K.el || !K.lines.length) return;
  const l = K.lines[+r.dataset.i]; if (!l) return;
  K.el.currentTime = Math.max(0, l.t - 0.3);
  K.cur = -1; K.combo = 0;
  if (K.el.paused) $('#kPlay').click();
  toast(K.timed ? `⏩ 跳到「${l.text.length > 14 ? l.text.slice(0, 14) + '…' : l.text}」` : '⏩ 這份歌詞沒有時間軸，跳到的位置是估的', 1600);
});
if ($('#kLyWho')) $('#kLyWho').onclick = kLyricsMenu;
$('#kLyFile').onchange = async e => { const f = e.target.files[0]; if (!f || !K.m) return; let t = await f.text(); if (/�/.test(t)) { try { t = new TextDecoder('big5').decode(await f.arrayBuffer()); } catch {} } kUseText(K.m, t, f.name); };
$('#kMore').onclick = () => openSheet(`<h4>${esc(K.m?.title || '')}</h4>
  <div class="ph-row" style="padding:4px 20px"><span>🔊 音樂音量</span><input type="range" id="kVolR" min="0.3" max="2" step="0.05" value="${K.vol}" style="flex:1"></div>
  <p class="hint" style="padding:4px 20px 0;margin:0"><b>歌詞亮的方式</b></p>
  <div style="padding:2px 18px 6px"><div class="seg small" id="kLyModeSeg"><button data-v="char" class="${K.lyMode !== 'line' ? 'active' : ''}">逐字跟唱</button><button data-v="line" class="${K.lyMode === 'line' ? 'active' : ''}">整行一起亮</button></div></div>
  <p class="hint" style="padding:4px 20px 0;margin:0"><b>🎧 耳返：聽到自己的聲音</b>（<b>一定要戴耳機</b>，不然喇叭會一直嗡嗡叫）</p>
  <div style="padding:2px 18px 4px"><div class="seg small" id="kMonSeg"><button data-v="off" class="${K.mon === 'off' ? 'active' : ''}">不聽自己</button><button data-v="on" class="${K.mon === 'on' ? 'active' : ''}">聽自己</button><button data-v="echo" class="${K.mon === 'echo' ? 'active' : ''}">聽自己＋KTV 回音</button></div></div>
  <div class="ph-row" style="padding:2px 20px"><span>🎤 我的音量</span><input type="range" id="kMonVolR" min="0" max="2" step="0.05" value="${K.monVol}" style="flex:1"></div>
  <button class="sheet-item" data-a="mict">🎙 麥克風測試（收不到聲音時用）</button>
  ${K.yt ? `<button class="sheet-item" data-a="hidely">${$('#karaoke').classList.contains('noly') ? '📝 顯示歌詞' : '🙈 隱藏歌詞（影片裡已經有歌詞時，畫面留給影片）'}</button>` : ''}
  <button class="sheet-item" data-a="lyr">📝 換歌詞（上網搜尋自己挑／貼上／從檔案）</button>
  <button class="sheet-item" data-a="re">🎼 重新分析音高線</button>
  <p class="hint" style="padding:0 20px">「去人聲」是把左右聲道相減，拿掉錄在正中間的人聲；有些歌會殘留一點人聲或回音，單聲道的歌沒辦法去。音高線是從歌曲自動抓的，僅供參考。</p>`, async a => {
  if (a === 'hidely') { const on = !$('#karaoke').classList.contains('noly'); $('#karaoke').classList.toggle('noly', on); LS.set('ytHideLy', on ? '1' : '0'); }
  if (a === 'lyr') kLyricsMenu();
  if (a === 'mict') micTest();
  if (a === 're' && K.m && K.yt) return ytPitchSheet(K.m);
  if (a === 're' && K.m) { await DB.del('kv', kPitchKey(K.m.id)); K.notes = []; K.notesAll = null; const b = await DB.get('blobs', K.m.id); analyse(K.m, b); }
});

/* ---------- 每一格畫面：音高線、你的小點點、歌詞、分數 ---------- */
function resize() {
  const r = kCv.getBoundingClientRect(), d = devicePixelRatio || 1;
  kCv.width = Math.round(r.width * d); kCv.height = Math.round(r.height * d);
}
addEventListener('resize', () => { if (!$('#karaoke').hidden) resize(); });
const GRADES = [[0, 'D'], [20, 'C'], [40, 'B'], [60, 'A'], [75, 'S'], [85, 'SS'], [93, 'SSS']];
function loop() {
  K.raf = requestAnimationFrame(loop);
  if (!K.el) return;
  const t = K.el.currentTime, dur = K.el.duration || K.m?.duration || 0;
  $('#kTime').textContent = `${fmtTime(t)} / ${fmtTime(dur)}`;
  // 你的音高（每秒約 20 次）
  const now = performance.now();
  if (K.an && now - K.lastMic > 50) {
    K.lastMic = now;
    const um = micPitch(), ref = refAt(t);
    let shown = null;
    if (um != null) {
      shown = um;
      if (ref != null) { const k = Math.round((ref - um) / 12); shown = um + 12 * k; }   // 跟原曲差一個八度也算（男女聲）
  else { while (shown < K.lo + K.key) shown += 12; while (shown > K.hi + K.key) shown -= 12; }
    }
    K.curMidi = shown;
    if (!K.el.paused) {
      K.user.push([t, shown]); if (K.user.length > 400) K.user.shift();
      comboFeed(t, shown);
      if (ref != null && t > K.lastT) { K.tot++; if (shown != null && Math.abs(shown - ref) <= 1.2) K.hit++; if (um != null) { K.pairs.push([um, ref]); if (K.pairs.length > 3000) K.pairs.shift(); } }
      K.lastT = t;
    }
  }
  drawPitch(t);
  drawLyrics(t);
  if (!K.yt && !K.el.paused && now - K.sugAt > 20000 && K.pairs.length >= 160) liveSuggest();
  const sc = K.tot ? Math.round(K.hit / K.tot * 100) : 0;
  $('#kScore').textContent = sc;
  $('#kGradeBar').style.width = Math.min(100, sc) + '%';
}
function drawPitch(t) {
  const W = kCv.width, H = kCv.height, d = devicePixelRatio || 1;
  kCx.clearRect(0, 0, W, H);
  const AHEAD = 5, BEHIND = 1.6, nowX = W * 0.24, pps = (W - nowX) / AHEAD;
  const lo = K.lo + K.key, hi = K.hi + K.key;           // 升降 Key 時整個音高線一起移，畫面位置不變
  const y = m => H - 8 * d - (m - lo) / (hi - lo) * (H - 16 * d);
  // 格線
  kCx.strokeStyle = 'rgba(255,255,255,.06)'; kCx.lineWidth = 1;
  for (let m = Math.ceil(lo); m <= hi; m += 2) { kCx.beginPath(); kCx.moveTo(0, y(m)); kCx.lineTo(W, y(m)); kCx.stroke(); }
  // 原曲音高
  const bh = Math.max(5 * d, (H - 16 * d) / (hi - lo) * 0.7);
  for (const n of K.notes) {
    if (n[1] < t - BEHIND) continue; if (n[0] > t + AHEAD) break;
    const x0 = nowX + (n[0] - t) * pps, x1 = nowX + (n[1] - t) * pps, yy = y(n[2] + K.key);
    const past = n[1] < t, act = n[0] <= t && t < n[1];
    kCx.fillStyle = act ? 'rgba(255,255,255,.95)' : past ? 'rgba(255,255,255,.25)' : 'rgba(255,255,255,.5)';
    kCx.beginPath(); kCx.roundRect ? kCx.roundRect(x0, yy - bh / 2, Math.max(2, x1 - x0 - 2 * d), bh, bh / 2) : kCx.rect(x0, yy - bh / 2, x1 - x0, bh); kCx.fill();
  }
  // 你唱過的軌跡
  kCx.strokeStyle = 'rgba(255,90,120,.9)'; kCx.lineWidth = 3 * d; kCx.lineCap = 'round';
  kCx.beginPath(); let pen = false;
  for (const [ut, um] of K.user) {
    if (ut < t - BEHIND || um == null) { pen = false; continue; }
    const x = nowX + (ut - t) * pps; if (x > nowX) continue;
    pen ? kCx.lineTo(x, y(um)) : kCx.moveTo(x, y(um)); pen = true;
  }
  kCx.stroke();
  // 現在這一刻的線＋你的小點點
  kCx.strokeStyle = 'rgba(255,255,255,.25)'; kCx.lineWidth = 1 * d;
  kCx.beginPath(); kCx.moveTo(nowX, 0); kCx.lineTo(nowX, H); kCx.stroke();
  if (K.curMidi != null) {
    const ref = refAt(t), good = ref != null && Math.abs(K.curMidi - ref) <= 1.2;
    kCx.fillStyle = good ? '#ffd23f' : '#fff';
    kCx.shadowColor = good ? '#ffb000' : 'rgba(255,255,255,.8)'; kCx.shadowBlur = 14 * d;
    kCx.beginPath(); kCx.arc(nowX, y(K.curMidi), 8 * d, 0, Math.PI * 2); kCx.fill(); kCx.shadowBlur = 0;
  }
  // 麥克風音量條（左邊）：看得到有沒有收到你的聲音
  if (K.an) {
    const lv = Math.min(1, Math.sqrt(K.micRms || 0) * 2.2), mh = H - 20 * d;
    kCx.fillStyle = 'rgba(255,255,255,.12)'; kCx.fillRect(6 * d, 10 * d, 5 * d, mh);
    kCx.fillStyle = lv > 0.15 ? '#5cff9d' : 'rgba(255,255,255,.35)'; kCx.fillRect(6 * d, 10 * d + mh * (1 - lv), 5 * d, mh * lv);
    if (!K.heard && K.el && !K.el.paused) { kCx.fillStyle = 'rgba(255,255,255,.7)'; kCx.font = `${12 * d}px -apple-system,sans-serif`; kCx.textAlign = 'left'; kCx.fillText('🎙 還沒收到聲音…', 16 * d, 20 * d); }
  }
  if (!K.notes.length) { kCx.fillStyle = 'rgba(255,255,255,.4)'; kCx.font = `${13 * d}px -apple-system,sans-serif`; kCx.textAlign = 'center'; kCx.fillText(K.mic || $('#kYTPitch') ? '' : '按播放後會開麥克風，小點點就是你的聲音', W / 2, H / 2); }
}
// 每個字什麼時候亮：① 這行的音符數跟字數差不多（中文一字一音）→ 每個字對到一個音的開頭
// ② 對不上 → 照「人聲真的在唱」的時間分配（人聲停的時候不往前）③ 抓不到人聲 → 整行一起亮
const isSung = c => /[\p{L}\p{N}]/u.test(c);
function lineTiming(i) {
  if (K.lt[i] !== undefined) return K.lt[i];
  const l = K.lines[i], chars = Array.from(l.text), a = l.t, b = Math.min(K.lines[i + 1]?.t ?? a + 8, a + 12);
  const sungIdx = chars.map((c, k) => isSung(c) ? k : -1).filter(k => k >= 0), S = sungIdx.length;
  const notes = (K.notesAll || K.notes).filter(n => n[1] > a - 0.15 && n[0] < b - 0.05).map(n => [Math.max(n[0], a - 0.15), Math.min(n[1], b)]);
  const times = new Array(chars.length).fill(null);
  if (!S || !K.timed) return (K.lt[i] = null);
  let st = null;
  if (notes.length >= 2 && Math.abs(notes.length - S) / S <= 0.35) {
    st = sungIdx.map((_, j) => notes[Math.min(notes.length - 1, Math.floor(j * notes.length / S))][0]);
  } else {
    const V = notes.reduce((s, n) => s + n[1] - n[0], 0);
    if (V >= 0.4) {
      st = sungIdx.map((_, j) => {
        let need = V * j / S;
        for (const n of notes) { const d = n[1] - n[0]; if (need <= d) return n[0] + need; need -= d; }
        return notes[notes.length - 1][1];
      });
    }
  }
  if (!st) return (K.lt[i] = null);                         // 抓不到人聲：整行一起亮
  sungIdx.forEach((k, j) => { times[k] = st[j]; });
  for (let k = 0; k < chars.length; k++) if (times[k] == null) times[k] = k ? times[k - 1] : st[0];   // 標點跟著前一個字
  return (K.lt[i] = times);
}
function drawLyrics(t) {
  if (!K.lines.length) return;
  let i = -1; for (let k = 0; k < K.lines.length; k++) { if (K.lines[k].t <= t + 0.15) i = k; else break; }
  const box = $('#kLyrics'), els = box.children;
  if (i !== K.cur) {
    // 把所有亮著的行都恢復原狀（點歌詞跳到別的地方時，舊的那行也要變回來）
    box.querySelectorAll('.k-line.cur, .k-line.whole-now, .k-line.next').forEach(e => e.classList.remove('cur', 'whole-now', 'next'));
    box.querySelectorAll('.c.on').forEach(c => c.classList.remove('on'));
    K.cur = i; K.lit = 0;
    els[i + 1]?.classList.add('next');
    if (els[i]) {
      els[i].classList.add('cur');
      // 把目前這一行捲到歌詞框的上面 1/3（用歌詞框自己的位置算，歌再長都不會跑出畫面）
      const top = els[i].getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop;
      box.scrollTo({ top: top - box.clientHeight * 0.3, behavior: 'smooth' });
    }
  }
  const el = els[i]; if (!el) return;
  const times = K.lyMode === 'line' ? null : lineTiming(i);
  el.classList.toggle('whole-now', !times);                  // 整行模式，或這行抓不到人聲 → 整行一起亮
  if (!times) return;
  let n = 0; while (n < times.length && times[n] <= t + 0.06) n++;
  if (n !== K.lit) {
    const cs = el.children;
    for (let k = 0; k < cs.length; k++) cs[k].classList.toggle('on', k < n);
    K.lit = n;
  }
}
function showResult(andClose) {
  const sc = K.tot ? Math.round(K.hit / K.tot * 100) : 0;
  const g = GRADES.filter(x => sc >= x[0]).pop()[1];
  openSheet(`<h4>🎤 唱完了！</h4><div class="k-result"><b>${g}</b><span>${sc} 分</span></div>
    ${K.best ? `<p style="text-align:center;font-weight:700;margin:0">🔥 最高連續唱中：${K.best} 個音</p>` : ''}
    <p class="hint" style="padding:0 20px;text-align:center">分數是看你唱的音高跟原曲旋律有多接近（差一個八度也算）。</p>
    <button class="sheet-item" data-a="again">↺ 再唱一次</button><button class="sheet-item" data-a="out">離開</button>`, a => {
    if (a === 'again') $('#kRestart').click();
    if (a === 'out' || andClose) closeKaraoke();
  });
}

/* ---------- 連續唱準的回饋：GOOD ×1～3 → GREAT ×4 → PERFECT ×5 以上 ---------- */
const COMBO = { great: 4, perfect: 5, need: 0.5 };      // 一個音唱準一半以上就算這個音唱中
K.lyMode = LS.get('kLyMode') || 'char';
K.mon = LS.get('kMon') || 'off'; K.monVol = +(LS.get('kMonVol') || 1);
// 耳返：麥克風 → （乾聲＋KTV 回音）→ 耳機
function reverbIR(ctx, sec = 1.8) {
  const len = Math.floor(ctx.sampleRate * sec), ir = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = ir.getChannelData(ch);
    for (let i = 0; i < len; i++) { const t = i / ctx.sampleRate; d[i] = (Math.random() * 2 - 1) * Math.exp(-3.2 * t) * (t < 0.012 ? t / 0.012 : 1); }
  }
  return ir;
}
function buildMonitor(mc, src) {
  try {
    const mon = mc.createGain(), wet = mc.createGain(), conv = mc.createConvolver(), dry = mc.createGain();
    conv.buffer = reverbIR(mc);
    src.connect(dry); dry.connect(mon);
    src.connect(conv); conv.connect(wet); wet.connect(mon);
    mon.connect(mc.destination);
    K.monNodes = { mon, wet }; applyMon();
  } catch (e) { console.warn(e); K.monNodes = null; }
}
function applyMon() {
  const n = K.monNodes; if (!n || !K.micCtx) return;
  const t = K.micCtx.currentTime;
  n.mon.gain.setTargetAtTime(K.mon === 'off' ? 0 : K.monVol * 1.6, t, 0.03);
  n.wet.gain.setTargetAtTime(K.mon === 'echo' ? 0.5 : 0, t, 0.03);
}
function setMon(mode) {
  K.mon = mode; LS.set('kMon', mode);
  if (mode !== 'off' && !K.mic) startMic();
  applyMon();
  if (mode !== 'off') toast('🎧 請戴耳機（有線的延遲最小）。沒戴耳機，喇叭和麥克風會互相放大一直嗡嗡叫', 4500);
}
document.addEventListener('click', e => {
  const m = e.target.closest('#kMonSeg button'), l = e.target.closest('#kLyModeSeg button');
  if (!m && !l) return;
  e.stopPropagation();
  const b = m || l; b.parentNode.querySelectorAll('button').forEach(x => x.classList.toggle('active', x === b));
  if (m) setMon(b.dataset.v);
  if (l) { K.lyMode = b.dataset.v; LS.set('kLyMode', K.lyMode); K.cur = -1; renderKLyrics(); }
}, true);
K.combo = 0; K.best = 0; K.ns = { i: -1, tot: 0, hit: 0 };
function noteIdxAt(t) { for (let i = 0; i < K.notes.length; i++) { const n = K.notes[i]; if (n[0] > t) break; if (t < n[1]) return i; } return -1; }
function comboFeed(t, shown) {
  const i = noteIdxAt(t), ns = K.ns;
  if (i !== ns.i) {
    if (ns.i >= 0 && ns.tot >= 2) judgeNote(ns.hit / ns.tot >= COMBO.need);
    K.ns = { i, tot: 0, hit: 0 };
  }
  if (i < 0) return;
  const ref = K.notes[i][2] + K.key;
  K.ns.tot++;
  if (shown != null && Math.abs(shown - ref) <= 1.2) K.ns.hit++;
}
function judgeNote(ok) {
  if (!ok) { if (K.combo >= 2) showCombo('MISS', 'miss'); K.combo = 0; return; }
  K.combo++; K.best = Math.max(K.best, K.combo);
  const c = K.combo;
  if (c >= COMBO.perfect) showCombo(`PERFECT ×${c}`, 'perfect');
  else if (c >= COMBO.great) showCombo(`GREAT ×${c}`, 'great');
  else showCombo(`GOOD ×${c}`, 'good');
}
function showCombo(text, cls) {
  const el = $('#kCombo');
  el.textContent = text; el.className = 'k-combo ' + cls;
  void el.offsetWidth; el.classList.add('pop');                 // 重新播放彈出動畫
  clearTimeout(K.comboT); K.comboT = setTimeout(() => el.classList.remove('pop'), 1100);
}
function resetCombo() { K.combo = 0; K.ns = { i: -1, tot: 0, hit: 0 }; $('#kCombo').className = 'k-combo'; }

/* ---------- 評估你的聲音：適合哪個 Key ---------- */
const median = a => { const b = a.slice().sort((x, y) => x - y); return b.length ? b[b.length >> 1] : 0; };
// 唱的時候：你的音高跟原曲比，固定偏低／偏高 → 建議升降 Key（差一個八度不算偏）
function liveSuggest() {
  K.sugAt = performance.now();
  const e = K.pairs.slice(-600).map(([u, r]) => { let x = (u - r) % 12; if (x > 6) x -= 12; if (x < -6) x += 12; return x; });
  const med = median(e), iqr = (() => { const b = e.slice().sort((a, c) => a - c); return b[Math.floor(b.length * 0.75)] - b[Math.floor(b.length * 0.25)]; })();
  const adv = Math.round(med);
  if (iqr > 4) return;                                   // 還不穩定，先不建議
  if (Math.abs(med) < 1.2) {
    if (K.sugKey !== 0) { K.sugKey = 0; toast(`👍 ${keyLabel(K.key)} 很適合你，音準很好`, 3000); }
    return;
  }
  const target = Math.max(-6, Math.min(6, K.key + adv));
  if (target === K.key || K.sugKey === target) return;
  K.sugKey = target;
  suggestBar(`💡 你唱的${adv < 0 ? '比原曲低' : '比原曲高'}約 ${Math.abs(adv)} 個半音，建議改成「${keyLabel(target)}」`, target);
}
function suggestBar(text, key) {
  $('#kSuggest')?.remove();
  const b = document.createElement('button');
  b.id = 'kSuggest'; b.className = 'k-suggest';
  b.innerHTML = `${esc(text)}<b>按這裡套用</b>`;
  b.onclick = () => { setKey(key); b.remove(); };
  $('#karaoke').appendChild(b);
  setTimeout(() => b.remove(), 12000);
}
function songRange() {
  if (!K.notes.length) return null;
  const ms = K.notes.map(n => n[2]).sort((a, b) => a - b);
  return [ms[Math.floor(ms.length * 0.05)], ms[Math.floor(ms.length * 0.95)]];
}
// 用你的音域算：這首歌升降幾 Key 最好唱（可以高八度／低八度唱）
function bestKeyFor(range, song) {
  const [ulo, uhi] = range, [slo, shi] = song;
  let best = null;
  for (let s = -24; s <= 24; s++) {
    const k = s - 12 * Math.round(s / 12); if (k < -6 || k > 6) continue;
    const lo = slo + s, hi = shi + s;
    // 超出音域扣很多分；都唱得到時，越少升降越好；最後才看有沒有在音域正中間
    const cost = Math.max(0, ulo - lo) * 2 + Math.max(0, hi - uhi) * 2.2 + Math.abs(k) * 0.3 + Math.abs(((ulo + uhi) / 2) - ((lo + hi) / 2)) * 0.03;
    if (!best || cost < best.cost) best = { k, s, cost, oct: Math.round((s - k) / 12) };
  }
  return best;
}
function rangeAdvice() {
  const r = JSON.parse(LS.get('kRange') || 'null'), sr = songRange();
  if (!r) return '還沒測過你的音域。按「🎤 測我的音域」，App 就能告訴你每首歌最適合的 Key。';
  if (!sr) return `你的音域：${noteName(r[0])}～${noteName(r[1])}（這首歌的旋律還在分析）`;
  const b = bestKeyFor(r, sr);
  K.rangeKey = b.k;
  return `你的音域：<b>${noteName(r[0])}～${noteName(r[1])}</b><br>這首歌：${noteName(sr[0])}～${noteName(sr[1])}<br>👉 最適合你：<b>${keyLabel(b.k)}</b>${b.oct < 0 ? '（用低八度唱）' : b.oct > 0 ? '（用高八度唱）' : ''}${b.cost > 2 ? '<br>⚠️ 這首歌的音域比你的寬，怎麼調都會有幾個音比較吃力' : ''}`;
}
function keySheet() {
  openSheet(`<h4>🎚 升降 Key（不會變快變慢）</h4>
    <div class="k-keyrow"><button data-a="dn" data-keep>－</button><b id="kKeyNow">${keyLabel(K.key)}</b><button data-a="up" data-keep>＋</button></div>
    <p class="hint" style="padding:0 20px;text-align:center">伴奏、原唱和音高線會一起升降。</p>
    <div class="k-advice" id="kAdvice">${rangeAdvice()}</div>
    ${K.rangeKey != null && K.rangeKey !== K.key && JSON.parse(LS.get('kRange') || 'null') && songRange() ? `<button class="sheet-item ph-big" data-a="use" data-keep>✅ 套用 ${keyLabel(K.rangeKey)}</button>` : ''}
    <button class="sheet-item" data-a="test">🎤 測我的音域（約 15 秒）</button>
    <button class="sheet-item" data-a="reset" data-keep>↺ 回到原調</button>
    <button class="sheet-item" data-a="no">關閉</button>`, a => {
    if (a === 'dn' || a === 'up' || a === 'reset' || a === 'use') {
      setKey(a === 'reset' ? 0 : a === 'use' ? K.rangeKey : K.key + (a === 'up' ? 1 : -1), true);
      const el = $('#kKeyNow'); if (el) el.textContent = keyLabel(K.key);
    }
    if (a === 'test') rangeTest();
  });
}
$('#kKey').onclick = () => K.yt ? toast('YouTube 的歌不能升降 Key（從手機匯入的 mp3 歌才可以）', 3500) : keySheet();
// 測音域：先唱最低的「啊～」，再唱最高的「啊～」
async function rangeTest() {
  K.ctx?.resume?.();
  if (!K.mic) await startMic();
  if (!K.mic) return;
  const wasPlaying = K.el && !K.el.paused; K.el?.pause();
  const got = { lo: [], hi: [] };
  let phase = 'lo', left = 6, timer = 0, raf = 0;
  const sh = openSheet(`<h4>🎤 測你的音域</h4>
    <p class="hint" style="padding:0 20px;text-align:center" id="kRtStep"></p>
    <div class="k-rt"><b id="kRtNote">—</b><small id="kRtLeft"></small></div>
    <button class="sheet-item" data-a="stop">取消</button>`, a => { if (a === 'stop') { clearInterval(timer); cancelAnimationFrame(raf); } });
  const step = () => { $('#kRtStep').innerHTML = phase === 'lo' ? '① 用你<b>舒服的最低音</b>唱「啊～」，一直唱' : '② 再用你<b>舒服的最高音</b>唱「啊～」（不要用假音硬擠）'; };
  step();
  const tickRt = () => {
    const m = micPitch();
    if (m != null && m > 30 && m < 90) { got[phase].push(m); $('#kRtNote').textContent = noteName(m); }
    raf = requestAnimationFrame(tickRt);
  };
  tickRt();
  await new Promise(res => {
    timer = setInterval(() => {
      left--; const el = $('#kRtLeft'); if (el) el.textContent = `還有 ${left} 秒`;
      if (left <= 0) {
        if (phase === 'lo') { phase = 'hi'; left = 6; step(); }
        else { clearInterval(timer); cancelAnimationFrame(raf); res(); }
      }
      if ($('#sheet').hidden) { clearInterval(timer); cancelAnimationFrame(raf); res('cancel'); }
    }, 1000);
  });
  cancelAnimationFrame(raf);
  if (got.lo.length < 10 || got.hi.length < 10) { sh.close?.(); toast('沒有聽清楚你的聲音，請靠近麥克風、戴耳機再試一次', 4000); return; }
  const lo = Math.round(median(got.lo.sort((a, b) => a - b).slice(0, Math.ceil(got.lo.length * 0.6))));
  const hi = Math.round(median(got.hi.sort((a, b) => a - b).slice(Math.floor(got.hi.length * 0.4))));
  if (hi - lo < 5) { toast('最高音和最低音太接近了，請再試一次：最低音唱低一點、最高音唱高一點', 4500); return; }
  LS.set('kRange', JSON.stringify([lo, hi]));
  keySheet();
  if (wasPlaying) K.el?.play().catch(() => {});
}
window.kBestKeyFor = bestKeyFor;
// 麥克風測試：即時顯示收音音量、聽到的音、各種設定（有問題時截圖就知道卡在哪）
async function micTest() {
  if (!K.mic) await startMic();
  let raf = 0;
  openSheet(`<h4>🎙 麥克風測試</h4>
    <p class="hint" style="padding:0 20px;text-align:center">對著手機唱「啊～」，下面的綠條會跳、會顯示你唱的音。</p>
    <div class="k-mt"><div class="k-mtbar"><i id="kMtLv"></i></div><b id="kMtNote">—</b></div>
    <pre class="k-mtinfo" id="kMtInfo"></pre>
    <button class="sheet-item" data-a="compat" data-keep>🔁 改用相容模式再試</button>
    <button class="sheet-item" data-a="no">關閉</button>`, a => {
    if (a === 'compat') { stopMic(); startMic(true); }
    if (a === 'no') cancelAnimationFrame(raf);
  });
  let last = 0, peakSeen = 0;
  const tick = () => {
    if ($('#sheet').hidden) return;
    raf = requestAnimationFrame(tick);
    const now = performance.now(); if (now - last < 60) return; last = now;
    const m = micPitch();
    const lv = Math.min(1, Math.sqrt(K.micRms || 0) * 2.2); peakSeen = Math.max(peakSeen, K.micRms || 0);
    const bar = $('#kMtLv'); if (bar) bar.style.width = (lv * 100) + '%';
    const nt = $('#kMtNote'); if (nt && m != null) nt.textContent = noteName(m);
    const info = $('#kMtInfo');
    if (info) info.textContent = [
      `版本：${APP_VER}`, `麥克風：${K.mic ? '開' : '關'}　模式：${K.compat ? '相容' : '一般'}`,
      `聲音處理器：${K.micCtx?.state || '-'}　${K.micCtx?.sampleRate || '-'} Hz（音樂 ${K.ctx?.sampleRate || '-'} Hz）`,
      `麥克風設定：${K.micInfo?.sampleRate || '?'} Hz　回音消除 ${K.micInfo?.echoCancellation ?? '?'}`,
      `收音音量：${(K.micRms || 0).toFixed(4)}（最大 ${peakSeen.toFixed(4)}）　噪音 ${(K.noise || 0).toFixed(4)}`,
      `有收到聲音：${K.heard ? '是' : '否'}`,
    ].join('\n');
  };
  tick();
}

/* 從播放器直接去唱 */
$('#kSingBtn')?.addEventListener('click', () => { if (P.item) { LS.set('stmode', 'k'); openKaraoke(P.item.id); } });

document.addEventListener('input', e => {
  if (e.target.id === 'kVolR') { K.vol = +e.target.value; LS.set('kVol', String(K.vol)); applyVol(); }
  if (e.target.id === 'kMonVolR') { K.monVol = +e.target.value; LS.set('kMonVol', String(K.monVol)); applyMon(); }
});
window.openKaraoke = openKaraoke; window.closeKaraoke = closeKaraoke; window.kShowResult = showResult; window.K = K; window.kLoadLyrics = kLoadLyrics; window.__kCombo = { comboFeed, judgeNote };
})();

function updKeyBtn() { try { applyKey(); } catch {} }
