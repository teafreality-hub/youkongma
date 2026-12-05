# 測試計畫與執行情形

## 測試範圍

| 層級 | 覆蓋 |
| --- | --- |
| Vitest 單元／整合 | 日期與時間矩陣、繁簡語句、否定／例外／更正、上下文、聊天拆分、事實入帳、衝突遮罩、精確交集、時長上限、備份相容性及匯出 |
| fast-check | 隨機區間集合；驗證合併、交集、合法開始邊界及不跨越阻擋區間 |
| 效能 | 50 位成員 × 31 天 × 每 15 分鐘候選；記錄執行環境及實測耗時 |
| Playwright | 桌面與 Pixel 7：日期／活動時長確認、多人貼上、模糊語句確認、來源級確認持續性、範圍變更後失效、人工成員修正、符合結果匯出及窄螢幕排版 |
| IndexedDB／備份 | 舊版 V1.0.1 紀錄載入、已確認語意重新載入、V1 JSON 匯入、確認事實備份還原 |
| PWA 離線 | 安裝正式 shell 後切斷網路重新載入；驗證 build 專屬快取且淘汰舊快取 |
| Build／typecheck | TypeScript Strict 檢查與 Vite 正式建置 |
| Dependency/license | npm audit、鎖定套件 license metadata 報告 |

## 語句資料與衡量

既有 600 個明確語句組合由 10 種日期 × 10 種時間 × 6 種肯定表述產生。它們可重現基本解析回歸，不是 600 種獨立自然語句，也不是代表性真實聊天語料。

V2 另建立多樣化人工標註案例與獨立保留集，詳細數量、版本、逐項結果和限制會列在 [`ACCEPTANCE_REPORT.md`](ACCEPTANCE_REPORT.md)。只有人工設計／合成的案例會明確標示；不得把它們描述成真人聊天驗證。

## 檢查命令

```sh
npm test
npm run typecheck
npm run build
npm run test:e2e
npm audit
npm run licenses
```

`npm run test:e2e` 會先建置正式檔案，再以 Playwright 驗收桌面、手機、資料持續性及離線流程。測試數量、實際結果與環境必須以 [`ACCEPTANCE_REPORT.md`](ACCEPTANCE_REPORT.md) 的當次記錄為準。

## 外部驗證限制

除非另有實際證據，不能宣稱以獨立真實聊天語料達成特定解析精確率，也不能宣稱已跑 Lighthouse、實體 iOS／Android 安裝測試或公開部署驗收。自動化瀏覽器的 Pixel 7 尺寸不等於實體手機測試。
