// 從一句話裡找出日期和時間：「明天下午三點半看牙醫」→ 看牙醫＋明天 15:30
(function (root) {
  const CN = {零: 0, 一: 1, 二: 2, 兩: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9};
  const num = s => {
    if (/^\d+$/.test(s)) return +s;
    const i = s.indexOf("十");
    if (i < 0) return [...s].reduce((a, c) => a * 10 + CN[c], 0);
    return (i ? CN[s[0]] : 1) * 10 + (s[i + 1] ? CN[s[i + 1]] : 0);
  };
  const N = "(\\d{1,3}|[一二兩三四五六七八九]?十[一二三四五六七八九]?|[零一二兩三四五六七八九])";
  const PERIOD = "(凌晨|清晨|早上|上午|中午|下午|傍晚|晚上|半夜)";
  const BARE = {凌晨: 5, 清晨: 6, 早上: 9, 上午: 9, 中午: 12, 下午: 14, 傍晚: 18, 晚上: 20, 半夜: 23};
  const half = s => s.replace(/[０-９：／]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xfee0));
  const day0 = d => new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);

  function parse(raw, now = new Date()) {
    let s = half(raw), day = null, period = null, exact = null, h = null, m = 0, literal = false, hit = false;
    const today = day0(now);
    const take = (re, fn) => {
      const r = s.match(re);
      if (!r || fn(r) === false) return false;
      s = s.slice(0, r.index) + " " + s.slice(r.index + r[0].length);
      return hit = true;
    };
    const ymd = (y, mo, d) => {
      const x = new Date(y, mo - 1, d);
      return x.getMonth() === mo - 1 && x.getDate() === d ? x : null;
    };
    // 沒寫年份：已經過去的日子算明年
    const md = (mo, d) => {
      const x = ymd(now.getFullYear(), mo, d);
      if (x && x >= today) return x;
      return ymd(now.getFullYear() + 1, mo, d);
    };

    // 多久以後
    take(new RegExp(N + "\\s*個半\\s*(?:小時|鐘頭)[之以]?後"), r => { exact = +now + (num(r[1]) + .5) * 36e5; }) ||
    take(/半\s*個?\s*(?:小時|鐘頭)[之以]?後/, () => { exact = +now + 18e5; }) ||
    take(new RegExp(N + "\\s*個?\\s*(分鐘|分|小時|鐘頭)[之以]?後"), r => { exact = +now + num(r[1]) * (r[2][0] === "分" ? 6e4 : 36e5); }) ||
    take(new RegExp(N + "\\s*個?\\s*(天|週|周|星期|禮拜|月)[之以]?後"), r => {
      const n = num(r[1]);
      day = r[2] === "月" ? new Date(now.getFullYear(), now.getMonth() + n, now.getDate()) : addDays(today, n * (r[2] === "天" ? 1 : 7));
    });
    if (exact) { const d = new Date(exact); d.setSeconds(0, 0); return done(d, false); }

    // 哪一天
    if (!day) {
      const set = d => d ? (day = d, true) : false;
      take(/(\d{4})\s*[年\/.-]\s*(\d{1,2})\s*[月\/.-]\s*(\d{1,2})\s*[日號]?/, r => set(ymd(+r[1], +r[2], +r[3]))) ||
      take(new RegExp(N + "\\s*月\\s*" + N + "\\s*[日號]?"), r => set(md(num(r[1]), num(r[2])))) ||
      take(/(?<![\d\/])(\d{1,2})\/(\d{1,2})(?![\d\/])/, r => set(md(+r[1], +r[2]))) ||
      take(/(今晚|明晚|今早|明早)上?/, r => { day = addDays(today, r[1][0] === "明" ? 1 : 0); period = r[1][1] === "晚" ? "晚上" : "早上"; }) ||
      take(/大後天|後天|明天|明日|今天|今日/, r => { day = addDays(today, {大後天: 3, 後天: 2, 明天: 1, 明日: 1}[r[0]] || 0); }) ||
      take(/(下下|下|這|本)?個?(?:週|周|星期|禮拜)([一二三四五六日天末])/, r => {
        const w = {日: 7, 天: 7, 末: 6}[r[2]] || CN[r[2]], cur = now.getDay() || 7;
        const wk = {下: 7, 下下: 14}[r[1]];
        day = addDays(today, wk ? w - cur + wk : r[1] ? w - cur : (w - cur + 7) % 7);
      }) ||
      take(new RegExp("(?<!\\d)" + N + "號(?![線出碼])"), r => {
        const d = num(r[1]);
        for (let i = 0; i < 3; i++) { const b = new Date(now.getFullYear(), now.getMonth() + i, 1), x = ymd(b.getFullYear(), b.getMonth() + 1, d); if (x && x >= today) return set(x); }
        return false;
      });
    }

    // 幾點
    const setH = (H, M, p) => { if (H > 24 || M > 59) return false; h = H; m = M; if (p) period = p; };
    take(new RegExp(PERIOD + "?\\s*(?<!\\d)(\\d{1,2}):(\\d{2})(?!\\d)\\s*([ap]m)?", "i"), r => {
      literal = r[2].length === 2 && r[2][0] === "0" && !r[4];
      return setH(+r[2], +r[3], r[1] || (r[4] ? (/p/i.test(r[4]) ? "下午" : "凌晨am") : null));
    }) ||
    take(new RegExp(PERIOD + "?\\s*(?<![\\d這那早晚快慢有])" + N + "\\s*點(?![心數])(?:鐘|整)?\\s*(半|一刻|三刻|" + N + "\\s*分?)?"), r => {
      if (r[2] === "一" && !r[1] && !r[3] && !day && !period && !/鐘|整/.test(r[0])) return false;   // 「買一點水果」
      const x = r[3], M = !x ? 0 : x === "半" ? 30 : x === "一刻" ? 15 : x === "三刻" ? 45 : num(r[4]);
      return setH(num(r[2]), M, r[1]);
    }) ||
    take(new RegExp(PERIOD + "(?!茶)"), r => { h = BARE[r[1]]; period = null; literal = true; });
    if (h === null && period) { h = BARE[period]; period = null; literal = true; }

    if (h === null) return day ? done(new Date(day.getFullYear(), day.getMonth(), day.getDate(), 9), true) : {title: raw.trim(), due: null, allDay: false};

    if (period) {
      if (/下午|傍晚|晚上/.test(period)) { if (h < 12) h += 12; else if (h === 12 && period === "晚上") h = 24; }
      else if (period === "半夜") { if (h === 12) h = 24; else if (h >= 9 && h < 12) h += 12; }
      else if (period === "中午") { if (h < 4) h += 12; }
      else if (h === 12 && period !== "上午") h = 0;
    }
    const at = (d, H) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), H, m);
    const vague = !period && !literal && h >= 1 && h < 12;
    if (day) {
      // 只寫「3點」：今天就挑還沒過的那個，其他日子 1～6 點當下午
      if (vague && +day === +today ? at(day, h) <= now : vague && h <= 6) h += 12;
      return done(at(day, h), false);
    }
    let d = at(today, h);
    if (d <= now && vague) d = at(today, h + 12);
    if (d <= now) d = at(addDays(today, 1), vague && h <= 6 ? h + 12 : h);
    return done(d, false);

    function done(due, allDay) {
      let t = s.replace(/\s+/g, " ").replace(/(記得|請)?提醒我/g, " ").trim()
        .replace(/^(?:[，,、。．：:\-\s]|的時候|之前|以前)+/, "").replace(/^(?:要|去要)(?=.)/, "").replace(/[，,、。：:\-\s]+$/, "").replace(/\s+/g, " ").trim();
      t = t.replace(/([^\x00-\x7f]) (?=[^\x00-\x7f])/g, "$1");
      return {title: t || raw.trim(), due: +due, allDay};
    }
  }
  root.parseNote = parse;
  if (typeof module !== "undefined") module.exports = parse;
})(globalThis);
