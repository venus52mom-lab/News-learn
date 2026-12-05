#!/usr/bin/env python3
"""用 GitHub Secrets 的 RB_KEY 把加密的幣策略（rb_strat.py.enc）解開成 rb_strat.py（只在 GitHub Actions 執行時存在，不會放進 git）"""
import os, sys
from cryptography.fernet import Fernet
here = os.path.dirname(os.path.abspath(__file__))
key = os.environ.get("RB_KEY", "").strip()
if not key:
    print("沒有設定 RB_KEY：RB-4、AX-10b 每日追蹤先跳過"); sys.exit(0)
try:
    src = Fernet(key.encode()).decrypt(open(os.path.join(here, "rb_strat.py.enc"), "rb").read())
except Exception as e:
    print("RB_KEY 不對，解不開：", type(e).__name__); sys.exit(0)
open(os.path.join(here, "rb_strat.py"), "wb").write(src)
print("幣策略已解開")
