# 測試計畫與執行情形

## 測試範圍

| 層級 | 覆蓋 |
| --- | --- |
| Vitest 單元/整合 | 600 個明確語句組合、繁簡日期/時間例子、否定/更正/星期/時區/跨午夜、聊天拆分、解析入帳、衝突遮罩、區間運算、備份、CSV/TSV、TXT/CSV/ICS 匯出 |
| fast-check | 100 組隨機區間集合，驗證合併涵蓋和端點來源 |
| 效能 | 50 位成員 × 31 天 × 每 15 分鐘候選，要求 500ms 內 |
| Playwright | 桌面聊天解析/人數統計、手動成員與區間及 CSV 下載，手機模糊解析及水平溢位，正式建置離線重新載入 |
| Build/typecheck | TypeScript Strict 檢查與 Vite 正式建置 |
| Dependency/license | npm audit、鎖定套件 license metadata 報告 |

## 現有驗收資料

解析 corpus 是 10 種明確日期形式 × 10 種明確時間形式 × 6 種肯定表述組合，共 600 個可重現案例。這些合成例句不是獨立真實聊天語料，不能用來推論實際使用者訊息的解析精確率或覆蓋率。

`docs/ACCEPTANCE_REPORT.md` 記錄本次實際測試、建置、效能及依賴稽核結果。測試數量或裝置範圍應以該報告的實跑結果更新。

## 檢查命令

```sh
npm test
npm run typecheck
npm run build
npm run test:e2e
npm audit
npm run licenses
```

## 外部驗證限制

沒有宣稱以獨立真實聊天語料達成 99% 解析精確率，沒有宣稱已跑 Lighthouse 或實體 iOS/Android 安裝測試，也不會把自動測試結果冒充公開部署或使用者測試。
