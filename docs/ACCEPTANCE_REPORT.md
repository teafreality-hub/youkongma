# 有空嗎 V1.0 驗收報告

驗收日期：2026-12-05（Asia/Taipei）  
驗收範圍：本機開發環境、正式建置、桌面 Chromium、Playwright Pixel 7 模擬環境。

## 結果摘要

| 檢查 | 結果 | 證據 |
| --- | --- | --- |
| TypeScript 型別檢查 | 通過 | `npm run typecheck` |
| Vitest | 通過，7 個檔案、644 項測試 | `npm test -- --reporter=dot` |
| 600 組明確中文/英文格式組合 | 通過 | `tests/fixtures/parser-corpus.ts`、`tests/parser.test.ts` |
| 區間屬性測試 | 通過，100 組隨機輸入 | `tests/availability.test.ts` |
| 50 人 × 31 日效能門檻 | 通過，低於 500ms | `tests/performance.test.ts` |
| 正式 Vite 建置 | 通過 | `npm run build`（Playwright 前置建置亦通過） |
| Playwright 桌面與手機流程 | 通過，8 項（4 個流程 × 2 個瀏覽器設定） | `npm run test:e2e -- --reporter=line` |
| 手機 390px 寬度 | 通過，沒有頁面水平溢位 | Playwright 手機版檢查 |
| 首次載入後離線重新載入 | 通過，正式預覽版桌面與手機設定皆通過 | Playwright Service Worker cache 檢查 |
| 依賴安全公告 | 通過，0 項 | `npm audit --json` |
| 鎖定依賴授權資訊 | 通過，105 個套件、0 個缺少授權 metadata | `npm run licenses`、`THIRD_PARTY_NOTICES.md` |
| GitHub Actions 建置與 Pages 部署 | 通過 | [工作流程執行](https://github.com/teafreality-hub/youkongma/actions/runs/47556464006)；公開頁面 HTTP 200 |

正式建置輸出 JavaScript 593.06 kB（gzip 184.01 kB）、CSS 11.63 kB（gzip 3.28 kB）、HTML 0.72 kB（gzip 0.47 kB）。總 gzip 約 188 kB，低於 300 kB 的初始資源目標。Vite 仍對大於 500 kB 的未壓縮 JavaScript chunk 發出提示；gzip 後大小符合目標。

## 實際驗收流程

- 建立活動、貼上兩位成員的回覆，確認結果顯示每個候選時段的完整出席人數。
- 輸入含上午/下午歧義的回覆，確認介面提出人工確認，歧義時段不會加入確定出席數。
- 新增成員和精確手動時段，確認候選結果及 CSV 下載。
- 在正式 Service Worker 控制頁面後斷網並重新載入，確認介面、腳本和樣式仍能顯示。
- 以 390px 手機版檢查頁面沒有水平捲動溢位。

## 解析測試的解讀

600 個明確解析案例是 10 種日期格式 × 10 種時間格式 × 6 種肯定表述的合成組合。另有模糊日段、模糊 AM/PM、相對日期缺參考日、無效日期、否定、矛盾、明確更正、週期、日期/星期不符、跨午夜、DST 邊界及匯入/匯出案例。這不是獨立真實聊天語料，因此不宣稱實際使用者訊息解析精確率達 99% 或其他百分比。

## 尚未執行的外部驗收

- 沒有以實體 iOS/Android 裝置測試安裝提示、主畫面圖示、分享表單或背景恢復。
- 沒有執行 Lighthouse、螢幕閱讀器或 axe 無障礙稽核。
- 沒有真實使用者語料標註與獨立保留集的精確率/覆蓋率量測。

## GitHub Pages 準備與路徑建置驗證

- 已加入 `.github/workflows/deploy.yml`，在推送到 `main` 時使用 GitHub Actions 建置並發布 `dist/`。
- 已加入 GitHub Pages 子路徑 base 自動偵測。以 `GITHUB_REPOSITORY=sample-owner/youkongma` 的模擬環境建置，確認 HTML 使用 `/youkongma/` 資源路徑，Service Worker 檔案存在。
- 移除 GitHub Actions 環境變數後再建置，確認一般根目錄部署仍使用 `/` 路徑。
- 兩種 `npm run build` 均通過。2026-12-06 已將 49 個原始碼與文件檔推送至公開儲存庫 [`teafreality-hub/youkongma`](https://github.com/teafreality-hub/youkongma)，提交 `504b1c6186a12244328de9d3a02fcda635fbe934`。GitHub Actions 執行成功，實際網址 <https://teafreality-hub.github.io/youkongma/> 回傳 HTTP 200，頁面標題為「有空嗎｜多人空檔整理」。尚未以實體 iOS/Android 裝置驗收安裝與離線恢復。

## 已知限制

中文解析使用確定性規則，不是通用自然語言理解；含糊主詞、聊天引用、反諷、隱含活動時長、個人班表及平台特殊匯出格式仍需整理或人工確認。V1.0 不含 OCR、線上多人同步、帳號、雲端資料庫或付費 API。解析器對模糊日段會列待確認區間；沒有確認前不計入確定出席。
