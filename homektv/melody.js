/* =========================================================
   myTube 主旋律（人聲）音高分析：
   ① 每一小段（40 毫秒）做頻譜，只留下左右聲道一樣的聲音（主唱通常在正中間，伴奏多半左右不同）
   ② 用「泛音加總」找最像人聲的那個音（比單純找週期準，比較不會抓到伴奏和弦）
   ③ 用前後連貫性修正（人唱歌音高不會一格一格亂跳）
   ④ 合併成一個一個的音符 [開始秒, 結束秒, MIDI 音高]
   ========================================================= */
'use strict';
(function (root) {
  function fft(re, im) {                      // 就地 FFT（長度須為 2 的次方）
    const n = re.length;
    for (let i = 1, j = 0; i < n; i++) {
      let bit = n >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit;
      if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
    }
    for (let len = 2; len <= n; len <<= 1) {
      const ang = -2 * Math.PI / len, wr = Math.cos(ang), wi = Math.sin(ang);
      for (let i = 0; i < n; i += len) {
        let cr = 1, ci = 0;
        for (let j = 0; j < len / 2; j++) {
          const a = i + j, b = a + len / 2;
          const xr = re[b] * cr - im[b] * ci, xi = re[b] * ci + im[b] * cr;
          re[b] = re[a] - xr; im[b] = im[a] - xi; re[a] += xr; im[a] += xi;
          const t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t;
        }
      }
    }
  }

  async function extractMelody(L, R, SR, opts = {}) {
    const N = 1024, hop = Math.round(SR * 0.04), half = N / 2, binHz = SR / N;
    const mono = !R || R === L;
    const win = new Float32Array(N); for (let i = 0; i < N; i++) win[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / (N - 1));
    const kMax = Math.min(half - 2, Math.floor(4000 / binHz));
    // 候選音高：80～1000 Hz，每 1/4 個半音一格
    const STEP = 4, f0s = []; for (let m = 39; m <= 83; m += 1 / STEP) f0s.push(440 * Math.pow(2, (m - 69) / 12));
    const NH = 10, ALPHA = 0.82;
    const lr = new Float64Array(N), li = new Float64Array(N), rr = new Float64Array(N), ri = new Float64Array(N);
    const mag = new Float32Array(half);
    const frames = [];
    const nFr = Math.max(0, Math.floor((L.length - N) / hop));
    for (let f = 0; f < nFr; f++) {
      if (opts.progress && f % 400 === 0) { opts.progress(f / nFr); await new Promise(r => setTimeout(r, 0)); if (opts.cancel?.()) return null; }
      const o = f * hop;
      for (let i = 0; i < N; i++) { lr[i] = L[o + i] * win[i]; li[i] = 0; if (!mono) { rr[i] = R[o + i] * win[i]; ri[i] = 0; } }
      fft(lr, li); if (!mono) fft(rr, ri);
      let energy = 0;
      for (let k = 1; k <= kMax; k++) {
        let m;
        if (mono) m = Math.hypot(lr[k], li[k]);
        else {
          const pl = lr[k] * lr[k] + li[k] * li[k], pr = rr[k] * rr[k] + ri[k] * ri[k];
          const cross = lr[k] * rr[k] + li[k] * ri[k];
          const sim = 2 * cross / (pl + pr + 1e-12);               // 1 = 左右一模一樣（在正中間）
          const w = sim <= 0.75 ? 0 : Math.pow((sim - 0.75) / 0.25, 2);
          m = w * 0.5 * Math.hypot(lr[k] + rr[k], li[k] + ri[k]);
        }
        const hz = k * binHz;
        if (hz < 150) m *= (hz / 150) * (hz / 150);                // 壓低最低頻（貝斯、大鼓）
        mag[k] = Math.sqrt(m);                                     // 壓縮，讓泛音也算得到
        if (hz > 250 && hz < 3000) energy += m;
      }
      // 泛音加總
      const sal = new Float32Array(f0s.length);
      const at = b => { const i0 = Math.floor(b), fr = b - i0; return mag[i0] * (1 - fr) + mag[i0 + 1] * fr; };
      for (let c = 0; c < f0s.length; c++) {
        let s = 0, w = 1, mx = 0;
        for (let h = 1; h <= NH; h++, w *= ALPHA) {
          const b = f0s[c] * h / binHz; if (b >= kMax) break;
          const v = at(b); s += w * v; if (v > mx) mx = v;
        }
        // 這個音自己的基音（或第二泛音）要真的有聲音，不然是「湊出來」的假低音
        // 150 Hz 以下常被貝斯蓋住，不拿來檢查
        const f1 = Math.max(f0s[c] >= 150 ? at(f0s[c] / binHz) : 0, at(2 * f0s[c] / binHz) * 0.8);
        sal[c] = s * (0.35 + 0.65 * Math.min(1, f1 / (0.35 * mx + 1e-9)));
      }
      // 每一格留最強的 5 個候選
      const peaks = [];
      for (let c = 1; c < sal.length - 1; c++) if (sal[c] > sal[c - 1] && sal[c] >= sal[c + 1]) peaks.push([c, sal[c]]);
      peaks.sort((a, b) => b[1] - a[1]);
      frames.push({ e: energy, p: peaks.slice(0, 5) });
    }
    if (!frames.length) return [];
    // 正規化：用有聲音的格子的強度中位數當基準
    const tops = frames.map(fr => fr.p[0]?.[1] || 0).filter(v => v > 0).sort((a, b) => a - b);
    const ref = tops[Math.floor(tops.length * 0.7)] || 1;
    const es = frames.map(fr => fr.e).sort((a, b) => a - b), eRef = es[Math.floor(es.length * 0.85)] || 1;
    // 動態規劃：選一條最連貫、又最像人聲的路線（也可以選「這格沒在唱」）
    const UNV = opts.unv ?? 0.55, JUMP = 0.035, SW = 0.2, QUIET = opts.quiet ?? 0.06;
    let prev = [{ c: -1, score: 0, back: -1 }];
    const trace = [];
    for (let f = 0; f < frames.length; f++) {
      const fr = frames[f], quiet = fr.e < eRef * QUIET;
      const states = [{ c: -1, emit: UNV }];
      if (!quiet) for (const [c, s] of fr.p) states.push({ c, emit: Math.min(1.6, s / ref) });
      const cur = states.map(st => {
        let best = -Infinity, bi = 0;
        for (let j = 0; j < prev.length; j++) {
          const pv = prev[j];
          let t = pv.score;
          if (st.c >= 0 && pv.c >= 0) t -= JUMP * Math.min(24, Math.abs(st.c - pv.c) / STEP);
          else if ((st.c >= 0) !== (pv.c >= 0)) t -= SW;
          if (t > best) { best = t; bi = j; }
        }
        return { c: st.c, score: best + st.emit, back: bi };
      });
      trace.push(cur); prev = cur;
    }
    let bi = 0; for (let j = 1; j < prev.length; j++) if (prev[j].score > prev[bi].score) bi = j;
    const path = new Array(frames.length);
    for (let f = frames.length - 1; f >= 0; f--) { const st = trace[f][bi]; path[f] = st.c; bi = st.back; }
    const midi = path.map(c => c < 0 ? null : 39 + c / STEP);
    // 合併成音符：同一個音（差不到 0.8 個半音）持續 ≥ 0.16 秒
    const dt = hop / SR, notes = [];
    let st = -1, vals = [];
    const flush = end => {
      if (st >= 0 && (end - st) * dt >= 0.16) {
        const v = vals.slice().sort((a, b) => a - b)[vals.length >> 1];
        notes.push([+(st * dt + N / 2 / SR).toFixed(2), +(end * dt + N / 2 / SR).toFixed(2), Math.round(v)]);
      }
      st = -1; vals = [];
    };
    for (let i = 0; i <= midi.length; i++) {
      const v = midi[i];
      if (v == null) { flush(i); continue; }
      if (st < 0) { st = i; vals = [v]; continue; }
      const med = vals.slice().sort((a, b) => a - b)[vals.length >> 1];
      if (Math.abs(v - med) > 0.8) { flush(i); st = i; vals = [v]; } else vals.push(v);
    }
    return notes;
  }

  root.extractMelody = extractMelody;
  if (typeof module !== 'undefined') module.exports = { extractMelody, fft };
})(typeof window !== 'undefined' ? window : globalThis);
