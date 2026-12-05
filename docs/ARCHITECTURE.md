# 架構

## 執行方式

Vite 編譯單頁 React/TypeScript 前端。排程、解析、CSV、備份和 IndexedDB 均在瀏覽器執行；不含 API server、遠端資料庫、登入或付費服務。

## 模組

| 路徑 | 職責 |
| --- | --- |
| `src/core/chat.ts` | 將聊天文字拆成帶發言者、訊息來源和參考日的訊息 |
| `src/core/parser.ts` | 中文/英文日期、時間、語意、星期與例外解析 |
| `src/core/ingest.ts` | 訊息轉成成員時段、原文映射和矛盾區間校對 |
| `src/core/intervals.ts` | 精確區間合併、交集及差集 |
| `src/core/scheduling.ts` | 活動長度覆蓋、出席分組、必要成員和排序 |
| `src/core/models.ts`, `schemas.ts` | Zod 活動和時段模型 |
| `src/storage/db.ts` | Dexie/IndexedDB 活動紀錄 |
| `src/storage/backup.ts` | JSON 備份版本及匯入驗證 |
| `src/import-export/table.ts` | CSV/TSV 匯入 |
| `src/import-export/export.ts` | TXT、CSV、ICS 匯出 |
| `src/App.tsx` | 表單、校對、結果、下載和本機資料管理 |
| `public/sw.js` | 離線快取及頁面回退 |

## 資料流程

```text
貼上文字 ──> chat splitter ──> 中文解析/檢核 ──> human review
CSV/TSV ───────────────────────> validated intervals ──┘
                                                    ↓
                                      IndexedDB source + intervals
                                                    ↓
                                    exact slot candidate calculation
                                                    ↓
                                  heatmap / ranked slots / exports
```

## 排程計算

所有時間端點使用 Unix epoch 毫秒，區間採 `[start, end)`。候選開始點包含使用者設定間隔和確定/可能區間的精確起訖邊界。出席者必須在整個活動區間都確定有空，且沒有重疊的確定不方便區間。可能、未知及不確定區間分開報告。

## 本機與離線

Dexie 在 IndexedDB 保存活動、原始訊息和解析時段。Service Worker 快取頁面外殼和同源靜態資源；沒有資料上傳程式。離線可用性以正式建置首次載入成功後為前提。清除瀏覽器網站資料仍會刪除活動，所以提供 JSON 備份。

## 依賴取捨

Chrono 僅作部分日期候選抽取；繁簡中文語意由自訂規則處理。離線 PWA 用瀏覽器原生 Service Worker，沒有加入曾產生 audit 警示的額外 PWA 外掛。精確依賴版本與授權見 `package-lock.json` 及 `THIRD_PARTY_NOTICES.md`。
