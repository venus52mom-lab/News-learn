/* 相簿整理器的辨識：全部在手機上算，照片不會上傳
   - 文字照片：找「像字的小形狀」有沒有排成一行一行（截圖、文件、收據、筆記…）
   - 色情／暴露：NSFWJS（MobileNetV2 模型，放在 vendor/ai/nsfw，第一次用時下載約 7MB） */
'use strict';
(() => {
  const SHOT_W = new Set([640, 750, 828, 1080, 1125, 1170, 1179, 1206, 1242, 1284, 1290, 1320, 1536, 1620, 1640, 1668, 2048]);
  // iPhone／iPad 截圖：PNG，而且寬或高剛好是螢幕的像素
  function isScreenshot(file, w, h) {
    const png = /png$/i.test(file.type || '') || /\.png$/i.test(file.name || '');
    const a = Math.min(w, h), b = Math.max(w, h), r = b / a;
    return png && SHOT_W.has(a) && (r > 1.3 && r < 2.25);
  }

  // 文字分數：在 640px 的灰階圖上，找排成一行一行的「字」
  function textFeatures(gray, W, H) {
    const best = { lines: 0, chars: 0, cov: 0, flat: 0, long: 0, cpl: 0 };
    for (const inv of [false, true]) {               // 黑字白底、白字黑底（深色模式）都試
      const f = scanText(gray, W, H, inv);
      if (f.long * 4 + f.cov * 10 > best.long * 4 + best.cov * 10) Object.assign(best, { ...f, flat: Math.max(best.flat, f.flat) }); else best.flat = Math.max(best.flat, f.flat);
    }
    return best;
  }
  function scanText(gray, W, H, inv) {
    // 局部平均（積分圖），比周圍暗很多的點當成墨水
    const S = new Float64Array((W + 1) * (H + 1));
    for (let y = 0; y < H; y++) { let row = 0; for (let x = 0; x < W; x++) { row += gray[y * W + x]; S[(y + 1) * (W + 1) + x + 1] = S[y * (W + 1) + x + 1] + row; } }
    const R = 12, ink = new Uint8Array(W * H);
    let flat = 0;
    for (let y = 0; y < H; y++) {
      const y0 = Math.max(0, y - R), y1 = Math.min(H, y + R + 1);
      for (let x = 0; x < W; x++) {
        const x0 = Math.max(0, x - R), x1 = Math.min(W, x + R + 1);
        const m = (S[y1 * (W + 1) + x1] - S[y0 * (W + 1) + x1] - S[y1 * (W + 1) + x0] + S[y0 * (W + 1) + x0]) / ((x1 - x0) * (y1 - y0));
        const v = gray[y * W + x];
        if (Math.abs(v - m) < 5) flat++;
        ink[y * W + x] = inv ? (v > m + 22 ? 1 : 0) : (v < m - 22 ? 1 : 0);
      }
    }
    // 連通區塊
    const lab = new Int32Array(W * H), comps = [], stack = new Int32Array(W * H);
    let id = 0;
    for (let i = 0; i < W * H; i++) {
      if (!ink[i] || lab[i]) continue;
      id++; let sp = 0, x0 = W, x1 = 0, y0 = H, y1 = 0, n = 0;
      stack[sp++] = i; lab[i] = id;
      while (sp) {
        const k = stack[--sp], x = k % W, y = (k / W) | 0; n++;
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
        if (x > 0 && ink[k - 1] && !lab[k - 1]) { lab[k - 1] = id; stack[sp++] = k - 1; }
        if (x < W - 1 && ink[k + 1] && !lab[k + 1]) { lab[k + 1] = id; stack[sp++] = k + 1; }
        if (y > 0 && ink[k - W] && !lab[k - W]) { lab[k - W] = id; stack[sp++] = k - W; }
        if (y < H - 1 && ink[k + W] && !lab[k + W]) { lab[k + W] = id; stack[sp++] = k + W; }
      }
      const w = x1 - x0 + 1, h = y1 - y0 + 1;
      // 像字：大小適中、不會太扁太長、不是整塊實心
      if (h >= 4 && h <= 48 && w <= 64 && w / h < 4 && w / h > 0.08 && n / (w * h) > 0.08 && n / (w * h) < 0.92 && n >= 6)
        comps.push({ x0, x1, y0, y1, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, h, w });
    }
    flat /= W * H;
    if (comps.length < 4) return { lines: 0, chars: comps.length, cov: 0, flat, long: 0, cpl: 0 };
    // 串成一行：右邊鄰居高度差不多、上下對齊、距離近
    comps.sort((a, b) => a.x0 - b.x0);
    const next = new Int32Array(comps.length).fill(-1), hasPrev = new Uint8Array(comps.length);
    for (let i = 0; i < comps.length; i++) {
      const a = comps[i];
      let bj = -1, bd = 1e9;
      for (let j = i + 1; j < comps.length; j++) {
        const b = comps[j];
        if (b.x0 - a.x1 > a.h * 1.6) break;
        if (b.x0 <= a.x0) continue;
        const hr = Math.max(a.h, b.h) / Math.min(a.h, b.h);
        if (hr > 2.2 || Math.abs(a.cy - b.cy) > Math.max(a.h, b.h) * 0.45) continue;
        const d = Math.max(0, b.x0 - a.x1);
        if (d < bd && !hasPrev[j]) { bd = d; bj = j; }
      }
      if (bj >= 0) { next[i] = bj; hasPrev[bj] = 1; }
    }
    let lines = 0, chars = 0, area = 0, long = 0, lchars = 0;
    const lineBoxes = [];
    for (let i = 0; i < comps.length; i++) {
      if (hasPrev[i]) continue;
      let k = i, n = 0, x0 = W, x1 = 0, y0 = H, y1 = 0, ws = [];
      while (k >= 0) { const c = comps[k]; n++; ws.push(c.w); x0 = Math.min(x0, c.x0); x1 = Math.max(x1, c.x1); y0 = Math.min(y0, c.y0); y1 = Math.max(y1, c.y1); k = next[k]; }
      if (n < 3) continue;
      // 一行字的寬度會變化；整排一模一樣的（磚牆、格子）不算
      const mw = ws.reduce((s, v) => s + v, 0) / n, sd = Math.sqrt(ws.reduce((s, v) => s + (v - mw) ** 2, 0) / n);
      if (n >= 6 && sd / mw < 0.12) continue;
      lines++; chars += n; area += (x1 - x0 + 1) * (y1 - y0 + 1); lineBoxes.push([y0, y1]);
      if (n >= 8) { long++; lchars += n; }
    }
    return { lines, chars, cov: area / (W * H), flat, long, cpl: lines ? chars / lines : 0 };
  }

  // 把照片縮到 640px 灰階
  function grayOf(src, sw, sh, max = 640) {
    const k = Math.min(1, max / Math.max(sw, sh)), W = Math.max(1, Math.round(sw * k)), H = Math.max(1, Math.round(sh * k));
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(src, 0, 0, W, H);
    const d = x.getImageData(0, 0, W, H).data, g = new Uint8Array(W * H);
    let sat = 0;
    for (let i = 0, j = 0; i < d.length; i += 4, j++) {
      g[j] = (d[i] * 299 + d[i + 1] * 587 + d[i + 2] * 114) / 1000;
      const mx = Math.max(d[i], d[i + 1], d[i + 2]), mn = Math.min(d[i], d[i + 1], d[i + 2]); sat += mx - mn;
    }
    c.width = c.height = 1;
    return { g, W, H, sat: sat / (W * H) / 255 };
  }

  function textDecision(f, shot) {
    if (shot) return f.long >= 1 && f.lines >= 3;                    // 截圖：有幾行字
    if (f.long >= 10 && f.flat >= 0.15) return true;                  // 很多行長句，而且有空白底（紙、螢幕）
    if (f.long >= 7 && f.cpl >= 12) return true;                      // 每行字很多（文件、書頁）
    if (f.flat >= 0.8 && (f.long >= 1 || (f.lines >= 2 && f.cov > 0.03))) return true;   // 大片空白上的幾個字
    return false;
  }

  /* ---------- 色情／暴露：兩個模型一起看 ----------
     小模型（MobileNetV2）＋中模型（MobileNetV2Mid）。兩個都說是 → 敏感；只有一個說是 → 待確認（給你看一眼） */
  const MODELS = [
    { url: 'vendor/ai/nsfw/model.json', opts: { size: 224 } },
    { url: 'vendor/ai/nsfw-mid/model.json', opts: { size: 224, type: 'graph' } },
  ];
  let models = null, loading = null;
  async function loadNSFW(onProg) {
    if (models) return models;
    if (!loading) loading = (async () => {
      onProg?.('下載辨識程式…');
      if (!window.nsfwjs) await loadScript('vendor/ai/nsfwjs.min.js');
      const out = [];
      for (let i = 0; i < MODELS.length; i++) {
        onProg?.(`下載辨識模型 ${i + 1}/${MODELS.length}…（只有第一次要下載）`);
        out.push(await nsfwjs.load(new URL(MODELS[i].url, location.href).href, MODELS[i].opts));
      }
      models = out; return out;
    })().catch(e => { loading = null; throw e; });
    return loading;
  }
  const CANVAS = document.createElement('canvas'); CANVAS.width = CANVAS.height = 224;
  async function nsfwCheck(src, sw, sh) {
    const ms = await loadNSFW();
    // 整張縮進 224（不裁切、加黑邊），身體在邊邊也看得到
    const x = CANVAS.getContext('2d'); x.fillStyle = '#000'; x.fillRect(0, 0, 224, 224);
    const k = 224 / Math.max(sw, sh), w = sw * k, h = sh * k;
    x.drawImage(src, (224 - w) / 2, (224 - h) / 2, w, h);
    const votes = [], probs = [];
    for (const m of ms) {
      const r = await m.classify(CANVAS, 5), p = {};
      r.forEach(o => { p[o.className] = o.probability; });
      probs.push(p); votes.push(nsfwDecision(p));
    }
    const n = votes.filter(Boolean).length;
    return { level: n === votes.length ? 'sens' : n ? 'maybe' : null, votes, probs };
  }
  // 色情：Porn／Hentai 高；暴露：Sexy 高（例如只穿內褲、泳衣、裸露上身）
  function nsfwDecision(p) {
    const porn = (p.Porn || 0) + (p.Hentai || 0), sexy = p.Sexy || 0;
    if (porn >= 0.5) return 'porn';
    if (porn + sexy >= 0.6 && sexy >= 0.3) return 'sexy';
    return null;
  }

  window.OrgAI = { isScreenshot, textFeatures, grayOf, textDecision, loadNSFW, nsfwCheck, nsfwDecision };
})();
