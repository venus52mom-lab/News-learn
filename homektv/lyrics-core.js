/* 居家KTV：上網找歌詞（LRCLIB → 換個歌名再找 → lyrics.ovh）、解析 LRC 時間軸 */
'use strict';
const lyrKey = id => 'lyr_' + id;
/* ---------- 歌名整理：YouTube 標題常有「(Official MV)」「【中字】」之類 ---------- */
function cleanTitle(t) {
  return String(t || '')
    .replace(/\.(mp3|m4a|aac|wav|flac|mp4|mov|webm)$/i, '')
    .replace(/[\[【(（「『][^\]】)）」』]*(official|mv|m\/v|lyric|lyrics|audio|video|hd|hq|4k|動態歌詞|歌詞|中字|字幕|完整版|官方|高音質|live|ver\.?|version|visualizer|music)[^\]】)）」』]*[\]】)）」』]/gi, '')
    .replace(/\b(official\s*(music\s*)?(video|audio|mv)|lyrics?\s*video|music\s*video|mv)\b/gi, '')
    .replace(/[|｜].*$/, '')
    .replace(/\s+(ft\.?|feat\.?)\s+.*$/i, '')
    .replace(/\s{2,}/g, ' ').trim();
}
// 回傳幾種「歌手／歌名」的猜法
function guesses(title) {
  const c = cleanTitle(title);
  const out = [];
  const m = c.split(/\s+[-–—－~]\s+|\s*[-–—－]\s*(?=\S)/);
  if (m.length >= 2) {
    out.push({ artist: m[0].trim(), track: m.slice(1).join(' ').trim() });
    out.push({ artist: m.slice(1).join(' ').trim(), track: m[0].trim() });
  }
  const q = c.replace(/[-–—－~]/g, ' ').replace(/\s{2,}/g, ' ').trim();
  return { list: out, q, clean: c };
}

/* ---------- 歌詞來源 ---------- */
async function getJSON(url, ms = 9000) {
  const ac = new AbortController(); const to = setTimeout(() => ac.abort(), ms);
  try { const r = await fetch(url, { signal: ac.signal }); if (!r.ok) return null; return await r.json(); }
  catch { return null; } finally { clearTimeout(to); }
}
const LRC = 'https://lrclib.net/api';
function pickBest(arr, dur) {
  if (!Array.isArray(arr) || !arr.length) return null;
  const score = x => (x.syncedLyrics ? 0 : 30) + (dur && x.duration ? Math.abs(x.duration - dur) : 15) + (x.instrumental ? 99 : 0);
  const ok = arr.filter(x => (x.syncedLyrics || x.plainLyrics) && (!dur || !x.duration || Math.abs(x.duration - dur) < 25));
  return (ok.length ? ok : []).sort((a, b) => score(a) - score(b))[0] || null;
}
async function findLyrics(title, dur, manualQ) {
  const g = manualQ ? { list: [], q: manualQ, clean: manualQ } : guesses(title);
  const tries = [];
  // ① LRCLIB：歌手＋歌名＋長度（最準）
  for (const x of g.list) if (dur) tries.push(async () => {
    const j = await getJSON(`${LRC}/get?artist_name=${encodeURIComponent(x.artist)}&track_name=${encodeURIComponent(x.track)}&duration=${Math.round(dur)}`);
    return j && (j.syncedLyrics || j.plainLyrics) && !j.instrumental ? j : null;
  });
  // ② LRCLIB：用整個歌名搜尋
  tries.push(async () => pickBest(await getJSON(`${LRC}/search?q=${encodeURIComponent(g.q)}`), dur));
  for (const x of g.list) tries.push(async () => pickBest(await getJSON(`${LRC}/search?track_name=${encodeURIComponent(x.track)}&artist_name=${encodeURIComponent(x.artist)}`), dur));
  // ③ LRCLIB：只用歌名（去掉歌手）
  for (const x of g.list) tries.push(async () => pickBest(await getJSON(`${LRC}/search?track_name=${encodeURIComponent(x.track)}`), dur));
  for (const t of tries) {
    const j = await t();
    if (j) return { src: 'LRCLIB', synced: j.syncedLyrics || '', plain: j.plainLyrics || '', name: `${j.artistName || ''} - ${j.trackName || ''}` };
  }
  // ④ lyrics.ovh（沒有時間軸，只有文字）
  for (const x of g.list) {
    const j = await getJSON(`https://api.lyrics.ovh/v1/${encodeURIComponent(x.artist)}/${encodeURIComponent(x.track)}`);
    if (j?.lyrics && j.lyrics.trim().length > 20) return { src: 'lyrics.ovh', synced: '', plain: j.lyrics, name: `${x.artist} - ${x.track}` };
  }
  return null;
}

/* ---------- 解析 ---------- */
function parseLRC(txt) {
  const out = []; let offset = 0;
  for (const raw of String(txt).split(/\r?\n/)) {
    const off = raw.match(/^\[offset:\s*([+-]?\d+)\]/i); if (off) { offset = +off[1] / 1000; continue; }
    const tags = [...raw.matchAll(/\[(\d{1,3}):(\d{1,2}(?:[.:]\d{1,3})?)\]/g)];
    if (!tags.length) continue;
    const text = raw.replace(/\[[^\]]*\]/g, '').trim();
    for (const t of tags) out.push({ t: +t[1] * 60 + parseFloat(t[2].replace(':', '.')) - offset, text });
  }
  return out.sort((a, b) => a.t - b.t);
}
function toLines(rec, dur) {
  if (rec.synced) { const l = parseLRC(rec.synced); if (l.length) return { lines: l, timed: true }; }
  const plain = String(rec.plain || '').split(/\r?\n/).map(s => s.trim());
  const l = plain.filter((s, i) => s || (i && plain[i - 1]));      // 留一個空行當段落
  if (!l.length) return { lines: [], timed: false };
  // 沒有時間軸：照歌的長度平均分配（大概的位置）
  const D = dur || 180, start = D * 0.06, span = D * 0.88;
  return { lines: l.map((text, i) => ({ t: start + span * i / l.length, text })), timed: false };
}

