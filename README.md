# 有空嗎

線上試用：[GitHub Pages](https://teafreality-hub.github.io/youkongma/)

「有空嗎」是免登入的本機優先排程工具。貼上多人聊天回覆即可找出所有必要出席者都確認有空的精確區間；不確定的文字會留給人工校對。

## 使用流程

1. 貼上「姓名：訊息」格式的聊天文字。可在第一行加入「統計範圍：12/21～12/31」；若省略，工具只會從回覆裡的明確日期推算，不會沿用預設日期。
2. 按「找出共同空檔」。所有解析出的成員預設都是必要出席者；結果先顯示完整精確的共同區間，不要求先設定活動長度。
3. 檢查成員、原文、日期、時段及待確認提醒。模糊時段不會算入確定空檔；可以確認、刪除或手動修正。
4. 若需要活動時長、每天搜尋範圍或其他選項，可展開「進階設定」查看候選活動時段；也可匯出共同空檔文字、候選 CSV 或完整 JSON 備份。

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
