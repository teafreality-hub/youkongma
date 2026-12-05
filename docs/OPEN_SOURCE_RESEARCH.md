# 開源工具與授權查核

查核日期：2026-12-05

本專案只採用可在瀏覽器執行、可在建置前鎖版、且與本機優先架構相容的元件。以下開源排程網站僅作功能研究，不複製其原始碼、樣式或資產。

## 排程產品參考

| 專案 | 查核結果 | 決策 |
| --- | --- | --- |
| [Crab Fit](https://github.com/GRA0007/crab.fit) | GitHub 標示 GPL-3.0；有日期投票與多人空檔對齊流程。 | 只參考使用者流程；不複製程式碼。 |
| [Timeful](https://github.com/schej-it/timeful) | GitHub 標示 AGPL-3.0；完整排程產品，含前端及伺服器。 | 只參考功能；V1 不採用其程式碼或後端。 |
| [Rallly](https://github.com/lukevella/rallly) | 上游 repository 的 LICENSE 是 AGPL-3.0。 | 只參考排程投票概念；不複製程式碼。 |

## 自然語言時間解析參考

| 專案 | 語言、授權及狀態 | 決策 |
| --- | --- | --- |
| [Chrono](https://github.com/wanasit/chrono) | MIT。官方 README 描述為日期/時間抽取器；繁中與簡中只有 partial support。 | 可作候選抽取 adapter；解析結果仍須由本專案規則與 validator 判定，不能單獨決定出席。 |
| [JioNLP](https://github.com/dongrixinyu/JioNLP) | Apache-2.0；Python 中文 NLP 工具包，包含時間資訊抽取。 | 不適合免後端的瀏覽器 V1，不以 Python service 或模型作依賴。 |
| [dateparser-tw](https://github.com/kamelliao/dateparser-tw) | Python 專案；GitHub repo 根目錄可見 README、Poetry lock 等檔案，未見 LICENSE 標示。 | 在授權未釐清前不複製或安裝。 |
| [Time-NLP](https://github.com/shinyke/Time-NLP) | Java 專案；repo 根目錄未見 LICENSE。 | 不複製或安裝。 |
| [中文強化 Chrono fork](https://github.com/weather-bot/chrono) | MIT；提供中文例句，但 repository 已於 2024-06-02 封存。 | 不採用舊 fork；選擇上游 Chrono 並將未支援中文明確交給人工校對。 |

## V1 直接依賴與授權

以下授權均查自官方 repository 或套件 manifest；實際解析版本以 `package-lock.json` 為準。完整傳遞依賴清單列於 `THIRD_PARTY_NOTICES.md`。

| 套件 | 用途 | 查得授權 | 官方來源 |
| --- | --- | --- | --- |
| React / React DOM | 使用者介面 | MIT | [React repository](https://github.com/facebook/react) |
| Vite | 開發伺服器與建置 | MIT | [Vite license](https://github.com/vitejs/vite/blob/main/packages/vite/LICENSE.md) |
| TypeScript | 型別檢查與編譯 | Apache-2.0 | [TypeScript repository](https://github.com/microsoft/TypeScript) |
| Dexie | IndexedDB 本機資料庫 | Apache-2.0 | [Dexie repository](https://github.com/dexie/Dexie.js) |
| Luxon | 時區與日期時間運算 | MIT | [Luxon repository](https://github.com/moment/luxon) |
| Chrono | 日期/時間候選擷取 | MIT | [Chrono LICENSE](https://github.com/wanasit/chrono/blob/master/LICENSE.txt) |
| Papa Parse | CSV/TSV 匯入與匯出 | MIT | [PapaParse repository](https://github.com/mholt/PapaParse) |
| Zod | 匯入備份及資料結構驗證 | MIT | [Zod package manifest](https://github.com/colinhacks/zod/blob/main/packages/zod/package.json) |
| Lucide React | 介面圖示 | ISC | [Lucide repository](https://github.com/lucide-icons/lucide) |
| Vitest | 單元及整合測試 | MIT | [Vitest repository](https://github.com/vitest-dev/vitest) |
| fast-check | 性質測試 | MIT | [fast-check repository](https://github.com/dubzzz/fast-check) |
| Playwright | 瀏覽器流程測試 | Apache-2.0 | [Playwright repository](https://github.com/microsoft/playwright) |

PWA 使用 `public/manifest.webmanifest` 與小型自訂 Service Worker，沒有引入 PWA 外掛。曾試裝 `vite-plugin-pwa`，但其建置相依鏈帶入 4 項中度 npm audit 警示，因此在功能可由少量本機程式碼涵蓋的情況下移除。其餘直接依賴均採鎖定版本。

不使用生成式 AI、OCR、雲端資料庫或付費 API。若鎖版後的傳遞依賴出現未知、非開源或與此部署方式不相容的授權，先移除或替換該套件，再交付。

## 來源

- [Crab Fit LICENSE](https://github.com/GRA0007/crab.fit/blob/main/LICENSE) · [Timeful LICENSE](https://github.com/schej-it/timeful/blob/main/LICENSE) · [Rallly LICENSE](https://github.com/lukevella/rallly/blob/main/LICENSE)
- [Chrono README](https://github.com/wanasit/chrono/blob/master/README.md) · [JioNLP repository](https://github.com/dongrixinyu/JioNLP) · [dateparser-tw repository](https://github.com/kamelliao/dateparser-tw) · [Time-NLP repository](https://github.com/shinyke/Time-NLP)
- [Chinese Chrono fork](https://github.com/weather-bot/chrono) · [Tesseract.js](https://github.com/naptha/tesseract.js) · [Luxon](https://github.com/moment/luxon)
