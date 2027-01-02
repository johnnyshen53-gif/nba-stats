# NBA 數據站

自己和朋友看的 NBA 數據網站。由 cron-job.org 準時觸發 GitHub 拿最新比賽並更新網站，時間是每天台灣時間 6 點到 15 點，以及 18、21、0 點，每個小時的 00 分到 50 分每 5 分鐘一次（刻意不含 55 分，讓國際賠率維持約一小時抓一次）。網頁開著時每 5 分鐘在背景檢查一次，有新資料就換上；表單填到一半時先不換。改了網站程式要一起調高 `index.html` 和 `app.js` 裡的 `?v=` 數字，開著的網頁才知道要載入新版。

| 檔案 | 用途 |
|---|---|
| `index.html`、`style.css` | 網頁骨架與外觀 |
| `app.js` | 畫面、按鈕、球員個人頁、當天精彩、看球推薦、走勢圖、傷兵名單（只用自動名單，以前自己輸入的資料留在瀏覽器但不顯示、不扣分）、貼上 Databallr DPM 、模擬投注（假錢）與真錢投注記帳（不代為下注；都只存在瀏覽器，可自動備份成檔案） |
| `stats.js` | 球隊名稱、代表色、排名、進階戰績與勝率預測（Elo）、剩餘賽程強度、季後賽對戰與晉級機率、近期爆發榜、實力走勢、缺陣影響、看球推薦分數、賽前評分表計算 |
| `data/app/` | 手機桌面圖示和設定（manifest）。放在 `data/` 裡，是因為上線流程只會複製 `data/` 和四個主要檔案；沒有離線快取，免得看到舊比分 |
| `scripts/update.mjs` | 向 BALLDONTLIE 拿比賽、球員每場數據和傷兵名單（球員和傷兵需要付費方案，停訂時網站仍會更新比分），存成 `data/games.json`（只含近 14 天已結束的比賽與球員總計，首頁先下載這個）；14 天前以前的比賽按月拆到 `data/archive/games-YYYY-MM.json`、球員近 10 場明細拆到 `data/players-recent.json`，前端背景載入合併；每場的球員數據依台灣日期存成 `data/box/日期.json`。比賽進行中的比分（`live`）和球員數據（`lb`）只放進部署網站的 `data/games-live.json` 供顯示，不進 GitHub、不算進任何累計。開賽前三天內另外算「算進傷兵後的勝率」，和原本的一起放在比賽的 `w`（`p` 原本、`q` 算進傷兵、`at` 時間）；開打前只放部署網站，開打後固定不動並存進 GitHub，供日後比較哪個準，只存勝率、不存 DPM |
| `scripts/player-log.mjs` | 把 `data/box/` 依球員重新整理成整季每場紀錄，部署時寫進網站的 `data/log/球隊.json`（不進 GitHub），球員個人頁用 |
| `scripts/bio.mjs`、`data/bio.json` | 球員基本資料（身高、體重、背號、國籍、學校、選秀），換算成公分公斤；每天整批更新一次，球員個人頁打開時才下載 |
| `scripts/odds.mjs` | 向 The Odds API 拿國際賠率，約一小時一次，只存平均賠率和換算勝率；沒有金鑰就略過 |
| `scripts/dpm.mjs` | 向 Databallr 拿本季 DPM，約 3 小時一次，只留傷兵名單上的人，寫進部署網站的 `data/games-live.json`。依 Databallr 條款不可公開存下來的副本，所以不進 GitHub；網頁上要附 databallr 連結。採用順序：自動抓的 → 自己填的 → 貼上的 → 估計值。沒有金鑰就略過 |
| `scripts/backfill-history.mjs`、`data/history/` | 過去三季例行賽比分，只供回測 |
| `scripts/backtest-elo-multiseason.mjs`、`scripts/backtest-market.mjs` | 跨賽季回測：預測準度、穩定性、和市場盤口比較、Edge 門檻、Yield、ROI、最大回撤 |
| `scripts/fetch-odds.mjs` | 下載 BetMGM 歷史收盤賠率供回測（Casey Durfee 整理，CC BY-SA 4.0），只存在 `.odds/`，不上傳 |
| `.github/workflows/backtest.yml` | 每週一台灣 16:41 自動回測，也可手動執行；報告存成 `reports/elo-backtest-latest.md` |
| `.github/workflows/update.yml` | 拿資料並上線的流程，由 cron-job.org 定時呼叫，也可以手動執行 |

金鑰只放在 GitHub 的 Secrets（名稱 `BALLDONTLIE_API_KEY`，國際賠率是 `ODDS_API_KEY`，DPM 是 `DATABALLR_API_KEY`），不要寫進任何檔案。

在自己電腦預覽：在這個資料夾執行 `python3 -m http.server 8000`，再打開 http://localhost:8000

## 驗證過去的賠率

`node scripts/check-odds.mjs`：用 JBot 整理的台灣運彩賠率，算過去 30 天照預測投注的結果。只能手動執行，不可放進排程；賠率存在 `.odds/`，不會上傳。

## 回測

`node scripts/fetch-odds.mjs && node scripts/backtest-elo-multiseason.mjs`：先下載歷史賠率，再產生 `reports/elo-backtest-latest.md`。只產生報告，不改網站的預測公式。

## 測試

`node --test scripts/update.test.mjs`：用假的比賽資料檢查累計正負值有沒有加對、會不會重複加；不用金鑰，也不會動到 `data/`。
