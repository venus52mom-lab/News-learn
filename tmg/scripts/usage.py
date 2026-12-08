"""GitHub 用量：儲存庫大小、這個月自動更新跑了幾次／幾分鐘、快取用量、資料檔大小 → data/usage.json（每天留一筆，算成長速度）"""
import json, os, gzip, datetime as dt, urllib.request
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "data", "usage.json")
REPO = os.environ.get("GITHUB_REPOSITORY", "venus52mom-lab/News-learn")
TOKEN = os.environ.get("GH_TOKEN", "")

def api(path):
    req = urllib.request.Request("https://api.github.com/" + path, headers={"Accept": "application/vnd.github+json", "User-Agent": "tmg-usage", **({"Authorization": "Bearer " + TOKEN} if TOKEN else {})})
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.load(r)

def main():
    now = dt.datetime.now(dt.timezone.utc); tw = now + dt.timedelta(hours=8)
    try:
        old = json.load(open(OUT))
    except Exception:
        old = {"hist": []}
    u = {"made": tw.strftime("%Y-%m-%d %H:%M"), "repo": REPO}
    try:
        r = api(f"repos/{REPO}"); u["repo_kb"] = r.get("size"); u["public"] = not r.get("private")
    except Exception as e:
        u["repo_err"] = str(e)[:120]
    try:                                   # 這個月的自動更新次數和分鐘（公開儲存庫不收費，只是給你看）
        since = tw.strftime("%Y-%m-01"); runs, page = [], 1
        while page <= 10:
            j = api(f"repos/{REPO}/actions/runs?created=>={since}&per_page=100&page={page}")
            runs += j.get("workflow_runs", [])
            if len(j.get("workflow_runs", [])) < 100: break
            page += 1
        mins = 0.0
        for x in runs:
            a, b = x.get("run_started_at"), x.get("updated_at")
            if a and b:
                mins += max(0, (dt.datetime.fromisoformat(b.replace("Z", "+00:00")) - dt.datetime.fromisoformat(a.replace("Z", "+00:00"))).total_seconds()) / 60
        u["month"] = since[:7]; u["runs"] = len(runs); u["minutes"] = round(mins, 1)
        u["fail"] = sum(1 for x in runs if x.get("conclusion") == "failure")
    except Exception as e:
        u["runs_err"] = str(e)[:120]
    try:
        c = api(f"repos/{REPO}/actions/cache/usage"); u["cache_mb"] = round(c.get("active_caches_size_in_bytes", 0) / 1048576, 1)
    except Exception as e:
        u["cache_err"] = str(e)[:120]
    files = {}
    for f in sorted(os.listdir(os.path.join(ROOT, "data"))):
        p = os.path.join(ROOT, "data", f)
        if f.endswith(".json"):
            b = open(p, "rb").read(); files[f] = {"kb": round(len(b) / 1024, 1), "gz_kb": round(len(gzip.compress(b)) / 1024, 1)}
    for f in ("index.html", "app.js", "app.css"):
        b = open(os.path.join(ROOT, f), "rb").read(); files[f] = {"kb": round(len(b) / 1024, 1), "gz_kb": round(len(gzip.compress(b)) / 1024, 1)}
    u["files"] = files
    hist = [h for h in old.get("hist", []) if h.get("d") != tw.strftime("%Y-%m-%d")]
    if u.get("repo_kb") is not None:
        hist.append({"d": tw.strftime("%Y-%m-%d"), "kb": u["repo_kb"]})
    u["hist"] = hist[-400:]
    json.dump(u, open(OUT, "w"), ensure_ascii=False, separators=(",", ":"))
    print("usage", {k: v for k, v in u.items() if k not in ("files", "hist")})

if __name__ == "__main__":
    main()
