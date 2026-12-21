#!/usr/bin/env python3
"""組合控制台（主角：積電穩金進取；也追蹤穩金組合、台美金三腳等）：每天收盤後抓價格 → 算訊號、紙上模擬 → 寫 tmg/data/live.json

資料來源（依序嘗試，抓不到就用上次存的資料並在網頁上提醒）：
  1. Yahoo Finance（query1 → query2）
  2. 美股、匯率：Stooq CSV
  3. 台股（00631L、0050）：證交所 STOCK_DAY
只用標準函式庫＋numpy。
"""
import csv, io, json, os, re, sys, time, urllib.request, urllib.parse
from datetime import datetime, timedelta, timezone, date
import numpy as np

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, "data")
CACHE = os.path.join(DATA, "px.json")
OUT = os.path.join(DATA, "live.json")
TW = timezone(timedelta(hours=8))
UA = {"User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 13_0) AppleWebKit/537.36 Chrome/120 Safari/537.36"}

SYMS = {  # 代號: (Yahoo, Stooq, 證交所, 市場)
    "00631L": ("00631L.TW", None, "00631L", "TW"),
    "0050": ("0050.TW", None, "0050", "TW"),
    "2330": ("2330.TW", None, "2330", "TW"),   # 台積電（積電穩金進取）
    "0056": ("0056.TW", None, "0056", "TW"),   # 比較圖用
    "TWII": ("^TWII", None, None, "TW"),
    "QQQ": ("QQQ", "qqq.us", None, "US"),
    "TQQQ": ("TQQQ", "tqqq.us", None, "US"),
    "SOXX": ("SOXX", "soxx.us", None, "US"),
    "SOXL": ("SOXL", "soxl.us", None, "US"),
    "GLD": ("GLD", "gld.us", None, "US"),
    "GLDM": ("GLDM", "gldm.us", None, "US"),
    "DIA": ("DIA", "dia.us", None, "US"),      # RB-4／AX-10b 觀察用
    "UDOW": ("UDOW", "udow.us", None, "US"),
    "QLD": ("QLD", "qld.us", None, "US"),
    "FX": ("TWD=X", "usdtwd", None, "FX"),
    "IRX": ("^IRX", None, None, "US"),
}
PART = {
    "TW50h": {"name": "00631L 回撤出場", "kind": "tw50", "asset": "00631L", "trade": "00631L", "ccy": "TWD", "cost": 0.004, "band": 0.08, "acct": "元大證券（台股）"},
    "TXF": {"name": "台指期 2 倍趨勢（150 日線）", "kind": "trend", "sig": "TWII", "n": 150, "asset": "TWII", "trade": "TWII", "lev": 2, "ccy": "TWD", "cost": 0.0005, "band": 0.08, "acct": "元大期貨"},
    "TQQQ200": {"name": "TQQQ 趨勢（QQQ 200 日線）", "kind": "trend", "sig": "QQQ", "n": 200, "asset": "TQQQ", "trade": "TQQQ", "ccy": "USD", "cost": 0.003, "band": 0.10, "acct": "元大複委託"},
    "TQQQ150": {"name": "TQQQ 趨勢（QQQ 150 日線）", "kind": "trend", "sig": "QQQ", "n": 150, "asset": "TQQQ", "trade": "TQQQ", "ccy": "USD", "cost": 0.003, "band": 0.10, "acct": "元大複委託"},
    "SOXL": {"name": "SOXL 趨勢（SOXX 200 日線）", "kind": "trend", "sig": "SOXX", "n": 200, "asset": "SOXL", "trade": "SOXL", "ccy": "USD", "cost": 0.003, "band": 0.10, "acct": "元大複委託"},
    "TSMCh": {"name": "台積電 長抱", "kind": "hold", "asset": "2330", "trade": "2330", "ccy": "TWD", "cost": 0.003, "band": 0.15, "acct": "元大證券（台股）"},
    "QQQh": {"name": "QQQ 長抱", "kind": "hold", "asset": "QQQ", "trade": "QQQ", "ccy": "USD", "cost": 0.003, "band": 0.15, "acct": "元大複委託"},
    "T50h": {"name": "0050 長抱", "kind": "hold", "asset": "0050", "trade": "0050", "ccy": "TWD", "cost": 0.003, "band": 0.15, "acct": "元大證券（台股）"},
    "GOLD": {"name": "黃金 長抱", "kind": "hold", "asset": "GLD", "trade": "GLDM", "ccy": "USD", "cost": 0.003, "band": 0.15, "acct": "元大複委託"},
}
NO_TRADE = {"2330": {"2026-10-23"}}   # 證交所官方也沒有這天的成交紀錄（不是漏抓），不要再提醒補資料
MAIN = "K"   # 主角：控制台總覽、通知都跟它走；以後換主角只改這一行（前端 app.js 的 MAIN 也要改）
COMBOS = [
    ("K", "積電穩金進取", "00631L 回撤出場 25／黃金 40／台積電長抱 30／QQQ 長抱 5", {"TW50h": .25, "GOLD": .40, "TSMCh": .30, "QQQh": .05}),
    ("J", "穩金組合", "00631L 回撤出場 37／黃金 37／QQQ 長抱 21／0050 長抱 5", {"TW50h": .37, "GOLD": .37, "QQQh": .21, "T50h": .05}),
    ("B", "台美金三腳", "00631L 回撤出場 35／TQQQ 趨勢 25／黃金 40", {"TW50h": .35, "TQQQ200": .25, "GOLD": .40}),
    ("E", "四平八穩加槓", "00631L 回撤出場 31／台指期 2 倍趨勢 25／TQQQ 趨勢 19／黃金 50（總曝險 125%）", {"TW50h": .3125, "TXF": .25, "TQQQ200": .1875, "GOLD": .50}),
    ("A", "台美科技金", "00631L 回撤出場 30／TQQQ 趨勢 20／黃金 35／SOXL 趨勢 15", {"TW50h": .30, "TQQQ150": .20, "GOLD": .35, "SOXL": .15}),
    ("C", "四平八穩", "00631L 回撤出場／台指期 2 倍趨勢／TQQQ 趨勢／黃金 各 25", {"TW50h": .25, "TXF": .25, "TQQQ200": .25, "GOLD": .25}),
    ("D", "台股雙引擎金", "00631L 回撤出場 40／台指期 2 倍趨勢 15／黃金 30／SOXL 趨勢 15", {"TW50h": .40, "TXF": .15, "GOLD": .30, "SOXL": .15}),
]


def month_starts(k):
    d = datetime.now(TW).date().replace(day=1); out = []
    for _ in range(k):
        out.append(d); d = (d - timedelta(days=1)).replace(day=1)
    return out


HOST_FAIL = {}          # 這次執行中每個網站失敗幾次：滿 3 次就跳過，不再每個商品都卡逾時
T_START = time.time()
BUDGET = 9 * 60        # 抓資料最多 9 分鐘；超過就只用已經抓到的，避免整個排程逾時


def get(url, timeout=15):
    host = urllib.parse.urlparse(url).netloc
    if HOST_FAIL.get(host, 0) >= 3:
        raise RuntimeError(f"{host} 這次連不上，先跳過")
    req = urllib.request.Request(url, headers=UA)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return r.read()
    except Exception as e:
        if "404" not in str(e):
            HOST_FAIL[host] = HOST_FAIL.get(host, 0) + 1
        raise


def yahoo(sym):
    last = None
    for host in ("query1", "query2"):
        for attempt in range(2):
            try:
                q = urllib.parse.urlencode({"range": "5y", "interval": "1d", "includeAdjustedClose": "true"})
                j = json.loads(get(f"https://{host}.finance.yahoo.com/v8/finance/chart/{urllib.parse.quote(sym)}?{q}"))["chart"]["result"][0]
                off = j["meta"].get("gmtoffset", 0)
                qt = j["indicators"]["quote"][0]
                adj = (j["indicators"].get("adjclose") or [{}])[0].get("adjclose") or qt["close"]
                out = {}
                for t, c, a in zip(j["timestamp"], qt["close"], adj):
                    if c is None:
                        continue
                    d = datetime.fromtimestamp(t + off, timezone.utc).strftime("%Y-%m-%d")
                    out[d] = (float(c), float(a if a is not None else c))
                if len(out) < 20:
                    raise RuntimeError("資料太少")
                return out
            except Exception as e:
                last = e
                if "先跳過" in str(e):
                    break
                time.sleep(8 if "429" in str(e) else 3)
    raise RuntimeError(f"Yahoo：{last}")


def stooq(sym):
    txt = get(f"https://stooq.com/q/d/l/?s={sym}&i=d").decode()
    out = {}
    for row in csv.DictReader(io.StringIO(txt)):
        try:
            c = float(row["Close"]); out[row["Date"]] = (c, c)
        except Exception:
            pass
    if len(out) < 20:
        raise RuntimeError("Stooq 資料太少")
    return out


def twse(code):
    out = {}
    for m in month_starts(3):
        j = json.loads(get(f"https://www.twse.com.tw/rwd/zh/afterTrading/STOCK_DAY?date={m:%Y%m%d}&stockNo={code}&response=json"))
        for r in j.get("data") or []:
            y, mo, dd = r[0].split("/")
            c = float(r[6].replace(",", ""))
            out[f"{int(y) + 1911}-{mo}-{dd}"] = (c, c)
        time.sleep(1)
    if not out:
        raise RuntimeError("證交所沒有資料")
    return out


def nasdaq(sym):
    j = json.loads(get(f"https://api.nasdaq.com/api/quote/{sym}/historical?assetclass=etf&fromdate={(date.today() - timedelta(days=200)):%Y-%m-%d}&limit=200"))
    out = {}
    for r in j["data"]["tradesTable"]["rows"]:
        m, d, y = r["date"].split("/")
        c = float(r["close"].replace("$", "").replace(",", ""))
        out[f"{y}-{m}-{d}"] = (c, c)
    if len(out) < 20:
        raise RuntimeError("Nasdaq 資料太少")
    # 歷史資料常常晚一天：再用即時報價補上「已經收盤」的那一天
    try:
        j2 = json.loads(get(f"https://api.nasdaq.com/api/quote/{sym}/info?assetclass=etf"))["data"]
        st = (j2.get("marketStatus") or "").lower()
        pdat = j2.get("secondaryData") if st in ("after-hours", "after hours", "pre-market") and j2.get("secondaryData") else j2.get("primaryData")
        ts = (pdat or {}).get("lastTradeTimestamp", "")
        m = re.search(r"([A-Z][a-z]{2})[a-z]* (\d{1,2}), (\d{4})", ts)
        if st in ("closed", "after-hours", "after hours", "pre-market") and m and ("4:00 PM" in ts or "closed" in ts.lower()):
            dt = datetime.strptime(f"{m[1]} {m[2]} {m[3]}", "%b %d %Y").strftime("%Y-%m-%d")
            c = float(pdat["lastSalePrice"].replace("$", "").replace(",", ""))
            if dt not in out and dt > max(out):
                out[dt] = (c, c)
    except Exception:
        pass
    return out


def bot_fx(_):
    """台灣銀行今天的美元即期匯率（只有一天，接在舊資料後面）"""
    raw = get("https://rate.bot.com.tw/xrt/flcsv/0/day")
    for enc in ("utf-8-sig", "big5", "cp950"):
        try:
            txt = raw.decode(enc); break
        except Exception:
            continue
    for row in csv.reader(io.StringIO(txt)):
        if row and row[0].strip().upper().startswith("USD"):
            spot = []
            for x in row[1:]:
                try:
                    v = float(x)
                except ValueError:
                    continue
                if 25 < v < 40:
                    spot.append(v)
            if spot:
                v = (min(spot) + max(spot)) / 2
                return {datetime.now(TW).strftime("%Y-%m-%d"): (v, v)}
    raise RuntimeError("台銀匯率格式不同：" + txt[:40].replace("\n", " "))


def fx_api(_):
    """免金鑰的匯率 API（只有最新一天，接在舊資料後面）"""
    for url, pick in (("https://open.er-api.com/v6/latest/USD", lambda j: j["rates"]["TWD"]),
                      ("https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/usd.json", lambda j: j["usd"]["twd"])):
        try:
            v = float(pick(json.loads(get(url))))
            if 25 < v < 40:
                return {datetime.now(TW).strftime("%Y-%m-%d"): (v, v)}
        except Exception:
            continue
    raise RuntimeError("匯率 API 都抓不到")


def twse_index(_):
    out = {}
    for m in month_starts(9):
        j = json.loads(get(f"https://www.twse.com.tw/rwd/zh/afterTrading/FMTQIK?date={m:%Y%m%d}&response=json"))
        for r in j.get("data") or []:
            y, mo, dd = r[0].split("/")
            c = float(r[4].replace(",", ""))
            out[f"{int(y) + 1911}-{mo}-{dd}"] = (c, c)
        time.sleep(1)
    if len(out) < 20:
        raise RuntimeError("證交所指數資料太少")
    return out


def finmind(dataset, data_id, days=400):
    """FinMind 公開資料（不用帳號；每小時有次數限制，夠用）"""
    start = (date.today() - timedelta(days=days)).isoformat()
    j = json.loads(get(f"https://api.finmindtrade.com/api/v4/data?dataset={dataset}&data_id={urllib.parse.quote(data_id)}&start_date={start}"))
    rows = j.get("data") or []
    out = {}
    for r in rows:
        c = r.get("close", r.get("Close"))
        if c is None or float(c) <= 0:
            continue
        a = r.get("Adj_Close", c)
        out[r["date"][:10]] = (float(c), float(a or c))
    if len(out) < 20:
        raise RuntimeError(f"FinMind 資料太少（{j.get('msg', '')[:40]}）")
    return out


def finmind_tw(code):
    return finmind("TaiwanStockPrice", code)


def finmind_us(sym):
    return finmind("USStockPrice", sym)


def finmind_taiex(_):
    return finmind("TaiwanStockPrice", "TAIEX")


def cnbc(sym):
    """CNBC 報價：只有最新一天的正式收盤（收盤後才用），拿來補最新一天"""
    u = ("https://quote.cnbc.com/quote-html-webservice/restQuote/symbolType/symbol?symbols=" + urllib.parse.quote(sym)
         + "&requestMethod=itv&noform=1&partnerId=2&fund=1&exthrs=1&output=json&events=1")
    q = json.loads(get(u))["FormattedQuoteResult"]["FormattedQuote"][0]
    if q.get("curmktstatus") == "REG_MKT":
        raise RuntimeError("盤中，還沒收盤")
    d = q["last_time"][:10]
    c = float(str(q["last"]).replace(",", ""))
    return {d: (c, c)}


def twse_mis(code):
    """證交所即時行情（mis.twse.com.tw）：要先拿網站的 cookie；收盤後 z 就是收盤價，拿來補最新一天（週末、休市沒有資料）"""
    import http.cookiejar
    op = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))
    op.addheaders = list(UA.items()) + [("Referer", "https://mis.twse.com.tw/stock/index.jsp")]
    op.open("https://mis.twse.com.tw/stock/index.jsp", timeout=20).read()
    j = json.loads(op.open(f"https://mis.twse.com.tw/stock/api/getStockInfo.jsp?ex_ch=tse_{code.lower()}.tw&json=1&delay=0&_={int(time.time() * 1000)}", timeout=20).read())
    arr = j.get("msgArray") or []
    if not arr or "d" not in arr[0]:
        raise RuntimeError("沒有資料（週末或休市）")
    m = arr[0]
    if m.get("t", "") < "13:30:00":
        raise RuntimeError("還沒收盤")
    z = m.get("z") if m.get("z") not in (None, "-", "") else m.get("pz")
    d = m["d"]
    return {f"{d[:4]}-{d[4:6]}-{d[6:]}": (float(z), float(z))}


def yahoo_spark(sym):
    """Yahoo 另一個介面（spark）：跟 chart 不同伺服器路徑，chart 被擋時常常還能用；只有收盤價"""
    last = None
    for host in ("query2", "query1"):
        try:
            j = json.loads(get(f"https://{host}.finance.yahoo.com/v7/finance/spark?symbols={urllib.parse.quote(sym)}&range=6mo&interval=1d"))
            r = j["spark"]["result"][0]["response"][0]
            off = r["meta"].get("gmtoffset", 0)
            out = {}
            for t, c in zip(r["timestamp"], r["indicators"]["quote"][0]["close"]):
                if c is not None:
                    out[datetime.fromtimestamp(t + off, timezone.utc).strftime("%Y-%m-%d")] = (float(c), float(c))
            if len(out) >= 20:
                return out
            last = "資料太少"
        except Exception as e:
            last = e
    raise RuntimeError(f"Yahoo spark：{last}")


_TWSE_ALL = {}
def twse_openapi(code):
    """證交所 OpenAPI：最新一個交易日「全部股票」的收盤（一次抓、所有台股共用）"""
    if "rows" not in _TWSE_ALL:
        _TWSE_ALL["rows"] = {r["Code"]: r for r in json.loads(get("https://openapi.twse.com.tw/v1/exchangeReport/STOCK_DAY_ALL"))}
    r = _TWSE_ALL["rows"].get(code)
    if not r or not r.get("ClosingPrice"):
        raise RuntimeError("沒有這檔")
    d = r["Date"]; y = int(d[:-4]) + 1911
    c = float(r["ClosingPrice"].replace(",", ""))
    return {f"{y}-{d[-4:-2]}-{d[-2:]}": (c, c)}


_MI = {}
def twse_day(dt):
    """證交所「每日收盤行情」：指定日期的全部股票＋加權指數（補某一天漏掉的資料用）；休市回傳空的"""
    k = dt.strftime("%Y%m%d")
    if k not in _MI:
        j = json.loads(get(f"https://www.twse.com.tw/rwd/zh/afterTrading/MI_INDEX?date={k}&type=ALLBUT0999&response=json"))
        rows = {}
        if j.get("stat") == "OK":
            for t in j.get("tables") or []:
                f = t.get("fields") or []
                if "證券代號" in f and "收盤價" in f:
                    i = f.index("收盤價")
                    for r in t.get("data") or []:
                        try: rows[r[0]] = float(r[i].replace(",", ""))
                        except Exception: pass
                elif "指數" in f and "收盤指數" in f:
                    for r in t.get("data") or []:
                        if r[0] == "發行量加權股價指數":
                            try: rows["TWII"] = float(r[f.index("收盤指數")].replace(",", ""))
                            except Exception: pass
        _MI[k] = rows
        time.sleep(1)
    return _MI[k]


def yahoo_tw(code):
    """Yahoo 奇摩股市（台灣）的日線：跟美國 Yahoo 是不同伺服器"""
    txt = get(f"https://tw.quote.finance.yahoo.net/quote/q?type=ta&perd=d&mkt=10&sym={code}&v=1&callback=").decode("utf-8", "ignore")
    j = json.loads(txt[txt.index("{"):txt.rindex("}") + 1])
    out = {}
    for r in j.get("ta") or []:
        t = str(r["t"]); out[f"{t[:4]}-{t[4:6]}-{t[6:8]}"] = (float(r["c"]), float(r["c"]))
    if len(out) < 20:
        raise RuntimeError("Yahoo 台灣資料太少")
    return out


def cboe(sym):
    """Cboe 延遲報價：只有最新一天的收盤，拿來補最新一天"""
    j = json.loads(get(f"https://cdn.cboe.com/api/global/delayed_quotes/quotes/{sym}.json"))["data"]
    t = j.get("last_trade_time") or ""
    c = j.get("close") or j.get("current_price")
    if not t or not c:
        raise RuntimeError("沒有收盤價")
    if t[11:16] and t[11:16] < "16:00":
        raise RuntimeError("盤中，還沒收盤")
    return {t[:10]: (float(c), float(c))}


def fred_irx(_):
    """聯準會 FRED：美國 3 個月國庫券利率（DTB3），Yahoo ^IRX 抓不到時用"""
    txt = get("https://fred.stlouisfed.org/graph/fredgraph.csv?id=DTB3").decode()
    out = {}
    for row in list(csv.reader(io.StringIO(txt)))[1:]:
        try: out[row[0]] = (float(row[1]), float(row[1]))
        except Exception: pass
    if len(out) < 20:
        raise RuntimeError("FRED 資料太少")
    return out


def finmind_fx(_):
    start = (date.today() - timedelta(days=200)).isoformat()
    j = json.loads(get(f"https://api.finmindtrade.com/api/v4/data?dataset=TaiwanExchangeRate&data_id=USD&start_date={start}"))
    out = {}
    for r in j.get("data") or []:
        b, a = float(r.get("spot_buy") or 0), float(r.get("spot_sell") or 0)
        if 25 < b < 40 and 25 < a < 40:
            v = (a + b) / 2; out[r["date"][:10]] = (v, v)
    if not out:
        raise RuntimeError("FinMind 匯率沒有資料")
    return out


def expected_last(mkt):
    """依現在時間推估「最新一個收盤日」應該是哪天（不管國定假日；遇到假日只是多試幾個來源）"""
    if mkt == "TW":
        n = datetime.now(TW); d = n.date() if n.hour * 60 + n.minute >= 14 * 60 + 30 else n.date() - timedelta(days=1)
    elif mkt == "US":
        n = datetime.now(timezone(timedelta(hours=-5))); d = n.date() if n.hour >= 17 else n.date() - timedelta(days=1)
    else:
        return None
    while d.weekday() >= 5:
        d -= timedelta(days=1)
    return d.isoformat()


def load_cache():
    try:
        return json.load(open(CACHE))
    except Exception:
        return {}


def fetch_all():
    """每一個商品至少 3 個來源：依序試，第一個成功的為主；如果主來源最新日期比應有的舊，再用下一個來源補最新幾天"""
    cache = load_cache()
    status = {}
    SRCS = {}
    for k, (ysym, ssym, tcode, mkt) in SYMS.items():
        srcs = [("Yahoo", yahoo, ysym), ("Stooq", stooq, ssym), ("證交所", twse, tcode)]
        if mkt == "TW" and tcode:
            srcs += [("FinMind", finmind_tw, tcode), ("證交所 OpenAPI", twse_openapi, tcode), ("Yahoo 台灣", yahoo_tw, tcode),
                     ("Yahoo spark", yahoo_spark, ysym), ("證交所即時", twse_mis, tcode), ("CNBC", cnbc, tcode + "-TW")]
        if mkt == "US" and ssym:
            srcs += [("Nasdaq", nasdaq, k), ("FinMind", finmind_us, ysym), ("Yahoo spark", yahoo_spark, ysym), ("CNBC", cnbc, ysym), ("Cboe", cboe, ysym)]
        if k == "FX":
            srcs += [("FinMind", finmind_fx, k), ("台灣銀行", bot_fx, k), ("Yahoo spark", yahoo_spark, ysym), ("匯率 API", fx_api, k)]
        if k == "TWII":
            srcs += [("證交所", twse_index, k), ("FinMind", finmind_taiex, k), ("Yahoo spark", yahoo_spark, ysym)]
        if k == "IRX":
            srcs += [("Yahoo spark", yahoo_spark, ysym), ("FRED", fred_irx, k)]
        srcs = [x for x in srcs if x[2]]
        old = cache.get(k, {"d": [], "c": [], "a": []})
        merged = {d: (c, a) for d, c, a in zip(old["d"], old["c"], old["a"])}
        want = expected_last(mkt)
        used, errs = [], []
        for nm, fn, arg in srcs:
            if used and time.time() - T_START > BUDGET:
                errs.append(f"{nm}：時間到，沒試"); continue
            try:
                got = fn(arg)
            except Exception as e:
                errs.append(f"{nm}：{str(e)[:80]}")
                continue
            # 只有收盤價的來源沒有還原股價：用重疊日期的比例接回
            if nm != "Yahoo" and merged:
                common = [d for d in got if d in merged]
                if common:
                    d0 = common[-1]; ratio = merged[d0][1] / merged[d0][0]
                    got = {d: (c, c * ratio) for d, (c, _) in got.items()}
            if not used:
                merged.update(got)                                   # 主來源：全部採用
            else:
                merged.update({d: v for d, v in got.items() if d not in merged})   # 備用：只補缺的日子
            used.append(nm)
            last = max(merged) if merged else ""
            if (not want or last >= want) and (len(merged) >= 300 or len(used) >= 4):   # 歷史太短（例如新加的商品、Yahoo 沒抓到）就再用下一個來源補長
                break
        ds = sorted(merged)[-1400:]
        cache[k] = {"d": ds, "c": [round(merged[d][0], 4) for d in ds], "a": [round(merged[d][1], 4) for d in ds]}   # 4 位小數：檔案小一半
        SRCS[k] = srcs
        status[k] = {"ok": bool(used), "src": "＋".join(used) if used else None, "srcs": [x[0] for x in srcs], "last": ds[-1] if ds else None,
                     "err": errs if not used else [], "mkt": mkt}
        time.sleep(1.5)
    try:
        backfill(cache, status, SRCS)
    except Exception as e:
        print("回補失敗", e, file=sys.stderr)
    for k, lev in (("00631L", 2), ("0050", 1)):
        try:
            sp = split_guard(cache, k, lev)
            if sp:
                status[k]["splits"] = sp
        except Exception as e:
            print("split_guard", k, e, file=sys.stderr)
    json.dump(cache, open(CACHE, "w"), separators=(",", ":"))
    return cache, status


def backfill(cache, status, SRCS, days=90):
    """回補：同市場別的商品有、這檔沒有的交易日（最近 90 天）→ 台股用證交所「每日收盤行情」逐日補；美股、匯率用還沒用過的來源補"""
    for mkt, peers in PEERS.items():
        U = set()
        for p in peers:
            U |= set((cache.get(p) or {"d": []})["d"][-(days + 10):])
        U = sorted(U)[-days:]
        for k in [x for x in SYMS if SYMS[x][3] == mkt]:
            o = cache.get(k)
            if not o or not o["d"]:
                continue
            have = set(o["d"])
            miss = [d for d in U if d >= o["d"][0] and d not in have and d not in NO_TRADE.get(k, ())]
            if not miss:
                continue
            merged = {d: (c, a) for d, c, a in zip(o["d"], o["c"], o["a"])}
            got_any = []
            for d in miss:
                if time.time() - T_START > BUDGET + 120:
                    break
                v = None
                if mkt == "TW":
                    try:
                        v = twse_day(date.fromisoformat(d)).get(SYMS[k][2] or k)
                    except Exception as e:
                        print("回補", k, d, e, file=sys.stderr)
                if v:
                    prev = max([x for x in merged if x < d], default=None)
                    ratio = merged[prev][1] / merged[prev][0] if prev else 1
                    merged[d] = (v, v * ratio); got_any.append(d)
            left = [d for d in miss if d not in merged]
            if left:   # 還缺：把這檔其他來源再試一次，只補缺的日子
                for nm, fn, arg in SRCS.get(k, []):
                    if not left or time.time() - T_START > BUDGET + 120:
                        break
                    try:
                        g = fn(arg)
                    except Exception:
                        continue
                    for d in list(left):
                        if d in g:
                            prev = max([x for x in merged if x < d], default=None)
                            ratio = merged[prev][1] / merged[prev][0] if prev else 1
                            merged[d] = (g[d][0], g[d][0] * ratio); got_any.append(d); left.remove(d)
            if got_any:
                ds = sorted(merged)[-1400:]
                cache[k] = {"d": ds, "c": [round(merged[d][0], 4) for d in ds], "a": [round(merged[d][1], 4) for d in ds]}
                status[k]["last"] = ds[-1]
                status[k]["filled"] = sorted(got_any)
                status[k]["src"] = (status[k].get("src") or "") + "＋回補"
            print(f"回補 {k}：缺 {len(miss)} 天，補到 {len(got_any)} 天" + (f"，還缺 {left}" if left else ""), flush=True)


def split_guard(cache, k, lev):
    """分割保護：00631L、0050 某天漲跌跟加權指數（×槓桿）差太多（例如 1 拆 22 會變成 −95%），就當作分割，把之前的價格等比例調整。
    台股 ETF 單日漲跌最多 ±10%（00631L ±20%），所以差超過 40% 一定是分割或資料錯誤。"""
    s, ix = cache.get(k), cache.get("TWII")
    if not s or not ix or len(s["d"]) < 2:
        return []
    tw = dict(zip(ix["d"], ix["c"]))
    d, c, a = s["d"], s["c"][:], s["a"][:]
    found = []
    for i in range(1, len(d)):
        r = c[i] / c[i - 1] - 1
        rt = (tw[d[i]] / tw[d[i - 1]] - 1) if d[i] in tw and d[i - 1] in tw else 0.0
        R = (1 + r) / (1 + lev * rt)
        if R < 0.6 or R > 1.6:
            for j in range(i):
                c[j] = round(c[j] * R, 4); a[j] = round(a[j] * R, 4)
            found.append({"date": d[i], "ratio": round(1 / R, 3)})
    s["c"], s["a"] = c, a
    return found


# ---------------- 訊號（跟 20 年回測同一套） ----------------
def signal(kind, c, n=None):
    c = np.asarray(c, float); L = len(c)
    if kind == "hold":
        return np.ones(L)
    def roll_mean(w):
        out = np.full(L, np.nan); cs = np.cumsum(np.insert(c, 0, 0))
        out[w - 1:] = (cs[w:] - cs[:-w]) / w
        return out
    if kind == "trend":
        ma = roll_mean(n)
        return np.where(np.isnan(ma), 0.0, (c > ma).astype(float))
    ma20 = roll_mean(20)
    hi60 = np.array([c[max(0, i - 59):i + 1].max() for i in range(L)])
    el = c > np.nan_to_num(ma20, nan=np.inf)
    xl = c / hi60 - 1 < -0.15
    st, out = 0, np.zeros(L)
    for i in range(L):
        if st and xl[i]:
            st = 0
        elif not st and el[i]:
            st = 1
        out[i] = 0.5 if (xl[i] and el[i]) else float(st)
    return out


twii_last = None


def levels(j, c):
    """最新收盤的觸發價和距離"""
    sp = PART[j]; c = np.asarray(c, float); x = float(c[-1])
    if sp["kind"] == "hold":
        return {"c": x}
    if sp["kind"] == "trend":
        ma = float(c[-sp["n"]:].mean())
        return {"c": x, "ma": ma, "gap": x / ma - 1}
    ma20 = float(c[-20:].mean()); hi60 = float(c[-60:].max())
    out = {"c": x, "ma20": ma20, "hi60": hi60, "stop": hi60 * 0.85, "dd": x / hi60 - 1, "gap20": x / ma20 - 1,
           "ma20_next": float(c[-19:].mean()), "stop_next": float(c[-59:].max()) * 0.85}   # 明天的觸發價（20 日線會含明天那天）
    if twii_last:
        tx = twii_last[1]
        eq = lambda trig: tx * (1 + (trig / x - 1) / 2)                     # 00631L ≈ 2 倍日報酬 → 換算成加權指數點數（參考用）
        out["twii"] = {"date": twii_last[0], "c": tx, "ma20": eq(out["ma20_next"]), "stop": eq(out["stop_next"])}
    return out


def why(j, lv, e):
    sp = PART[j]
    if sp["kind"] == "hold":
        return "長期持有，不看訊號；每月第一個交易日偏離目標超過 15% 才調回"
    if sp["kind"] == "trend":
        sym = {"TWII": "加權指數", "QQQ": "QQQ", "SOXX": "SOXX"}[sp["sig"]]
        return (f"{sym} 收 {lv['c']:,.2f}，{sp['n']} 日線 {lv['ma']:,.2f}（{lv['gap'] * 100:+.1f}%）→ "
                + (f"持有中；哪天收盤跌破 {sp['n']} 日線（約 {lv['ma']:,.2f}）就出場" if e > 0 else f"空手；哪天收盤站上 {sp['n']} 日線（約 {lv['ma']:,.2f}）就進場"))
    return (f"00631L 收 {lv['c']:,.2f}，20 日線 {lv['ma20']:,.2f}，60 日高 {lv['hi60']:,.2f}（離高點 {lv['dd'] * 100:+.1f}%）→ "
            + ({1: f"全倉；收盤跌到 {lv['stop']:,.2f}（60 日高 −15%）以下就減碼／出場",
                0.5: f"半倉：離高點超過 −15% 但還在 20 日線上；收盤跌破 20 日線（約 {lv['ma20']:,.2f}）就全部出場"}.get(e)
               or f"空手；哪天收盤站上 20 日線（約 {lv['ma20']:,.2f}）就進場"))


def series(cache, k, use="a"):
    s = cache.get(k) or {"d": [], "c": [], "a": []}
    return dict(zip(s["d"], s[use]))


def sim(cache, key, nm, desc, W):
    global twii_last
    tx = cache.get("TWII") or {}
    twii_last = (tx["d"][-1], tx["c"][-1]) if tx.get("d") else None
    """紙上模擬（本金＝1）：每天收盤算訊號、隔天照新部位；每月第一個交易日偏離超過門檻就調回比例"""
    L = sum(W.values())
    need = sorted({PART[j]["asset"] for j in W} | {PART[j].get("sig") for j in W if PART[j].get("sig")})
    if any(len(cache.get(a, {}).get("d") or []) < 260 for a in need) or not cache.get("FX", {}).get("d"):
        return None
    A = {a: series(cache, a) for a in need}
    C = {a: series(cache, a, "c") for a in need}
    start = max(min(A[a]) for a in need)
    days = sorted(d for d in set().union(*[set(A[a]) for a in need]) if d >= start)
    def ff(m):
        out, last = [], None
        for d in days:
            last = m.get(d, last); out.append(last)
        return np.array([np.nan if v is None else v for v in out], float)
    PXa = {a: ff(A[a]) for a in need}
    fx = ff(series(cache, "FX", "c")); fx = np.where(np.isnan(fx), np.nanmean(fx), fx)
    irx = ff(series(cache, "IRX", "c")); irx = np.where(np.isnan(irx), 4.0, irx)
    rfd = irx / 100 / 252
    n = len(days)
    # 訊號：每個商品用自己的交易日算（台股收盤後就能更新，不用等美股），再對齊到共同日期
    SIG, LV, CH = {}, {}, {}
    for j in W:
        sp = PART[j]; base = sp.get("sig") or sp["asset"]
        own_d = cache[base]["d"]; own_c = cache[base]["c"]
        s = signal(sp["kind"], own_c, sp.get("n"))
        m = dict(zip(own_d, s))
        SIG[j] = np.nan_to_num(ff(m), nan=0.0)
        LV[j] = levels(j, own_c) | {"date": own_d[-1], "hist": [round(x, 4) for x in own_c[-205:]] if sp["kind"] != "hold" else [], "hist_d": own_d[-205:] if sp["kind"] != "hold" else []}
        # 最近一次訊號改變
        ch = None
        for i in range(len(s) - 1, 0, -1):
            if s[i] != s[i - 1]:
                ch = {"date": own_d[i], "from": float(s[i - 1]), "to": float(s[i])}; break
        CH[j] = {"last": ch, "state": float(s[-1]), "prev": float(s[-2]) if len(s) > 1 else float(s[-1]), "date": own_d[-1]}
    i0 = 210
    if n < i0 + 5:
        return None
    bank = 0.012 / 252
    V = {j: w for j, w in W.items()}; debt = L - 1
    E_ = {j: SIG[j][i0] for j in W}
    moves, eq = [], [[days[i0], 1.0]]
    prev_m = days[i0][5:7]
    for i in range(i0 + 1, n):
        fxr = fx[i] / fx[i - 1] - 1
        for j in W:
            sp = PART[j]; a = sp["asset"]
            rr = PXa[a][i] / PXa[a][i - 1] - 1
            if sp.get("lev"):
                rr *= sp["lev"]
            cash = bank if sp["ccy"] == "TWD" else rfd[i]
            e = E_[j]
            r_s = e * rr + (1 - e) * cash
            if sp["ccy"] == "USD":
                r_s = (1 + r_s) * (1 + fxr) - 1
            V[j] *= 1 + r_s
        if debt > 0:
            it = debt * (rfd[i] + 0.005 / 252)
            for j, w in W.items():
                V[j] -= it * w / L
        tot = sum(V.values()) - debt
        m = days[i][5:7]
        if m != prev_m:
            if any(abs(V[j] - tot * w) > PART[j]["band"] * tot * w for j, w in W.items()):
                for j, w in W.items():
                    V[j] -= abs(tot * w - V[j]) * max(E_[j], 0.2) * PART[j]["cost"]
                tot = sum(V.values()) - debt
                moves.append({"d": days[i], "j": "ALL", "t": "月初調回目標比例"})
                for j, w in W.items():
                    V[j] = tot * w
                debt = tot * (L - 1)
        prev_m = m
        for j in W:
            e0, e1 = E_[j], SIG[j][i]
            if e1 == e0:
                continue
            V[j] -= V[j] * abs(e1 - e0) * PART[j]["cost"]
            moves.append({"d": days[i], "j": j, "from": float(e0), "to": float(e1)})
            E_[j] = e1
        eq.append([days[i], round(sum(V.values()) - debt, 5)])
    tot = sum(V.values()) - debt
    vals = np.array([x[1] for x in eq])
    sleeves = []
    for j, w in W.items():
        sp = PART[j]
        tr = sp["trade"]
        raw = cache.get(tr, {}).get("c") or [None]
        sleeves.append({"key": j, "name": sp["name"], "kind": sp["kind"], "w": w, "band": sp["band"], "acct": sp["acct"], "ccy": sp["ccy"],
                        "asset": sp["asset"], "trade": tr, "trade_px": raw[-1], "trade_date": (cache.get(tr, {}).get("d") or [None])[-1],
                        "sig_sym": sp.get("sig") or sp["asset"], "n": sp.get("n"),
                        "state": CH[j]["state"], "prev": CH[j]["prev"], "sig_date": CH[j]["date"], "last_change": CH[j]["last"],
                        "lv": LV[j], "why": why(j, LV[j], CH[j]["state"]),
                        "cur_w": V[j] / tot, "drift": V[j] / (tot * w) - 1})
    yrs = max((datetime.fromisoformat(days[-1]) - datetime.fromisoformat(days[i0])).days / 365.25, 0.01)
    # 年度報酬（紙上）
    ys = {}
    for d, v in eq:
        ys.setdefault(d[:4], [v, v]); ys[d[:4]][1] = v
    yl, pv = [], None
    for y in sorted(ys):
        a, b = ys[y]
        yl.append([int(y), round(b / (pv if pv else a) - 1, 4)]); pv = b
    return {"key": key, "name": nm, "desc": desc, "lev": L, "start": days[i0], "end": days[-1], "total": tot,
            "cagr": tot ** (1 / yrs) - 1, "mdd": float((1 - vals / np.maximum.accumulate(vals)).max()), "dd": float(1 - vals[-1] / vals.max()),
            "sleeves": sleeves, "moves": moves[-80:], "years": yl,
            "eq": [[d, v] for d, v in eq[::2]] + ([eq[-1]] if len(eq) % 2 == 0 else [])}


def crypto_check():
    """RB-4／AX-10b 的幣策略要機器人才能算；這裡只確認抓不抓得到幣價"""
    for url in ("https://data-api.binance.vision/api/v3/ticker/price?symbol=BTCUSDT",
                "https://api.exchange.coinbase.com/products/BTC-USD/ticker"):
        try:
            j = json.loads(get(url, 15))
            return {"ok": True, "btc": float(j.get("price")), "src": url.split("/")[2]}
        except Exception:
            continue
    return {"ok": False}


SITE = "https://venus52mom-lab.github.io/News-learn/tmg/"
NOTIFIED = os.path.join(DATA, "notified.json")
SHORT = {"TSMCh": "台積電", "TW50h": "00631L", "TQQQ200": "TQQQ", "GOLD": "黃金 GLDM", "QQQh": "QQQ", "T50h": "0050"}
STN = {1.0: "持有", 0.5: "半倉", 0.0: "空手"}


def telegram(msgs):
    """有設定 TG_TOKEN、TG_CHAT（GitHub Secrets）才會發；同一件事只發一次"""
    tok, chat = os.environ.get("TG_TOKEN"), os.environ.get("TG_CHAT")
    try:
        sent = json.load(open(NOTIFIED))
    except Exception:
        sent = {}
    new = [(i, m) for i, m in msgs if i not in sent]
    if not tok or not chat or not new:
        return
    text = "\n\n".join(m for _, m in new) + f"\n\n控制台：{SITE}"
    try:
        data = urllib.parse.urlencode({"chat_id": chat, "text": text, "disable_web_page_preview": "true"}).encode()
        urllib.request.urlopen(urllib.request.Request(f"https://api.telegram.org/bot{tok}/sendMessage", data=data), timeout=20)
        now = int(time.time())
        for i, _ in new:
            sent[i] = now
        sent = {k: v for k, v in sent.items() if now - v < 120 * 86400}
        json.dump(sent, open(NOTIFIED, "w"))
    except Exception as e:
        print("Telegram 發送失敗：", e, file=sys.stderr)


def year_returns(b):
    """主角每年報酬：2006 起的回測月線（static.json 的 jk）接上每天的紙上模擬，所以去年、今年都有完整的一年"""
    try:
        st = json.load(open(os.path.join(os.path.dirname(OUT), "static.json")))
        p = next(x for x in st["pools"] if x["key"] == "jk")
        pts = [(m, v) for m, v in zip(st["months"], p["eq"]) if v is not None]
    except Exception:
        pts = []
    eq = b.get("eq") or []
    if pts and eq:
        m_last, v_last = pts[-1]
        end = st.get("end") or (m_last + "-31")                    # 回測月線的最後一個點＝這一天的收盤
        base = next((v for d, v in reversed(eq) if d <= end), None) # 紙上模擬在同一天的值，用來接起來（跟網頁一樣）
        if base:
            cur = {}
            for d, v in eq:
                if d[:7] > m_last: cur[d[:7]] = v_last * v / base
            pts += sorted(cur.items())
    ye = {}
    for m, v in pts: ye[int(m[:4])] = v
    ys = sorted(ye); return {y: ye[y] / ye[ys[i - 1]] - 1 for i, y in enumerate(ys) if i}


def alerts(out):
    b = next((c for c in out["combos"] if c.get("key") == MAIN and not c.get("error")), None)
    msgs = []
    today = datetime.now(TW).date()
    if not b:
        return [(f"err:{today}", f"⚠ {dict((c[0], c[1]) for c in COMBOS)[MAIN]}今天算不出來（資料不足），請到元大 App 自己看收盤價。")]
    for sl in b["sleeves"]:
        lc, lv = sl.get("last_change"), sl["lv"]
        if sl["kind"] != "hold" and lc and lc["date"] == sl["sig_date"]:
            when = "下一個台股交易日 9:00 開盤" if sl["key"] == "TW50h" else "下一個美股交易日開盤（台灣晚上）"
            to = lc["to"]
            act = "全部賣出" if to == 0 else ("買進（全倉）" if to == 1 and lc["from"] == 0 else ("買進一半" if lc["from"] == 0 else ("賣掉一半" if to == 0.5 else "加碼到全倉")))
            msgs.append((f"sig:{sl['key']}:{lc['date']}:{to}",
                         f"🔔 {b['name']}訊號：{SHORT[sl['key']]} {STN[lc['from']]} → {STN[to]}\n{lc['date']} 收盤：{sl['why']}\n👉 {when}：{act} {sl['trade']}（金額看控制台總覽）"))
        if sl["kind"] == "trend" and abs(lv["gap"]) < 0.02:
            msgs.append((f"near:{sl['key']}:{sl['sig_date']}", f"⏳ 接近訊號：QQQ 收 {lv['c']:,.2f}，200 日線 {lv['ma']:,.2f}（{lv['gap'] * 100:+.1f}%）。"))
        if sl["kind"] == "tw50":
            e = sl["state"]
            if (e == 0.5 and lv["gap20"] < 0.02) or (e == 0 and lv["gap20"] > -0.02) or (e == 1 and lv["dd"] < -0.12):
                msgs.append((f"near:{sl['key']}:{sl['sig_date']}", f"⏳ 接近訊號：00631L 收 {lv['c']:,.2f}，20 日線 {lv['ma20']:,.2f}（{lv['gap20'] * 100:+.1f}%），離 60 日高 {lv['dd'] * 100:+.1f}%。"))
    bad = []
    for k in ["FX"] + sorted({PART[s_["key"]]["trade"] for s_ in b["sleeves"]} - {"TWII"}):
        st = out["status"].get(k) or {}
        if not st.get("ok") or not st.get("last") or (today - date.fromisoformat(st["last"])).days > 4:
            bad.append(f"{k}（最後 {st.get('last') or '無'}）")
    for key in [s_["key"] for s_ in b["sleeves"]]:
        for it in (out.get("data") or {}).get(key, []):
            if it["sym"] == "GLD":
                continue
            if it["miss"]:
                msgs.append((f"miss:{it['sym']}:{it['miss'][-1]}", f"⚠ {it['sym']} 漏了 {len(it['miss'])} 天的資料：{'、'.join(it['miss'][-5:])}。請到控制台「主角」頁的「手動補資料」補上收盤價。"))
            if it["behind"]:
                bad.append(f"{it['sym']}（落後，只到 {it['last']}）")
    if bad:
        msgs.append((f"stale:{today}", "⚠ 這些價格沒抓到或太舊：" + "、".join(bad) + "。請到元大 App 看收盤價，填到控制台「主角」頁重算。"))
    if today.weekday() < 5 and today.day <= 3:
        msgs.append((f"rebal:{today:%Y-%m}", f"📅 月初：到控制台總覽看{b['name']}的部位有沒有偏離門檻（00631L 8%、其他 15%），有才調。"))
    # 好年／壞年（看實績提領）：用主角照規則的紙上模擬報酬判斷
    yr = year_returns(b)
    def ytype(g):
        if g >= .20: return "好年", .0625
        if g >= 0: return "普通年", .05
        if g >= -.15: return "壞年", .0375
        return "很差的年", .025
    rule = "（規則：去年賺 ≥ 20% 好年領年初資產 6.25%；0～20% 普通年 5%；虧 0～15% 壞年 3.75%；虧超過 15% 很差的年 2.5%；年初資產低於本金 80% 就停領）"
    full = lambda y: y in yr
    if today.weekday() < 5 and today.day <= 3:
        if today.month == 1:
            ly = today.year - 1
            if ly in yr and full(ly):
                t, r = ytype(yr[ly])
                msgs.append((f"jan:{today:%Y}", f"💰 一月是領錢月：{ly} 年{b['name']}（照規則的回測＋紙上模擬）報酬 {yr[ly] * 100:+.1f}% → {today.year} 年是【{t}】，今年領「今年初資產」的 {r * 100:.2f}%（年初 1,000 萬 → 每月約 {1e7 * r / 12:,.0f} 元）。{rule} 用你自己帳戶的報酬算：控制台「提領」頁。"))
            else:
                msgs.append((f"jan:{today:%Y}", "💰 一月是領錢月：到控制台「提領」頁看今年可以領多少、從哪一個部位拿（紙上模擬還沒有完整的去年報酬，請用自己的帳戶算）。"))
        if today.month == 12 and today.year in yr:
            t, r = ytype(yr[today.year])
            msgs.append((f"dec:{today:%Y}", f"📊 年底預告：{today.year} 年到目前{b['name']}（照規則的回測＋紙上模擬）{yr[today.year] * 100:+.1f}%。如果年底還是這樣，{today.year + 1} 年 1 月會是【{t}】（領年初資產的 {r * 100:.2f}%）。"))
    if today.month >= 9 and today.year in yr and full(today.year):
        t, r = ytype(yr[today.year])
        msgs.append((f"ytd:{today.year}:{t}", f"📈 今年到目前{b['name']}（照規則的回測＋紙上模擬）{yr[today.year] * 100:+.1f}%，落在【{t}】的範圍。如果年底還是這樣，明年 1 月領年初資產的 {r * 100:.2f}%。{rule}"))
    return msgs


def probe_sources():
    """每次都用很小的請求測一下每個備用來源還活著，網站「說明」頁會顯示；真的要用時才不會臨時發現壞了"""
    y = (datetime.now(timezone.utc).date() - timedelta(days=2)).isoformat()
    tests = [
        ("Yahoo", lambda: yahoo("QQQ")),
        ("Stooq", lambda: stooq("qqq.us")),
        ("Nasdaq", lambda: nasdaq("QQQ")),
        ("FinMind 美股", lambda: finmind("USStockPrice", "QQQ", 60)),
        ("證交所", lambda: twse("00631L")),
        ("FinMind 台股", lambda: finmind("TaiwanStockPrice", "00631L", 60)),
        ("證交所即時", lambda: twse_mis("00631L") if datetime.now(TW).weekday() < 5 else "週末不測"),
        ("CNBC", lambda: json.loads(get("https://quote.cnbc.com/quote-html-webservice/restQuote/symbolType/symbol?symbols=QQQ&requestMethod=itv&noform=1&partnerId=2&fund=1&exthrs=1&output=json&events=1"))["FormattedQuoteResult"]["FormattedQuote"][0]["last"]),
        ("FinMind 匯率", lambda: finmind_fx(0)),
        ("台灣銀行匯率", lambda: bot_fx(0)),
        ("匯率 API", lambda: fx_api(0)),
        ("幣安 API", lambda: get("https://data-api.binance.vision/api/v3/klines?symbol=BTCUSDT&interval=5m&limit=2")),
        ("幣安檔案庫", lambda: get(f"https://data.binance.vision/data/spot/daily/klines/BTCUSDT/5m/BTCUSDT-5m-{y}.zip")),
        ("OKX", lambda: json.loads(get("https://www.okx.com/api/v5/market/history-candles?instId=BTC-USDT&bar=5m&limit=2"))["data"][0]),
        ("Coinbase", lambda: json.loads(get("https://api.exchange.coinbase.com/products/BTC-USD/candles?granularity=300"))[0]),
    ]
    out = {}
    for nm, fn in tests:
        try:
            fn(); out[nm] = {"ok": True}
        except Exception as e:
            out[nm] = {"ok": False, "err": str(e)[:100]}
    return out


PEERS = {"TW": ["00631L", "0050", "2330", "TWII"], "US": ["QQQ", "TQQQ", "SOXX", "SOXL", "GLD", "GLDM", "DIA", "UDOW", "QLD"]}


def data_check(cache, status, k, window=260):
    """跟同市場其他商品比對：別人有、它沒有的交易日＝漏掉；所有來源都沒有的平日＝多半休市（列出最近 30 天的給你確認）"""
    st = status.get(k) or {}
    own = cache.get(k) or {"d": []}
    ds = set(own["d"])
    mkt = SYMS[k][3]
    peers = PEERS.get(mkt, [])
    U = set()
    for p in peers:
        U |= set((cache.get(p) or {"d": []})["d"][-(window + 40):])
    U = sorted(U)
    lo = U[-window] if len(U) >= window else (U[0] if U else "9999")
    first = own["d"][0] if own["d"] else "9999"
    miss = [d for d in U if d >= lo and d >= first and d not in ds and d not in NO_TRADE.get(k, ())]
    peer_last = U[-1] if U else None
    maybe = []
    if mkt in ("TW", "US") and U:
        start = (date.fromisoformat(U[-1]) - timedelta(days=30))
        for a, b in zip(U, U[1:]):
            da, db = date.fromisoformat(a), date.fromisoformat(b)
            for i in range(1, (db - da).days):
                x = da + timedelta(days=i)
                if x.weekday() < 5 and x >= start:
                    maybe.append(x.isoformat())
    return {"sym": k, "src": st.get("src"), "srcs": st.get("srcs") or [], "ok": bool(st.get("ok")), "last": own["d"][-1] if own["d"] else None,
            "peer_last": peer_last, "behind": bool(peer_last and own["d"] and own["d"][-1] < peer_last),
            "miss": miss[-30:], "maybe": maybe, "err": st.get("err") or []}


def main():
    cache, status = fetch_all()
    now = datetime.now(TW)
    out = {"made": now.strftime("%Y-%m-%d %H:%M"), "made_ts": int(now.timestamp()), "status": status, "fx": None, "combos": [], "crypto": None, "px": {}, "tg": bool(os.environ.get("TG_TOKEN") and os.environ.get("TG_CHAT"))}
    try:
        out["crypto"] = crypto_check()
    except Exception as e:
        print("crypto_check", e, file=sys.stderr)
    fxs = cache.get("FX", {}).get("c") or []
    out["fx"] = fxs[-1] if fxs else None
    for k in ("00631L", "0050", "2330", "0056", "TQQQ", "GLDM", "GLD", "QQQ", "TWII", "SOXL"):
        s = cache.get(k)
        if s and s["d"]:
            out["px"][k] = {"c": s["c"][-1], "d": s["d"][-1], "chg": s["c"][-1] / s["c"][-2] - 1 if len(s["c"]) > 1 else 0}
    for key, nm, desc, W in COMBOS:
        try:
            r = sim(cache, key, nm, desc, W)
        except Exception as e:
            r = None; print("sim", key, e, file=sys.stderr)
        out["combos"].append(r or {"key": key, "name": nm, "desc": desc, "error": "資料不足，算不出來"})
    try:
        out["health"] = probe_sources()
    except Exception as e:
        out["health"] = {}
    def safe_check(k):
        try:
            return data_check(cache, status, k)
        except Exception as e:   # 檢查本身出錯也不要讓整個更新停掉
            print("data_check", k, e, file=sys.stderr)
            st = status.get(k) or {}
            return {"sym": k, "src": st.get("src"), "srcs": [], "ok": bool(st.get("ok")), "last": st.get("last"), "peer_last": None, "behind": False, "miss": [], "maybe": [], "err": [f"檢查出錯：{e}"]}
    data_check_ = safe_check
    out["data"] = {
        "TW50h": [("訊號＋下單", data_check_("00631L")), ("0050 暫放", data_check_("0050"))],
        "TQQQ200": [("訊號（QQQ）", data_check_("QQQ")), ("下單價格", data_check_("TQQQ")), ("匯率", data_check_("FX"))],
        "GOLD": [("下單價格（GLDM）", data_check_("GLDM")), ("紙上模擬用（GLD）", data_check_("GLD")), ("匯率", data_check_("FX"))],
        "QQQh": [("下單價格（QQQ）", data_check_("QQQ")), ("匯率", data_check_("FX"))],
        "T50h": [("下單價格（0050）", data_check_("0050"))],
        "TSMCh": [("下單價格（台積電 2330）", data_check_("2330"))],
        "OTHER": [("美元現金利率（只影響紙上模擬）", data_check_("IRX"))],
    }
    out["data"] = {k: [{"role": r, **v} for r, v in L] for k, L in out["data"].items()}
    # 比較圖：0050、0056 還原價（含配息），最近 400 天
    out["bench"] = {}
    try:
        for k in ("00631L", "0050", "0056", "QQQ", "TQQQ", "2330"):
            s_ = cache.get(k) or {}
            if s_.get("d"):
                out["bench"][k] = [[d, round(a, 4)] for d, a in zip(s_["d"][-400:], s_["a"][-400:])]
    except Exception as e:
        print("bench", e, file=sys.stderr)
    json.dump(out, open(OUT, "w"), ensure_ascii=False, separators=(",", ":"))
    print(f"抓資料共 {time.time() - T_START:.0f} 秒；連不上的網站：{ {h: n for h, n in HOST_FAIL.items() if n} or '無'}")
    for k, v in status.items():
        print(f"  {k:7s} 最新 {v.get('last')}  來源 {v.get('src')}" + (f"  回補 {v['filled']}" if v.get("filled") else ""))
    try:
        telegram(alerts(out))
    except Exception as e:
        print("通知失敗", e, file=sys.stderr)
    bad = [k for k, v in status.items() if not v["ok"]]
    print("完成", out["made"], "抓不到：", bad or "無")


if __name__ == "__main__":
    main()
