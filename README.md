# 有空嗎

線上試用：[GitHub Pages](https://teafreality-hub.github.io/youkongma/)

「有空嗎」是免登入的本機優先排程工具。貼上多人聊天回覆或匯入 CSV/TSV，檢查解析後的時段，指定必要出席者，找出符合活動長度的共同空檔。

## 使用流程

1. 設定活動名稱、日期範圍、每日搜尋時間、時區和活動長度。
2. 貼上「姓名：訊息」格式的聊天文字，選擇沒有明確日期的訊息參考日，再按「解析回覆」。
3. 檢查成員、原文、日期、時段及待確認提醒。可以確認模糊時段、刪除錯誤時段或手動新增精確時間。
4. 選擇必要出席者，查看出席熱度和推薦時段，匯出文字、CSV、PNG、ICS 或完整 JSON 備份。

所有活動與聊天原文留在目前瀏覽器的 IndexedDB。首次載入後可離線使用。清除瀏覽器資料或更換裝置前，請先匯出備份。

## 開發

需要 Node.js 24 或更新的 LTS 版本。

```sh
npm ci
npm run dev
```

## 檢查與建置

```sh
npm test
npm run typecheck
npm run build
npm run test:e2e
npm run licenses
```

`npm run test:e2e` 會先建置正式檔案，再以 Playwright 測試桌面、手機與離線流程。完整範圍和已知限制見 [`docs/TEST_PLAN.md`](docs/TEST_PLAN.md) 及 [`docs/ACCEPTANCE_REPORT.md`](docs/ACCEPTANCE_REPORT.md)。

## 靜態部署

建置輸出位於 `dist/`，可部署至支援 HTTPS 的靜態主機。沒有後端或付費 API。此專案目前透過公開 GitHub 儲存庫和 GitHub Actions 部署至上方網站；推送至 `main` 會自動更新。詳細步驟見 [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md)。

## 文件

- [`docs/PRODUCT_SPEC.md`](docs/PRODUCT_SPEC.md)：V1.0 範圍與產品行為。
- [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md)：模組、資料流與 PWA。
- [`docs/PARSING_RULES.md`](docs/PARSING_RULES.md)：支援語法及保守處理原則。
- [`docs/DATA_MODEL.md`](docs/DATA_MODEL.md)：IndexedDB、備份和匯出格式。
- [`docs/OPEN_SOURCE_RESEARCH.md`](docs/OPEN_SOURCE_RESEARCH.md)：候選開源工具和授權查核。
- [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md)：鎖定依賴及授權清單。
