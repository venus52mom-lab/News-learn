# 機票最低價（個人用 iPhone App）

網址：https://venus52mom-lab.github.io/News-learn/flights/

輸入出發地和目的地，每天第一次打開時自動查連續幾個出發日的最低票價（台幣、1 位成人），畫成折線圖。

- 票價來源：Google 航班，透過 SerpApi（免費方案每月 250 次；每個出發日用 1 次）
- 網頁不能直接連 SerpApi，所以經過自己的 Cloudflare 轉接站，跟 `listen.html` 用同一個
- **金鑰、路線、價格紀錄只存在手機**（localStorage），這個資料夾只有程式，不會隨使用變大，也沒有排程

## 安裝
iPhone 用 Safari 打開網址 →「分享」→「加入主畫面」→ 從主畫面打開後，再到設定貼金鑰（Safari 和主畫面 App 的資料是分開的）。

## 桌面小工具（選用）
在 App 設定按「複製小工具程式」，貼到免費 App「Scriptable」。它直接連 SerpApi，不用轉接站，每天查 1 次。
