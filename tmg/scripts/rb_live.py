#!/usr/bin/env python3
"""觀察區：RB-4、AX-10b 每天收盤後的紙上追蹤（不下單、不用帳號）→ tmg/data/obs.json

- 幣：幣安公開資料（data-api.binance.vision）的 BTC、ETH 5 分 K，用 rb_strat.compute（跟機器人同一套）算 S1～S5 部位
- 股票、黃金、匯率：update.py 存的 px.json
- 台美金三腳也用同一套方法一起算，三個組合從同一天開始比
- 簡化：訊號用收盤價、隔天收盤到收盤的報酬（回測是隔天開盤換倉），所以跟回測會有一點差
"""
import json, os, sys, time, urllib.request
from datetime import datetime, timedelta, timezone, date
import numpy as np, pandas as pd

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
DATA = os.path.join(ROOT, "data")
CACHE_DIR = os.path.join(ROOT, "cache")          # 不放進 git：GitHub Actions 用 actions/cache 保存
BN = os.path.join(CACHE_DIR, "bn5m.npz")
OUT = os.path.join(DATA, "obs.json")
TW = timezone(timedelta(hours=8))
sys.path.insert(0, HERE)
try:
    import rb_strat                  # 加密存放，GitHub Actions 用 RB_KEY 解開（見 unlock.py）
except ImportError:
    rb_strat = None

CRYPTO_FROM = "2025-01-01"        # 幣 5 分 K 從這天開始（前面約一年半給長均線暖機）
TRACK_FROM = "2026-06-01"         # 三個組合從這天開始比
BANK, EARN, RF_DEF = 0.012, 0.015, 0.04
FEE_C, FUND = 0.0006, 0.0001 / 96
UA = {"User-Agent": "Mozilla/5.0"}


# ---------------- 幣安 5 分 K ----------------
def klines(sym, start_ms, end_ms):
    rows = []
    t = start_ms
    while t < end_ms:
        for attempt in range(4):
            try:
                u = f"https://data-api.binance.vision/api/v3/klines?symbol={sym}&interval=5m&startTime={t}&limit=1000"
                j = json.loads(urllib.request.urlopen(urllib.request.Request(u, headers=UA), timeout=30).read())
                break
            except Exception as e:
                if attempt == 3:
                    raise
                time.sleep(3 + 5 * attempt)
        if not j:
            break
        rows += [(int(r[0]), float(r[1]), float(r[2]), float(r[3]), float(r[4])) for r in j if int(r[6]) < end_ms]
        nt = int(j[-1][0]) + 300_000
        if nt <= t or len(j) < 1000:
            break
        t = nt
        time.sleep(0.15)
    return rows


def load_bn():
    """快取有就從最後一根接著抓，沒有就從 CRYPTO_FROM 全部抓（約 400 次請求）"""
    os.makedirs(CACHE_DIR, exist_ok=True)
    start = int(pd.Timestamp(CRYPTO_FROM, tz="UTC").timestamp() * 1000)
    now = int(time.time() * 1000) // 300_000 * 300_000
    have = {}
    try:
        z = np.load(BN)
        have = {s: z[s] for s in ("BTCUSDT", "ETHUSDT")}
    except Exception:
        pass
    status = {}
    for s in ("BTCUSDT", "ETHUSDT"):
        old = have.get(s)
        t0 = int(old[-1, 0]) + 300_000 if old is not None and len(old) else start
        try:
            new = np.array(klines(s, t0, now), float).reshape(-1, 5)
            status[s] = {"ok": True, "new": len(new)}
        except Exception as e:
            new = np.zeros((0, 5)); status[s] = {"ok": False, "err": str(e)[:120]}
        arr = new if old is None else np.vstack([old, new])
        if len(arr):
            _, idx = np.unique(arr[:, 0], return_index=True)
            arr = arr[idx]
        have[s] = arr
    np.savez_compressed(BN, **have)
    return have, status


def to_df(a, full):
    d = pd.DataFrame(a, columns=["t", "o", "h", "l", "c"]).astype({"t": "int64"}).set_index("t")
    d = d.reindex(full).ffill().bfill()
    d.index.name = "t"
    return d.reset_index()


def crypto_daily(have):
    """回傳：每個幣策略（S1～S5）和 BTC 現貨，以台北日期為單位的報酬（美元）、最新部位"""
    B, E = have["BTCUSDT"], have["ETHUSDT"]
    t = np.intersect1d(B[:, 0], E[:, 0]).astype("int64")
    full = np.arange(t[0], t[-1] + 1, 300_000)
    dB, dE = to_df(B, full), to_df(E, full)
    out = rb_strat.compute(dB, dE)
    rb, re_ = out["_rb"], out["_re"]
    day = (pd.to_datetime(full, unit="ms") + pd.Timedelta(hours=8)).normalize()
    legs = {"S1": ["S1_B"], "S2": ["S2_B", "S2_E"], "S3": ["S3_B"], "S4": ["S4_B"], "S5": ["S5_B"]}
    res, pos = {}, {}
    for s, ks in legs.items():
        tot = np.zeros(len(full))
        for k in ks:
            p = np.nan_to_num(out[k]); pp = np.r_[0, p[:-1]]
            r = rb if k.endswith("B") else re_
            tot += pp * r - FEE_C * np.abs(np.diff(np.r_[0, p])) - FUND * pp
        res[s] = pd.Series(np.log1p(tot), index=day).groupby(level=0).sum().pipe(np.expm1)
        pos[s] = {k: round(float(out[k][-1]), 3) for k in ks}
    cB = pd.Series(dB["c"].values, index=day).groupby(level=0).last()
    res["BTC"] = cB.pct_change().fillna(0)
    last = datetime.fromtimestamp(full[-1] / 1000 + 300, TW).strftime("%Y-%m-%d %H:%M")
    return res, pos, last, float(cB.iloc[-1])


# ---------------- 股票（px.json） ----------------
def px_series(cache, k, use="a"):
    s = cache.get(k) or {"d": [], "c": [], "a": []}
    return pd.Series(s[use], index=pd.to_datetime(s["d"]), dtype=float)


def sig_tw50(c):
    c = pd.Series(c)
    hi60, ma20 = c.rolling(60).max(), c.rolling(20).mean()
    el, xl = (c > ma20).values, (c / hi60 - 1 < -0.15).values
    s, out = 0, np.zeros(len(c))
    for i in range(len(c)):
        if s and xl[i]:
            s = 0
        elif not s and el[i]:
            s = 1
        out[i] = 0.5 if (xl[i] and el[i]) else float(s)
    return out


def sig_udow(a):
    a = pd.Series(a); ma = a.rolling(100).mean(); rv = a.pct_change().rolling(20).std() * np.sqrt(252)
    return ((a > ma) | (rv < 0.20)).astype(float).values


def sig_vm(a, idx):
    a = pd.Series(a, index=idx); rv = a.pct_change().rolling(20).std() * np.sqrt(252)
    w = (0.15 / rv).clip(0, 1.5).fillna(1.0)
    iso = idx.isocalendar(); wk = pd.Series(iso.week.values * 10000 + iso.year.values, index=idx)
    return w.where(wk != wk.shift(1)).ffill().fillna(1.0).values


def sig_pb(p):
    p = np.asarray(p); ma5 = pd.Series(p).rolling(5).mean().values; ma200 = pd.Series(p).rolling(200).mean().values
    low5 = pd.Series(p).rolling(5).min().shift(1).values
    h = age = 0; out = np.zeros(len(p))
    for i in range(len(p)):
        if h:
            age += 1
            if p[i] > ma5[i] or age >= 10:
                h = 0
        elif p[i] > ma200[i] and p[i] < low5[i]:
            h, age = 1, 0
        out[i] = h
    return out


def sma_sig(p, n):
    p = pd.Series(p); return (p > p.rolling(n).mean()).astype(float).fillna(0).values


def build(cache, crypto):
    grid = pd.DatetimeIndex(sorted(set(px_series(cache, "00631L").index) | set(px_series(cache, "QQQ").index)))
    grid = grid[grid >= pd.Timestamp(CRYPTO_FROM)]
    fx = px_series(cache, "FX", "c").reindex(grid.union(px_series(cache, "FX", "c").index)).ffill().reindex(grid).bfill()
    fx_r = fx.pct_change().fillna(0).values
    irx = px_series(cache, "IRX", "c")
    rf = (irx.reindex(grid.union(irx.index)).ffill().reindex(grid).fillna(RF_DEF * 100).values / 100) / 252
    nday = np.r_[1, np.diff(grid.values).astype("timedelta64[D]").astype(int)]

    def own(k):
        a = px_series(cache, k)
        return a[a.index >= pd.Timestamp(CRYPTO_FROM) - pd.Timedelta(days=420)]

    def place(r_own):                           # 自己市場的日報酬 → 共同日期（沒開盤那天 0）
        return r_own.reindex(grid).fillna(0).values

    def timed(sig_own, asset_r, cash_r):
        """收盤訊號 → 隔天起持有：r = e×資產 + (1−e)×現金（都在自己的交易日）"""
        e = pd.Series(np.r_[0, sig_own[:-1]], index=asset_r.index)
        return e * asset_r + (1 - e) * cash_r, e

    R, E, LAB = {}, {}, {}
    a631 = own("00631L"); r631 = a631.pct_change().fillna(0)
    s = sig_tw50(a631.values); r, e = timed(s, r631, BANK / 252)
    R["TW50h"], E["TW50h"] = place(r), float(s[-1])
    R["TW2"] = place(r631)
    dia, udow = own("DIA"), own("UDOW")
    s = sig_udow(dia.values); rd, ru = dia.pct_change().fillna(0), udow.pct_change().reindex(dia.index).fillna(0)
    rf_own = pd.Series(RF_DEF / 252, index=dia.index)
    r, e = timed(s, ru, 0.5 * rd + 0.5 * rf_own)
    R["UDOW"], E["UDOW"] = place(r), float(s[-1])
    a50 = own("0050"); w = sig_vm(a50.values, a50.index)
    r, e = timed(w, r631.reindex(a50.index).fillna(0), BANK / 252)
    R["VM"], E["VM"] = place(r), float(w[-1])
    qqq, qld = own("QQQ"), own("QLD"); rqld = qld.pct_change().reindex(qqq.index).fillna(0)
    R["QLD"] = place(rqld)
    s = sig_pb(qqq.values); r, e = timed(s, rqld, pd.Series(RF_DEF / 252, index=qqq.index))
    R["PB"], E["PB"] = place(r), float(s[-1])
    gld = own("GLD"); R["GOLD"] = place(gld.pct_change().fillna(0))
    tq = own("TQQQ").pct_change().reindex(qqq.index).fillna(0) - 0.0005 / 252
    s = sma_sig(qqq.values, 200); r, e = timed(s, tq, pd.Series(RF_DEF / 252, index=qqq.index))
    r = r - pd.Series(np.r_[0, np.abs(np.diff(e.values))], index=r.index) * 0.003
    R["TQQQ200"], E["TQQQ200"] = place(r), float(s[-1])
    # 幣：台北日期的報酬，週末和休市併到下一個共同日期
    gi = grid.searchsorted
    for k, ser in crypto.items():
        x = np.zeros(len(grid))
        lg = np.log1p(ser[ser.index >= grid[0]])
        pos = gi(lg.index, side="left")
        ok = pos < len(grid)
        np.add.at(x, pos[ok], lg.values[ok])
        R["C_" + k] = np.expm1(x)
    usd = lambda r: (1 + r) * (1 + fx_r) - 1
    return grid, R, E, usd, rf, nday


def run(grid, sleeves, rf, nday, start):
    """跟回測一樣：每月第一個交易日，偏離目標超過門檻的子策略才調回；槓桿部分付美元利率＋0.5%"""
    i0 = int(grid.searchsorted(pd.Timestamp(start)))
    a = np.array([s[1] for s in sleeves]); band = np.array([s[3] for s in sleeves]); cost = np.array([s[4] for s in sleeves])
    Rm = np.vstack([s[2] for s in sleeves])
    lev = max(a.sum() - 1, 0)
    v = a.copy(); debt = lev; cash = 1 - v.sum() + debt
    eq = [1.0]; m = grid.month.values
    for t in range(i0 + 1, len(grid)):
        v = v * (1 + Rm[:, t])
        cash = cash * (1 + (BANK / 252 if cash > 0 else rf[t] + 0.005 / 252)) - debt * (rf[t] + 0.005 / 252)
        if m[t] != m[t - 1]:
            tot = v.sum() + cash - debt; tgt = a * tot
            move = np.abs(v / np.maximum(tgt, 1e-9) - 1) > band
            d = np.where(move, tgt - v, 0.0)
            v = v + d; debt = lev * tot; cash = tot - v.sum() + debt - (np.abs(d) * cost).sum()
        eq.append(float(v.sum() + cash - debt))
    return [d.strftime("%Y-%m-%d") for d in grid[i0:]], eq


def main():
    if rb_strat is None:              # 沒有鑰匙：保留上次的結果，標記要設定
        try:
            out = json.load(open(OUT))
        except Exception:
            out = {"pools": {}}
        out["need_key"] = True
        json.dump(out, open(OUT, "w"), ensure_ascii=False, separators=(",", ":"))
        print("沒有 rb_strat（RB_KEY 沒設定），只標記提醒"); return
    cache = json.load(open(os.path.join(DATA, "px.json")))
    have, bst = load_bn()
    res, pos, clast, btc = crypto_daily(have)
    grid, R, E, usd, rf, nday = build(cache, res)
    CS = lambda k, w, keep: (k, w, usd(R["C_" + k] + EARN * (1 - keep) / 252), 0.15, 0.0005)
    pools = {
        "rb4": ("RB-4", [CS("S1", .12, .55), CS("S2", .20, .55), CS("S3", .08, .55), CS("S4", .06, .55), CS("S5", .04, .55),
                         ("TW50h", .45, R["TW50h"], .08, .004), ("UDOW", .05, usd(R["UDOW"]), .10, .002)]),
        "ax10b": ("AX-10b", [CS("S1", .03, .65), CS("S2", .165, .65), CS("S3", .09, .65), CS("S4", .0075, .65),
                             ("TW50h", .1125, R["TW50h"], .08, .004), ("TW2H", .0375, R["TW2"], .08, .004), ("0050", .01875, R["TW2"], .08, .004),
                             ("VM", .09375, R["VM"], .08, .004), ("QLD", .075, usd(R["QLD"]), .10, .002), ("PB", .075, usd(R["PB"]), .10, .002),
                             ("GOLD", .4725, usd(R["GOLD"]), .20, .0005), ("BTC", .06, usd(R["C_BTC"]), .15, .001)]),
        "tmg": ("台美金三腳", [("TW50h", .35, R["TW50h"], .08, .004), ("TQQQ200", .25, usd(R["TQQQ200"]), .10, .003), ("GOLD", .40, usd(R["GOLD"]), .15, .003)]),
    }
    out = {"made": datetime.now(TW).strftime("%Y-%m-%d %H:%M"), "from": TRACK_FROM, "crypto_last": clast, "btc": btc,
           "crypto_ok": all(v["ok"] for v in bst.values()), "crypto_status": bst, "pools": {}}
    for k, (nm, sl) in pools.items():
        d, eq = run(grid, sl, rf, nday, TRACK_FROM)
        out["pools"][k] = {"name": nm, "d": d, "eq": [round(x, 5) for x in eq]}
    out["state"] = {
        "crypto": pos,
        "TW50h": E["TW50h"], "UDOW": E["UDOW"], "VM": round(E["VM"], 3), "PB": E["PB"], "TQQQ200": E["TQQQ200"],
    }
    json.dump(out, open(OUT, "w"), ensure_ascii=False, separators=(",", ":"))
    print("obs 完成", out["made"], "幣到", clast, {k: round(v["eq"][-1] - 1, 4) for k, v in out["pools"].items()})


if __name__ == "__main__":
    main()
