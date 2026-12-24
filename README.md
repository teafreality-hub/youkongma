# 有空嗎

線上試用：[GitHub Pages](https://teafreality-hub.github.io/youkongma/)

《有空嗎》是免登入、本機優先的多人空檔工具。設定活動日期範圍與持續時長，逐人貼上回覆；工具只列出每位成員都能完整參加的連續時段。

## 使用方式

手機瀏覽器安裝、逐人輸入、疑義確認、行事曆匯出與本機備份步驟見 [`docs/V3_MOBILE_GUIDE.md`](docs/V3_MOBILE_GUIDE.md)。

1. 選擇活動開始與結束日期，設定活動需要持續多久，再按「確認日期範圍與活動時長」。時長支援 5 分鐘至 24 小時。
2. 在每位成員的欄位填姓名並貼上該人的多行回覆。也可展開「從整段聊天文字匯入」，用「姓名：」分隔成員。
3. 按「找出符合時長的共同時段」。模糊的早晚時段會提出起訖建議，確認後才計入。結果會列出全員共同空檔及活動合法開始時間。

若日期範圍或時區改變，舊解析結果會停用，需重新分析。只調整活動時長時，已確認的語句判讀會保留，系統只重新計算符合時長的結果。可在「更多」查看或修正成員、匯入表格、下載完全符合的 CSV／文字／行事曆，或備份與還原本機資料。

支援常見繁體與簡體中文排程表達，例如「12月以下日期21、23、25日」「都可以」「目前31不行」「1.後」。像「下午到晚上」這類沒有明確起訖的說法會保留已識別日期，並請使用者確認時間。此工具不是通用自然語言理解系統；語意不足或相互矛盾時不會猜成確定空檔。已標註案例與限制見 [`docs/ACCEPTANCE_REPORT.md`](docs/ACCEPTANCE_REPORT.md)。

所有統計、貼上文字與確認都留在目前瀏覽器的 IndexedDB，不會傳到伺服器。安裝為手機主畫面 PWA 後可離線使用；清除瀏覽器資料或更換裝置前，請先下載本機備份。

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

`npm run test:e2e` 會先建置正式檔案，再以 Playwright 驗收桌面、手機、資料持續性及離線流程。範圍和已知限制見 [`docs/TEST_PLAN.md`](docs/TEST_PLAN.md) 及 [`docs/ACCEPTANCE_REPORT.md`](docs/ACCEPTANCE_REPORT.md)。

## 靜態部署

建置輸出位於 `dist/`，可部署至支援 HTTPS 的靜態主機。應用沒有後端或付費 API。此專案以公開 GitHub 儲存庫和 GitHub Actions 部署至上方 GitHub Pages 網址；推送至 `main` 會自動更新。步驟見 [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md)。

## 文件

- [`docs/PRODUCT_SPEC.md`](docs/PRODUCT_SPEC.md)：產品範圍與行為。
- [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md)：模組、資料流與 PWA。
- [`docs/PARSING_RULES.md`](docs/PARSING_RULES.md)：中文語句解析及保守處理原則。
- [`docs/V2_MOBILE_GUIDE.md`](docs/V2_MOBILE_GUIDE.md)：手機安裝、操作、校對、行事曆和備份。
- [`docs/V3_MOBILE_GUIDE.md`](docs/V3_MOBILE_GUIDE.md)：逐人輸入、匯入與校對。
- [`docs/ACCEPTANCE_V3.md`](docs/ACCEPTANCE_V3.md)：逐人輸入版驗收結果與限制。
- [`docs/DATA_MODEL.md`](docs/DATA_MODEL.md)：IndexedDB、備份和匯出格式。
- [`docs/OPEN_SOURCE_RESEARCH.md`](docs/OPEN_SOURCE_RESEARCH.md)：候選開源工具和授權查核。
- [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md)：鎖定依賴及授權清單。
